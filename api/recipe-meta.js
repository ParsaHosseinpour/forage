import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { cleanRecipeTitle } from '../src/lib/recipeParsing.js'
import { getSupabaseConfig } from './_lib/auth.js'

const SITE_ORIGIN = 'https://forages.cv'
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-image.jpg`
const RECIPE_ID_RE = /^\d{1,12}$/
const FETCH_TIMEOUT_MS = 3_500

let cachedShellHtml = null

const FALLBACK_SHELL_HTML = `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Forage · Cook what is already in your fridge</title><meta name="description" content="Log what is in your fridge and Forage shows the recipes you can make now." /></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>`

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeImageUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed || trimmed.length > 2048) return ''
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' ? parsed.toString() : ''
  } catch {
    return ''
  }
}

export function buildRecipeMeta(row) {
  const id = String(row.id)
  const cleanTitle = cleanRecipeTitle(row.title) || String(row.title || '').trim() || `Recipe ${id}`
  const title = `${cleanTitle} · Forage`

  const parts = []
  if (row.cuisine) parts.push(`${String(row.cuisine).trim()} recipe`)
  else parts.push('Recipe')
  if (Number(row.cook_time) > 0) parts.push(`${Math.round(Number(row.cook_time))} min`)
  if (Number(row.servings) > 0) parts.push(`serves ${Math.round(Number(row.servings))}`)
  const tags = Array.isArray(row.tags)
    ? row.tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 2)
    : []
  if (tags.length > 0) parts.push(tags.join(', '))

  const description = `${cleanTitle} — ${parts.join(' · ')}. See which ingredients you already have and step-by-step instructions on Forage.`
  const canonicalUrl = `${SITE_ORIGIN}/r/${id}`
  const recipeImage = sanitizeImageUrl(row.image_url)
  const imageUrl = recipeImage || DEFAULT_OG_IMAGE
  const imageAlt = `${cleanTitle} on Forage`

  return {
    title,
    cleanTitle,
    description,
    canonicalUrl,
    imageUrl,
    imageAlt,
    isDefaultImage: !recipeImage,
  }
}

function stripTag(html, re) {
  return html.replace(re, '')
}

function replaceOrAppendBeforeHeadClose(html, re, tag) {
  if (re.test(html)) {
    return html.replace(re, () => tag)
  }
  return html.replace(/<\/head>/i, () => `    ${tag}\n  </head>`)
}

/**
 * Inject escaped recipe meta tags and self-referencing canonical URL into the
 * built SPA index.html shell. Uses replacer callbacks so `$` sequences inside
 * recipe titles/descriptions are never interpreted by String.prototype.replace.
 */
export function injectRecipeMeta(shellHtml, meta) {
  let html = String(shellHtml || FALLBACK_SHELL_HTML)

  const eTitle = escapeHtml(meta.title)
  const eDesc = escapeHtml(meta.description)
  const eCanonical = escapeHtml(meta.canonicalUrl)
  const eImage = escapeHtml(meta.imageUrl)
  const eAlt = escapeHtml(meta.imageAlt)

  // Always clear prior canonical, og:url, and robots tags to avoid duplicates.
  html = stripTag(html, /\s*<link\b[^>]*rel=["']canonical["'][^>]*\/?>/gi)
  html = stripTag(html, /\s*<meta\b[^>]*property=["']og:url["'][^>]*\/?>/gi)
  html = stripTag(html, /\s*<meta\b[^>]*name=["']robots["'][^>]*\/?>/gi)

  html = replaceOrAppendBeforeHeadClose(html, /<title>[\s\S]*?<\/title>/i, `<title>${eTitle}</title>`)
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*name=["']description["'][^>]*\/?>/i,
    `<meta name="description" content="${eDesc}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*property=["']og:title["'][^>]*\/?>/i,
    `<meta property="og:title" content="${eTitle}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*property=["']og:description["'][^>]*\/?>/i,
    `<meta property="og:description" content="${eDesc}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*property=["']og:image["'][^>]*\/?>/i,
    `<meta property="og:image" content="${eImage}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*property=["']og:image:alt["'][^>]*\/?>/i,
    `<meta property="og:image:alt" content="${eAlt}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*name=["']twitter:title["'][^>]*\/?>/i,
    `<meta name="twitter:title" content="${eTitle}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*name=["']twitter:description["'][^>]*\/?>/i,
    `<meta name="twitter:description" content="${eDesc}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*name=["']twitter:image["'][^>]*\/?>/i,
    `<meta name="twitter:image" content="${eImage}" />`,
  )
  html = replaceOrAppendBeforeHeadClose(
    html,
    /<meta\b[^>]*name=["']twitter:image:alt["'][^>]*\/?>/i,
    `<meta name="twitter:image:alt" content="${eAlt}" />`,
  )

  if (!meta.isDefaultImage) {
    html = stripTag(html, /\s*<meta\b[^>]*property=["']og:image:(?:type|width|height)["'][^>]*\/?>/gi)
  }

  const extras = [
    `<link rel="canonical" href="${eCanonical}" />`,
    `<meta property="og:url" content="${eCanonical}" />`,
  ].join('\n    ')

  return html.replace(/<\/head>/i, () => `    ${extras}\n  </head>`)
}

/** Return the SPA shell marked noindex with no canonical (used for missing/hidden /r/:id). */
export function injectNoIndex(shellHtml, title = 'Recipe not found · Forage') {
  let html = String(shellHtml || FALLBACK_SHELL_HTML)
  html = stripTag(html, /\s*<link\b[^>]*rel=["']canonical["'][^>]*\/?>/gi)
  html = stripTag(html, /\s*<meta\b[^>]*property=["']og:url["'][^>]*\/?>/gi)
  html = stripTag(html, /\s*<meta\b[^>]*name=["']robots["'][^>]*\/?>/gi)
  html = replaceOrAppendBeforeHeadClose(html, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`)
  return html.replace(/<\/head>/i, () => '    <meta name="robots" content="noindex, nofollow" />\n  </head>')
}

async function defaultLoadShellHtml({ fetchImpl = fetch } = {}) {
  if (cachedShellHtml) return cachedShellHtml

  try {
    const filePath = path.join(process.cwd(), 'dist', 'index.html')
    const content = await readFile(filePath, 'utf8')
    if (content && content.includes('</head>')) {
      cachedShellHtml = content
      return content
    }
  } catch {
    // Fall back to fetching static /index.html from the canonical origin.
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetchImpl(`${SITE_ORIGIN}/index.html`, {
      method: 'GET',
      headers: { Accept: 'text/html' },
      signal: controller.signal,
    })
    if (res.ok) {
      const content = await res.text()
      if (content && content.includes('</head>')) {
        cachedShellHtml = content
        return content
      }
    }
  } catch {
    // Fall through to minimal HTML shell.
  } finally {
    clearTimeout(timer)
  }

  return FALLBACK_SHELL_HTML
}

async function defaultFetchRecipeById(id, { config, fetchImpl = fetch } = {}) {
  const { url, anonKey, configured } = config ?? getSupabaseConfig()
  if (!configured) return { status: 'error' }

  const endpoint = `${url}/rest/v1/recipes?id=eq.${encodeURIComponent(id)}&select=id,title,image_url,cook_time,servings,cuisine,tags,quality_score&limit=1`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

  try {
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    })
    if (!res.ok) return { status: 'error' }
    const rows = await res.json()
    if (!Array.isArray(rows) || rows.length === 0) return { status: 'not_found' }
    return { status: 'ok', row: rows[0] }
  } catch {
    return { status: 'error' }
  } finally {
    clearTimeout(timer)
  }
}

function extractIdParam(req) {
  if (req?.query && req.query.id != null) {
    return String(Array.isArray(req.query.id) ? req.query.id[0] : req.query.id).trim()
  }
  const rawUrl = String(req?.url || '')
  if (!rawUrl.includes('?')) return ''
  try {
    return (new URL(rawUrl, 'http://localhost').searchParams.get('id') || '').trim()
  } catch {
    return ''
  }
}

function sendHtml(res, status, html) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  if (typeof res.send === 'function') return res.status(status).send(html)
  res.statusCode = status
  return res.end(html)
}

/**
 * Lightweight cached serverless meta injector for public `/r/:id` pages:
 * returns the built SPA shell with escaped recipe `<title>`, description,
 * `og:image`, and self-referencing `<link rel="canonical" href="https://forages.cv/r/:id">`.
 */
export function createRecipeMetaHandler({
  loadShell = defaultLoadShellHtml,
  fetchRecipe = defaultFetchRecipeById,
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      return res.status(405).end('Method Not Allowed')
    }

    const shellHtml = await loadShell()
    const id = extractIdParam(req)

    if (!RECIPE_ID_RE.test(id) || Number(id) <= 0) {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600')
      res.setHeader('X-Robots-Tag', 'noindex, nofollow')
      res.setHeader('X-Forage-Meta', 'not-found')
      return sendHtml(res, 404, injectNoIndex(shellHtml))
    }

    const result = await fetchRecipe(id)

    if (result.status === 'not_found') {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600')
      res.setHeader('X-Robots-Tag', 'noindex, nofollow')
      res.setHeader('X-Forage-Meta', 'not-found')
      return sendHtml(res, 404, injectNoIndex(shellHtml))
    }

    if (result.status === 'error' || !result.row) {
      // Transient backend error: keep the page indexable with its self-referencing
      // canonical and let client JS retry fetching the recipe cleanly.
      const canonicalUrl = `${SITE_ORIGIN}/r/${id}`
      let fallback = stripTag(shellHtml, /\s*<link\b[^>]*rel=["']canonical["'][^>]*\/?>/gi)
      fallback = stripTag(fallback, /\s*<meta\b[^>]*property=["']og:url["'][^>]*\/?>/gi)
      fallback = fallback.replace(
        /<\/head>/i,
        () => `    <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />\n    <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />\n  </head>`,
      )
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
      res.setHeader('X-Forage-Meta', 'fallback')
      return sendHtml(res, 200, fallback)
    }

    const row = result.row
    if (row.quality_score != null && Number(row.quality_score) <= 0) {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600')
      res.setHeader('X-Robots-Tag', 'noindex, nofollow')
      res.setHeader('X-Forage-Meta', 'hidden')
      return sendHtml(res, 404, injectNoIndex(shellHtml, 'Recipe unavailable · Forage'))
    }

    const meta = buildRecipeMeta(row)
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800')
    res.setHeader('X-Forage-Meta', 'hit')
    return sendHtml(res, 200, injectRecipeMeta(shellHtml, meta))
  }
}

export default createRecipeMetaHandler()
