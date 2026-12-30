import { describe, expect, it, vi } from 'vitest'
import { createImportRecipeHandler } from './import-recipe.js'
import { createRateLimiter } from './_lib/rateLimit.js'
import { RecipeImportError } from './_lib/recipeImport.js'

function createMockRes() {
  const headers = {}
  const res = {
    statusCode: 200,
    headers,
    body: null,
    ended: false,
    setHeader: vi.fn((k, v) => { headers[k.toLowerCase()] = v }),
    status: vi.fn((code) => { res.statusCode = code; return res }),
    json: vi.fn((data) => { res.body = data; return res }),
    end: vi.fn(() => { res.ended = true; return res }),
  }
  return res
}

function createReq({ method = 'POST', body = {}, headers = {} } = {}) {
  return {
    method,
    body,
    headers: {
      host: 'forages.cv',
      origin: 'https://forages.cv',
      ...headers,
    },
    socket: { remoteAddress: '203.0.113.10' },
  }
}

const VALID_HTML = `
  <html><head>
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Recipe",
        "name": "Quick Chickpea Curry",
        "recipeYield": "4",
        "totalTime": "PT25M",
        "recipeIngredient": ["1 can chickpeas", "1 onion"],
        "recipeInstructions": [{ "@type": "HowToStep", "text": "Simmer together for 15 minutes." }]
      }
    </script>
  </head></html>
`

describe('POST /api/import-recipe', () => {
  it('handles OPTIONS preflight with 204 and rejects unsupported methods with 405', async () => {
    const handler = createImportRecipeHandler({ authenticate: vi.fn(), fetchPage: vi.fn() })

    const optRes = createMockRes()
    await handler(createReq({ method: 'OPTIONS' }), optRes)
    expect(optRes.statusCode).toBe(204)

    const getRes = createMockRes()
    await handler(createReq({ method: 'GET' }), getRes)
    expect(getRes.statusCode).toBe(405)
    expect(getRes.headers.allow).toBe('POST, OPTIONS')
  })

  it('rejects unauthenticated requests with 401 and WWW-Authenticate header', async () => {
    const handler = createImportRecipeHandler({
      authenticate: vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        error: 'unauthorized',
        message: 'Missing token',
      }),
      fetchPage: vi.fn(),
    })

    const res = createMockRes()
    await handler(createReq({ body: { url: 'https://example.com/recipe' } }), res)
    expect(res.statusCode).toBe(401)
    expect(res.headers['www-authenticate']).toContain('Bearer')
  })

  it('rate-limits authenticated users to 10 requests per minute', async () => {
    let now = 1_000
    const handler = createImportRecipeHandler({
      authenticate: vi.fn().mockResolvedValue({ ok: true, user: { id: 'user-1' } }),
      fetchPage: vi.fn().mockResolvedValue({ html: VALID_HTML, finalUrl: 'https://example.com/curry' }),
      userLimiter: createRateLimiter({ maxRequests: 10, windowMs: 60_000, now: () => now }),
    })

    for (let i = 0; i < 10; i++) {
      const res = createMockRes()
      await handler(createReq({ body: { url: 'https://example.com/curry' } }), res)
      expect(res.statusCode).toBe(200)
    }

    const blockedRes = createMockRes()
    await handler(createReq({ body: { url: 'https://example.com/curry' } }), blockedRes)
    expect(blockedRes.statusCode).toBe(429)
    expect(blockedRes.body.error).toBe('rate_limited')
    expect(blockedRes.headers['retry-after']).toBeTruthy()
  })

  it('returns 400 when url is missing and 200 with extracted recipe on success', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ html: VALID_HTML, finalUrl: 'https://www.example.com/curry' })
    const handler = createImportRecipeHandler({
      authenticate: vi.fn().mockResolvedValue({ ok: true, user: { id: 'user-2' } }),
      fetchPage,
    })

    const badRes = createMockRes()
    await handler(createReq({ body: {} }), badRes)
    expect(badRes.statusCode).toBe(400)
    expect(fetchPage).not.toHaveBeenCalled()

    const okRes = createMockRes()
    await handler(createReq({ body: { url: 'https://www.example.com/curry' } }), okRes)
    expect(okRes.statusCode).toBe(200)
    expect(okRes.body.recipe.title).toBe('Quick Chickpea Curry')
    expect(okRes.body.recipe.sourceDomain).toBe('example.com')
    expect(okRes.headers['cache-control']).toBe('no-store')
    expect(okRes.headers.vary).toBe('Origin, Authorization')
  })

  it('caps concurrent unauthenticated bursts at authFailLimiter maxRequests', async () => {
    const authSpy = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15))
      return { ok: false, status: 401, error: 'unauthorized', message: 'Invalid token' }
    })
    const handler = createImportRecipeHandler({
      authenticate: authSpy,
      fetchPage: vi.fn(),
      authFailLimiter: createRateLimiter({ maxRequests: 2, windowMs: 60_000 }),
    })

    const results = await Promise.all(
      Array.from({ length: 8 }, () => {
        const res = createMockRes()
        return handler(createReq({ body: { url: 'https://example.com/recipe' } }), res).then(() => res)
      }),
    )

    expect(authSpy).toHaveBeenCalledTimes(2)
    expect(results.filter((r) => r.statusCode === 401)).toHaveLength(2)
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(6)
  })

  it('passes through RecipeImportError status/code (e.g. 422 no_recipe_found or 400 blocked_url)', async () => {
    const handler = createImportRecipeHandler({
      authenticate: vi.fn().mockResolvedValue({ ok: true, user: { id: 'user-3' } }),
      fetchPage: vi.fn().mockRejectedValue(new RecipeImportError(422, 'no_recipe_found', 'No recipe found')),
    })

    const res = createMockRes()
    await handler(createReq({ body: { url: 'https://example.com/blog' } }), res)
    expect(res.statusCode).toBe(422)
    expect(res.body.error).toBe('no_recipe_found')
  })
})
