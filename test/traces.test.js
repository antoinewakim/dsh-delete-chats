import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { zstdCompressSync } from 'node:zlib'
import { attachmentsIn, canReadCompressedLogs, deleteAttachments, deleteCachedFiles, deleteSavedOutput } from '../traces.js'

// The app's own runtime can; some separate Node versions cannot, and then the add-on must refuse.
const readable = await canReadCompressedLogs()
const skip = readable ? false : 'this Node version cannot read multi-part zstd'

const hash = (text) => createHash('sha256').update(text).digest('hex')
const home = () => mkdtemp(join(tmpdir(), 'delete-chats-'))
async function put(path, data = 'x') {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
  return path
}

test('finds attachments in plain and compressed logs, across parts and chunks', { skip }, async () => {
  const root = await home()
  const ref = (text) => `{"attachmentId":"sha256:${hash(text)}"}\n`
  await put(join(root, 'p', 'a', 'session.v4.jsonl'), ref('plain'))
  const filler = Array.from({ length: 30000 }, (_, i) => hash(String(i))).join('\n')
  await put(join(root, 'p', 'b', 'session.v4.jsonl.zstd'), Buffer.concat([ref('first'), filler + ref('middle') + filler, ref('last')].map((part) => zstdCompressSync(part))))
  await put(join(root, 'p', 'b', 'session.lock'), ref('not a log'))
  assert.deepEqual(await attachmentsIn(root), new Set(['plain', 'first', 'middle', 'last'].map(hash)))
  assert.deepEqual(await attachmentsIn(join(root, 'missing')), new Set())
})

test('never reads compressed logs with a Node version that would miss parts', { skip: readable }, async () => {
  const root = await home()
  await put(join(root, 'a', 'session.v4.jsonl.zstd'), zstdCompressSync(hash('a')))
  await assert.rejects(attachmentsIn(root), /reliably/)
})

test('refuses to guess when a log is damaged', async () => {
  const root = await home()
  const whole = zstdCompressSync('hello '.repeat(1000) + hash('a'))
  await put(join(root, 'a', 'session.v4.jsonl.zstd'), whole.subarray(0, whole.length - 8))
  await assert.rejects(attachmentsIn(root))
  await put(join(root, 'a', 'session.v4.jsonl.zstd'), 'not compressed')
  await assert.rejects(attachmentsIn(root))
})

test('deletes only the given attachments, even read-only ones', async () => {
  const root = await home()
  const [mine, other] = [hash('mine'), hash('other')]
  const at = (kind, id) => join(root, 'v1', kind, id.slice(0, 2), id)
  const image = await put(at('objects', mine))
  await chmod(image, 0o400)
  const file = await put(join(at('files', mine), 'notes.txt'))
  const kept = await put(at('objects', other))
  const resized = await put(join(root, 'cache', 'request-images', 'ab', 'abc'))
  await deleteAttachments(new Set(), join(root, 'v1'), join(root, 'cache'))
  assert.equal(existsSync(resized), true)
  await deleteAttachments(new Set([mine]), join(root, 'v1'), join(root, 'cache'))
  assert.deepEqual([image, file, resized, kept].map(existsSync), [false, false, false, true])
})

test('deletes cached copies, backups and crash leftovers of one chat', async () => {
  const root = await home()
  const files = await Promise.all([['a.json'], ['a.json.bak.202701010000'], ['.1.tmp', 'chat a-b-c'], ['.2.tmp', 'chat other'], ['ab.json'], ['.3.tmp', 'chat a-b-c']]
    .map(([name, data]) => put(join(root, name.replace(/^a\.json/, 'a-b-c.json')), data)))
  const old = new Date(Date.now() - 3_600_000)
  for (const index of [2, 3]) await utimes(files[index], old, old)
  await deleteCachedFiles('a-b-c', root)
  assert.deepEqual(files.map(existsSync), [false, false, false, true, true, true])
})

test('deletes saved tool output of one chat', async () => {
  const root = await home()
  const at = (id) => join(root, 'dsh-spill-x1', `session-${hash(id).slice(0, 12)}`, 'out.txt')
  const [mine, other] = [await put(at('a')), await put(at('b'))]
  await deleteSavedOutput('a', root)
  assert.deepEqual([mine, other].map(existsSync), [false, true])
})
