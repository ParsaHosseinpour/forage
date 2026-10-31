import { describe, it, expect, vi, afterEach } from 'vitest'
import { enqueue, readOutbox, pendingCount } from './outbox'
import { flushOutbox, isRetryable, isSyncing, subscribeSync, onSyncDropped } from './syncEngine'

const U = 'user-1'
const ok = () => Promise.resolve({ error: null })

/** A fake backend that records what it was asked to do. */
function makeApi(overrides = {}) {
  const calls = []
  const rec = (name, fn = ok) => (...args) => { calls.push([name, ...args]); return fn(...args) }
  const api = {
    insertFridge: rec('insert', overrides.insertFridge),
    updateFridge: rec('update', overrides.updateFridge),
    deleteFridge: rec('delete', overrides.deleteFridge),
    setStaples:   rec('staples', overrides.setStaples),
  }
  return { api, calls }
}
const queue = (...ops) => ops.forEach(op => enqueue(U, op))
const networkError = { message: 'TypeError: Failed to fetch' }

afterEach(() => vi.restoreAllMocks())

describe('flushOutbox: replaying queued changes', () => {
  it('sends changes in the order they were made, then empties the queue', async () => {
    queue(
      { type: 'fridge/insert', id: 'n1', row: { name: 'Eggs', quantity: 6 } },
      { type: 'fridge/update', id: 'x',  patch: { quantity: 3 } },
      { type: 'fridge/delete', id: 'y' },
      { type: 'pantry/set',    staples: ['salt'] },
    )
    const { api, calls } = makeApi()
    const result = await flushOutbox({ userId: U, api })
    expect(calls.map(c => c[0])).toEqual(['insert', 'update', 'delete', 'staples'])
    expect(result).toMatchObject({ done: 4, dropped: 0, remaining: 0 })
    expect(pendingCount(U)).toBe(0)
  })

  it('reuses the client-made id and adds the user id when inserting', async () => {
    queue({ type: 'fridge/insert', id: 'abc-123', row: { name: 'Eggs', quantity: 6, unit: null, category: 'protein' } })
    const { api, calls } = makeApi()
    await flushOutbox({ userId: U, api })
    expect(calls[0][1]).toEqual({ id: 'abc-123', user_id: U, name: 'Eggs', quantity: 6, unit: null, category: 'protein' })
  })

  it('passes the right arguments for updates, deletes and staples', async () => {
    queue({ type: 'fridge/update', id: 'x', patch: { quantity: 3 } }, { type: 'fridge/delete', id: 'y' }, { type: 'pantry/set', staples: ['a', 'b'] })
    const { api, calls } = makeApi()
    await flushOutbox({ userId: U, api })
    expect(calls).toEqual([['update', 'x', { quantity: 3 }], ['delete', 'y'], ['staples', U, ['a', 'b']]])
  })

  it('does nothing for an empty queue or no user', async () => {
    const { api, calls } = makeApi()
    expect(await flushOutbox({ userId: U, api })).toMatchObject({ done: 0, remaining: 0 })
    expect(await flushOutbox({ userId: null, api })).toMatchObject({ done: 0 })
    expect(calls).toEqual([])
  })

  it('stops at a network failure and keeps that change and everything after it', async () => {
    queue({ type: 'fridge/delete', id: 'a' }, { type: 'fridge/delete', id: 'b' }, { type: 'fridge/delete', id: 'c' })
    const { api, calls } = makeApi({ deleteFridge: (id) => Promise.resolve({ error: id === 'b' ? networkError : null }) })
    const result = await flushOutbox({ userId: U, api })
    expect(result).toMatchObject({ done: 1, dropped: 0, remaining: 2, stopped: 'network' })
    expect(calls.map(c => c[1])).toEqual(['a', 'b'])
    expect(readOutbox(U).map(o => o.id)).toEqual(['b', 'c'])
  })

  it('treats a thrown error like a failed request', async () => {
    queue({ type: 'fridge/delete', id: 'a' })
    const { api } = makeApi({ deleteFridge: () => { throw new TypeError('Failed to fetch') } })
    expect(await flushOutbox({ userId: U, api })).toMatchObject({ remaining: 1, stopped: 'network' })
  })

  it('picks up where it left off on the next try', async () => {
    queue({ type: 'fridge/delete', id: 'a' }, { type: 'fridge/delete', id: 'b' })
    let down = true
    const { api, calls } = makeApi({ deleteFridge: () => Promise.resolve({ error: down ? networkError : null }) })
    await flushOutbox({ userId: U, api })
    expect(pendingCount(U)).toBe(2)
    down = false
    expect(await flushOutbox({ userId: U, api })).toMatchObject({ done: 2, remaining: 0 })
    expect(calls).toHaveLength(3)   // 1 failed attempt, then 2 successes
  })
})

