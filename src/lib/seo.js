export const SITE_ORIGIN = 'https://forages.cv'

/** Normalize a pathname for canonical URLs (keep "/" as "/", strip trailing slash elsewhere). */
export function normalizeCanonicalPath(pathname) {
  const raw = String(pathname || '/').split('?')[0].split('#')[0] || '/'
  if (raw === '/' || /^\/+$/.test(raw)) return '/'
  const cleaned = raw.replace(/\/+$/, '')
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`
}

/**
 * Return the self-referencing canonical path for indexable public routes,
 * or null for private/auth/non-indexable routes.
 */
export function getPublicCanonicalPath(pathname) {
  const path = normalizeCanonicalPath(pathname)
  if (path === '/' || path === '/privacy') return path
  if (/^\/r\/\d{1,12}$/.test(path)) return path
  return null
}

function upsertHeadMeta(selector, attrs, valueAttr, value) {
  let el = document.head.querySelector(selector)
  if (!el) {
    el = document.createElement('meta')
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    document.head.appendChild(el)
  }
  el.setAttribute(valueAttr, value)
}

function upsertCanonicalLink(href) {
  let el = document.head.querySelector('link[rel="canonical"]')
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', 'canonical')
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

/**
 * Dynamically update <link rel="canonical">, <meta property="og:url">, and
 * <meta name="robots"> for the active SPA route.
 */
export function applyRouteSeo(pathname, { canonicalPathOverride, robots } = {}) {
  if (typeof document === 'undefined' || !document.head) return

  const canonicalPath = canonicalPathOverride !== undefined
    ? canonicalPathOverride
    : getPublicCanonicalPath(pathname)

  if (canonicalPath) {
    const url = `${SITE_ORIGIN}${normalizeCanonicalPath(canonicalPath)}`
    upsertCanonicalLink(url)
    upsertHeadMeta('meta[property="og:url"]', { property: 'og:url' }, 'content', url)
    if (robots) {
      upsertHeadMeta('meta[name="robots"]', { name: 'robots' }, 'content', robots)
    } else {
      document.head.querySelector('meta[name="robots"]')?.remove()
    }
    return
  }

  document.head.querySelector('link[rel="canonical"]')?.remove()
  document.head.querySelector('meta[property="og:url"]')?.remove()
  upsertHeadMeta('meta[name="robots"]', { name: 'robots' }, 'content', robots || 'noindex, nofollow')
}
