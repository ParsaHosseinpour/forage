import { lookup as dnsLookup } from 'node:dns/promises'
import net from 'node:net'
import {
  cleanRecipeTitle,
  decodeHtmlEntities,
  estimateCookTime,
  parseInstructions,
} from '../../src/lib/recipeParsing.js'

export const MAX_REDIRECTS = 3
export const FETCH_TIMEOUT_MS = 6_000
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024 // 2 MB
const MAX_INGREDIENTS = 150
const MAX_INSTRUCTIONS = 100
const USER_AGENT = 'Forage/1.0 (+https://forages.cv; recipe-clipper)'

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa']
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export class RecipeImportError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'RecipeImportError'
    this.status = status
    this.code = code
  }
}

/** True when an IPv4 address (4 octets) belongs to any non-public range. */
function isBlockedIPv4Octets(a, b, c) {
  if (a === 0) return true                                // 0.0.0.0/8 ("this network")
  if (a === 10) return true                               // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true       // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true                              // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true                 // 169.254.0.0/16 (link-local / metadata)
  if (a === 172 && b >= 16 && b <= 31) return true        // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true // 192.0.0.0/24, TEST-NET-1
  if (a === 192 && b === 168) return true                 // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true    // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true     // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true      // TEST-NET-3
  if (a >= 224) return true                               // multicast (224/4) & reserved (240/4)
  return false
}

function expandIPv6(rawIp) {
  let ip = rawIp.toLowerCase().split('%')[0]
  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) to two hex groups.
  const v4Match = ip.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4Match) {
    const octets = v4Match.slice(1).map(Number)
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
    const g1 = ((octets[0] << 8) | octets[1]).toString(16)
    const g2 = ((octets[2] << 8) | octets[3]).toString(16)
    ip = ip.slice(0, v4Match.index) + `${g1}:${g2}`
  }

  const sides = ip.split('::')
  if (sides.length > 2) return null
  const left = sides[0] ? sides[0].split(':').filter(Boolean) : []
  const right = sides.length === 2 && sides[1] ? sides[1].split(':').filter(Boolean) : []
  const missing = 8 - (left.length + right.length)
  if (sides.length === 2 ? missing < 0 : missing !== 0) return null
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right]
  if (groups.length !== 8) return null
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN))
  if (nums.some((n) => Number.isNaN(n))) return null
  return nums
}

/** True when an IP string (v4 or v6) is loopback, private, link-local, or reserved. */
export function isPrivateOrReservedIp(rawIp) {
  const ip = String(rawIp || '').trim().replace(/^\[|\]$/g, '')
  const family = net.isIP(ip)
  if (family === 4) {
    const octets = ip.split('.').map(Number)
    return isBlockedIPv4Octets(octets[0], octets[1], octets[2], octets[3])
  }
  if (family === 6) {
    const g = expandIPv6(ip)
    if (!g) return true
    const allZeroFirst7 = g.slice(0, 7).every((x) => x === 0)
    if (allZeroFirst7 && (g[7] === 0 || g[7] === 1)) return true        // :: or ::1
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
      // ::ffff:0:0/96 IPv4-mapped IPv6
      return isBlockedIPv4Octets((g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff)
    }
    if (g[0] === 0x0064 && g[1] === 0xff9b) return true                  // NAT64
    if ((g[0] & 0xfe00) === 0xfc00) return true                          // fc00::/7 (unique local)
    if ((g[0] & 0xffc0) === 0xfe80) return true                          // fe80::/10 (link-local)
    if ((g[0] & 0xff00) === 0xff00) return true                          // ff00::/8 (multicast)
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true                  // documentation
    return false
  }
  return true
}

/** Reject obfuscated numeric/hex/octal IPv4 literals such as 2130706433 or 0x7f000001. */
function isSuspiciousNumericHost(hostname) {
  if (/^\d+$/.test(hostname)) return true
  if (/^0x[0-9a-f]+$/i.test(hostname)) return true
  const parts = hostname.split('.')
  if (parts.length <= 4 && parts.every((p) => /^(?:0x[0-9a-f]+|\d+)$/i.test(p))) {
    return true
  }
  return false
}

