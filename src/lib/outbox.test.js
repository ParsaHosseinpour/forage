import { describe, it, expect, vi } from 'vitest'
import {
  enqueueOp, applyOps, applyStaples, enqueue, readOutbox, pendingCount, removeOp,
  readCache, writeCache, clearUserData, subscribeOutbox, writeOutbox,
} from './outbox'

const insert = (id, row = { name: id, quantity: 1 }) => ({ opId: `i-${id}`, type: 'fridge/insert', id, row, at: 1 })
const update = (id, patch) => ({ opId: `u-${id}-${Object.keys(patch).join('')}`, type: 'fridge/update', id, patch })
const del    = (id) => ({ opId: `d-${id}`, type: 'fridge/delete', id })
const staples = (list) => ({ opId: `s-${list.length}`, type: 'pantry/set', staples: list })

describe('enqueueOp: keeping the queue as small as the real intent', () => {
  it('appends inserts in order', () => {
    expect(enqueueOp([insert('a')], insert('b')).map(o => o.id)).toEqual(['a', 'b'])
  })

  it('folds an edit of an item added offline into its insert', () => {
    const ops = enqueueOp([insert('a', { name: 'Eggs', quantity: 6 })], update('a', { quantity: 12 }))
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ type: 'fridge/insert', row: { name: 'Eggs', quantity: 12 } })
  })

  it('merges repeated edits of the same server item into one update', () => {
    const ops = enqueueOp(enqueueOp([], update('x', { quantity: 2 })), update('x', { unit: 'kg', quantity: 3 }))
    expect(ops).toHaveLength(1)
    expect(ops[0].patch).toEqual({ quantity: 3, unit: 'kg' })
  })

  it('queues an edit of a server item when nothing is queued for it', () => {
    expect(enqueueOp([], update('x', { name: 'Y' }))).toHaveLength(1)
  })

  it('cancels an item added offline when it is deleted, leaving no request at all', () => {
    const ops = enqueueOp(enqueueOp([insert('a')], update('a', { quantity: 5 })), del('a'))
    expect(ops).toEqual([])
  })

  it('replaces queued edits of a server item with a single delete', () => {
    const ops = enqueueOp([update('x', { quantity: 2 }), insert('b')], del('x'))
    expect(ops.map(o => o.type)).toEqual(['fridge/insert', 'fridge/delete'])
  })

  it('does not queue the same delete twice', () => {
    const once = enqueueOp([], del('x'))
    expect(enqueueOp(once, del('x'))).toHaveLength(1)
  })

  it('leaves other items alone', () => {
    const ops = enqueueOp([insert('a'), insert('b')], del('a'))
    expect(ops.map(o => o.id)).toEqual(['b'])
  })

  it('keeps only the latest pantry list', () => {
    const ops = enqueueOp(enqueueOp([], staples(['salt'])), staples(['salt', 'oil']))
    expect(ops).toHaveLength(1)
    expect(ops[0].staples).toEqual(['salt', 'oil'])
  })

  it('ignores operations it does not know', () => {
    expect(enqueueOp([insert('a')], { type: 'nope' })).toHaveLength(1)
  })

  it('does not mutate the queue it was given', () => {
    const before = [insert('a')]
    const snapshot = JSON.stringify(before)
    enqueueOp(before, update('a', { quantity: 9 }))
    expect(JSON.stringify(before)).toBe(snapshot)
  })
})

