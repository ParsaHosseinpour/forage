/**
 * Lightweight, memory-bounded sliding-window rate limiter for Vercel serverless
 * functions ($0 extra infra). Protects warm instances from burst loops and auth
 * flooding. For distributed edge-level enforcement across cold starts, pair
 * this with Vercel Firewall rate limiting.
 */
export function createRateLimiter({ maxRequests, windowMs, maxKeys = 5_000 }) {
  const buckets = new Map()
  let nextTicket = 1

  const normalizeEntry = (entry) => (typeof entry === 'number' ? { t: entry, id: 0 } : entry)

  const prune = (now) => {
    const cutoff = now - windowMs
    for (const [key, entries] of buckets) {
      const fresh = entries.map(normalizeEntry).filter((e) => e.t > cutoff)
      if (fresh.length === 0) buckets.delete(key)
      else buckets.set(key, fresh)
    }
    // Hard memory cap if an attacker rotates thousands of keys in one window.
    while (buckets.size > maxKeys) {
      const oldestKey = buckets.keys().next().value
      buckets.delete(oldestKey)
    }
  }

  return {
    /** Records an event only if allowed; returns { allowed, remaining, retryAfterSec, ticket }. */
    consume(key, now = Date.now()) {
      const safeKey = String(key || 'unknown').slice(0, 128)
      const cutoff = now - windowMs
      const prev = buckets.get(safeKey) || []
      const fresh = prev.map(normalizeEntry).filter((e) => e.t > cutoff)

      if (fresh.length >= maxRequests) {
        const retryAfterMs = Math.max(1_000, fresh[0].t + windowMs - now)
        buckets.set(safeKey, fresh)
        return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(retryAfterMs / 1_000), ticket: null }
      }

      const ticket = nextTicket++
      fresh.push({ t: now, id: ticket })
      buckets.delete(safeKey) // move to end (LRU-ish insertion order)
      buckets.set(safeKey, fresh)

      if (buckets.size > maxKeys) prune(now)

      return { allowed: true, remaining: Math.max(0, maxRequests - fresh.length), retryAfterSec: 0, ticket }
    },

    /** Refunds a previously reserved slot (e.g. after authentication succeeds). */
    release(key, ticket) {
      if (!ticket) return
      const safeKey = String(key || 'unknown').slice(0, 128)
      const prev = buckets.get(safeKey)
      if (!prev) return
      const next = prev.filter((e) => normalizeEntry(e).id !== ticket)
      if (next.length === 0) buckets.delete(safeKey)
      else buckets.set(safeKey, next)
    },

    /** Checks whether `key` is already at/over the limit without consuming a slot. */
    check(key, now = Date.now()) {
      const safeKey = String(key || 'unknown').slice(0, 128)
      const cutoff = now - windowMs
      const prev = buckets.get(safeKey)
      if (!prev) return { allowed: true, remaining: maxRequests, retryAfterSec: 0 }
      const fresh = prev.map(normalizeEntry).filter((e) => e.t > cutoff)
      if (fresh.length === 0) {
        buckets.delete(safeKey)
        return { allowed: true, remaining: maxRequests, retryAfterSec: 0 }
      }
      if (fresh.length >= maxRequests) {
        const retryAfterMs = Math.max(1_000, fresh[0].t + windowMs - now)
        return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(retryAfterMs / 1_000) }
      }
      return { allowed: true, remaining: maxRequests - fresh.length, retryAfterSec: 0 }
    },

    reset() {
      buckets.clear()
    },
  }
}