export function extractDomain(urlStr) {
  try {
    return new URL(urlStr).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

/**
 * Validate URL syntax and static host rules (before DNS lookup).
 * Throws RecipeImportError(400, ...) on unsafe or malformed URLs.
 */
export function parseAndValidateUrl(raw) {
  const input = String(raw || '').trim()
  if (!input || input.length > 2048) {
    throw new RecipeImportError(400, 'invalid_url', 'Please paste a valid recipe URL.')
  }

  let parsed
  try {
    parsed = new URL(input)
  } catch {
    throw new RecipeImportError(400, 'invalid_url', 'That doesn’t look like a valid URL. Include https://.')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new RecipeImportError(400, 'invalid_url', 'Only http:// and https:// recipe links are supported.')
  }

  if (parsed.username || parsed.password) {
    throw new RecipeImportError(400, 'blocked_url', 'URLs with embedded credentials are not allowed.')
  }

  const rawHost = parsed.hostname.toLowerCase().replace(/\.+$/, '')
  const unbracketed = rawHost.replace(/^\[|\]$/g, '')

  if (!unbracketed) {
    throw new RecipeImportError(400, 'invalid_url', 'Please paste a valid recipe URL.')
  }

  if (unbracketed === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => unbracketed.endsWith(s))) {
    throw new RecipeImportError(400, 'blocked_url', 'Local or private network URLs are not allowed.')
  }

  const ipFamily = net.isIP(unbracketed)
  if (ipFamily > 0) {
    if (isPrivateOrReservedIp(unbracketed)) {
      throw new RecipeImportError(400, 'blocked_url', 'Private or reserved IP addresses are not allowed.')
    }
    return parsed
  }

  if (isSuspiciousNumericHost(unbracketed)) {
    throw new RecipeImportError(400, 'blocked_url', 'Private or numeric IP URLs are not allowed.')
  }

  if (!unbracketed.includes('.')) {
    throw new RecipeImportError(400, 'blocked_url', 'Local hostnames are not allowed.')
  }

  return parsed
}

/** Validate both URL syntax and every resolved DNS address (SSRF guard). */
export async function assertPublicUrl(raw, { lookupImpl = dnsLookup } = {}) {
  const parsed = parseAndValidateUrl(raw)
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
  if (net.isIP(host) > 0) return parsed

  let records
  try {
    records = await lookupImpl(host, { all: true, verbatim: true })
  } catch {
    throw new RecipeImportError(422, 'unreachable_host', 'Could not reach that website. Check the link and try again.')
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new RecipeImportError(422, 'unreachable_host', 'Could not resolve that website address.')
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec?.address)) {
      throw new RecipeImportError(400, 'blocked_url', 'That link resolves to a private or blocked address.')
    }
  }

  return parsed
}

async function readBodyCapped(response, maxBytes, controller) {
  const lenHeader = response.headers?.get?.('content-length')
  if (lenHeader) {
    const declared = Number(lenHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new RecipeImportError(422, 'page_too_large', 'That page is too large to import.')
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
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
          throw new RecipeImportError(422, 'page_too_large', 'That page is too large to import.')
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
    return new TextDecoder('utf-8', { fatal: false }).decode(merged)
  }

  const text = await response.text()
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new RecipeImportError(422, 'page_too_large', 'That page is too large to import.')
  }
  return text
}

/**
 * Fetch an HTML page safely with SSRF checks on every redirect hop,
 * max 3 redirects, 6s timeout, HTML content-type check, and 2 MB cap.
 */
export async function fetchHtmlSafely(
  rawUrl,
  {
    fetchImpl = fetch,
    lookupImpl = dnsLookup,
    maxRedirects = MAX_REDIRECTS,
    timeoutMs = FETCH_TIMEOUT_MS,
    maxBytes = MAX_RESPONSE_BYTES,
  } = {},
) {
  let current = await assertPublicUrl(rawUrl, { lookupImpl })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      let res
      try {
        res = await fetchImpl(current.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        })
      } catch (err) {
        if (err instanceof RecipeImportError) throw err
        if (err?.name === 'AbortError') {
          throw new RecipeImportError(422, 'timeout', 'That website took too long to respond. Please try again.')
        }
        throw new RecipeImportError(422, 'fetch_failed', 'Could not load that page. Check the link or try another site.')
      }

      if (REDIRECT_STATUSES.has(res.status)) {
        const location = res.headers?.get?.('location')
        if (!location) {
          throw new RecipeImportError(422, 'invalid_redirect', 'The website returned an invalid redirect.')
        }
        if (hop >= maxRedirects) {
          throw new RecipeImportError(422, 'too_many_redirects', 'That link redirected too many times.')
        }
        let nextUrl
        try {
          nextUrl = new URL(location, current).toString()
        } catch {
          throw new RecipeImportError(422, 'invalid_redirect', 'The website returned an invalid redirect.')
        }
        current = await assertPublicUrl(nextUrl, { lookupImpl })
        continue
      }

      if (res.status === 401 || res.status === 403 || res.status === 429) {
        throw new RecipeImportError(
          422,
          'site_blocked',
          'This website blocks automated recipe reading. Try another recipe site.',
        )
      }

      if (res.status === 404 || res.status === 410) {
        throw new RecipeImportError(422, 'not_found', 'That recipe page could not be found (404).')
      }

      if (!res.ok) {
        throw new RecipeImportError(422, 'fetch_failed', `Could not read that page (HTTP ${res.status}).`)
      }

      const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase()
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        throw new RecipeImportError(422, 'not_html', 'That link does not point to an HTML recipe page.')
      }

      const html = await readBodyCapped(res, maxBytes, controller)
      return { html, finalUrl: current.toString() }
    }

    throw new RecipeImportError(422, 'too_many_redirects', 'That link redirected too many times.')
  } finally {
    clearTimeout(timer)
  }
}

