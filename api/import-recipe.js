import { applyCorsHeaders, authenticateRequest, getClientIp } from './_lib/auth.js'
import { createRateLimiter } from './_lib/rateLimit.js'
import {
  RecipeImportError,
  extractRecipeFromHtml,
  fetchHtmlSafely,
} from './_lib/recipeImport.js'

const DEFAULT_USER_RATE_LIMIT = { maxRequests: 10, windowMs: 60_000 }
const DEFAULT_AUTH_FAIL_LIMIT = { maxRequests: 20, windowMs: 60_000 }

async function readJsonBody(req) {
  if (req?.body && typeof req.body === 'object') return req.body
  if (typeof req?.body === 'string') {
    try {
      return JSON.parse(req.body)
    } catch {
      return null
    }
  }
  return new Promise((resolve) => {
    let raw = ''
    let tooLarge = false
    req.on?.('data', (chunk) => {
      raw += chunk
      if (raw.length > 16_384) {
        tooLarge = true
        req.destroy?.()
        resolve(null)
      }
    })
    req.on?.('end', () => {
      if (tooLarge || !raw) return resolve(null)
      try {
        resolve(JSON.parse(raw))
      } catch {
        resolve(null)
      }
    })
    req.on?.('error', () => resolve(null))
    if (!req?.on) resolve(null)
  })
}

/**
 * Authenticated serverless recipe clipper:
 *   POST /api/import-recipe  { url }
 *
 * Fetches an external recipe page safely (SSRF-guarded, max 3 redirects,
 * 6s timeout, 2 MB HTML cap) and extracts schema.org/Recipe JSON-LD for
 * user review before saving privately to `public.user_recipes`.
 */
export function createImportRecipeHandler({
  authenticate = authenticateRequest,
  fetchPage = fetchHtmlSafely,
  userLimiter = createRateLimiter(DEFAULT_USER_RATE_LIMIT),
  authFailLimiter = createRateLimiter(DEFAULT_AUTH_FAIL_LIMIT),
} = {}) {
  return async function handler(req, res) {
    applyCorsHeaders(res, req)
    res.setHeader('Vary', 'Origin, Authorization')
    res.setHeader('Cache-Control', 'no-store')

    if (req.method === 'OPTIONS') {
      return res.status(204).end()
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS')
      return res.status(405).json({
        error: 'method_not_allowed',
        message: 'Method not allowed. Use POST /api/import-recipe.',
      })
    }

    const clientIp = getClientIp(req)
    // Reserve synchronously before awaiting authenticate() so concurrent bursts cannot bypass the cap.
    const authGate = authFailLimiter.consume(clientIp)
    if (!authGate.allowed) {
      res.setHeader('Retry-After', String(authGate.retryAfterSec))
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
      return res.status(auth.status).json({
        error: auth.error,
        message: auth.status === 401 ? 'Please sign in to import recipes.' : auth.message,
      })
    }
    authFailLimiter.release?.(clientIp, authGate.ticket)

    const userGate = userLimiter.consume(auth.user?.id || clientIp)
    if (!userGate.allowed) {
      res.setHeader('Retry-After', String(userGate.retryAfterSec))
      return res.status(429).json({
        error: 'rate_limited',
        message: 'You’ve imported a lot of links in a minute. Please wait a moment and try again.',
      })
    }

    const body = await readJsonBody(req)
    const url = typeof body?.url === 'string' ? body.url.trim() : ''
    if (!url) {
      return res.status(400).json({
        error: 'invalid_url',
        message: 'Please paste a recipe URL.',
      })
    }

    try {
      const { html, finalUrl } = await fetchPage(url)
      const recipe = extractRecipeFromHtml(html, finalUrl)
      return res.status(200).json({ recipe })
    } catch (err) {
      if (err instanceof RecipeImportError) {
        return res.status(err.status).json({
          error: err.code,
          message: err.message,
        })
      }
      return res.status(422).json({
        error: 'import_failed',
        message: 'Could not import a recipe from that link. Try another site.',
      })
    }
  }
}

export default createImportRecipeHandler()
