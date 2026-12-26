const RELOAD_KEY = 'forage:chunk-reload-at'
const COOLDOWN_MS = 30_000

/**
 * Recover once from stale hashed JS/CSS chunk failures after a new deployment
 * (for example when an installed PWA still holds an older index.html or SW).
 * Strictly guarded by navigator.onLine and a sessionStorage cooldown so it
 * can never cause an infinite reload loop.
 */
export function attemptChunkReload({
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  now = () => Date.now(),
  cooldownMs = COOLDOWN_MS,
} = {}) {
  if (!win) return false
  if (nav && nav.onLine === false) return false

  try {
    const last = Number(win.sessionStorage?.getItem(RELOAD_KEY) || 0)
    const current = now()
    if (Number.isFinite(last) && last > 0 && current - last < cooldownMs) {
      return false
    }
    win.sessionStorage?.setItem(RELOAD_KEY, String(current))
  } catch {
    // If sessionStorage is blocked, do not risk a reload loop.
    return false
  }

  try {
    if (nav?.serviceWorker?.getRegistration) {
      nav.serviceWorker.getRegistration().then((reg) => {
        if (reg?.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' })
        reg?.update?.().catch(() => {})
      }).catch(() => {}).finally(() => {
        win.location.reload()
      })
      return true
    }
  } catch {
    // Fall through to plain reload.
  }

  win.location.reload()
  return true
}

export function installChunkRecovery(win = typeof window !== 'undefined' ? window : null) {
  if (!win?.addEventListener) return () => {}

  const onPreloadError = (event) => {
    if (attemptChunkReload({ win })) {
      event.preventDefault()
    }
  }

  win.addEventListener('vite:preloadError', onPreloadError)
  return () => win.removeEventListener('vite:preloadError', onPreloadError)
}
