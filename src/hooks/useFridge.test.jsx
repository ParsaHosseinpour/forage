import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'

vi.mock('../lib/supabase', () => ({
  getFridgeItems: vi.fn(), addFridgeItem: vi.fn(), deleteFridgeItem: vi.fn(), updateFridgeItem: vi.fn(),
  getPantryStaples: vi.fn(), setPantryStaples: vi.fn(), supabase: {},
}))
import * as api from '../lib/supabase'
import { useFridge } from './useFridge'
import { readOutbox, readCache, writeCache, enqueue } from '../lib/outbox'

const U = 'user-1'
const server = () => [
  { id: 'milk', name: 'Milk', quantity: 1000, unit: 'ml', category: 'dairy' },
  { id: 'eggs', name: 'Eggs', quantity: 6, unit: null, category: 'protein' },
]
const setOnline = (v) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v)
const networkDown = { error: { message: 'AbortError: You are offline.' }, data: null }

beforeEach(() => {
  vi.resetAllMocks()
  setOnline(true)
  api.getFridgeItems.mockResolvedValue({ data: server(), error: null })
})
afterEach(() => vi.restoreAllMocks())

async function ready() {
  const hook = renderHook(() => useFridge(U))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}
const names = (hook) => hook.result.current.items.map(i => i.name)

describe('useFridge: loading', () => {
  it('loads the fridge and saves a copy for offline use', async () => {
    const hook = await ready()
    expect(names(hook)).toEqual(['Milk', 'Eggs'])
    expect(readCache(U, 'fridge').data).toHaveLength(2)
    expect(hook.result.current.fromCache).toBe(false)
  })

  it('shows the saved copy, not an error, when the server cannot be reached', async () => {
    writeCache(U, 'fridge', server())
    setOnline(false)
    api.getFridgeItems.mockResolvedValue(networkDown)
    const hook = await ready()
    expect(names(hook)).toEqual(['Milk', 'Eggs'])
    await waitFor(() => expect(hook.result.current.fromCache).toBe(true))
    expect(hook.result.current.error).toBeNull()
  })

  it('reports an error only when there is nothing saved to show', async () => {
    setOnline(false)
    api.getFridgeItems.mockResolvedValue(networkDown)
    const hook = await ready()
    expect(hook.result.current.items).toEqual([])
    expect(hook.result.current.error).toMatch(/offline/i)
  })

  it('starts from the saved copy instead of a loading screen', () => {
    writeCache(U, 'fridge', server())
    api.getFridgeItems.mockReturnValue(new Promise(() => {}))   // never resolves
    const { result } = renderHook(() => useFridge(U))
    expect(result.current.loading).toBe(false)
    expect(result.current.items).toHaveLength(2)
  })

  it('refreshes when the connection returns', async () => {
    await ready()
    expect(api.getFridgeItems).toHaveBeenCalledTimes(1)
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(api.getFridgeItems).toHaveBeenCalledTimes(2))
  })
})

describe('useFridge: online changes go straight to the server', () => {
  it('adds with a client-made id and shows the saved row', async () => {
    api.addFridgeItem.mockImplementation(async (row) => ({ data: { ...row, created_at: 'now' }, error: null }))
    const hook = await ready()
    await act(async () => { await hook.result.current.add({ name: 'Basil', category: 'produce' }) })
    expect(api.addFridgeItem).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String), user_id: U, name: 'Basil', category: 'produce' }))
    expect(names(hook)[0]).toBe('Basil')
    expect(readOutbox(U)).toEqual([])
    expect(readCache(U, 'fridge').data.some(i => i.name === 'Basil')).toBe(true)
  })

  it('merges a repeat ingredient with an update, not a new row', async () => {
    api.updateFridgeItem.mockImplementation(async (id, patch) => ({ data: { ...server()[1], ...patch }, error: null }))
    const hook = await ready()
    await act(async () => { await hook.result.current.add({ name: 'eggs', quantity: 6 }) })
    expect(api.addFridgeItem).not.toHaveBeenCalled()
    expect(api.updateFridgeItem).toHaveBeenCalledWith('eggs', { quantity: 12, unit: '' })
    expect(hook.result.current.items.find(i => i.name === 'Eggs').quantity).toBe(12)
  })

  it('removes an item', async () => {
    api.deleteFridgeItem.mockResolvedValue({ error: null })
    const hook = await ready()
    await act(async () => { await hook.result.current.remove('milk') })
    expect(names(hook)).toEqual(['Eggs'])
  })

  it('rethrows a refusal that retrying cannot fix', async () => {
    api.addFridgeItem.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } })
    const hook = await ready()
    await expect(act(async () => { await hook.result.current.add({ name: 'Basil' }) })).rejects.toThrow('permission denied')
    expect(readOutbox(U)).toEqual([])
  })

  it('queues the change when the network drops mid-request', async () => {
    api.addFridgeItem.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } })
    const hook = await ready()
    await act(async () => { await hook.result.current.add({ name: 'Basil' }) })
    expect(readOutbox(U).map(o => o.type)).toEqual(['fridge/insert'])
    expect(names(hook)[0]).toBe('Basil')
  })
})

