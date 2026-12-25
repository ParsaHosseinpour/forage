import { isOfflineStorageAllowed } from './consent'

/**
 * Offline change queue and cache for the fridge and pantry staples.
 *
 * Changes made without a connection are stored as small operations and replayed
 * in order once the connection returns. The server's last known data is cached
 * per user; what the screen shows is that cache with the queued operations
 * applied on top, so there is a single source of truth and no double-applying.
 *
 * Operations:
 *   { type: 'fridge/insert', id, row }      id is a client-generated UUID, reused
 *                                           as the row id, so a retry is idempotent
 *   { type: 'fridge/update', id, patch }
 *   { type: 'fridge/delete', id }
 *   { type: 'pantry/set',    staples }      the full list; the latest one wins
 */

// ── Pure logic ───────────────────────────────────────────────────────────────

const isFridgeOp = (o) => o.type.startsWith('fridge/')

/**
 * Add an operation, folding it into what is already queued so the queue stays
 * as small as the real intent: edits to an item added offline become part of
 * that insert, and deleting such an item cancels it without any request.
 */
export function enqueueOp(ops, op) {
  switch (op.type) {
    case 'fridge/insert':
      return [...ops, op]

    case 'fridge/update': {
      const insert = ops.find(o => o.type === 'fridge/insert' && o.id === op.id)
      if (insert) return ops.map(o => (o === insert ? { ...o, row: { ...o.row, ...op.patch } } : o))
      const update = ops.find(o => o.type === 'fridge/update' && o.id === op.id)
      if (update) return ops.map(o => (o === update ? { ...o, patch: { ...o.patch, ...op.patch } } : o))
      return [...ops, op]
    }

    case 'fridge/delete': {
      const addedOffline = ops.some(o => o.type === 'fridge/insert' && o.id === op.id)
      const rest = ops.filter(o => !(isFridgeOp(o) && o.id === op.id))
      return addedOffline ? rest : [...rest, op]
    }

    case 'pantry/set':
      return [...ops.filter(o => o.type !== 'pantry/set'), op]

    default:
      return ops
  }
}

/** The fridge as the person sees it: cached server data plus queued changes. */
export function applyOps(items, ops) {
  let out = items
  for (const op of ops) {
    if (op.type === 'fridge/insert') {
      if (!out.some(i => i.id === op.id)) {
        out = [{ id: op.id, ...op.row, created_at: new Date(op.at ?? Date.now()).toISOString(), _pending: true }, ...out]
      }
    } else if (op.type === 'fridge/update') {
      out = out.map(i => (i.id === op.id ? { ...i, ...op.patch, _pending: true } : i))
    } else if (op.type === 'fridge/delete') {
      out = out.filter(i => i.id !== op.id)
    }
  }
  return out
}

/** Pantry staples with any queued change applied. */
export function applyStaples(staples, ops) {
  const set = [...ops].reverse().find(o => o.type === 'pantry/set')
  return set ? set.staples : staples
}

// ── Storage ──────────────────────────────────────────────────────────────────

const PREFIX = 'forage:v1'
const key = (userId, name) => `${PREFIX}:${userId}:${name}`
const listeners = new Set()
const notify = () => listeners.forEach(l => l())

const uuid = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })

export const newId = uuid

function readJson(k, fallback) {
  try {
    const raw = localStorage.getItem(k)
    return raw == null ? fallback : JSON.parse(raw)
  } catch { return fallback }
}
function writeJson(k, value) {
  try {
    if (value == null) localStorage.removeItem(k)
    else localStorage.setItem(k, JSON.stringify(value))
  } catch { /* storage full or unavailable: the app still works online */ }
}

export const readOutbox  = (userId) => (userId ? readJson(key(userId, 'outbox'), []) : [])
export const pendingCount = (userId) => readOutbox(userId).length

export function writeOutbox(userId, ops) {
  writeJson(key(userId, 'outbox'), ops.length ? ops : null)
  notify()
}

export function enqueue(userId, op) {
  const next = enqueueOp(readOutbox(userId), { opId: uuid(), at: Date.now(), ...op })
  writeOutbox(userId, next)
  return next
}

/** Remove a finished operation, leaving anything queued meanwhile untouched. */
export function removeOp(userId, opId) {
  writeOutbox(userId, readOutbox(userId).filter(o => o.opId !== opId))
}

/** Last known server data, with the time it was saved. */
export const CACHE_EVENT = 'forage:cache-updated'
export const readCache  = (userId, name) => (userId ? readJson(key(userId, `cache:${name}`), null) : null)
export function writeCache(userId, name, data) {
  if (!userId || !isOfflineStorageAllowed()) return false
  writeJson(key(userId, `cache:${name}`), { data, savedAt: Date.now() })
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CACHE_EVENT, { detail: { userId, name } }))
  }
  return true
}

/** Everything stored for a user. Called on sign-out so nothing lingers on a shared device. */
export function clearUserData(userId) {
  if (!userId) return
  try {
    Object.keys(localStorage).filter(k => k.startsWith(`${PREFIX}:${userId}:`)).forEach(k => localStorage.removeItem(k))
  } catch { /* ignore */ }
  notify()
}

export function subscribeOutbox(listener) {
  listeners.add(listener)
  const onStorage = (e) => { if (e.key && e.key.startsWith(PREFIX)) listener() }   // other tabs
  window.addEventListener('storage', onStorage)
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage) }
}