describe('flushOutbox: changes the server refuses', () => {
  it('drops a permanently rejected change, tells the listener, and carries on', async () => {
    queue({ type: 'fridge/insert', id: 'bad', row: { name: 'X' } }, { type: 'fridge/delete', id: 'ok' })
    const { api, calls } = makeApi({ insertFridge: () => Promise.resolve({ error: { code: '42501', message: 'new row violates row-level security policy' } }) })
    const dropped = vi.fn()
    const off = onSyncDropped(dropped)
    const result = await flushOutbox({ userId: U, api })
    off()
    expect(result).toMatchObject({ done: 1, dropped: 1, remaining: 0 })
    expect(dropped).toHaveBeenCalledTimes(1)
    expect(dropped.mock.calls[0][0]).toMatchObject({ type: 'fridge/insert', id: 'bad' })
    expect(calls.map(c => c[0])).toEqual(['insert', 'delete'])
  })

  it('counts a duplicate-key insert as done: an earlier attempt already went through', async () => {
    queue({ type: 'fridge/insert', id: 'n1', row: { name: 'Eggs' } })
    const { api } = makeApi({ insertFridge: () => Promise.resolve({ error: { code: '23505', message: 'duplicate key value violates unique constraint' } }) })
    const dropped = vi.fn(); const off = onSyncDropped(dropped)
    expect(await flushOutbox({ userId: U, api })).toMatchObject({ done: 1, dropped: 0 })
    off()
    expect(dropped).not.toHaveBeenCalled()
    expect(pendingCount(U)).toBe(0)
  })

  it('quietly finishes an edit to a row someone deleted elsewhere', async () => {
    queue({ type: 'fridge/update', id: 'gone', patch: { quantity: 2 } })
    const { api } = makeApi({ updateFridge: () => Promise.resolve({ error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } }) })
    const dropped = vi.fn(); const off = onSyncDropped(dropped)
    expect(await flushOutbox({ userId: U, api })).toMatchObject({ done: 1, dropped: 0 })
    off()
    expect(dropped).not.toHaveBeenCalled()
  })

  it('keeps a change queued when the session has expired, so it can retry after sign-in refreshes', async () => {
    queue({ type: 'fridge/delete', id: 'a' })
    const { api } = makeApi({ deleteFridge: () => Promise.resolve({ error: { status: 401, message: 'JWT expired' } }) })
    expect(await flushOutbox({ userId: U, api })).toMatchObject({ remaining: 1, stopped: 'network' })
  })
})

describe('flushOutbox: changes made while a request is in flight', () => {
  it('keeps an edit made while its item’s insert was being sent', async () => {
    queue({ type: 'fridge/insert', id: 'n1', row: { name: 'Eggs', quantity: 6 } })
    const { api, calls } = makeApi({
      insertFridge: () => {
        // The person edits the item while the insert request is out.
        enqueue(U, { type: 'fridge/update', id: 'n1', patch: { quantity: 12 } })
        return ok()
      },
    })
    await flushOutbox({ userId: U, api })
    // The insert went out with quantity 6; the edit must still be sent afterwards.
    expect(calls.map(c => c[0])).toEqual(['insert', 'update'])
    expect(calls[1]).toEqual(['update', 'n1', expect.objectContaining({ quantity: 12 })])
    expect(pendingCount(U)).toBe(0)
  })

  it('removes a row that was deleted while its insert was being sent', async () => {
    queue({ type: 'fridge/insert', id: 'n1', row: { name: 'Eggs' } })
    const { api, calls } = makeApi({
      insertFridge: () => { enqueue(U, { type: 'fridge/delete', id: 'n1' }); return ok() },
    })
    await flushOutbox({ userId: U, api })
    expect(calls.map(c => c[0])).toEqual(['insert', 'delete'])
    expect(calls[1]).toEqual(['delete', 'n1'])
    expect(pendingCount(U)).toBe(0)
  })

  it('sends changes queued while the flush is running', async () => {
    queue({ type: 'fridge/delete', id: 'a' })
    const { api, calls } = makeApi({
      deleteFridge: (id) => { if (id === 'a') enqueue(U, { type: 'fridge/delete', id: 'late' }); return ok() },
    })
    await flushOutbox({ userId: U, api })
    expect(calls.map(c => c[1])).toEqual(['a', 'late'])
  })
})

describe('flushOutbox: one replay at a time', () => {
  it('never sends the same change twice when called concurrently', async () => {
    queue({ type: 'fridge/insert', id: 'n1', row: { name: 'Eggs' } }, { type: 'fridge/delete', id: 'y' })
    const { api, calls } = makeApi({ insertFridge: () => new Promise(r => setTimeout(() => r({ error: null }), 20)) })
    const [a, b] = await Promise.all([flushOutbox({ userId: U, api }), flushOutbox({ userId: U, api })])
    expect(calls.map(c => c[0])).toEqual(['insert', 'delete'])
    expect(a.done + b.done).toBe(2)
  })

  it('reports when it is syncing', async () => {
    queue({ type: 'fridge/delete', id: 'a' })
    const seen = []
    const off = subscribeSync(() => seen.push(isSyncing()))
    await flushOutbox({ userId: U, api: makeApi().api })
    off()
    expect(seen).toEqual([true, false])
    expect(isSyncing()).toBe(false)
  })
})

describe('isRetryable', () => {
  it.each([
    ['TypeError: Failed to fetch'], ['AbortError: You are offline.'], ['NetworkError when attempting to fetch'],
    ['Load failed'], ['request timeout'], ['JWT expired'],
  ])('retries "%s"', (message) => expect(isRetryable({ message })).toBe(true))

  it.each([[401], [408], [429], [500], [503]])('retries HTTP %i', (status) => expect(isRetryable({ status, message: 'x' })).toBe(true))

  it.each([[400], [403], [404], [409]])('does not retry HTTP %i', (status) => expect(isRetryable({ status, message: 'refused' })).toBe(false))

  it('does not retry a plain database error', () => {
    expect(isRetryable({ code: '42501', message: 'permission denied' })).toBe(false)
  })

  it('always retries while the browser says it is offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(isRetryable({ message: 'something unrelated' })).toBe(true)
  })
})
