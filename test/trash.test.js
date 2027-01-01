import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { assertId, deleteForGood, family, findEffect, settledWithin } from '../trash.js'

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

test('takes subagents and side chats along but leaves forks alone', () => {
  const list = [
    { id: 'a' },
    { id: 'sub', origin: 'subagent', parentSession: 'a' },
    { id: 'subsub', origin: 'subagent', parentSession: 'sub' },
    { id: 'side', origin: 'side', parentSession: 'a' },
    { id: 'fork', origin: 'fork', parentSession: 'a' },
  ]
  assert.deepEqual(family('a', list), ['a', 'sub', 'side', 'subsub'])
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
