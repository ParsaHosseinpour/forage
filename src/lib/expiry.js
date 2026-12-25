/**
 * Timezone-safe helpers for optional fridge expiry dates (YYYY-MM-DD).
 * All comparisons use local calendar days so "today" never shifts by UTC offset.
 */

export const USE_SOON_DAYS = 3

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function toLocalMidnight(value) {
  if (!value) return null
  if (value instanceof Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate())
  }
  const m = String(value).trim().match(ISO_DATE_RE)
  if (!m) return null
  const [, y, mo, d] = m
  return new Date(Number(y), Number(mo) - 1, Number(d))
}

/** Whole calendar days until `expiresOn` (negative = expired, 0 = today). */
export function daysUntilExpiry(expiresOn, now = new Date()) {
  const target = toLocalMidnight(expiresOn)
  const today = toLocalMidnight(now)
  if (!target || !today) return null
  return Math.round((target.getTime() - today.getTime()) / 86_400_000)
}

/** Display metadata for an item's optional `expires_on` date. */
export function expiryInfo(expiresOn, now = new Date()) {
  const days = daysUntilExpiry(expiresOn, now)
  if (days === null) return null

  if (days < 0) {
    return { status: 'expired', days, label: 'Expired', urgent: true }
  }
  if (days === 0) {
    return { status: 'today', days, label: 'Today', urgent: true }
  }
  if (days === 1) {
    return { status: 'soon', days, label: 'Tomorrow', urgent: true }
  }
  if (days <= USE_SOON_DAYS) {
    return { status: 'soon', days, label: `${days}d left`, urgent: true }
  }
  return { status: 'fresh', days, label: `${days}d left`, urgent: false }
}

/** True when a fridge item is expired or expires within `maxDays` days. */
export function isExpiringSoon(item, maxDays = USE_SOON_DAYS, now = new Date()) {
  const days = daysUntilExpiry(item?.expires_on, now)
  return days !== null && days <= maxDays
}

/** Names of fridge items expiring soon (soonest first, deduplicated). */
export function getExpiringItems(items = [], maxDays = USE_SOON_DAYS, now = new Date()) {
  return items
    .map(item => ({ item, days: daysUntilExpiry(item?.expires_on, now) }))
    .filter(({ days }) => days !== null && days <= maxDays)
    .sort((a, b) => a.days - b.days || a.item.name.localeCompare(b.item.name))
    .map(({ item }) => item)
}

/** Pick the earlier non-null date when merging duplicate fridge items. */
export function earlierExpiryDate(a, b) {
  const da = daysUntilExpiry(a)
  const db = daysUntilExpiry(b)
  if (da === null && db === null) return null
  if (da === null) return String(b).trim()
  if (db === null) return String(a).trim()
  return da <= db ? String(a).trim() : String(b).trim()
}
