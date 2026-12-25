/**
 * Extract practical countdown timers from natural-language recipe step text.
 * Supports compound hours + minutes ("1 hour 15 minutes"), ranges ("12-15 min"
 * starts at the lower bound so cooks check doneness before overcooking),
 * standalone hours, minutes, and seconds.
 */

const COMPOUND_HM_RE = /\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\s*(?:and\s*)?(\d+)\s*(?:minutes?|mins?)\b/gi
const SINGLE_RE = /\b(\d+(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/gi

function unitToSeconds(unit) {
  const u = unit.toLowerCase()
  if (u.startsWith('h')) return 3600
  if (u.startsWith('m')) return 60
  return 1
}

function shortUnit(unit) {
  const u = unit.toLowerCase()
  if (u.startsWith('h')) return 'hr'
  if (u.startsWith('m')) return 'min'
  return 'sec'
}

/**
 * Parse unique timer candidates from a single step string.
 * Returns [{ id, label, seconds }] in order of appearance.
 */
export function extractTimers(text = '') {
  if (!text || typeof text !== 'string') return []

  const results = []
  const seenSeconds = new Set()
  const masked = text.replace(COMPOUND_HM_RE, (full, hStr, mStr) => {
    const h = Number(hStr)
    const m = Number(mStr)
    const seconds = Math.round(h * 3600 + m * 60)
    if (seconds > 0 && seconds <= 12 * 3600 && !seenSeconds.has(seconds)) {
      seenSeconds.add(seconds)
      results.push({ id: `t-${seconds}`, label: `${h} hr ${m} min`, seconds })
    }
    return ' '.repeat(full.length)
  })

  for (const match of masked.matchAll(SINGLE_RE)) {
    const [, firstStr, secondStr, unit] = match
    const first = Number(firstStr)
    const second = secondStr ? Number(secondStr) : null
    if (!Number.isFinite(first) || first <= 0) continue

    const seconds = Math.round(first * unitToSeconds(unit))
    if (seconds < 5 || seconds > 12 * 3600 || seenSeconds.has(seconds)) continue

    seenSeconds.add(seconds)
    const u = shortUnit(unit)
    const label = second && second > first
      ? `${first}–${second} ${u}`
      : `${first} ${u}`
    results.push({ id: `t-${seconds}`, label, seconds })
  }

  return results
}

/** Format remaining seconds as MM:SS or H:MM:SS. */
export function formatCountdown(totalSeconds) {
  const clamped = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  const hours = Math.floor(clamped / 3600)
  const mins = Math.floor((clamped % 3600) / 60)
  const secs = clamped % 60
  const pad = (n) => String(n).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`
}
