// Finds and deletes what a chat leaves outside its own folder. No app dependencies, so it can be tested alone.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createZstdDecompress, zstdCompressSync } from 'node:zlib'
import { deleteForGood } from './trash.js'

const ATTACHMENT = /sha256:([0-9a-f]{64})/g
const LOG = /\.jsonl(\.zstd)?$/
/** Longer than one reference, so one split across two chunks is still found. */
const OVERLAP = 128
/** A temporary file younger than this may still be in use. */
const STALE_MS = 60_000

const gone = (error) => error.code === 'ENOENT'

async function entries(folder) {
  try {
    return await readdir(folder, { withFileTypes: true })
  } catch (error) {
    if (gone(error)) return []
    throw error
  }
}

function unzstd(source) {
  const text = createZstdDecompress()
  source.on('error', (error) => text.destroy(error))
  return source.pipe(text)
}

async function readAll(parts) {
  const chunks = []
  for await (const chunk of unzstd(Readable.from(parts))) chunks.push(chunk)
  return Buffer.concat(chunks).toString()
}

let reliable
/**
 * Chat logs are many compressed parts in a row. Some Node versions silently stop after the first part or accept a
 * cut-off one, and a missed reference would delete an attachment that is still used. So try both once, and refuse if so.
 */
export function canReadCompressedLogs() {
  reliable ??= (async () => {
    const [one, two] = ['one', 'two'].map((text) => zstdCompressSync(text))
    if (await readAll([Buffer.concat([one, two])]) !== 'onetwo') return false
    return readAll([one, two.subarray(0, two.length - 2)]).then(() => false, () => true)
  })()
  return reliable
}

/** Every attachment hash mentioned in one chat log. Throws when the log cannot be read to its end. */
async function hashesInLog(path) {
  const found = new Set()
  const source = createReadStream(path)
  let text = source
  if (path.endsWith('.zstd')) {
    if (!await canReadCompressedLogs()) {
      source.destroy()
      throw new Error('This Node version cannot read compressed chat logs reliably')
    }
    text = unzstd(source)
  }
  let tail = ''
  for await (const chunk of text) {
    // References are plain ASCII, so splitting a multi-byte character does not matter.
    tail += chunk.toString('latin1')
    for (const [, hash] of tail.matchAll(ATTACHMENT)) found.add(hash)
    tail = tail.slice(-OVERLAP)
  }
  return found
}

/** Every attachment hash mentioned in any chat log in or below a folder. Throws when one cannot be read. */
export async function attachmentsIn(folder) {
  const found = new Set()
  for (const entry of await entries(folder)) {
    const path = join(folder, entry.name)
    if (!entry.isDirectory() && !LOG.test(entry.name)) continue
    try {
      for (const hash of await (entry.isDirectory() ? attachmentsIn(path) : hashesInLog(path))) found.add(hash)
    } catch (error) {
      // Deleted while looking: it no longer needs anything.
      if (!gone(error)) throw error
    }
  }
  return found
}

/** Delete stored attachments by hash, and the resized image copies the app makes again when it needs them. */
export async function deleteAttachments(hashes, attachmentsRoot, cacheRoot) {
  for (const hash of hashes) {
    for (const kind of ['objects', 'files', 'file-objects']) {
      await deleteForGood(join(attachmentsRoot, kind, hash.slice(0, 2), hash))
    }
  }
  // Their names do not tell which image they came from, so all of them go.
  if (hashes.size > 0) await deleteForGood(join(cacheRoot, 'request-images'))
}

/** Delete the cached copy of a chat, its backups, and copies left half-written by a crash. */
export async function deleteCachedFiles(id, folder) {
  for (const { name } of await entries(folder)) {
    const path = join(folder, name)
    if (name === `${id}.json` || name.startsWith(`${id}.json.`)) {
      await deleteForGood(path)
    } else if (name.endsWith('.tmp')) {
      try {
        if (Date.now() - (await stat(path)).mtimeMs > STALE_MS && (await readFile(path, 'utf8')).includes(id)) await deleteForGood(path)
      } catch (error) {
        if (!gone(error)) throw error
      }
    }
  }
}

/** Delete the long tool outputs the app saved for a chat in the system's temporary folder. */
export async function deleteSavedOutput(id, temporary) {
  const folder = `session-${createHash('sha256').update(id).digest('hex').slice(0, 12)}`
  for (const entry of await entries(temporary)) {
    if (entry.isDirectory() && entry.name.startsWith('dsh-spill-')) await deleteForGood(join(temporary, entry.name, folder))
  }
}
