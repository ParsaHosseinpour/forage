import { describe, expect, it } from 'vitest'
import handler from './health.js'

function mockRes() {
  const headers = {}
  const res = {
    statusCode: 200,
    headers,
    body: undefined,
    ended: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v },
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    end() { this.ended = true; return this },
  }
  return res
}

describe('api/health', () => {
  it('returns 200 with status ok, ISO timestamp, and Cache-Control: no-store', () => {
    const res = mockRes()
    handler({ method: 'GET' }, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body.status).toBe('ok')
    expect(Number.isFinite(Date.parse(res.body.timestamp))).toBe(true)
    expect(Object.keys(res.body)).toEqual(['status', 'timestamp'])
  })

  it('supports HEAD and rejects unsupported methods with 405', () => {
    const headRes = mockRes()
    handler({ method: 'HEAD' }, headRes)
    expect(headRes.statusCode).toBe(200)
    expect(headRes.ended).toBe(true)

    const postRes = mockRes()
    handler({ method: 'POST' }, postRes)
    expect(postRes.statusCode).toBe(405)
    expect(postRes.headers.allow).toBe('GET, HEAD')
    expect(postRes.headers['cache-control']).toBe('no-store')
  })
})
