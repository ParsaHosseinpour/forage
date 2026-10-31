import { readOutbox, writeOutbox, removeOp, enqueue } from './outbox'

// ── Status other parts of the app can watch ─────────────────────────────────
let syncing = false
const statusListeners  = new Set()
const droppedListeners = new Set()
const setSyncing = (v) => { syncing = v; statusListeners.forEach(l => l()) }

export const isSyncing        = () => syncing
export const subscribeSync    = (l) => { statusListeners.add(l); return () => statusListeners.delete(l) }
/** Called when the server permanently refuses a queued change, so the person can be told. */
export const onSyncDropped    = (cb) => { droppedListeners.add(cb); return () => droppedListeners.delete(cb) }

// ── Which failures are worth retrying later ─────────────────────────────────
export function isRetryable(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const message = String(error?.message ?? error ?? '')
  if (/failed to fetch|networkerror|network request failed|load failed|abort|offline|timeout|jwt/i.test(message)) return true
  // Only a real HTTP status counts. Postgres error codes (for example 42501) are
  // not statuses, and reading them as numbers would retry permanent refusals forever.
  const status = Number(error?.status)
  return status === 401 || status === 408 || status === 429 || status >= 500
}

// The row was already inserted by an earlier attempt whose reply was lost.
const isDuplicate = (op, e) => op.type === 'fridge/insert' && (e?.code === '23505' || /duplicate key/i.test(e?.message ?? ''))
// The row was deleted elsewhere: nothing left to update, and nothing to tell the person.
const isGone = (op, e) => op.type === 'fridge/update' && (e?.code === 'PGRST116' || /no rows|0 rows/i.test(e?.message ?? ''))

function execute(op, api, userId) {
  switch (op.type) {
    case 'fridge/insert': return api.insertFridge({ id: op.id, user_id: userId, ...op.row })
    case 'fridge/update': return api.updateFridge(op.id, op.patch)
    case 'fridge/delete': return api.deleteFridge(op.id)
    case 'pantry/set':    return api.setStaples(userId, op.staples)
    default:              return { error: null }
  }
}

// ── One replay at a time (across tabs when the browser supports locks) ──────
const chains = new Map()
function runExclusive(userId, fn) {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(`forage-sync:${userId}`, fn)
  }
  const next = (chains.get(userId) ?? Promise.resolve()).then(fn, fn)
  chains.set(userId, next.catch(() => {}))
  return next
}

/** An operation succeeded. The queue may have changed while its request was in flight. */
function finishOp(userId, op) {
  const stored = readOutbox(userId).find(o => o.opId === op.opId)

  if (!stored) {
    // Cancelled mid-flight (the item was deleted after we sent the insert):
    // the server now has a row the person no longer wants.
    if (op.type === 'fridge/insert') enqueue(userId, { type: 'fridge/delete', id: op.id })
    return
  }
  if (JSON.stringify(stored) !== JSON.stringify(op)) {
    // Edited mid-flight. The server has `op`; keep only what is still to send.
    const next = readOutbox(userId).map(o => {
      if (o.opId !== op.opId) return o
      return op.type === 'fridge/insert' ? { ...o, type: 'fridge/update', patch: o.row, row: undefined } : o
    })
    writeOutbox(userId, next)
    return
  }
  removeOp(userId, op.opId)
}

/**
 * Replay queued changes in order. Stops at the first network failure (the rest
 * stay queued); drops a change the server permanently refuses.
 *
 * `api` = { insertFridge(row), updateFridge(id, patch), deleteFridge(id), setStaples(userId, staples) },
 * each resolving to { error } like the Supabase client.
 */
export function flushOutbox({ userId, api }) {
  if (!userId) return Promise.resolve({ done: 0, dropped: 0, remaining: 0 })

  return runExclusive(userId, async () => {
    setSyncing(true)
    try {
      let done = 0
      let dropped = 0
      for (;;) {
        const op = readOutbox(userId)[0]
        if (!op) break

        let result
        try { result = await execute(op, api, userId) } catch (e) { result = { error: e } }
        const error = result?.error

        if (error && !isDuplicate(op, error) && !isGone(op, error)) {
          if (isRetryable(error)) return { done, dropped, remaining: readOutbox(userId).length, stopped: 'network' }
          removeOp(userId, op.opId)
          dropped++
          droppedListeners.forEach(cb => cb(op, error))
          continue
        }
        finishOp(userId, op)
        done++
      }
      return { done, dropped, remaining: 0 }
    } finally {
      setSyncing(false)
    }
  })
}
