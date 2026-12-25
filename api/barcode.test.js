import { describe, expect, it, vi } from 'vitest'
import { createBarcodeHandler } from './barcode.js'
import { createRateLimiter } from './_lib/rateLimit.js'

function mockReq({ method = 'GET', query = {}, url = '/api/barcode', ip = '203.0.113.10' } = {}) {
  return {
    method,
    query,
    url,
    headers: { 'x-forwarded-for': ip },
  }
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

describe('api/barcode', () => {
  it('rejects non-GET methods with 405', async () => {
    const handler = createBarcodeHandler({ fetchImpl: vi.fn() })
    const res = mockRes()
    await handler(mockReq({ method: 'POST', query: { code: '3017620422003' } }), res)
    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('GET')
  })

  it.each(['', 'abc', '1234567', '123456789012345', '30176204abc03'])(
    'rejects invalid barcode %j with 400',
    async (bad) => {
      const fetchImpl = vi.fn()
      const handler = createBarcodeHandler({ fetchImpl })
      const res = mockRes()
      await handler(mockReq({ query: { code: bad } }), res)
      expect(res.statusCode).toBe(400)
      expect(res.body.error).toBe('invalid_barcode')
      expect(res.headers['cache-control']).toBe('no-store')
      expect(fetchImpl).not.toHaveBeenCalled()
    },
  )

  it('queries Open Food Facts v3 with custom User-Agent and caches hits', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'success',
        product: {
          code: '3017620422003',
          product_name: 'Nutella',
          quantity: '400 g',
          brands: 'Ferrero',
          categories_tags: ['en:spreads', 'en:sweet-spreads'],
        },
      }),
    })

    const handler = createBarcodeHandler({ fetchImpl })
    const res = mockRes()
    await handler(mockReq({ query: { code: '3017620422003' } }), res)

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://world.openfoodfacts.org/api/v3/product/3017620422003?fields=product_name,product_name_en,generic_name,quantity,brands,categories_tags,code',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          'User-Agent': 'Forage/1.0 (forages.cv)',
          Accept: 'application/json',
        }),
      }),
    )
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toContain('s-maxage=86400')
    expect(res.body).toEqual({
      found: true,
      product: {
        code: '3017620422003',
        product_name: 'Nutella',
        quantity: '400 g',
        brands: 'Ferrero',
        categories_tags: ['en:spreads', 'en:sweet-spreads'],
      },
    })
  })

  it('passes through product_name_en and generic_name when available', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'success',
        product: {
          code: '0058800123456',
          product_name: 'Orange',
          product_name_en: 'Orange juice',
          generic_name: '100% orange juice',
          quantity: '1 L',
          brands: 'Oasis',
          categories_tags: ['en:orange-juices'],
        },
      }),
    })
    const handler = createBarcodeHandler({ fetchImpl })
    const res = mockRes()
    await handler(mockReq({ query: { code: '0058800123456' } }), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.product).toEqual({
      code: '0058800123456',
      product_name: 'Orange',
      product_name_en: 'Orange juice',
      generic_name: '100% orange juice',
      quantity: '1 L',
      brands: 'Oasis',
      categories_tags: ['en:orange-juices'],
    })
  })

  it('returns 404 with edge cache when upstream reports missing product', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 404 })
    const handler = createBarcodeHandler({ fetchImpl })
    const res = mockRes()
    await handler(mockReq({ url: '/api/barcode?code=00000000' }), res)
    expect(res.statusCode).toBe(404)
    expect(res.body.found).toBe(false)
    expect(res.headers['cache-control']).toContain('s-maxage=3600')
  })

  it('returns 404 when upstream returns status failure or blank product_name', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: 'success', product: { code: '12345678', product_name: '   ' } }),
    })
    const handler = createBarcodeHandler({ fetchImpl })
    const res = mockRes()
    await handler(mockReq({ query: { code: '12345678' } }), res)
    expect(res.statusCode).toBe(404)
  })

  it('returns 503 with no-store on upstream 503, 429, or network error', async () => {
    for (const impl of [
      vi.fn().mockResolvedValue({ ok: false, status: 503 }),
      vi.fn().mockResolvedValue({ ok: false, status: 429 }),
      vi.fn().mockRejectedValue(new Error('network down')),
    ]) {
      const handler = createBarcodeHandler({ fetchImpl: impl })
      const res = mockRes()
      await handler(mockReq({ query: { code: '3017620422003' } }), res)
      expect(res.statusCode).toBe(503)
      expect(res.body.error).toBe('upstream_unavailable')
      expect(res.headers['cache-control']).toBe('no-store')
    }
  })

  it('enforces 15 req/min/IP rate limiting with 429 and Retry-After', async () => {
    const limiter = createRateLimiter({ maxRequests: 15, windowMs: 60_000 })
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 404 })
    const handler = createBarcodeHandler({ fetchImpl, limiter })

    for (let i = 0; i < 15; i++) {
      const r = mockRes()
      await handler(mockReq({ query: { code: '12345678' }, ip: '198.51.100.4' }), r)
      expect(r.statusCode).toBe(404)
    }

    const blocked = mockRes()
    await handler(mockReq({ query: { code: '12345678' }, ip: '198.51.100.4' }), blocked)
    expect(blocked.statusCode).toBe(429)
    expect(blocked.headers['retry-after']).toBeDefined()
    expect(fetchImpl).toHaveBeenCalledTimes(15)
  })
})
