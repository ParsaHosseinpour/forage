import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { applyCorsHeaders, authenticateRequest, getClientIp, isAllowedOrigin } from './_lib/auth.js'
import { createRateLimiter } from './_lib/rateLimit.js'
import { registerForageTools } from './_lib/tools.js'

const MAX_BODY_BYTES = 1_048_576 // 1 MB
const DEFAULT_USER_RATE_LIMIT = { maxRequests: 60, windowMs: 60_000 }
const DEFAULT_AUTH_FAIL_LIMIT = { maxRequests: 20, windowMs: 60_000 }

function ensureJsonAcceptHeader(req) {
  const current = String(req.headers?.accept || '')
  const parts = current
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const lower = parts.map((p) => p.toLowerCase())
  const hasJson = lower.some((p) => p.startsWith('application/json'))
  const hasSse = lower.some((p) => p.startsWith('text/event-stream'))
  if (hasJson && hasSse) return
  if (!hasJson) parts.push('application/json')
  if (!hasSse) parts.push('text/event-stream')
  const next = parts.join(', ')
  req.headers.accept = next
  if (Array.isArray(req.rawHeaders)) {
    const cleaned = []
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      if (String(req.rawHeaders[i]).toLowerCase() !== 'accept') {
        cleaned.push(req.rawHeaders[i], req.rawHeaders[i + 1])
      }
    }
    cleaned.push('Accept', next)
    req.rawHeaders.length = 0
    req.rawHeaders.push(...cleaned)
  }
}

async function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return JSON.parse(req.body)
    return req.body
  }
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > MAX_BODY_BYTES) {
      const err = new Error('Request body too large')
      err.status = 413
      throw err
    }
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  return raw ? JSON.parse(raw) : undefined
}

export function createForageMcpServer(context) {
  const server = new McpServer({
    name: 'forage',
    version: '1.0.0',
  })
  registerForageTools(server, context)
  return server
}

/**
 * Stateless Streamable HTTP MCP server endpoint for Forage (POST /api/mcp).
 * Authenticates every request independently using the caller's Supabase JWT
 * so Postgres Row Level Security (RLS) isolates every user's data strictly.
 */
export function createMcpHandler({
  authenticate = authenticateRequest,
  userLimiter = createRateLimiter(DEFAULT_USER_RATE_LIMIT),
  authFailLimiter = createRateLimiter(DEFAULT_AUTH_FAIL_LIMIT),
} = {}) {
  return async function handler(req, res) {
    const origin = req.headers?.origin
    if (origin && !isAllowedOrigin(origin, req)) {
      return res.status(403).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Forbidden origin.' },
        id: null,
      })
    }

    applyCorsHeaders(res, req)

    if (req.method === 'OPTIONS') {
      return res.status(204).end()
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS')
      return res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed. Use POST for stateless MCP requests.' },
        id: null,
      })
    }

    const clientIp = getClientIp(req)
    // Reserve synchronously before awaiting authenticate() so concurrent bursts cannot bypass the cap.
    const ipGate = authFailLimiter.consume(clientIp)
    if (!ipGate.allowed) {
      res.setHeader('Retry-After', String(ipGate.retryAfterSec))
      return res.status(429).json({
        error: 'rate_limited',
        error_description: 'Too many failed authentication attempts. Please wait and try again.',
      })
    }

    let auth
    try {
      auth = await authenticate(req)
    } catch (err) {
      authFailLimiter.release?.(clientIp, ipGate.ticket)
      throw err
    }
    if (!auth.ok) {
      if (auth.status !== 401) authFailLimiter.release?.(clientIp, ipGate.ticket)
      if (auth.wwwAuthenticate) {
        res.setHeader('WWW-Authenticate', auth.wwwAuthenticate)
      }
      return res.status(auth.status).json({
        error: auth.error,
        error_description: auth.message,
      })
    }
    authFailLimiter.release?.(clientIp, ipGate.ticket)

    const userGate = userLimiter.consume(auth.user?.id || clientIp)
    if (!userGate.allowed) {
      res.setHeader('Retry-After', String(userGate.retryAfterSec))
      return res.status(429).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Rate limit exceeded. Please wait before making more requests.' },
        id: null,
      })
    }

    let body
    try {
      body = await readJsonBody(req)
    } catch (err) {
      const status = err.status === 413 ? 413 : 400
      return res.status(status).json({
        jsonrpc: '2.0',
        error: { code: -32700, message: status === 413 ? 'Request body too large.' : 'Invalid JSON body.' },
        id: null,
      })
    }

    ensureJsonAcceptHeader(req)

    const server = createForageMcpServer({ supabase: auth.supabase, user: auth.user })
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })

    res.on?.('close', () => {
      transport.close().catch(() => {})
      server.close().catch(() => {})
    })

    try {
      await server.connect(transport)
      await transport.handleRequest(req, res, body)
    } catch {
      if (!res.headersSent) {
        return res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal server error.' },
          id: null,
        })
      }
    }
  }
}

export default createMcpHandler()
