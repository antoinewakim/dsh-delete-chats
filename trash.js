// Moves chat files into the trash folder and back. No app dependencies, so it can be tested alone.
import { existsSync } from 'node:fs'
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

async function move(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await rename(from, to)
    } catch (error) {
      // Antivirus and indexers can hold a file for a moment on Windows.
      if (attempt >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error
      await new Promise((done) => setTimeout(done, 100 * (attempt + 1)))
    }
  }
}

/** Move every source into one new folder under `trashRoot`; on failure everything is put back. */
export async function moveToTrash(trashRoot, id, sources) {
  assertId(id)
  const deletedAt = new Date().toISOString()
  const folder = join(trashRoot, `${deletedAt.replace(/[:.]/g, '-')}-${id}`)
  const moves = sources.map((from, index) => ({ from, name: `${index}-${basename(from)}` }))
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'restore.json'), JSON.stringify({ sessionId: id, deletedAt, moves }, null, 2))
  const done = []
  try {
    for (const entry of moves) {
      await move(entry.from, join(folder, entry.name))
      done.push(entry)
    }
  } catch (error) {
    for (const entry of done.reverse()) await move(join(folder, entry.name), entry.from)
    await rm(folder, { recursive: true, force: true })
    throw error
  }
  return { folder, moves }
}

/** Put a trashed chat back where it was. Never overwrites an existing file or folder. */
export async function restoreFromTrash({ folder, moves }) {
  for (const { from } of moves) if (existsSync(from)) throw new Error(`Something already exists at ${from}`)
  for (const { from, name } of moves) {
    await mkdir(dirname(from), { recursive: true })
    await move(join(folder, name), from)
  }
  await rm(folder, { recursive: true, force: true })
}

/** Chats that were open when deleted; their files move once the app has let go of them. */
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
