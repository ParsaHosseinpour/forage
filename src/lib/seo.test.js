import { beforeEach, describe, expect, it } from 'vitest'
import { applyRouteSeo, getPublicCanonicalPath, normalizeCanonicalPath } from './seo'

describe('src/lib/seo', () => {
  beforeEach(() => {
    document.head.innerHTML = ''
  })

  it('normalizes trailing slashes while keeping root as /', () => {
    expect(normalizeCanonicalPath('/')).toBe('/')
    expect(normalizeCanonicalPath('///')).toBe('/')
    expect(normalizeCanonicalPath('/privacy/')).toBe('/privacy')
    expect(normalizeCanonicalPath('/r/42/?ref=share#steps')).toBe('/r/42')
  })

  it('returns canonical paths only for indexable public routes', () => {
    expect(getPublicCanonicalPath('/')).toBe('/')
    expect(getPublicCanonicalPath('/privacy')).toBe('/privacy')
    expect(getPublicCanonicalPath('/privacy/')).toBe('/privacy')
    expect(getPublicCanonicalPath('/r/42')).toBe('/r/42')

    for (const privatePath of [
      '/login',
      '/oauth/consent',
      '/reset-password',
      '/fridge',
      '/recipes',
      '/saved',
      '/schedule',
      '/history',
      '/profile',
      '/r/invalid',
    ]) {
      expect(getPublicCanonicalPath(privatePath), privatePath).toBeNull()
    }
  })

  it('sets self-referencing canonical and og:url on public routes and clears noindex', () => {
    applyRouteSeo('/login')
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow')
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()

    applyRouteSeo('/privacy/')
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://forages.cv/privacy')
    expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe('https://forages.cv/privacy')
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull()

    applyRouteSeo('/r/99')
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://forages.cv/r/99')
    expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe('https://forages.cv/r/99')
  })

  it('removes canonical and sets noindex when overridden for missing or hidden recipes', () => {
    applyRouteSeo('/r/1088')
    expect(document.head.querySelector('link[rel="canonical"]')).not.toBeNull()

    applyRouteSeo('/r/1088', { canonicalPathOverride: null, robots: 'noindex, nofollow' })
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
    expect(document.head.querySelector('meta[property="og:url"]')).toBeNull()
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow')
  })
})
