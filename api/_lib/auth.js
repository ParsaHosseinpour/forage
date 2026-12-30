import { createClient } from '@supabase/supabase-js'

const DEFAULT_ORIGIN = 'https://forages.cv'
const TRUSTED_EXACT_ORIGINS = new Set([
  'https://forages.cv',
  'https://www.forages.cv',
  'https://claude.ai',
  'https://chatgpt.com',
  'https://chat.openai.com',
])

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim()
  return { url, anonKey, configured: Boolean(url && anonKey) }
}

function getExtraAllowedOrigins() {
  const raw = process.env.ALLOWED_MCP_ORIGINS || ''
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  )
}

function isLocalhostOrigin(origin) {
  if (process.env.VERCEL_ENV === 'production') return false
  try {
    const u = new URL(origin)
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
  } catch {
    return false
  }
}

function isSameHostOrigin(origin, req) {
  const host = (req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim()
  if (!host) return false
  try {
    const u = new URL(origin)
    return u.host.toLowerCase() === host.toLowerCase()
  } catch {
    return false
  }
}

function isVercelPreviewOrigin(origin) {
  try {
    const u = new URL(origin)
    if (u.protocol !== 'https:') return false
    const allowedHosts = [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ]
      .map((h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, ''))
      .filter(Boolean)
    return allowedHosts.includes(u.hostname.toLowerCase())
  } catch {
    return false
  }
}

export function getClientIp(req) {
  const realIp = String(req?.headers?.['x-real-ip'] || '').trim()
  if (realIp) return realIp
  const vercelFwd = String(req?.headers?.['x-vercel-forwarded-for'] || '').split(',')[0].trim()
  if (vercelFwd) return vercelFwd
  const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim()
  if (xff) return xff
  return String(req?.socket?.remoteAddress || 'unknown').trim()
}

/**
 * Validates the Origin header to protect browser-based clients from DNS rebinding
 * and cross-site request abuse. Server-to-server MCP clients omit Origin.
 */
export function isAllowedOrigin(origin, req) {
  if (!origin) return true
  const normalized = String(origin).trim().replace(/\/+$/, '')
  if (!normalized) return true
  if (TRUSTED_EXACT_ORIGINS.has(normalized)) return true
  if (getExtraAllowedOrigins().has(normalized)) return true
  if (isLocalhostOrigin(normalized)) return true
  if (isSameHostOrigin(normalized, req)) return true
  if (isVercelPreviewOrigin(normalized)) return true
  return false
}

export function applyCorsHeaders(res, req) {
  const origin = req?.headers?.origin
  if (origin && isAllowedOrigin(origin, req)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version')
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Retry-After')
  res.setHeader('Cache-Control', 'no-store')
}

/** Public origin used in WWW-Authenticate and OAuth protected resource metadata. */
export function getPublicOrigin(req) {
  const explicit = (process.env.MCP_PUBLIC_ORIGIN || '').trim().replace(/\/+$/, '')
  if (explicit) return explicit

  const host = (req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim()
  if (host) {
    const rawProto = (req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
    const protoHeader = (rawProto === 'http' || rawProto === 'https') ? rawProto : ''
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)
    const proto = protoHeader || (isLocal ? 'http' : 'https')
    if (isLocal || host === 'forages.cv' || host === 'www.forages.cv' || host.endsWith('.vercel.app')) {
      return `${proto}://${host}`
    }
  }
  return DEFAULT_ORIGIN
}

export function getResourceMetadataUrl(req) {
  return `${getPublicOrigin(req)}/.well-known/oauth-protected-resource/api/mcp`
}

export function buildWwwAuthenticate(req, errorCode, description) {
  const parts = [
    'realm="Forage MCP"',
    `resource_metadata="${getResourceMetadataUrl(req)}"`,
  ]
  if (errorCode) parts.push(`error="${errorCode}"`)
  if (description) parts.push(`error_description="${String(description).replace(/"/g, "'")}"`)
  return `Bearer ${parts.join(', ')}`
}

export function extractBearerToken(req) {
  const header = req?.headers?.authorization || req?.headers?.Authorization
  if (typeof header !== 'string') return null
  const match = header.match(/^Bearer\s+([^\s]+)$/i)
  if (!match) return null
  const token = match[1].trim()
  // Reject absurdly long or non-printable tokens before hitting Supabase Auth.
  if (!token || token.length > 4096 || /[^\x21-\x7e]/.test(token)) return null
  return token
}

/**
 * Authenticates an MCP request using a Supabase Auth / OAuth 2.1 Bearer JWT
 * and returns a per-request Supabase client scoped to that user's token so
 * Postgres Row Level Security (RLS) enforces strict per-user isolation.
 * Never uses a service-role key.
 */
export async function authenticateRequest(req, { createClientImpl = createClient, config } = {}) {
  const { url, anonKey, configured } = config ?? getSupabaseConfig()
  if (!configured) {
    return {
      ok: false,
      status: 500,
      error: 'server_misconfigured',
      message: 'Supabase URL or anon key is not configured on the server.',
    }
  }

  const token = extractBearerToken(req)
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'missing_token',
      message: 'Missing Authorization: Bearer token.',
      wwwAuthenticate: buildWwwAuthenticate(req),
    }
  }

  const supabase = createClientImpl(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })

  try {
    const { data, error } = await supabase.auth.getUser(token)
    if (error || !data?.user?.id) {
      return {
        ok: false,
        status: 401,
        error: 'invalid_token',
        message: 'Invalid or expired Bearer token.',
        wwwAuthenticate: buildWwwAuthenticate(req, 'invalid_token', 'The access token is invalid or expired.'),
      }
    }
    return { ok: true, user: data.user, supabase, token }
  } catch {
    return {
      ok: false,
      status: 401,
      error: 'invalid_token',
      message: 'Could not verify Bearer token with Supabase Auth.',
      wwwAuthenticate: buildWwwAuthenticate(req, 'invalid_token', 'Could not verify the access token.'),
    }
  }
}
