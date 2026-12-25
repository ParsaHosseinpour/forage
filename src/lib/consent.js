/**
 * Cookie and browser-storage consent preferences.
 *
 * Forage uses no advertising or analytics cookies. The two optional items are:
 *   - offlineStorage: caches fridge items & pantry staples in localStorage so
 *                     the Fridge page works offline (default on until declined)
 *   - externalFonts:  loads Young Serif and Albert Sans from Google Fonts
 *                     (default on until declined)
 */

export const CONSENT_KEY = 'forage:v1:consent'
export const FONTS_LINK_ID = 'forage-google-fonts'
export const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Albert+Sans:wght@400..800&family=Young+Serif&display=swap'

const CACHE_PREFIX = 'forage:v1:'
const listeners = new Set()
const notify = () => listeners.forEach(l => l())

export function readConsent() {
  try {
    const raw = localStorage.getItem(CONSENT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return {
      version: 1,
      necessary: true,
      offlineStorage: parsed.offlineStorage !== false,
      externalFonts: parsed.externalFonts !== false,
      updatedAt: parsed.updatedAt ?? null,
    }
  } catch {
    return null
  }
}

export const isOfflineStorageAllowed = () => readConsent()?.offlineStorage !== false
export const isExternalFontsAllowed = () => readConsent()?.externalFonts !== false

const FONTS_PRECONNECT_API_ID = 'forage-fonts-preconnect-api'
const FONTS_PRECONNECT_STATIC_ID = 'forage-fonts-preconnect-static'

function ensurePreconnect(id, href, crossOrigin = false) {
  if (document.getElementById(id)) return
  const link = document.createElement('link')
  link.id = id
  link.rel = 'preconnect'
  link.href = href
  if (crossOrigin) link.crossOrigin = 'anonymous'
  document.head.appendChild(link)
}

export function applyFontConsent(allowed) {
  if (typeof document === 'undefined') return
  const existing = document.getElementById(FONTS_LINK_ID)
  if (allowed) {
    ensurePreconnect(FONTS_PRECONNECT_API_ID, 'https://fonts.googleapis.com')
    ensurePreconnect(FONTS_PRECONNECT_STATIC_ID, 'https://fonts.gstatic.com', true)
    if (!existing) {
      const link = document.createElement('link')
      link.id = FONTS_LINK_ID
      link.rel = 'stylesheet'
      link.href = FONTS_URL
      // Non-blocking: paint immediately with system fallback, then swap smoothly via display=swap.
      link.media = 'print'
      link.onload = () => { link.media = 'all' }
      document.head.appendChild(link)
    }
    return
  }

  existing?.remove()
  document.getElementById(FONTS_PRECONNECT_API_ID)?.remove()
  document.getElementById(FONTS_PRECONNECT_STATIC_ID)?.remove()
  if (typeof caches !== 'undefined') {
    caches.delete('google-fonts-css').catch(() => {})
    caches.delete('google-fonts-files').catch(() => {})
  }
}

export function clearOfflineCaches() {
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith(CACHE_PREFIX) && k.includes(':cache:'))
      .forEach(k => localStorage.removeItem(k))
  } catch { /* ignore */ }
}

export function initConsent() {
  applyFontConsent(isExternalFontsAllowed())
}

export function saveConsent({ offlineStorage, externalFonts }) {
  const next = {
    version: 1,
    necessary: true,
    offlineStorage: Boolean(offlineStorage),
    externalFonts: Boolean(externalFonts),
    updatedAt: new Date().toISOString(),
  }
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(next))
  } catch { /* storage unavailable */ }

  applyFontConsent(next.externalFonts)
  if (!next.offlineStorage) clearOfflineCaches()
  notify()
  return next
}

export function subscribeConsent(listener) {
  listeners.add(listener)
  const onStorage = (e) => {
    if (e.key === CONSENT_KEY) {
      applyFontConsent(isExternalFontsAllowed())
      listener()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
