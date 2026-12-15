import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { assertId, chatFolder, deleteForGood, family, findEffect, PendingList, settledWithin } from '../trash.js'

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

test('deletes a chat for good and leaves its neighbours alone', async () => {
  const { chat, trash } = await setup()
  const other = join(chat, '..', 'session-b')
  await mkdir(other)
  await deleteForGood(chat)
  assert.equal(existsSync(chat), false)
  assert.equal(existsSync(other), true)
  assert.equal(existsSync(trash), false)
})

test('deleting something already gone is fine', async () => {
  const { chat } = await setup()
  await deleteForGood(chat)
  await deleteForGood(chat)
})

test("finds only the asked-for chat's teardown", () => {
  const effect = (label) => Object.assign(() => {}, { [Symbol.for('cordis.effect')]: { label } })
  const a = effect('agentLoop.lifecycle(a)')
  const b = effect('agentLoop.lifecycle(b)')
  const ctx = { registry: new Map([[1, { fibers: [{ _disposables: [() => {}, a] }] }], [2, { fibers: [{ _disposables: [b] }, {}] }]]) }
  assert.equal(findEffect(ctx, 'agentLoop.lifecycle(b)'), b)
  assert.equal(findEffect(ctx, 'agentLoop.lifecycle(c)'), undefined)
})

test('waits for a chat to close, but not forever', async () => {
  await settledWithin(new Promise(() => {}), 10)
  await settledWithin(undefined, 1000)
  await assert.rejects(settledWithin(Promise.reject(new Error('no')), 1000))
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
