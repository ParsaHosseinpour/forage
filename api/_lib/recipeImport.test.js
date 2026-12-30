import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import {
  RecipeImportError,
  assertPublicUrl,
  createPinnedLookup,
  extractRecipeFromHtml,
  fetchHtmlSafely,
  isPrivateOrReservedIp,
  parseAndValidateUrl,
  parseIsoDurationMinutes,
} from './recipeImport.js'

function wrapHtml(jsonLd) {
  const payload = Array.isArray(jsonLd)
    ? jsonLd.map((b) => `<script type="application/ld+json">${typeof b === 'string' ? b : JSON.stringify(b)}</script>`).join('\n')
    : `<script type="application/ld+json">${typeof jsonLd === 'string' ? jsonLd : JSON.stringify(jsonLd)}</script>`
  return `<!doctype html><html><head>${payload}</head><body><h1>Test</h1></body></html>`
}

describe('isPrivateOrReservedIp', () => {
  it('blocks loopback, RFC1918, link-local, CGNAT, multicast, reserved IPv4/IPv6, and IPv4-mapped private IPs', () => {
    const blocked = [
      '127.0.0.1',
      '127.255.0.1',
      '10.0.0.1',
      '10.255.255.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.88.99.1',
      '192.168.1.10',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '224.0.0.1',
      '240.0.0.1',
      '::1',
      '::',
      '::2',
      '::ffff:0:127.0.0.1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.5',
      '64:ff9b:1::1',
      '100::1',
      '2001::1',
      '2001:2::1',
      '2001:10::1',
      '2001:20::1',
      '2002::1',
      '3fff::1',
      '5f00::1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'fec0::1',
      'not-an-ip',
    ]
    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip), `expected ${ip} to be blocked`).toBe(true)
    }
  })

  it('allows public IPv4 and IPv6 addresses', () => {
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false)
    expect(isPrivateOrReservedIp('172.15.255.255')).toBe(false)
    expect(isPrivateOrReservedIp('172.32.0.1')).toBe(false)
    expect(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false)
  })
})

describe('parseAndValidateUrl', () => {
  it('allows valid public http and https URLs on default ports, 80, or 443', () => {
    expect(parseAndValidateUrl('https://www.example.com/recipe').hostname).toBe('www.example.com')
    expect(parseAndValidateUrl('https://www.example.com:443/recipe').hostname).toBe('www.example.com')
    expect(parseAndValidateUrl('http://recipes.example.org:80/soup').protocol).toBe('http:')
  })

  it('rejects non-http protocols, non-standard ports, localhost, private IPs, numeric/hex IP obfuscations, and credentials', () => {
    const badUrls = [
      '',
      'not-a-url',
      'file:///etc/passwd',
      'ftp://example.com/recipe',
      'javascript:alert(1)',
      'https://example.com:8080/recipe',
      'https://example.com:8443/recipe',
      'http://example.com:3000/recipe',
      'http://localhost:3000/admin',
      'http://sub.localhost/test',
      'http://service.internal/meta',
      'http://myhost/recipe',
      'http://127.0.0.1/secret',
      'http://10.0.0.2/secret',
      'http://172.16.4.2/secret',
      'http://192.168.1.5/secret',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/secret',
      'http://[::ffff:127.0.0.1]/secret',
      'http://2130706433/',
      'http://0x7f000001/',
      'http://127.1/',
      'https://user:pass@example.com/recipe',
    ]
    for (const url of badUrls) {
      expect(() => parseAndValidateUrl(url), `expected ${url} to throw`).toThrow(RecipeImportError)
    }
  })
})

describe('assertPublicUrl and createPinnedLookup', () => {
  it('blocks domains that resolve to a private IP', async () => {
    const lookupImpl = vi.fn().mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ])
    await expect(assertPublicUrl('https://evil.example.com/recipe', { lookupImpl }))
      .rejects.toMatchObject({ status: 400, code: 'blocked_url' })
  })

  it('allows domains whose DNS records are all public', async () => {
    const lookupImpl = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
    const parsed = await assertPublicUrl('https://example.com/recipe', { lookupImpl })
    expect(parsed.hostname).toBe('example.com')
  })

  it('pins validated records in createPinnedLookup for both single and all:true callers', () => {
    const lookup = createPinnedLookup([{ address: '93.184.216.34', family: 4 }])
    const singleCb = vi.fn()
    lookup('attacker.example', { family: 4 }, singleCb)
    expect(singleCb).toHaveBeenCalledWith(null, '93.184.216.34', 4)

    const allCb = vi.fn()
    lookup('attacker.example', { all: true }, allCb)
    expect(allCb).toHaveBeenCalledWith(null, [{ address: '93.184.216.34', family: 4 }])
  })
})

