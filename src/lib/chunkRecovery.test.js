import { describe, expect, it, vi } from 'vitest'
import { attemptChunkReload, installChunkRecovery } from './chunkRecovery'

function makeWindow({ onLine = true, storageData = {}, blocked = false } = {}) {
  const data = new Map(Object.entries(storageData))
  const listeners = new Map()
  const sessionStorage = blocked
    ? {
        getItem() { throw new Error('blocked') },
        setItem() { throw new Error('blocked') },
      }
    : {
        getItem: vi.fn((k) => (data.has(k) ? data.get(k) : null)),
        setItem: vi.fn((k, v) => { data.set(k, String(v)) }),
      }

  return {
    win: {
      sessionStorage,
      location: { reload: vi.fn() },
      addEventListener: vi.fn((type, fn) => listeners.set(type, fn)),
      removeEventListener: vi.fn((type) => listeners.delete(type)),
      _emit(type, event) { listeners.get(type)?.(event) },
    },
    nav: { onLine },
    data,
  }
}

describe('chunkRecovery', () => {
  it('reloads once and enforces cooldown via sessionStorage', () => {
    const { win, nav } = makeWindow()
    expect(attemptChunkReload({ win, nav, now: () => 10_000 })).toBe(true)
    expect(win.location.reload).toHaveBeenCalledTimes(1)

    // Within 30s cooldown: do not reload again.
    expect(attemptChunkReload({ win, nav, now: () => 25_000 })).toBe(false)
    expect(win.location.reload).toHaveBeenCalledTimes(1)

    // After cooldown expires: allowed again.
    expect(attemptChunkReload({ win, nav, now: () => 45_000 })).toBe(true)
    expect(win.location.reload).toHaveBeenCalledTimes(2)
  })

  it('does not reload when offline or when sessionStorage is blocked', () => {
    const offline = makeWindow({ onLine: false })
    expect(attemptChunkReload({ win: offline.win, nav: offline.nav })).toBe(false)
    expect(offline.win.location.reload).not.toHaveBeenCalled()

    const blocked = makeWindow({ blocked: true })
    expect(attemptChunkReload({ win: blocked.win, nav: blocked.nav })).toBe(false)
    expect(blocked.win.location.reload).not.toHaveBeenCalled()
  })

  it('nudges waiting service worker to skip waiting before reloading', async () => {
    const postMessage = vi.fn()
    const update = vi.fn().mockResolvedValue(undefined)
    const { win } = makeWindow()
    const nav = {
      onLine: true,
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue({
          waiting: { postMessage },
          update,
        }),
      },
    }

    expect(attemptChunkReload({ win, nav, now: () => 50_000 })).toBe(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(update).toHaveBeenCalledTimes(1)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
  })

  it('installs and cleans up vite:preloadError listener', () => {
    const { win } = makeWindow()
    const cleanup = installChunkRecovery(win)
    expect(win.addEventListener).toHaveBeenCalledWith('vite:preloadError', expect.any(Function))

    const event = { preventDefault: vi.fn() }
    win._emit('vite:preloadError', event)
    expect(event.preventDefault).toHaveBeenCalledTimes(1)

    cleanup()
    expect(win.removeEventListener).toHaveBeenCalledWith('vite:preloadError', expect.any(Function))
  })
})