describe('useFridge: offline changes', () => {
  async function offlineReady() {
    writeCache(U, 'fridge', server())
    setOnline(false)
    api.getFridgeItems.mockResolvedValue(networkDown)
    return ready()
  }

  it('adds at once and queues it, without calling the server', async () => {
    const hook = await offlineReady()
    await act(async () => { await hook.result.current.add({ name: 'Basil', quantity: 2 }) })
    expect(api.addFridgeItem).not.toHaveBeenCalled()
    expect(hook.result.current.items[0]).toMatchObject({ name: 'Basil', quantity: 2, _pending: true })
    expect(hook.result.current.pending).toBe(1)
    const [op] = readOutbox(U)
    expect(op).toMatchObject({ type: 'fridge/insert', row: { name: 'Basil' } })
    expect(op.id).toMatch(/[0-9a-f-]{36}/)
  })

  it('merges a repeat ingredient into an update', async () => {
    const hook = await offlineReady()
    await act(async () => { await hook.result.current.add({ name: 'Eggs', quantity: 6 }) })
    expect(readOutbox(U).map(o => o.type)).toEqual(['fridge/update'])
    expect(hook.result.current.items.find(i => i.name === 'Eggs').quantity).toBe(12)
  })

  it('folds an edit of an item added offline into its insert', async () => {
    const hook = await offlineReady()
    let created
    await act(async () => { created = await hook.result.current.add({ name: 'Basil', quantity: 1 }) })
    await act(async () => { await hook.result.current.update(created.id, { quantity: 5 }) })
    expect(readOutbox(U)).toHaveLength(1)
    expect(readOutbox(U)[0].row.quantity).toBe(5)
  })

  it('cancels an item added offline when it is removed again', async () => {
    const hook = await offlineReady()
    let created
    await act(async () => { created = await hook.result.current.add({ name: 'Basil' }) })
    await act(async () => { await hook.result.current.remove(created.id) })
    expect(readOutbox(U)).toEqual([])
    expect(names(hook)).toEqual(['Milk', 'Eggs'])
  })

  it('queues the removal of a saved item', async () => {
    const hook = await offlineReady()
    await act(async () => { await hook.result.current.remove('milk') })
    expect(names(hook)).toEqual(['Eggs'])
    expect(readOutbox(U)).toEqual([expect.objectContaining({ type: 'fridge/delete', id: 'milk' })])
  })

  it('keeps showing queued changes after a reload while still offline', async () => {
    const hook = await offlineReady()
    await act(async () => { await hook.result.current.add({ name: 'Basil' }) })
    hook.unmount()
    const again = await ready()
    expect(names(again)).toContain('Basil')
  })
})

describe('useFridge: ordering', () => {
  it('queues instead of going direct while earlier changes are still waiting', async () => {
    enqueue(U, { type: 'fridge/delete', id: 'milk' })      // an earlier offline change
    const hook = await ready()
    await act(async () => { await hook.result.current.remove('eggs') })
    expect(api.deleteFridgeItem).not.toHaveBeenCalled()    // must not overtake the first change
    expect(readOutbox(U).map(o => o.id)).toEqual(['milk', 'eggs'])
  })
})