// ── Schema.org / JSON-LD extraction ───────────────────────────────────────────

function stripHtmlTags(text) {
  return String(text || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
}

function cleanText(text) {
  return decodeHtmlEntities(stripHtmlTags(decodeHtmlEntities(String(text || ''))))
    .replace(/\s+/g, ' ')
    .trim()
}

/** Parse ISO 8601 duration strings like PT1H30M, PT45M, P1DT2H into minutes. */
export function parseIsoDurationMinutes(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.min(1440, Math.max(1, Math.round(value)))
  }
  if (typeof value !== 'string') return null
  const s = value.trim().toUpperCase()
  const match = s.match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/)
  if (!match) return null
  const days = match[1] ? Number(match[1]) : 0
  const hours = match[2] ? Number(match[2]) : 0
  const mins = match[3] ? Number(match[3]) : 0
  const secs = match[4] ? Number(match[4]) : 0
  const total = days * 1440 + hours * 60 + mins + secs / 60
  if (!Number.isFinite(total) || total <= 0) return null
  return Math.min(1440, Math.max(1, Math.round(total)))
}

function parseServings(recipeYield) {
  const candidates = Array.isArray(recipeYield) ? recipeYield : [recipeYield]
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return Math.min(100, Math.max(1, Math.round(val)))
    }
    if (typeof val === 'string') {
      const m = cleanText(val).match(/(\d{1,3})/)
      if (m) {
        const n = Number(m[1])
        if (n >= 1 && n <= 100) return n
      }
    }
  }
  return 4
}

function pickHttpsImage(imageField) {
  const queue = Array.isArray(imageField) ? imageField : [imageField]
  for (const item of queue) {
    const raw = typeof item === 'string'
      ? item
      : item && typeof item === 'object'
        ? item.url || item.contentUrl || ''
        : ''
    const trimmed = String(raw || '').trim()
    if (!trimmed) continue
    try {
      const u = new URL(trimmed)
      if (u.protocol === 'https:' && trimmed.length <= 2048) {
        return u.toString()
      }
    } catch {
      // Skip malformed image URLs.
    }
  }
  return null
}

function isRecipeType(node) {
  const t = node?.['@type']
  const list = Array.isArray(t) ? t : t ? [t] : []
  return list.some((entry) => {
    const s = String(entry || '').trim().toLowerCase()
    return s === 'recipe' || s.endsWith('/recipe') || s.endsWith(':recipe')
  })
}

function collectRecipeNodes(value, out = []) {
  if (!value || typeof value !== 'object') return out
  if (Array.isArray(value)) {
    for (const item of value) collectRecipeNodes(item, out)
    return out
  }
  if (isRecipeType(value)) out.push(value)
  if (Array.isArray(value['@graph'])) {
    collectRecipeNodes(value['@graph'], out)
  }
  // Occasionally embedded under mainEntity / itemListElement
  if (value.mainEntity && typeof value.mainEntity === 'object') {
    collectRecipeNodes(value.mainEntity, out)
  }
  return out
}

function extractInstructionSteps(raw, sectionPrefix = '') {
  if (!raw) return []
  const steps = []

  if (typeof raw === 'string') {
    const cleaned = decodeHtmlEntities(
      raw
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|li|div)>/gi, '\n')
        .replace(/<[^>]+>/g, ''),
    ).trim()
    const parsed = parseInstructions(cleaned)
    if (parsed.length > 0) {
      for (const s of parsed) {
        const text = cleanText(s.step)
        if (text) steps.push(sectionPrefix ? `${sectionPrefix}: ${text}` : text)
      }
    } else {
      // Fall back to line-splitting short single instructions (< 50 chars)
      for (const line of cleaned.split(/\n+/)) {
        const text = cleanText(line)
        if (text) steps.push(sectionPrefix ? `${sectionPrefix}: ${text}` : text)
      }
    }
    return steps
  }

  if (Array.isArray(raw)) {
    for (const item of raw) {
      steps.push(...extractInstructionSteps(item, sectionPrefix))
    }
    return steps
  }

  if (typeof raw === 'object') {
    const typeStr = String(raw['@type'] || '').toLowerCase()
    if (typeStr.includes('howtosection')) {
      const sectionName = cleanText(raw.name || '')
      const prefix = sectionName && !/^instructions?$/i.test(sectionName) ? sectionName : sectionPrefix
      if (raw.itemListElement) {
        steps.push(...extractInstructionSteps(raw.itemListElement, prefix))
      }
      return steps
    }

    const text = cleanText(raw.text || raw.description || raw.name || '')
    if (text) {
      steps.push(sectionPrefix ? `${sectionPrefix}: ${text}` : text)
    } else if (raw.itemListElement) {
      steps.push(...extractInstructionSteps(raw.itemListElement, sectionPrefix))
    }
  }

  return steps
}

