import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

vi.mock('../lib/syncApi', () => ({
  syncApi: { insertFridge: vi.fn(), updateFridge: vi.fn(), deleteFridge: vi.fn(), setStaples: vi.fn() },
}))
import { syncApi } from '../lib/syncApi'
import { useSyncManager, SYNCED_EVENT } from './useSyncManager'
import { enqueue, pendingCount } from '../lib/outbox'

const U = 'user-1'
const ok = { error: null }
const setOnline = (v) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v)

beforeEach(() => {
  vi.resetAllMocks()
  setOnline(true)
  Object.values(syncApi).forEach(fn => fn.mockResolvedValue(ok))
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('useSyncManager', () => {
  it('sends waiting changes when the app opens, then announces it', async () => {
    enqueue(U, { type: 'fridge/delete', id: 'x' })
    const synced = vi.fn()
    window.addEventListener(SYNCED_EVENT, synced)
    renderHook(() => useSyncManager(U))
    await waitFor(() => expect(syncApi.deleteFridge).toHaveBeenCalledWith('x'))
    await waitFor(() => expect(synced).toHaveBeenCalled())
    expect(synced.mock.calls[0][0].detail).toMatchObject({ done: 1 })
    expect(pendingCount(U)).toBe(0)
    window.removeEventListener(SYNCED_EVENT, synced)
  })

  it('does nothing while offline, then sends everything when the connection returns', async () => {
    setOnline(false)
    enqueue(U, { type: 'fridge/delete', id: 'x' })
    renderHook(() => useSyncManager(U))
    await new Promise(r => setTimeout(r, 30))
    expect(syncApi.deleteFridge).not.toHaveBeenCalled()

    setOnline(true)
    window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(syncApi.deleteFridge).toHaveBeenCalledWith('x'))
  })

  it('sends a change queued while the app is open and online', async () => {
    renderHook(() => useSyncManager(U))
    enqueue(U, { type: 'fridge/delete', id: 'late' })
    await waitFor(() => expect(syncApi.deleteFridge).toHaveBeenCalledWith('late'))
  })

  it('tries again after a network failure', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    syncApi.deleteFridge
      .mockResolvedValueOnce({ error: { message: 'TypeError: Failed to fetch' } })
      .mockResolvedValue(ok)
    enqueue(U, { type: 'fridge/delete', id: 'x' })
    renderHook(() => useSyncManager(U))
    await vi.waitFor(() => expect(syncApi.deleteFridge).toHaveBeenCalledTimes(1))
    expect(pendingCount(U)).toBe(1)
    await vi.advanceTimersByTimeAsync(20000)
    await vi.waitFor(() => expect(syncApi.deleteFridge).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(pendingCount(U)).toBe(0))
  })

  it('does not announce anything when there was nothing to send', async () => {
    const synced = vi.fn()
    window.addEventListener(SYNCED_EVENT, synced)
    renderHook(() => useSyncManager(U))
    await new Promise(r => setTimeout(r, 30))
    expect(synced).not.toHaveBeenCalled()
    window.removeEventListener(SYNCED_EVENT, synced)
  })

  it('does nothing without a signed-in user', async () => {
    enqueue(U, { type: 'fridge/delete', id: 'x' })
    renderHook(() => useSyncManager(null))
    await new Promise(r => setTimeout(r, 30))
    expect(syncApi.deleteFridge).not.toHaveBeenCalled()
  })

  it('stops listening when unmounted', async () => {
    const { unmount } = renderHook(() => useSyncManager(U))
    unmount()
    enqueue(U, { type: 'fridge/delete', id: 'x' })
    window.dispatchEvent(new Event('online'))
    await new Promise(r => setTimeout(r, 30))
    expect(syncApi.deleteFridge).not.toHaveBeenCalled()
  })
})
