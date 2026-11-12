import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'

vi.mock('../lib/supabase', () => ({
  getFridgeItems: vi.fn(), addFridgeItem: vi.fn(), deleteFridgeItem: vi.fn(), updateFridgeItem: vi.fn(),
  getPantryStaples: vi.fn(), setPantryStaples: vi.fn(), supabase: {},
}))
import * as api from '../lib/supabase'
import { usePantry } from './usePantry'
import { readOutbox, readCache, writeCache } from '../lib/outbox'

const U = 'user-1'
const setOnline = (v) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v)

beforeEach(() => {
  vi.resetAllMocks()
  setOnline(true)
  api.getPantryStaples.mockResolvedValue({ data: ['salt'], error: null })
})
afterEach(() => vi.restoreAllMocks())

async function ready() {
  const hook = renderHook(() => usePantry(U))
  await waitFor(() => expect(hook.result.current.loading).toBe(false))
  return hook
}

describe('usePantry', () => {
  it('loads staples and saves a copy', async () => {
    const hook = await ready()
    expect(hook.result.current.staples).toEqual(['salt'])
    expect(hook.result.current.isActive('salt')).toBe(true)
    expect(hook.result.current.isActive('oil')).toBe(false)
    expect(readCache(U, 'pantry').data).toEqual(['salt'])
  })

  it('a failed read keeps the saved staples instead of wiping them', async () => {
    writeCache(U, 'pantry', ['salt', 'butter'])
    setOnline(false)
    api.getPantryStaples.mockResolvedValue({ data: null, error: { message: 'AbortError: You are offline.' } })
    const hook = await ready()
    expect(hook.result.current.staples).toEqual(['salt', 'butter'])
    expect(readCache(U, 'pantry').data).toEqual(['salt', 'butter'])
  })

  it('switches a staple on online and saves it', async () => {
    api.setPantryStaples.mockResolvedValue({ error: null })
    const hook = await ready()
    await act(async () => { await hook.result.current.toggle('oil') })
    expect(api.setPantryStaples).toHaveBeenCalledWith(U, ['salt', 'oil'])
    expect(hook.result.current.staples).toEqual(['salt', 'oil'])
    expect(readOutbox(U)).toEqual([])
  })

  it('switches a staple off', async () => {
    api.setPantryStaples.mockResolvedValue({ error: null })
    const hook = await ready()
    await act(async () => { await hook.result.current.toggle('salt') })
    expect(hook.result.current.staples).toEqual([])
  })

  it('queues a toggle made offline and shows it at once', async () => {
    writeCache(U, 'pantry', ['salt'])
    setOnline(false)
    api.getPantryStaples.mockResolvedValue({ data: null, error: { message: 'AbortError' } })
    const hook = await ready()
    await act(async () => { await hook.result.current.toggle('oil') })
    expect(api.setPantryStaples).not.toHaveBeenCalled()
    expect(hook.result.current.isActive('oil')).toBe(true)
    expect(readOutbox(U)).toEqual([expect.objectContaining({ type: 'pantry/set', staples: ['salt', 'oil'] })])
  })

  it('keeps only the latest list when toggled several times offline', async () => {
    setOnline(false)
    api.getPantryStaples.mockResolvedValue({ data: null, error: { message: 'AbortError' } })
    const hook = await ready()
    await act(async () => { await hook.result.current.toggle('oil') })
    await act(async () => { await hook.result.current.toggle('flour') })
    expect(readOutbox(U)).toHaveLength(1)
    expect(readOutbox(U)[0].staples).toEqual(['oil', 'flour'])
  })

  it('queues the change if the network drops mid-request', async () => {
    api.setPantryStaples.mockResolvedValue({ error: { message: 'TypeError: Failed to fetch' } })
    const hook = await ready()
    await act(async () => { await hook.result.current.toggle('oil') })
    expect(readOutbox(U)).toHaveLength(1)
    expect(hook.result.current.isActive('oil')).toBe(true)
  })

  it('always returns an array, even for an unexpected server answer', async () => {
    api.getPantryStaples.mockResolvedValue({ data: 'nope', error: null })
    const hook = await ready()
    expect(hook.result.current.staples).toEqual([])
  })
})