describe('applyOps: the fridge as the person sees it', () => {
  const server = [{ id: 'x', name: 'Milk', quantity: 1 }, { id: 'y', name: 'Rice', quantity: 2 }]

  it('shows a queued insert first, marked as pending', () => {
    const out = applyOps(server, [insert('n', { name: 'Eggs', quantity: 6 })])
    expect(out[0]).toMatchObject({ id: 'n', name: 'Eggs', quantity: 6, _pending: true })
    expect(out).toHaveLength(3)
  })

  it('applies queued edits and deletes', () => {
    const out = applyOps(server, [update('x', { quantity: 3 }), del('y')])
    expect(out).toEqual([{ id: 'x', name: 'Milk', quantity: 3, _pending: true }])
  })

  it('does not show an insert twice if the server already has it', () => {
    expect(applyOps([...server, { id: 'n', name: 'Eggs' }], [insert('n')])).toHaveLength(3)
  })

  it('returns the same data when nothing is queued', () => {
    expect(applyOps(server, [])).toEqual(server)
  })

  it('does not mutate the server data', () => {
    const copy = JSON.parse(JSON.stringify(server))
    applyOps(server, [update('x', { quantity: 9 }), del('y'), insert('n')])
    expect(server).toEqual(copy)
  })

  it('ignores pantry operations', () => {
    expect(applyOps(server, [staples(['salt'])])).toEqual(server)
  })
})

describe('applyStaples', () => {
  it('uses the queued list when there is one, else the server list', () => {
    expect(applyStaples(['salt'], [staples(['salt', 'oil'])])).toEqual(['salt', 'oil'])
    expect(applyStaples(['salt'], [insert('a')])).toEqual(['salt'])
  })
})

describe('storage', () => {
  it('keeps each user’s queue separate', () => {
    enqueue('u1', { type: 'fridge/delete', id: 'x' })
    enqueue('u2', { type: 'fridge/delete', id: 'y' })
    enqueue('u2', { type: 'fridge/delete', id: 'z' })
    expect(pendingCount('u1')).toBe(1)
    expect(pendingCount('u2')).toBe(2)
    expect(readOutbox('nobody')).toEqual([])
  })

  it('gives each queued change an id and a time', () => {
    const [op] = enqueue('u1', { type: 'fridge/delete', id: 'x' })
    expect(op.opId).toBeTruthy()
    expect(typeof op.at).toBe('number')
  })

  it('removes one finished change and leaves later ones', () => {
    enqueue('u1', { type: 'fridge/delete', id: 'x' })
    const ops = enqueue('u1', { type: 'fridge/delete', id: 'y' })
    removeOp('u1', ops[0].opId)
    expect(readOutbox('u1').map(o => o.id)).toEqual(['y'])
  })

  it('survives corrupted storage', () => {
    localStorage.setItem('forage:v1:u1:outbox', '{not json')
    expect(readOutbox('u1')).toEqual([])
  })

  it('empties the key when the queue empties', () => {
    writeOutbox('u1', [del('x')])
    writeOutbox('u1', [])
    expect(localStorage.getItem('forage:v1:u1:outbox')).toBeNull()
  })

  it('caches data with the time it was saved', () => {
    expect(readCache('u1', 'fridge')).toBeNull()
    writeCache('u1', 'fridge', [{ id: 'a' }])
    const hit = readCache('u1', 'fridge')
    expect(hit.data).toEqual([{ id: 'a' }])
    expect(hit.savedAt).toBeLessThanOrEqual(Date.now())
  })

  it('clears everything for one user and nothing for anyone else', () => {
    enqueue('u1', { type: 'fridge/delete', id: 'x' }); writeCache('u1', 'fridge', [1])
    enqueue('u2', { type: 'fridge/delete', id: 'y' }); writeCache('u2', 'fridge', [2])
    localStorage.setItem('unrelated', 'keep')
    clearUserData('u1')
    expect(pendingCount('u1')).toBe(0)
    expect(readCache('u1', 'fridge')).toBeNull()
    expect(pendingCount('u2')).toBe(1)
    expect(readCache('u2', 'fridge').data).toEqual([2])
    expect(localStorage.getItem('unrelated')).toBe('keep')
  })

  it('tells subscribers when the queue changes, and stops after unsubscribe', () => {
    const listener = vi.fn()
    const off = subscribeOutbox(listener)
    enqueue('u1', { type: 'fridge/delete', id: 'x' })
    expect(listener).toHaveBeenCalledTimes(1)
    off()
    enqueue('u1', { type: 'fridge/delete', id: 'y' })
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