describe('fetchHtmlSafely', () => {
  const publicLookup = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }])

  it('re-validates redirect targets and blocks redirect to localhost/private IP', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 302,
      headers: new Headers({ location: 'http://127.0.0.1:8080/internal' }),
    })
    await expect(fetchHtmlSafely('https://example.com/start', { fetchImpl, lookupImpl: publicLookup }))
      .rejects.toMatchObject({ status: 400, code: 'blocked_url' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('blocks HTTPS to HTTP redirect downgrades', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 302,
      headers: new Headers({ location: 'http://example.com/insecure' }),
    })
    await expect(fetchHtmlSafely('https://example.com/start', { fetchImpl, lookupImpl: publicLookup }))
      .rejects.toMatchObject({ status: 400, code: 'blocked_url' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('pins the validated DNS IP into socket lookup and sends Accept-Encoding: identity', async () => {
    const rebindLookup = vi.fn()
      .mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }])
      .mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }])
    let seenOpts = null
    const requestImpl = vi.fn((opts, cb) => {
      seenOpts = opts
      const req = new EventEmitter()
      req.destroy = vi.fn()
      req.end = () => {
        const res = new EventEmitter()
        res.statusCode = 200
        res.headers = { 'content-type': 'text/html; charset=utf-8' }
        res.destroy = vi.fn()
        res.resume = vi.fn()
        cb(res)
        res.emit('data', Buffer.from('<html><body>ok</body></html>'))
        res.emit('end')
      }
      return req
    })

    const out = await fetchHtmlSafely('https://example.com/recipe', { requestImpl, lookupImpl: rebindLookup })
    expect(out.html).toContain('ok')
    expect(rebindLookup).toHaveBeenCalledTimes(1)
    expect(seenOpts.headers['Accept-Encoding']).toBe('identity')
    expect(seenOpts.agent).toBe(false)
    const pinnedCb = vi.fn()
    seenOpts.lookup('example.com', {}, pinnedCb)
    expect(pinnedCb).toHaveBeenCalledWith(null, '93.184.216.34', 4)
  })

  it('bounds DNS lookup with the request timeout', async () => {
    const slowLookup = vi.fn(() => new Promise(() => {}))
    await expect(fetchHtmlSafely('https://slow.example.com/recipe', { lookupImpl: slowLookup, timeoutMs: 30 }))
      .rejects.toMatchObject({ status: 422, code: 'timeout' })
  })

  it('caps redirects at maxRedirects (3)', async () => {
    let n = 0
    const fetchImpl = vi.fn().mockImplementation(async () => ({
      status: 301,
      headers: new Headers({ location: `https://example.com/hop-${++n}` }),
    }))
    await expect(fetchHtmlSafely('https://example.com/hop-0', { fetchImpl, lookupImpl: publicLookup }))
      .rejects.toMatchObject({ status: 422, code: 'too_many_redirects' })
    expect(fetchImpl).toHaveBeenCalledTimes(4)
  })

  it('returns 422 site_blocked when upstream returns 403 or 429', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ status: 403, ok: false, headers: new Headers() })
    await expect(fetchHtmlSafely('https://example.com/blocked', { fetchImpl, lookupImpl: publicLookup }))
      .rejects.toMatchObject({ status: 422, code: 'site_blocked' })
  })

  it('rejects non-HTML content types', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({ 'content-type': 'application/pdf' }),
      text: async () => '%PDF-1.7',
    })
    await expect(fetchHtmlSafely('https://example.com/file.pdf', { fetchImpl, lookupImpl: publicLookup }))
      .rejects.toMatchObject({ status: 422, code: 'not_html' })
  })

  it('rejects missing response.body instead of falling back to response.text()', async () => {
    const textSpy = vi.fn(async () => '<html><body>unsafe</body></html>')
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      body: null,
      text: textSpy,
    })
    await expect(fetchHtmlSafely('https://example.com/no-stream', { fetchImpl, lookupImpl: publicLookup }))
      .rejects.toMatchObject({ status: 422, code: 'fetch_failed' })
    expect(textSpy).not.toHaveBeenCalled()
  })

  it('enforces max response byte size cap', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8', 'content-length': String(3 * 1024 * 1024) }),
      text: async () => '<html></html>',
    })
    await expect(fetchHtmlSafely('https://example.com/huge', { fetchImpl, lookupImpl: publicLookup }))
      .rejects.toMatchObject({ status: 422, code: 'page_too_large' })
  })
})

describe('parseIsoDurationMinutes', () => {
  it('parses ISO 8601 durations accurately', () => {
    expect(parseIsoDurationMinutes('PT45M')).toBe(45)
    expect(parseIsoDurationMinutes('PT1H30M')).toBe(90)
    expect(parseIsoDurationMinutes('P1DT2H15M')).toBe(1440) // capped at 1440
    expect(parseIsoDurationMinutes('PT2H')).toBe(120)
    expect(parseIsoDurationMinutes('PT90S')).toBe(2)
    expect(parseIsoDurationMinutes('')).toBeNull()
    expect(parseIsoDurationMinutes('invalid')).toBeNull()
  })
})

