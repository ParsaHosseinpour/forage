import { authenticateRequest, getClientIp } from './_lib/auth.js'
import {
  FOUND_TTL_MS,
  NOT_FOUND_TTL_MS,
  createBarcodeCacheClient,
  rowToProduct,
  sanitizeCachePayload,
} from './_lib/barcodeCache.js'
import { createRateLimiter } from './_lib/rateLimit.js'

const OPEN_FOOD_FACTS_ORIGIN = 'https://world.openfoodfacts.org'
const USER_AGENT = 'Forage/1.0 (forages.cv)'
// Fetch the full field set shared with Forage Check so cache misses from
// either app populate `public.product_nutrition_cache` for both apps.
const FIELDS = [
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
const BARCODE_RE = /^\d{8,14}$/
const UPSTREAM_TIMEOUT_MS = 6_000
const MAX_OFF_RESPONSE_BYTES = 1_048_576 // 1 MB
const UPSTREAM_BUCKET = 'off-upstream'

// Three-tier rate limiting:
//   - Per-user total requests (generous so scanning cached staples stays instant)
//   - Per-user cache misses (strict 6/min so one account cannot exhaust the shared OFF budget)
//   - Global upstream Open Food Facts budget (strictly 15 req/min on actual cache misses)
const DEFAULT_USER_RATE_LIMIT = { maxRequests: 60, windowMs: 60_000 }
const DEFAULT_USER_MISS_LIMIT = { maxRequests: 6, windowMs: 60_000 }
const DEFAULT_UPSTREAM_RATE_LIMIT = { maxRequests: 15, windowMs: 60_000 }
const DEFAULT_AUTH_FAIL_LIMIT = { maxRequests: 20, windowMs: 60_000 }

async function readJsonCapped(response, maxBytes, controller) {
  const lenHeader = response.headers?.get?.('content-length')
  if (lenHeader) {
    const declared = Number(lenHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error('Upstream response too large')
    }
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    throw new Error('Upstream response body unavailable')
  }

  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        controller.abort()
        throw new Error('Upstream response too large')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock?.()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(merged)
  return JSON.parse(text)
}

/**
 * Authenticated serverless proxy for Open Food Facts API v3 product lookups,
 * backed by the shared Supabase `public.product_nutrition_cache` table
 * (shared with companion app Forage Check).
 *
 * Cache behavior:
 *   - `found` entries live 30 days and are served stale if OFF fails / 429s
 *   - `not_found` entries live 7 days to avoid repeated 404 lookups
 *   - `X-Forage-Cache`: hit | negative-hit | stale | miss | bypass
 *   - `Cache-Control: private, max-age=3600` (hits) / `private, max-age=300` (negative/stale/not_found)
 */
export function createBarcodeHandler({
  authenticate = authenticateRequest,
  cache = undefined, // undefined -> lazy-create from SUPABASE_SERVICE_ROLE_KEY; null -> bypass
  fetchImpl = fetch,
  userLimiter = createRateLimiter(DEFAULT_USER_RATE_LIMIT),
  userMissLimiter = createRateLimiter(DEFAULT_USER_MISS_LIMIT),
  upstreamLimiter = createRateLimiter(DEFAULT_UPSTREAM_RATE_LIMIT),
  authFailLimiter = createRateLimiter(DEFAULT_AUTH_FAIL_LIMIT),
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  maxResponseBytes = MAX_OFF_RESPONSE_BYTES,
  now = () => Date.now(),
} = {}) {
  let resolvedCache = cache
  const getCache = () => {
    if (resolvedCache === undefined) {
      resolvedCache = createBarcodeCacheClient({ now })
    }
    return resolvedCache
  }

  return async function handler(req, res) {
    res.setHeader('Vary', 'Authorization')

    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET')
      res.setHeader('Cache-Control', 'no-store')
      return res.status(405).json({
        error: 'method_not_allowed',
        message: 'Method not allowed. Use GET /api/barcode?code=<digits>.',
      })
    }

    const clientIp = getClientIp(req)
    // Reserve synchronously before awaiting authenticate() so concurrent bursts cannot bypass the cap.
    const authGate = authFailLimiter.consume(clientIp, now())
    if (!authGate.allowed) {
      res.setHeader('Retry-After', String(authGate.retryAfterSec))
      res.setHeader('Cache-Control', 'no-store')
      return res.status(429).json({
        error: 'rate_limited',
        message: 'Too many failed authentication attempts. Please wait and try again.',
      })
    }

    let auth
    try {
      auth = await authenticate(req)
    } catch (err) {
      authFailLimiter.release?.(clientIp, authGate.ticket)
      throw err
    }
    if (!auth.ok) {
      if (auth.status === 401) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="Forage"')
      } else {
        authFailLimiter.release?.(clientIp, authGate.ticket)
      }
      res.setHeader('Cache-Control', 'no-store')
      return res.status(auth.status).json({
        error: auth.error,
        message: auth.status === 401 ? 'Please sign in to look up barcodes.' : auth.message,
      })
    }
    authFailLimiter.release?.(clientIp, authGate.ticket)

    const rawCode = extractCodeParam(req)
    const digits = rawCode.replace(/[\s-]+/g, '')
    if (!BARCODE_RE.test(digits)) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(400).json({
        error: 'invalid_barcode',
        message: 'Barcode must be 8 to 14 digits.',
      })
    }

    // Tier 1: generous per-user request cap (cache hits stay snappy).
    const userKey = auth.user?.id || clientIp
    const userGate = userLimiter.consume(userKey, now())
    if (!userGate.allowed) {
      res.setHeader('Retry-After', String(userGate.retryAfterSec))
      res.setHeader('Cache-Control', 'no-store')
      return res.status(429).json({
        error: 'rate_limited',
        message: 'Too many barcode lookups. Please wait a moment and try again.',
      })
    }

    // Layer 2: shared Supabase Postgres cache (zero OFF calls on fresh hit/miss).
    const cacheClient = getCache()
    let staleProduct = null
    if (cacheClient) {
      const cached = await cacheClient.read(digits)
      if (cached) {
        const expiresMs = Date.parse(cached.expires_at || '')
        const isFresh = Number.isFinite(expiresMs) && expiresMs > now()
        if (cached.status === 'found') {
          const product = rowToProduct(cached)
          if (product && isFresh) {
            await cacheClient.touchHit(digits)
            res.setHeader('X-Forage-Cache', 'hit')
            res.setHeader('Cache-Control', 'private, max-age=3600')
            return res.status(200).json({ found: true, product })
          }
          if (product) staleProduct = product
        } else if (cached.status === 'not_found' && isFresh) {
          await cacheClient.touchHit(digits)
          res.setHeader('X-Forage-Cache', 'negative-hit')
          res.setHeader('Cache-Control', 'private, max-age=300')
          return res.status(404).json({
            found: false,
            code: digits,
            error: 'not_found',
            message: 'No product found for this barcode.',
          })
        }
      }
    }

    const cacheStatusHeader = cacheClient ? 'miss' : 'bypass'

    const serveStaleOrFail = (status, body) => {
      if (staleProduct) {
        res.setHeader('X-Forage-Cache', 'stale')
        res.setHeader('Cache-Control', 'private, max-age=300')
        return res.status(200).json({ found: true, product: staleProduct })
      }
      res.setHeader('X-Forage-Cache', cacheStatusHeader)
      res.setHeader('Cache-Control', 'no-store')
      return res.status(status).json(body)
    }

    // Tier 2: strict per-user cache-miss cap (6 req/min/user) ahead of the shared upstream pool.
    const userMissGate = userMissLimiter.consume(userKey, now())
    if (!userMissGate.allowed) {
      if (!staleProduct) {
        res.setHeader('Retry-After', String(userMissGate.retryAfterSec))
      }
      return serveStaleOrFail(429, {
        found: false,
        code: digits,
        error: 'rate_limited',
        message: 'Too many new barcode lookups. Please wait a minute and try again.',
      })
    }

    // Tier 3: strict global upstream Open Food Facts budget (15 req/min on actual misses only).
    const upstreamGate = upstreamLimiter.consume(UPSTREAM_BUCKET, now())
    if (!upstreamGate.allowed) {
      if (!staleProduct) {
        res.setHeader('Retry-After', String(upstreamGate.retryAfterSec))
      }
      return serveStaleOrFail(429, {
        found: false,
        code: digits,
        error: 'rate_limited',
        message: 'Barcode lookup is temporarily busy. Please wait a moment and try again.',
      })
    }

    // Layer 3: Open Food Facts API v3 lookup.
    const url = `${OPEN_FOOD_FACTS_ORIGIN}/api/v3/product/${encodeURIComponent(digits)}?fields=${FIELDS}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const upstream = await fetchImpl(url, {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      })

      if (upstream.status === 404) {
        if (cacheClient) await cacheClient.writeNotFound(digits, NOT_FOUND_TTL_MS)
        res.setHeader('X-Forage-Cache', cacheStatusHeader)
        res.setHeader('Cache-Control', 'private, max-age=300')
        return res.status(404).json({
          found: false,
          code: digits,
          error: 'not_found',
          message: 'No product found for this barcode.',
        })
      }

      if (upstream.status === 429 || upstream.status >= 500 || !upstream.ok) {
        return serveStaleOrFail(503, {
          found: false,
          code: digits,
          error: 'upstream_unavailable',
          message: 'Barcode lookup is temporarily unavailable. Try again or add it manually.',
        })
      }

      const data = await readJsonCapped(upstream, maxResponseBytes, controller)
      const cachePayload = data?.status === 'failure'
        ? null
        : sanitizeCachePayload(data?.product, digits)

      if (!cachePayload) {
        if (cacheClient) await cacheClient.writeNotFound(digits, NOT_FOUND_TTL_MS)
        res.setHeader('X-Forage-Cache', cacheStatusHeader)
        res.setHeader('Cache-Control', 'private, max-age=300')
        return res.status(404).json({
          found: false,
          code: digits,
          error: 'not_found',
          message: 'No product found for this barcode.',
        })
      }

      if (cacheClient) await cacheClient.writeFound(digits, cachePayload, FOUND_TTL_MS)

      const responseProduct = rowToProduct(cachePayload)
      res.setHeader('X-Forage-Cache', cacheStatusHeader)
      res.setHeader('Cache-Control', 'private, max-age=3600')
      return res.status(200).json({ found: true, product: responseProduct })
    } catch {
      return serveStaleOrFail(503, {
        found: false,
        code: digits,
        error: 'upstream_unavailable',
        message: 'Barcode lookup is temporarily unavailable. Try again or add it manually.',
      })
    } finally {
      clearTimeout(timer)
    }
  }
}

function extractCodeParam(req) {
  if (req?.query && req.query.code != null) {
    return Array.isArray(req.query.code) ? String(req.query.code[0] ?? '') : String(req.query.code)
  }
  const rawUrl = String(req?.url || '')
  if (!rawUrl.includes('?')) return ''
  try {
    const u = new URL(rawUrl, 'http://localhost')
    return u.searchParams.get('code') || ''
  } catch {
    return ''
  }
}

export default createBarcodeHandler()
