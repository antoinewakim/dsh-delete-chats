import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { assertId, chatFolder, family, moveToTrash, PendingList, restoreFromTrash } from '../trash.js'

async function setup() {
  const home = await mkdtemp(join(tmpdir(), 'delete-chats-'))
  const chat = join(home, 'sessions', 'project', 'session-a')
  await mkdir(chat, { recursive: true })
  await writeFile(join(chat, 'log'), 'hello')
  return { chat, trash: join(home, 'session-trash') }
}

test('refuses ids that could point somewhere else', () => {
  for (const id of ['../x', 'a/b', 'a\\b', '..', '', undefined, 'C:x']) assert.throws(() => assertId(id))
  assertId('session-250a0aea-6e2a')
})

test("refuses a file that is not in the chat's own folder", () => {
  const at = (path) => ({ header: { id: 'session-a' }, location: { path } })
  assert.throws(() => chatFolder(at(join('/', 'home', 'documents', 'log'))))
  assert.ok(chatFolder(at(join('/', 'sessions', 'session-a', 'log'))).endsWith('session-a'))
  assert.equal(chatFolder(undefined), undefined)
})

test('takes subagents along but leaves forks alone', () => {
  const list = [
    { header: { id: 'a' } },
    { header: { id: 'sub', origin: 'subagent', parentSession: 'a' } },
    { header: { id: 'subsub', origin: 'subagent', parentSession: 'sub' } },
    { header: { id: 'fork', origin: 'fork', parentSession: 'a' } },
  ]
  assert.deepEqual(family('a', list), ['a', 'sub', 'subsub'])
})

test('moves a chat to the trash and back', async () => {
  const { chat, trash } = await setup()
  const entry = await moveToTrash(trash, 'session-a', [chat])
  assert.equal(existsSync(chat), false)
  await restoreFromTrash(entry)
  assert.equal(await readFile(join(chat, 'log'), 'utf8'), 'hello')
  assert.deepEqual(await readdir(trash), [])
})

test('puts everything back when a move fails', async () => {
  const { chat, trash } = await setup()
  await assert.rejects(moveToTrash(trash, 'session-a', [chat, join(chat, '..', 'missing')]))
  assert.equal(existsSync(join(chat, 'log')), true)
})

test('never overwrites when restoring', async () => {
  const { chat, trash } = await setup()
  const entry = await moveToTrash(trash, 'session-a', [chat])
  await mkdir(chat)
  await assert.rejects(restoreFromTrash(entry))
  assert.equal(existsSync(join(entry.folder, '0-session-a', 'log')), true)
})

test('remembers open chats, and survives a damaged list', async () => {
  const { trash } = await setup()
  const list = new PendingList(trash)
  await list.add('session-a')
  await list.add('session-b')
  await list.remove('session-a')
  assert.deepEqual(await list.read(), ['session-b'])
  await writeFile(list.file, '{oops')
  assert.deepEqual(await list.read(), [])
})