function extractJsonLdBlocks(html) {
  const blocks = []
  const scriptRe = /<script\b[^>]*>/gi
  let match
  while ((match = scriptRe.exec(html)) !== null) {
    const openTag = match[0]
    if (!/\btype\s*=\s*["']?\s*application\/ld\+json\b/i.test(openTag)) continue
    const start = match.index + openTag.length
    const closeIdx = html.toLowerCase().indexOf('</script>', start)
    if (closeIdx === -1) continue
    let rawJson = html.slice(start, closeIdx).trim()
    rawJson = rawJson
      .replace(/^<!--\s*/, '')
      .replace(/\s*-->$/, '')
      .replace(/^<!\[CDATA\[/, '')
      .replace(/\]\]>$/, '')
      .trim()
    if (!rawJson) continue
    try {
      blocks.push(JSON.parse(rawJson))
    } catch {
      // Retry after removing unescaped ASCII control characters inside JSON strings.
      try {
        // eslint-disable-next-line no-control-regex
        blocks.push(JSON.parse(rawJson.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ')))
      } catch {
        // Skip malformed JSON-LD blocks silently.
      }
    }
  }
  return blocks
}

/**
 * Extract a normalized schema.org/Recipe preview object from HTML.
 * Throws RecipeImportError(422, 'no_recipe_found', ...) when absent or unusable.
 */
export function extractRecipeFromHtml(html, sourceUrl) {
  const blocks = extractJsonLdBlocks(String(html || ''))
  const nodes = []
  for (const block of blocks) collectRecipeNodes(block, nodes)

  if (nodes.length === 0) {
    throw new RecipeImportError(
      422,
      'no_recipe_found',
      'No readable recipe data (schema.org/Recipe) was found on that page.',
    )
  }

  // Pick the most complete Recipe node when a page embeds multiple.
  const ranked = nodes
    .map((node) => {
      const rawIngs = Array.isArray(node.recipeIngredient)
        ? node.recipeIngredient
        : Array.isArray(node.ingredients)
          ? node.ingredients
          : []
      const ingredients = rawIngs
        .map((line) => cleanText(typeof line === 'string' ? line : line?.text || ''))
        .filter(Boolean)
        .slice(0, MAX_INGREDIENTS)
      const instructions = extractInstructionSteps(node.recipeInstructions)
        .slice(0, MAX_INSTRUCTIONS)
      const score = (ingredients.length > 0 ? 100 : 0) + (instructions.length > 0 ? 100 : 0)
        + ingredients.length + instructions.length
      return { node, ingredients, instructions, score }
    })
    .sort((a, b) => b.score - a.score)

  const best = ranked[0]
  if (best.ingredients.length === 0 && best.instructions.length === 0) {
    throw new RecipeImportError(
      422,
      'no_recipe_found',
      'That page mentions a recipe, but its ingredients and steps could not be read.',
    )
  }

  const title = cleanRecipeTitle(cleanText(best.node.name || '')) || 'Imported recipe'
  const prepTime = parseIsoDurationMinutes(best.node.prepTime)
  const cookTime = parseIsoDurationMinutes(best.node.cookTime)
  const totalTime = parseIsoDurationMinutes(best.node.totalTime)
  const combined = prepTime != null || cookTime != null ? (prepTime ?? 0) + (cookTime ?? 0) : null
  const estimated = estimateCookTime(best.instructions)
  const readyInMinutes = totalTime ?? combined ?? estimated ?? null

  return {
    title: title.slice(0, 200),
    imageUrl: pickHttpsImage(best.node.image),
    servings: parseServings(best.node.recipeYield),
    prepTime,
    cookTime,
    totalTime,
    readyInMinutes: readyInMinutes != null ? Math.min(1440, Math.max(1, readyInMinutes)) : null,
    ingredients: best.ingredients,
    instructions: best.instructions,
    sourceUrl,
    sourceDomain: extractDomain(sourceUrl),
  }
}
