// Helpers for deleting a chat. No app dependencies, so it can be tested alone.
import { rm } from 'node:fs/promises'

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/

export function assertId(id) {
  if (typeof id !== 'string' || !SAFE_ID.test(id)) throw new Error('Invalid chat id')
}

/** The chat plus every subagent and side chat below it, as the app's own delete picks them. Forks are left alone. */
export function family(id, headers) {
  const ids = [id]
  for (const parent of ids) {
    for (const header of headers) {
      const below = header.origin === 'subagent' || header.origin === 'side'
      if (below && header.parentSession === parent && !ids.includes(header.id)) ids.push(header.id)
    }
  }
  return ids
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