describe('extractRecipeFromHtml', () => {
  it('extracts a plain schema.org/Recipe object and decodes HTML entities', () => {
    const html = wrapHtml({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Grandma&apos;s Tomato &amp; Basil Pasta',
      image: ['http://insecure.example.com/bad.jpg', 'https://cdn.example.com/pasta.jpg'],
      recipeYield: '4 servings',
      prepTime: 'PT15M',
      cookTime: 'PT25M',
      totalTime: 'PT40M',
      recipeIngredient: [
        '400g spaghetti',
        '2 cloves garlic &amp; 1 shallot',
      ],
      recipeInstructions: [
        { '@type': 'HowToStep', text: 'Boil salted water &amp; cook pasta.' },
        { '@type': 'HowToStep', text: 'Simmer tomatoes with garlic for 15 minutes.' },
      ],
    })

    const recipe = extractRecipeFromHtml(html, 'https://www.example.com/pasta')
    expect(recipe.title).toBe("Grandma's Tomato & Basil Pasta")
    expect(recipe.imageUrl).toBe('https://cdn.example.com/pasta.jpg')
    expect(recipe.servings).toBe(4)
    expect(recipe.prepTime).toBe(15)
    expect(recipe.cookTime).toBe(25)
    expect(recipe.totalTime).toBe(40)
    expect(recipe.readyInMinutes).toBe(40)
    expect(recipe.ingredients).toEqual(['400g spaghetti', '2 cloves garlic & 1 shallot'])
    expect(recipe.instructions).toEqual([
      'Boil salted water & cook pasta.',
      'Simmer tomatoes with garlic for 15 minutes.',
    ])
    expect(recipe.sourceDomain).toBe('example.com')
    expect(recipe.sourceUrl).toBe('https://www.example.com/pasta')
  })

  it('extracts recipes inside @graph arrays and handles HowToSection', () => {
    const html = wrapHtml({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'Organization', name: 'Food Blog' },
        {
          '@type': ['Recipe', 'CreativeWork'],
          name: 'Sheet Pan Tacos',
          image: { '@type': 'ImageObject', url: 'https://cdn.example.com/tacos.jpg' },
          recipeYield: ['6 tacos'],
          prepTime: 'PT10M',
          cookTime: 'PT20M',
          recipeIngredient: ['500 g black beans', '8 corn tortillas'],
          recipeInstructions: [
            {
              '@type': 'HowToSection',
              name: 'Filling',
              itemListElement: [
                { '@type': 'HowToStep', text: 'Roast the beans with cumin.' },
              ],
            },
            {
              '@type': 'HowToSection',
              name: 'Assembly',
              itemListElement: [
                'Warm tortillas and fill with beans.',
              ],
            },
          ],
        },
      ],
    })

    const recipe = extractRecipeFromHtml(html, 'https://blog.example.net/tacos')
    expect(recipe.title).toBe('Sheet Pan Tacos')
    expect(recipe.servings).toBe(6)
    expect(recipe.readyInMinutes).toBe(30)
    expect(recipe.imageUrl).toBe('https://cdn.example.com/tacos.jpg')
    expect(recipe.instructions).toEqual([
      'Filling: Roast the beans with cumin.',
      'Assembly: Warm tortillas and fill with beans.',
    ])
  })

  it('picks the most complete Recipe node when embedded in a top-level array alongside a stub', () => {
    const html = wrapHtml([
      { '@type': 'Recipe', name: 'Stub recipe' },
      {
        '@type': 'Recipe',
        name: 'Real Lentil Soup',
        image: 'http://not-https.example.com/soup.jpg',
        recipeIngredient: ['1 cup red lentils', '4 cups vegetable broth'],
        recipeInstructions: ['Simmer lentils in broth for 20 minutes.'],
      },
    ])

    const recipe = extractRecipeFromHtml(html, 'https://soups.example.com/lentil')
    expect(recipe.title).toBe('Real Lentil Soup')
    expect(recipe.imageUrl).toBeNull()
    expect(recipe.ingredients).toHaveLength(2)
    expect(recipe.instructions).toHaveLength(1)
  })

  it('throws 422 no_recipe_found when HTML has no schema.org/Recipe data', () => {
    const html = wrapHtml({ '@type': 'Article', headline: 'Just a blog post' })
    expect(() => extractRecipeFromHtml(html, 'https://example.com/post'))
      .toThrow(expect.objectContaining({ status: 422, code: 'no_recipe_found' }))
  })
})
