import { applyCorsHeaders, getPublicOrigin, getSupabaseConfig } from './_lib/auth.js'

/**
 * RFC 9728 OAuth 2.1 Protected Resource Metadata endpoint.
 * Enables MCP clients (Claude, ChatGPT, MCP Inspector) to discover Supabase Auth
 * as the OAuth 2.1 authorization server for https://forages.cv/api/mcp.
 */
export default function handler(req, res) {
  applyCorsHeaders(res, req)

  if (req.method === 'OPTIONS') {
    return res.status(204).end()
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const { url: supabaseUrl, configured } = getSupabaseConfig()
  if (!configured) {
    return res.status(500).json({ error: 'Supabase is not configured on this server.' })
  }

  const origin = getPublicOrigin(req)
  return res.status(200).json({
    resource: `${origin}/api/mcp`,
    authorization_servers: [`${supabaseUrl}/auth/v1`],
    bearer_methods_supported: ['header'],
    scopes_supported: ['openid', 'email', 'profile'],
    resource_documentation: `${origin}/profile`,
  })
}
