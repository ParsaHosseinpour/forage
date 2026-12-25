import { getClientIp } from './_lib/auth.js'
import { createRateLimiter } from './_lib/rateLimit.js'

const OPEN_FOOD_FACTS_ORIGIN = 'https://world.openfoodfacts.org'
const USER_AGENT = 'Forage/1.0 (forages.cv)'
const FIELDS = 'product_name,product_name_en,generic_name,quantity,brands,categories_tags,code'
const BARCODE_RE = /^\d{8,14}$/
const UPSTREAM_TIMEOUT_MS = 6_000

// Respect Open Food Facts API rate guidance (15 req/min/IP).
const DEFAULT_RATE_LIMIT = { maxRequests: 15, windowMs: 60_000 }

/**
 * Lightweight serverless proxy for Open Food Facts API v3 product lookups.
 * Validates 8-14 digit barcodes, sets Forage's User-Agent, rate-limits per IP,
 * and emits long CDN cache headers so repeat scans stay fast and polite.
 */
export function createBarcodeHandler({
  fetchImpl = fetch,
  limiter = createRateLimiter(DEFAULT_RATE_LIMIT),
  timeoutMs = UPSTREAM_TIMEOUT_MS,
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET')
      return res.status(405).json({
        error: 'method_not_allowed',
        message: 'Method not allowed. Use GET /api/barcode?code=<digits>.',
      })
    }

    const rawCode = extractCodeParam(req)
    const digits = rawCode.replace(/[\s-]+/g, '')
    if (!BARCODE_RE.test(digits)) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(400).json({
        error: 'invalid_barcode',
        message: 'Barcode must be 8 to 14 digits.',
      })
    }

    const clientIp = getClientIp(req)
    const gate = limiter.consume(clientIp)
    if (!gate.allowed) {
      res.setHeader('Retry-After', String(gate.retryAfterSec))
      res.setHeader('Cache-Control', 'no-store')
      return res.status(429).json({
        error: 'rate_limited',
        message: 'Too many barcode lookups. Please wait a moment and try again.',
      })
    }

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
        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
        return res.status(404).json({
          found: false,
          code: digits,
          error: 'not_found',
          message: 'No product found for this barcode.',
        })
      }

      if (upstream.status === 429 || upstream.status >= 500) {
        res.setHeader('Cache-Control', 'no-store')
        return res.status(503).json({
          found: false,
          code: digits,
          error: 'upstream_unavailable',
          message: 'Barcode lookup is temporarily unavailable. Try again or add it manually.',
        })
      }

      if (!upstream.ok) {
        res.setHeader('Cache-Control', 'no-store')
        return res.status(503).json({
          found: false,
          code: digits,
          error: 'upstream_unavailable',
          message: 'Barcode lookup is temporarily unavailable. Try again or add it manually.',
        })
      }

      const data = await upstream.json()
      const product = data?.product
      const productName = typeof product?.product_name === 'string' ? product.product_name.trim() : ''
      const productNameEn = typeof product?.product_name_en === 'string' ? product.product_name_en.trim() : ''
      const genericName = typeof product?.generic_name === 'string' ? product.generic_name.trim() : ''
      const effectiveName = productName || productNameEn || genericName

      if (data?.status === 'failure' || !effectiveName) {
        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
        return res.status(404).json({
          found: false,
          code: digits,
          error: 'not_found',
          message: 'No product found for this barcode.',
        })
      }

      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800')
      return res.status(200).json({
        found: true,
        product: {
          code: String(product.code || digits).trim(),
          product_name: effectiveName,
          ...(productNameEn ? { product_name_en: productNameEn } : {}),
          ...(genericName ? { generic_name: genericName } : {}),
          quantity: typeof product.quantity === 'string' ? product.quantity.trim() : '',
          brands: typeof product.brands === 'string' ? product.brands.trim() : '',
          categories_tags: Array.isArray(product.categories_tags)
            ? product.categories_tags.filter((t) => typeof t === 'string')
            : [],
        },
      })
    } catch {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(503).json({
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
