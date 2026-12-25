/**
 * Lightweight, memory-bounded sliding-window rate limiter for Vercel serverless
 * functions ($0 extra infra). Protects warm instances from burst loops and auth
 * flooding. For distributed edge-level enforcement across cold starts, pair
 * this with Vercel Firewall rate limiting.
 */
export function createRateLimiter({ maxRequests, windowMs, maxKeys = 5_000 }) {
  const buckets = new Map()

  const prune = (now) => {
    const cutoff = now - windowMs
    for (const [key, timestamps] of buckets) {
      const fresh = timestamps.filter((t) => t > cutoff)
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
    /** Records an event only if allowed; returns { allowed, remaining, retryAfterSec }. */
    consume(key, now = Date.now()) {
      const safeKey = String(key || 'unknown').slice(0, 128)
      const cutoff = now - windowMs
      const prev = buckets.get(safeKey) || []
      const fresh = prev.filter((t) => t > cutoff)

      if (fresh.length >= maxRequests) {
        const retryAfterMs = Math.max(1_000, fresh[0] + windowMs - now)
        buckets.set(safeKey, fresh)
        return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(retryAfterMs / 1_000) }
      }

      fresh.push(now)
      buckets.delete(safeKey) // move to end (LRU-ish insertion order)
      buckets.set(safeKey, fresh)

      if (buckets.size > maxKeys) prune(now)

      return { allowed: true, remaining: Math.max(0, maxRequests - fresh.length), retryAfterSec: 0 }
    },

    /** Checks whether `key` is already at/over the limit without consuming a slot. */
    check(key, now = Date.now()) {
      const safeKey = String(key || 'unknown').slice(0, 128)
      const cutoff = now - windowMs
      const prev = buckets.get(safeKey)
      if (!prev) return { allowed: true, remaining: maxRequests, retryAfterSec: 0 }
      const fresh = prev.filter((t) => t > cutoff)
      if (fresh.length === 0) {
        buckets.delete(safeKey)
        return { allowed: true, remaining: maxRequests, retryAfterSec: 0 }
      }
      if (fresh.length >= maxRequests) {
        const retryAfterMs = Math.max(1_000, fresh[0] + windowMs - now)
        return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(retryAfterMs / 1_000) }
      }
      return { allowed: true, remaining: maxRequests - fresh.length, retryAfterSec: 0 }
    },

    reset() {
      buckets.clear()
    },
  }
}
