// The app-side half: answers the Delete button.
import { tmpdir } from 'node:os'
import { dirname } from 'node:path'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { attachmentsIn, deleteAttachments, deleteCachedFiles, deleteSavedOutput } from './traces.js'
import { assertId, family, findEffect, settledWithin } from './trash.js'

export const name = 'delete-chats'
export const inject = ['sessions', 'sessionPersistence', 'workspaceRegistry', 'typert', 'dshHomePath']

/** How long an open chat gets to stop before the app is asked to delete it anyway (and refuses if it is still busy). */
const CLOSE_TIMEOUT_MS = 10_000

class DeleteChats extends TypertRemoteService {
  constructor(ctx) {
    super(ctx, 'deleteChats')
    // Same effect as `@Remote` on each method, without needing a build step.
    for (const method of ['deleteForever']) {
      Remote(undefined, { name: method, private: false, static: false, addInitializer: (mark) => mark.call(this) })
    }
  }

  async deleteForever(sessionId) {
    assertId(sessionId)
    const stored = await this.ctx.sessionPersistence.list()
    const members = family(sessionId, [...stored, ...this.ctx.sessions.list()].map(({ header }) => header))
    // The app's own delete stops an open chat but does not let go of its file, and then refuses. So close it first.
    await this.closeChats(members)

    let complete = true
    const attempt = async (what, task) => {
      try {
        return await task()
      } catch (error) {
        complete = false
        this.ctx.logger?.warn?.('delete-chats: could not delete %s of %s: %s', what, sessionId, error)
      }
    }
    // Read now, because the chat's files are the only record of what was attached to it.
    const folders = await this.chatFolders(members)
    const attached = await attempt('the attachments', () => this.attachmentsOf(folders))

    // Removes the chat and its subagents under the app's file locks, and forgets them in the archive, pins and workspaces.
    const deleted = await this.ctx.workspaceRegistry.deleteSession(sessionId)
    // The chat itself is gone by now. Whatever fails below is reported, and does not stop the rest.
    for (const id of deleted) {
      await attempt('the cached copy', () => this.deleteCachedCopy(id))
      await attempt('the saved tool output', () => deleteSavedOutput(id, tmpdir()))
      this.ctx.emit('api-session/removed', id)
    }
    await attempt('the search text', () => this.deleteSearchText(deleted))
    if (attached?.size > 0) await attempt('the attachments', () => this.deleteUnusedAttachments(attached, folders))
    return { deleted, complete }
  }

  /** Close the chat and its subagents through the app's own teardown, which also lets go of their files. */
  async closeChats(members) {
    for (const member of [...members].reverse()) {
      if (this.ctx.sessions.get(member) === undefined) continue
      const close = findEffect(this.ctx, `agentLoop.lifecycle(${member})`)
      if (close === undefined) continue
      // Called directly, never awaited or returned itself: effect handles are thenable.
      await settledWithin(close(), CLOSE_TIMEOUT_MS)
    }
  }

  async chatFolders(members) {
    const stored = await this.ctx.sessionPersistence.list()
    return stored.filter(({ header, location }) => members.includes(header.id) && location !== undefined)
      .map(({ location }) => dirname(location.path))
  }

  async attachmentsOf(folders) {
    const found = new Set()
    for (const folder of folders) for (const hash of await attachmentsIn(folder)) found.add(hash)
    return found
  }

  /** Delete those attachments that no other chat uses. When another chat cannot be read, all of them stay. */
  async deleteUnusedAttachments(attached, folders) {
    const unused = new Set(attached)
    const keep = (hashes) => { for (const hash of hashes) unused.delete(hash) }
    for (const session of this.ctx.sessions.list()) {
      // Write out what open chats still hold in memory, so it is found below.
      await this.ctx.sessions.flush(session)
      // Attached to a message that has not been sent yet.
      const waiting = this.ctx.get('fileUploads')?.stagedFiles?.get(session)?.values() ?? []
      keep([...waiting].map(({ attachment }) => String(attachment.attachmentId).replace('sha256:', '')))
    }
    // Chats are stored as <root>/<project>/<chat>.
    const roots = new Set(folders.map((folder) => dirname(dirname(folder))))
    // Version 1 of this add-on moved chats here, and they can still be restored.
    roots.add(this.ctx.dshHomePath('session-trash'))
    for (const root of roots) keep(await attachmentsIn(root))
    await deleteAttachments(unused, this.ctx.dshHomePath('attachments', 'v1'), this.ctx.dshHomePath('cache', 'attachments'))
  }

  /** The app's delete leaves its cached copy of the chat behind. */
  async deleteCachedCopy(id) {
    assertId(id)
    // Through the cache service: it queues this behind the copy it writes when a chat closes.
    await this.ctx.get('sessionProjectionCache')?.table?.delete(id)
    await deleteCachedFiles(id, this.ctx.dshHomePath('storages', 'session_projcache', 'sessions'))
  }

  /** Searching inside a deleted chat makes the app notice it is gone and drop its text. */
  async deleteSearchText(ids) {
    const search = this.ctx.get('sessionSearch')
    if (search === undefined) return
    for (const id of ids) {
      try {
        await search.searchSession({ sessionId: id, query: 'deleted', limit: 1 })
      } catch (error) {
        if (error.code !== 'SESSION_SEARCH_SESSION_NOT_FOUND') throw error
      }
    }
    // Dropped text stays readable in the file's free space until the file is rewritten.
    const db = search.index?.db
    for (const table of ['docs_fts', 'cjk_fts']) db?.exec(`INSERT INTO ${table}(${table}) VALUES ('optimize')`)
    db?.exec('VACUUM')
    db?.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }
}

export function apply(ctx) {
  new DeleteChats(ctx)
}
