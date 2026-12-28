/**
 * Lightweight health check endpoint (`GET /api/health`).
 * Returns `{ status: "ok", timestamp }` with zero secrets, PII, or DB queries.
 */
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: 'method_not_allowed' })
  }

  if (req.method === 'HEAD') {
    return res.status(200).end()
  }

  return res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  })
}
