// The app-side half: answers the Delete button.
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { assertId, chatFolder, deleteForGood, family, findEffect, PendingList, settledWithin } from './trash.js'

export const name = 'delete-chats'
export const inject = ['sessions', 'sessionPersistence', 'workspaceRegistry', 'typert', 'dshHomePath']

/** How long an open chat gets to stop before its deletion is finished in the background. */
const CLOSE_TIMEOUT_MS = 10_000

class DeleteChats extends TypertRemoteService {
  constructor(ctx) {
    super(ctx, 'deleteChats')
    // Same effect as `@Remote` on each method, without needing a build step.
    for (const method of ['deleteForever']) {
      Remote(undefined, { name: method, private: false, static: false, addInitializer: (mark) => mark.call(this) })
    }
    // Only the list of unfinished deletions lives here now; chats are no longer moved into it.
    this.pending = new PendingList(ctx.dshHomePath('session-trash'))
    this.queue = Promise.resolve()
  }

  /** One operation at a time, so two quick clicks never touch the same files. */
  exclusive(operation) {
    const result = this.queue.then(operation)
    this.queue = result.catch(() => {})
    return result
  }

  async deleteForever(sessionId) {
    assertId(sessionId)
    return this.exclusive(async () => {
      const snapshots = await this.ctx.sessionPersistence.list()
      if (snapshots.find(({ header }) => header.id === sessionId)?.header.origin === 'subagent') {
        throw new Error('Delete the main chat instead of its subagent')
      }
      // Archiving hides the chat and stops whatever it was doing.
      await this.ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      // Recorded first, so a crash or a locked file part-way is finished by the next sweep.
      await this.pending.add(sessionId)
      let state = 'scheduled'
      try {
        await this.closeChats(sessionId, snapshots)
        // Listed again: closing a chat can write its last messages.
        const current = await this.ctx.sessionPersistence.list()
        if (!this.isLive(sessionId, current)) {
          await this.deleteFiles(sessionId, current)
          await this.pending.remove(sessionId)
          state = 'deleted'
        }
      } catch (error) {
        this.ctx.logger?.warn?.('delete-chats: will retry deleting %s: %s', sessionId, error)
      }
      this.ctx.emit('api-session/removed', sessionId)
      return { state }
    })
  }

  /** Finish deletions that could not complete right away. */
  sweep() {
    return this.exclusive(async () => {
      const ids = await this.pending.read()
      if (ids.length === 0) return
      const snapshots = await this.ctx.sessionPersistence.list()
      for (const id of ids) {
        try {
          // Unarchived in the meantime means the user wanted it back.
          if (this.ctx.workspaceRegistry.archivedSessionIds.includes(id)) {
            if (this.isLive(id, snapshots)) continue
            await this.deleteFiles(id, snapshots)
          }
          await this.pending.remove(id)
        } catch (error) {
          this.ctx.logger?.warn?.('delete-chats: could not finish deleting %s: %s', id, error)
        }
      }
    })
  }

  isLive(id, snapshots) {
    return family(id, snapshots).some((member) => this.ctx.sessions.get(member) !== undefined)
  }

  /** Close the chat and its subagents through the app's own teardown, which also lets go of their files. */
  async closeChats(id, snapshots) {
    for (const member of family(id, snapshots).reverse()) {
      if (this.ctx.sessions.get(member) === undefined) continue
      const close = findEffect(this.ctx, `agentLoop.lifecycle(${member})`)
      if (close === undefined) continue
      // Called directly, never awaited or returned itself: effect handles are thenable.
      await settledWithin(close(), CLOSE_TIMEOUT_MS)
    }
  }

  async deleteFiles(id, snapshots) {
    const members = family(id, snapshots)
    // Every path is checked before anything is deleted.
    const targets = members.map((member) => chatFolder(snapshots.find(({ header }) => header.id === member)))
    // Subagents first, so a retry can still find the rest through the main chat.
    for (const [index, member] of [...members.entries()].reverse()) {
      // Through the cache service: it queues this behind the copy it writes when a chat closes.
      await this.ctx.get('sessionProjectionCache')?.table?.delete(member)
      await deleteForGood(this.ctx.dshHomePath('storages', 'session_projcache', 'sessions', `${member}.json`))
      if (targets[index] !== undefined) await deleteForGood(targets[index])
    }
  }
}

export function apply(ctx) {
  const service = new DeleteChats(ctx)
  const sweep = () => service.sweep().catch((error) => ctx.logger?.warn?.('delete-chats: %s', error))
  ctx.on('session/disposed', () => setTimeout(sweep, 0).unref?.())
  sweep()
}
