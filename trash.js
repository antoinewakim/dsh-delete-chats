// Deletes chat files for good. No app dependencies, so it can be tested alone.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/

export function assertId(id) {
  if (typeof id !== 'string' || !SAFE_ID.test(id)) throw new Error('Invalid chat id')
}

/** The chat plus every subagent chat below it. Forks are separate chats and are left alone. */
export function family(id, snapshots) {
  const ids = [id]
  for (const parent of ids) {
    for (const { header } of snapshots) {
      if (header.origin === 'subagent' && header.parentSession === parent && !ids.includes(header.id)) ids.push(header.id)
    }
  }
  return ids
}

/** The folder of one stored chat, or undefined when nothing was saved. Refuses anything that is not that chat's own folder. */
export function chatFolder(snapshot) {
  const path = snapshot?.location?.path
  if (path === undefined) return undefined
  assertId(snapshot.header.id)
  const folder = dirname(resolve(path))
  if (basename(folder) !== snapshot.header.id) throw new Error(`Unexpected chat location: ${folder}`)
  return folder
}

/** Permanently delete one file or folder. A path that is already gone counts as deleted. */
export function deleteForGood(path) {
  // Antivirus and indexers can hold a file for a moment on Windows, hence the retries.
  return rm(path, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}

/** The disposer of the live app effect with this label, or undefined. */
export function findEffect(ctx, label) {
  const effect = Symbol.for('cordis.effect')
  for (const runtime of ctx.registry.values()) {
    for (const fiber of runtime.fibers) {
      for (const dispose of fiber._disposables ?? []) if (dispose[effect]?.label === label) return dispose
    }
  }
  return undefined
}

/** Wait for `task`, but no longer than `ms`. Its failure is passed on only while waiting. */
export async function settledWithin(task, ms) {
  let timer
  const limit = new Promise((done) => { timer = setTimeout(done, ms) })
  try {
    await Promise.race([task, limit])
  } finally {
    clearTimeout(timer)
  }
}

/** Deletions still to finish; the files go once the app has let go of them. */
export class PendingList {
  constructor(trashRoot) {
    this.file = join(trashRoot, 'pending.json')
  }
  async read() {
    try {
      const ids = JSON.parse(await readFile(this.file, 'utf8'))
      return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && SAFE_ID.test(id)) : []
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return []
      throw error
    }
  }
  async write(ids) {
    if (ids.length === 0) return rm(this.file, { force: true })
    await mkdir(dirname(this.file), { recursive: true })
    await writeFile(`${this.file}.tmp`, JSON.stringify(ids))
    await rename(`${this.file}.tmp`, this.file)
  }
  async add(id) {
    const ids = await this.read()
    if (!ids.includes(id)) await this.write([...ids, id])
  }
  async remove(id) {
    const ids = await this.read()
    if (ids.includes(id)) await this.write(ids.filter((other) => other !== id))
  }
}
