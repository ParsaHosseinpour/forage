import { describe, expect, it, vi } from 'vitest'
import { createBarcodeHandler } from './barcode.js'
import { FOUND_TTL_MS, NOT_FOUND_TTL_MS } from './_lib/barcodeCache.js'
import { createRateLimiter } from './_lib/rateLimit.js'

const AUTH_OK = async () => ({ ok: true, user: { id: 'user-1' } })
const AUTH_401 = async () => ({
  ok: false,
  status: 401,
  error: 'unauthorized',
  message: 'Missing or invalid token',
})

const EXPECTED_FIELDS = [
  'code',
  'product_name',
  'product_name_en',
  'generic_name',
  'brands',
  'quantity',
  'categories_tags',
  'nutriscore_grade',
  'nova_group',
  'nutriments',
  'allergens_tags',
  'additives_tags',
  'ingredients_text',
  'image_front_small_url',
].join(',')

function mockReq({
  method = 'GET',
  query = {},
  url = '/api/barcode',
  ip = '203.0.113.10',
  authorization = 'Bearer test-jwt',
} = {}) {
  const headers = { 'x-forwarded-for': ip }
  if (authorization) headers.authorization = authorization
  return { method, query, url, headers }
}

function mockRes() {
  const headers = {}
  const res = {
    statusCode: 200,
    headers,
    body: undefined,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
  return res
}

function createMockCache(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    read: vi.fn(async (code) => store.get(code) ?? null),
    writeFound: vi.fn(async (code, product, ttlMs) => {
      store.set(code, {
        code,
        status: 'found',
        ...product,
        expires_at: new Date(Date.now() + ttlMs).toISOString(),
      })
    }),
    writeNotFound: vi.fn(async (code, ttlMs) => {
      store.set(code, {
        code,
        status: 'not_found',
        product_name: null,
        expires_at: new Date(Date.now() + ttlMs).toISOString(),
      })
    }),
    touchHit: vi.fn(async () => {}),
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('api/barcode', () => {
  it('rejects non-GET methods with 405 and Vary: Authorization', async () => {
    const handler = createBarcodeHandler({ authenticate: AUTH_OK, cache: null, fetchImpl: vi.fn() })
    const res = mockRes()
    await handler(mockReq({ method: 'POST', query: { code: '3017620422003' } }), res)
    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('GET')
    expect(res.headers.vary).toBe('Authorization')
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('rejects unauthenticated requests with 401 and WWW-Authenticate', async () => {
    const fetchImpl = vi.fn()
    const cache = createMockCache()
    const authFailLimiter = createRateLimiter({ maxRequests: 2, windowMs: 60_000 })
    const handler = createBarcodeHandler({
      authenticate: AUTH_401,
      cache,
      fetchImpl,
      authFailLimiter,
    })

    for (let i = 0; i < 2; i++) {
      const res = mockRes()
      await handler(mockReq({ query: { code: '3017620422003' }, authorization: '' }), res)
      expect(res.statusCode).toBe(401)
      expect(res.headers['www-authenticate']).toBe('Bearer realm="Forage"')
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.headers.vary).toBe('Authorization')
      expect(res.body.message).toBe('Please sign in to look up barcodes.')
    }

    const blocked = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' }, authorization: '' }), blocked)
    expect(blocked.statusCode).toBe(429)
    expect(blocked.headers['retry-after']).toBeDefined()
    expect(blocked.headers['cache-control']).toBe('no-store')
    expect(cache.read).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('caps concurrent unauthenticated bursts at authFailLimiter maxRequests', async () => {
    const authSpy = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15))
      return { ok: false, status: 401, error: 'unauthorized', message: 'Invalid token' }
    })
    const handler = createBarcodeHandler({
      authenticate: authSpy,
      cache: createMockCache(),
      fetchImpl: vi.fn(),
      authFailLimiter: createRateLimiter({ maxRequests: 2, windowMs: 60_000 }),
    })

    const results = await Promise.all(
      Array.from({ length: 8 }, () => {
        const res = mockRes()
        return handler(mockReq({ query: { code: '3017620422003' }, authorization: '' }), res).then(() => res)
      }),
    )

    expect(authSpy).toHaveBeenCalledTimes(2)
    expect(results.filter((r) => r.statusCode === 401)).toHaveLength(2)
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(6)
  })

  it.each(['', 'abc', '1234567', '123456789012345', '30176204abc03'])(
    'rejects invalid barcode %j with 400',
    async (bad) => {
      const fetchImpl = vi.fn()
      const cache = createMockCache()
      const handler = createBarcodeHandler({ authenticate: AUTH_OK, cache, fetchImpl })
      const res = mockRes()
      await handler(mockReq({ query: { code: bad } }), res)
      expect(res.statusCode).toBe(400)
      expect(res.body.error).toBe('invalid_barcode')
      expect(res.headers['cache-control']).toBe('no-store')
      expect(cache.read).not.toHaveBeenCalled()
      expect(fetchImpl).not.toHaveBeenCalled()
    },
  )

  it('serves fresh found cache hits (including image_url) without calling upstream or consuming upstream quota', async () => {
    const nowMs = Date.parse('2026-12-27T12:00:00Z')
    const cache = createMockCache({
      '3017620422003': {
        code: '3017620422003',
        status: 'found',
        product_name: 'Nutella',
        product_name_en: 'Nutella',
        generic_name: 'Hazelnut spread',
        quantity: '400 g',
        brands: 'Ferrero',
        image_front_small_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
        categories_tags: ['en:spreads'],
        expires_at: new Date(nowMs + 86_400_000).toISOString(),
      },
    })
    const fetchImpl = vi.fn()
    const upstreamLimiter = createRateLimiter({ maxRequests: 1, windowMs: 60_000 })
    const consumeSpy = vi.spyOn(upstreamLimiter, 'consume')

    const handler = createBarcodeHandler({
      authenticate: AUTH_OK,
      cache,
      fetchImpl,
      upstreamLimiter,
      now: () => nowMs,
    })

    const res = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' } }), res)

    expect(res.statusCode).toBe(200)
    expect(res.headers['x-forage-cache']).toBe('hit')
    expect(res.headers['cache-control']).toBe('private, max-age=3600')
    expect(res.headers.vary).toBe('Authorization')
    expect(res.body).toEqual({
      found: true,
      product: {
        code: '3017620422003',
        product_name: 'Nutella',
        product_name_en: 'Nutella',
        generic_name: 'Hazelnut spread',
        quantity: '400 g',
        brands: 'Ferrero',
        categories_tags: ['en:spreads'],
        image_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
      },
    })
    expect(cache.touchHit).toHaveBeenCalledWith('3017620422003')
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(consumeSpy).not.toHaveBeenCalled()
  })

  it('serves fresh negative cache hits with 404 and X-Forage-Cache: negative-hit', async () => {
    const nowMs = Date.parse('2026-12-27T12:00:00Z')
    const cache = createMockCache({
      '00000000': {
        code: '00000000',
        status: 'not_found',
        product_name: null,
        expires_at: new Date(nowMs + 86_400_000).toISOString(),
      },
    })
    const fetchImpl = vi.fn()
    const handler = createBarcodeHandler({
      authenticate: AUTH_OK,
      cache,
      fetchImpl,
      now: () => nowMs,
    })

    const res = mockRes()
    await handler(mockReq({ query: { code: '00000000' } }), res)

    expect(res.statusCode).toBe(404)
    expect(res.headers['x-forage-cache']).toBe('negative-hit')
    expect(res.headers['cache-control']).toBe('private, max-age=300')
    expect(res.body.found).toBe(false)
    expect(cache.touchHit).toHaveBeenCalledWith('00000000')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('queries OFF v3 with shared nutrition fields on miss, caches full snapshot for 30 days, and returns compact Forage shape', async () => {
    const cache = createMockCache()
    const noisyTags = [
      ...Array.from({ length: 24 }, (_, i) => `fr:tag-${i}`),
      'en:spreads',
      'en:sweet-spreads',
      'en:spreads',
      'de:duplicate-check',
    ]
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      status: 'success',
      product: {
        code: '3017620422003',
        product_name: 'Nutella',
        product_name_en: 'Nutella',
        generic_name: 'Hazelnut spread',
        quantity: '400 g',
        brands: 'Ferrero',
        image_front_small_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
        categories_tags: noisyTags,
        allergens_tags: ['en:milk', 'en:nuts'],
        additives_tags: ['en:e322'],
        nutriscore_grade: 'E',
        nova_group: 4,
        nutriments: { 'energy-kcal_100g': 539, sugars_100g: 56.3 },
        ingredients_text: 'Sugar, palm oil, hazelnuts',
      },
    }))

    const handler = createBarcodeHandler({ authenticate: AUTH_OK, cache, fetchImpl })
    const res = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' } }), res)

    expect(fetchImpl).toHaveBeenCalledWith(
      `https://world.openfoodfacts.org/api/v3/product/3017620422003?fields=${EXPECTED_FIELDS}`,
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          'User-Agent': 'Forage/1.0 (forages.cv)',
          Accept: 'application/json',
        }),
      }),
    )
    expect(res.statusCode).toBe(200)
    expect(res.headers['x-forage-cache']).toBe('miss')
    expect(res.headers['cache-control']).toBe('private, max-age=3600')
    expect(res.body.found).toBe(true)
    expect(res.body.product.categories_tags).toHaveLength(25)
    expect(res.body.product.categories_tags.slice(0, 2)).toEqual(['en:spreads', 'en:sweet-spreads'])
    expect(res.body.product.image_url).toBe('https://images.openfoodfacts.org/images/nutella.jpg')
    expect(res.body.product.nutriments).toBeUndefined()

    // Full nutrition snapshot written to shared cache for Forage Check
    expect(cache.writeFound).toHaveBeenCalledWith(
      '3017620422003',
      expect.objectContaining({
        code: '3017620422003',
        product_name: 'Nutella',
        image_front_small_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
        allergens_tags: ['en:milk', 'en:nuts'],
        additives_tags: ['en:e322'],
        nutriscore_grade: 'e',
        nova_group: 4,
        nutriments: { 'energy-kcal_100g': 539, sugars_100g: 56.3 },
        ingredients_text: 'Sugar, palm oil, hazelnuts',
      }),
      FOUND_TTL_MS,
    )
  })

  it('negative-caches 404 and blank-name responses for 7 days', async () => {
    for (const [code, impl] of [
      ['00000000', vi.fn().mockResolvedValue({ ok: false, status: 404 })],
      [
        '12345678',
        vi.fn().mockResolvedValue(jsonResponse({ status: 'success', product: { code: '12345678', product_name: '   ' } })),
      ],
    ]) {
      const cache = createMockCache()
      const handler = createBarcodeHandler({ authenticate: AUTH_OK, cache, fetchImpl: impl })
      const res = mockRes()
      await handler(mockReq({ url: `/api/barcode?code=${code}` }), res)

      expect(res.statusCode).toBe(404)
      expect(res.body.found).toBe(false)
      expect(res.headers['x-forage-cache']).toBe('miss')
      expect(res.headers['cache-control']).toBe('private, max-age=300')
      expect(cache.writeNotFound).toHaveBeenCalledWith(code, NOT_FOUND_TTL_MS)
    }
  })

  it('serves stale found product on upstream 503, 429, timeout, network error, or upstream rate limit full', async () => {
    const nowMs = Date.parse('2026-12-27T12:00:00Z')
    const expiredRow = {
      code: '3017620422003',
      status: 'found',
      product_name: 'Nutella',
      quantity: '400 g',
      brands: 'Ferrero',
      categories_tags: ['en:spreads'],
      expires_at: new Date(nowMs - 1_000).toISOString(),
    }

    const abortErr = Object.assign(new Error('timed out'), { name: 'AbortError' })
    const cases = [
      {
        fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 503 }),
        upstreamLimiter: createRateLimiter({ maxRequests: 15, windowMs: 60_000 }),
      },
      {
        fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 429 }),
        upstreamLimiter: createRateLimiter({ maxRequests: 15, windowMs: 60_000 }),
      },
      {
        fetchImpl: vi.fn().mockRejectedValue(abortErr),
        upstreamLimiter: createRateLimiter({ maxRequests: 15, windowMs: 60_000 }),
      },
      {
        fetchImpl: vi.fn().mockRejectedValue(new Error('network down')),
        upstreamLimiter: createRateLimiter({ maxRequests: 15, windowMs: 60_000 }),
      },
      {
        fetchImpl: vi.fn(),
        upstreamLimiter: { consume: () => ({ allowed: false, retryAfterSec: 12 }) },
      },
    ]

    for (const { fetchImpl, upstreamLimiter } of cases) {
      const cache = createMockCache({ '3017620422003': expiredRow })
      const handler = createBarcodeHandler({
        authenticate: AUTH_OK,
        cache,
        fetchImpl,
        upstreamLimiter,
        now: () => nowMs,
      })

      const res = mockRes()
      await handler(mockReq({ query: { code: '3017620422003' } }), res)

      expect(res.statusCode).toBe(200)
      expect(res.headers['x-forage-cache']).toBe('stale')
      expect(res.headers['cache-control']).toBe('private, max-age=300')
      expect(res.body).toEqual({
        found: true,
        product: {
          code: '3017620422003',
          product_name: 'Nutella',
          quantity: '400 g',
          brands: 'Ferrero',
          categories_tags: ['en:spreads'],
        },
      })
      expect(cache.writeNotFound).not.toHaveBeenCalled()
      expect(cache.writeFound).not.toHaveBeenCalled()
    }
  })

  it('returns 503 when upstream response exceeds the 1 MB byte cap before JSON parsing', async () => {
    const cache = createMockCache()
    const oversized = new Response(JSON.stringify({ status: 'success', product: { product_name: 'x'.repeat(2_000) } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
    const handler = createBarcodeHandler({
      authenticate: AUTH_OK,
      cache,
      fetchImpl: vi.fn().mockResolvedValue(oversized),
      maxResponseBytes: 512,
    })

    const res = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' } }), res)

    expect(res.statusCode).toBe(503)
    expect(res.body.error).toBe('upstream_unavailable')
    expect(cache.writeFound).not.toHaveBeenCalled()
  })

  it('returns 503 with no-store on upstream failure when no stale row exists', async () => {
    const cache = createMockCache()
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 503 })
    const handler = createBarcodeHandler({ authenticate: AUTH_OK, cache, fetchImpl })

    const res = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' } }), res)

    expect(res.statusCode).toBe(503)
    expect(res.body.error).toBe('upstream_unavailable')
    expect(res.headers['x-forage-cache']).toBe('miss')
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('bypasses cache gracefully when service role key is unset (cache: null)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({
      status: 'success',
      product: { code: '0058800123456', product_name: 'Orange', product_name_en: 'Orange juice', quantity: '1 L' },
    }))
    const handler = createBarcodeHandler({ authenticate: AUTH_OK, cache: null, fetchImpl })

    const res = mockRes()
    await handler(mockReq({ query: { code: '0058800123456' } }), res)

    expect(res.statusCode).toBe(200)
    expect(res.headers['x-forage-cache']).toBe('bypass')
    expect(res.headers['cache-control']).toBe('private, max-age=3600')
    expect(res.body.product.product_name_en).toBe('Orange juice')
  })

  it('enforces per-user cache-miss limit (6/min/user) ahead of global upstream pool', async () => {
    const nowMs = Date.parse('2026-12-27T12:00:00Z')
    const cache = createMockCache({
      '3017620422003': {
        code: '3017620422003',
        status: 'found',
        product_name: 'Nutella',
        expires_at: new Date(nowMs + 86_400_000).toISOString(),
      },
    })
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 404 })
    const handler = createBarcodeHandler({
      authenticate: AUTH_OK,
      cache,
      fetchImpl,
      now: () => nowMs,
    })

    for (let i = 0; i < 6; i++) {
      const r = mockRes()
      await handler(mockReq({ query: { code: String(20000000 + i) } }), r)
      expect(r.statusCode).toBe(404)
    }

    const blockedMiss = mockRes()
    await handler(mockReq({ query: { code: '29999999' } }), blockedMiss)
    expect(blockedMiss.statusCode).toBe(429)
    expect(blockedMiss.headers['retry-after']).toBeDefined()
    expect(fetchImpl).toHaveBeenCalledTimes(6)

    // Cached hits still succeed even after the user's miss budget is exhausted.
    const cachedHit = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' } }), cachedHit)
    expect(cachedHit.statusCode).toBe(200)
    expect(cachedHit.headers['x-forage-cache']).toBe('hit')
  })

  it('enforces three-tier rate limits: global upstream 15/min across users on misses while cached hits still succeed', async () => {
    const nowMs = Date.parse('2026-12-27T12:00:00Z')
    const cache = createMockCache({
      '3017620422003': {
        code: '3017620422003',
        status: 'found',
        product_name: 'Nutella',
        quantity: '400 g',
        brands: 'Ferrero',
        categories_tags: ['en:spreads'],
        expires_at: new Date(nowMs + 86_400_000).toISOString(),
      },
    })
    const userLimiter = createRateLimiter({ maxRequests: 60, windowMs: 60_000 })
    const userMissLimiter = createRateLimiter({ maxRequests: 6, windowMs: 60_000 })
    const upstreamLimiter = createRateLimiter({ maxRequests: 15, windowMs: 60_000 })
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 404 })

    const handler = createBarcodeHandler({
      authenticate: async (req) => ({ ok: true, user: { id: req.headers.authorization || 'user-1' } }),
      cache,
      fetchImpl,
      userLimiter,
      userMissLimiter,
      upstreamLimiter,
      now: () => nowMs,
    })

    for (let i = 0; i < 15; i++) {
      const code = String(10000000 + i)
      const userId = `user-${Math.floor(i / 5)}`
      const r = mockRes()
      await handler(mockReq({ query: { code }, authorization: userId }), r)
      expect(r.statusCode).toBe(404)
    }

    const blockedMiss = mockRes()
    await handler(mockReq({ query: { code: '99999999' }, authorization: 'user-3' }), blockedMiss)
    expect(blockedMiss.statusCode).toBe(429)
    expect(blockedMiss.headers['retry-after']).toBeDefined()
    expect(blockedMiss.headers['x-forage-cache']).toBe('miss')
    expect(fetchImpl).toHaveBeenCalledTimes(15)

    // Cached lookup still succeeds because upstream budget is miss-only.
    const cachedHit = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' }, authorization: 'user-3' }), cachedHit)
    expect(cachedHit.statusCode).toBe(200)
    expect(cachedHit.headers['x-forage-cache']).toBe('hit')
  })

  it('enforces per-user rate limit (60/min) even on cache hits', async () => {
    const nowMs = Date.parse('2026-12-27T12:00:00Z')
    const cache = createMockCache({
      '3017620422003': {
        code: '3017620422003',
        status: 'found',
        product_name: 'Nutella',
        expires_at: new Date(nowMs + 86_400_000).toISOString(),
      },
    })
    const userLimiter = createRateLimiter({ maxRequests: 60, windowMs: 60_000 })
    const handler = createBarcodeHandler({
      authenticate: AUTH_OK,
      cache,
      fetchImpl: vi.fn(),
      userLimiter,
      now: () => nowMs,
    })

    for (let i = 0; i < 60; i++) {
      const r = mockRes()
      await handler(mockReq({ query: { code: '3017620422003' } }), r)
      expect(r.statusCode).toBe(200)
    }

    const blocked = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' } }), blocked)
    expect(blocked.statusCode).toBe(429)
    expect(blocked.headers['retry-after']).toBeDefined()
    expect(blocked.headers['cache-control']).toBe('no-store')
  })
})
