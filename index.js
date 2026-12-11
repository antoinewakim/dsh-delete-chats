// The app-side half: answers the Delete button's two calls.
import { existsSync } from 'node:fs'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { assertId, chatFolder, family, moveToTrash, PendingList, restoreFromTrash } from './trash.js'

export const name = 'delete-chats'
export const inject = ['sessions', 'sessionPersistence', 'workspaceRegistry', 'typert', 'dshHomePath']

class DeleteChats extends TypertRemoteService {
  constructor(ctx) {
    super(ctx, 'deleteChats')
    // Same effect as `@Remote` on each method, without needing a build step.
    for (const method of ['trash', 'undo']) {
      Remote(undefined, { name: method, private: false, static: false, addInitializer: (mark) => mark.call(this) })
    }
    this.trashRoot = ctx.dshHomePath('session-trash')
    this.pending = new PendingList(this.trashRoot)
    this.undoable = new Map()
    this.queue = Promise.resolve()
  }

  /** One operation at a time, so two quick clicks never touch the same files. */
  exclusive(operation) {
    const result = this.queue.then(operation)
    this.queue = result.catch(() => {})
    return result
  }

  async trash(sessionId) {
    assertId(sessionId)
    return this.exclusive(async () => {
      const snapshots = await this.ctx.sessionPersistence.list()
      if (snapshots.find(({ header }) => header.id === sessionId)?.header.origin === 'subagent') {
        throw new Error('Delete the main chat instead of its subagent')
      }
      // Archiving hides the chat and stops whatever it was doing.
      await this.ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      let state = 'trashed'
      if (this.isLive(sessionId, snapshots)) {
        await this.pending.add(sessionId)
        state = 'scheduled'
      } else {
        await this.moveFiles(sessionId, snapshots)
      }
      this.ctx.emit('api-session/removed', sessionId)
      return { state }
    })
  }

  async undo(sessionId) {
    assertId(sessionId)
    return this.exclusive(async () => {
      await this.pending.remove(sessionId)
      const entry = this.undoable.get(sessionId)
      if (entry !== undefined) {
        await restoreFromTrash(entry)
        this.undoable.delete(sessionId)
      }
      await this.ctx.workspaceRegistry.unarchiveSession(sessionId)
      return { restored: true }
    })
  }

  /** Finish deleting chats that were open last time. */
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
            await this.moveFiles(id, snapshots)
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

  async moveFiles(id, snapshots) {
    const members = family(id, snapshots)
    const sources = []
    for (const member of members) {
      const folder = chatFolder(snapshots.find(({ header }) => header.id === member))
      if (folder !== undefined) sources.push(folder)
      const cache = this.ctx.dshHomePath('storages', 'session_projcache', 'sessions', `${member}.json`)
      if (existsSync(cache)) sources.push(cache)
    }
    if (sources.length > 0) this.undoable.set(id, await moveToTrash(this.trashRoot, id, sources))
  }
}

export function apply(ctx) {
  const service = new DeleteChats(ctx)
  const sweep = () => service.sweep().catch((error) => ctx.logger?.warn?.('delete-chats: %s', error))
  ctx.on('session/disposed', () => setTimeout(sweep, 0).unref?.())
  sweep()
}
