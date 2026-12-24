/**
 * Forage — Centralized Shopping & Affiliate Link Configuration
 *
 * Single source of truth for grocery store links, regional domains (CA / US),
 * optional affiliate tag slots, clipboard checklist formatting, and the future
 * Instacart Developer Platform (IDP) API hook.
 *
 * Optional Vite environment variables (leave blank for plain non-affiliate URLs):
 *   VITE_INSTACART_API_ENABLED = "true"   (default: false — template preview mode)
 *   VITE_INSTACART_IMPACT_ID   = ""       (optional Impact partner ID for future IDP integration)
 *   VITE_AMAZON_CA_TAG         = ""       (optional Amazon.ca Associates tag)
 *   VITE_AMAZON_US_TAG         = ""       (optional Amazon.com Associates tag)
 */

export const STORE_REGION_STORAGE_KEY = 'forage:v1:store-region'

export const REGIONS = {
  CA: {
    code: 'CA',
    label: 'Canada',
    shortLabel: 'CA',
    instacartDomain: 'instacart.ca',
    instacartOrigin: 'https://www.instacart.ca',
    amazonDomain: 'amazon.ca',
    amazonOrigin: 'https://www.amazon.ca',
  },
  US: {
    code: 'US',
    label: 'United States',
    shortLabel: 'US',
    instacartDomain: 'instacart.com',
    instacartOrigin: 'https://www.instacart.com',
    amazonDomain: 'amazon.com',
    amazonOrigin: 'https://www.amazon.com',
  },
}

export const STORE_BRANDS = {
  instacart: {
    key: 'instacart',
    name: 'Instacart',
    logoSrc: '/brands/instacart.svg',
    logoAlt: 'Instacart',
    // Intrinsic aspect ratio of public/brands/instacart.svg (21x24)
    aspectRatio: 21 / 24,
    // Public Instacart search routes are protected against direct browser deep links;
    // multi-item shopping list creation requires the approved IDP API.
    deepLinkable: false,
  },
  amazon: {
    key: 'amazon',
    name: 'Amazon',
    logoSrc: '/brands/amazon.svg',
    logoAlt: 'Amazon',
    // Intrinsic aspect ratio of public/brands/amazon.svg (251.038x259.969)
    aspectRatio: 251.038 / 259.969,
    deepLinkable: true,
  },
}

export const INSTACART_API_ENDPOINT = '/api/instacart'

// ── Env / config helpers (read dynamically so tests can stub env vars) ────────

const readEnv = (key) => {
  const val = import.meta.env?.[key]
  return typeof val === 'string' ? val.trim() : ''
}

export function getShoppingConfig() {
  return {
    instacartApiEnabled: readEnv('VITE_INSTACART_API_ENABLED').toLowerCase() === 'true',
    instacartImpactId: readEnv('VITE_INSTACART_IMPACT_ID'),
    amazonCaTag: readEnv('VITE_AMAZON_CA_TAG'),
    amazonUsTag: readEnv('VITE_AMAZON_US_TAG'),
  }
}

export function isInstacartApiEnabled() {
  return getShoppingConfig().instacartApiEnabled
}

export function hasAffiliateTags() {
  const cfg = getShoppingConfig()
  return Boolean(cfg.instacartImpactId || cfg.amazonCaTag || cfg.amazonUsTag)
}

export function getStoreDisclosureText() {
  const trademark = 'Amazon and Instacart trademarks belong to their respective owners.'
  if (hasAffiliateTags()) {
    return `Some grocery links may earn Forage a small commission at no extra cost to you. ${trademark}`
  }
  return trademark
}

// ── Region detection & persistence ────────────────────────────────────────────

const regionListeners = new Set()

export function normalizeRegion(region) {
  return region === 'CA' || region === 'US' ? region : null
}

export function detectDefaultRegion() {
  if (typeof navigator === 'undefined') return 'US'
  const locales = [
    ...(Array.isArray(navigator.languages) ? navigator.languages : []),
    navigator.language,
  ].filter(Boolean)

  for (const locale of locales) {
    if (/(?:^|[-_])CA(?:$|[-_])/i.test(String(locale))) return 'CA'
  }
  return 'US'
}

export function getStoreRegion() {
  try {
    const saved = normalizeRegion(localStorage.getItem(STORE_REGION_STORAGE_KEY))
    if (saved) return saved
  } catch { /* storage unavailable */ }
  return detectDefaultRegion()
}

export function setStoreRegion(region) {
  const next = normalizeRegion(region) ?? detectDefaultRegion()
  try {
    localStorage.setItem(STORE_REGION_STORAGE_KEY, next)
  } catch { /* storage unavailable */ }
  regionListeners.forEach(fn => fn())
  return next
}

export function subscribeStoreRegion(listener) {
  regionListeners.add(listener)
  const onStorage = (e) => {
    if (e.key === STORE_REGION_STORAGE_KEY || e.key === null) listener()
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
  return () => {
    regionListeners.delete(listener)
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}

export function getRegionConfig(region = getStoreRegion()) {
  return REGIONS[normalizeRegion(region) ?? 'US']
}

// ── Store URL builders ────────────────────────────────────────────────────────

export function buildInstacartHomeUrl(region = getStoreRegion()) {
  const r = getRegionConfig(region)
  return `${r.instacartOrigin}/`
}

export function buildAmazonSearchUrl(ingredientName, region = getStoreRegion()) {
  const name = (ingredientName || '').trim()
  if (!name) return null
  const r = getRegionConfig(region)
  const cfg = getShoppingConfig()
  const tag = r.code === 'CA' ? cfg.amazonCaTag : cfg.amazonUsTag

  const params = new URLSearchParams({
    k: name,
    i: 'grocery',
  })
  const base = `${r.amazonOrigin}/s?${params}`
  return tag ? `${base}&tag=${encodeURIComponent(tag)}` : base
}

export function buildItemUrl(storeKey, ingredientName, region = getStoreRegion()) {
  const name = (ingredientName || '').trim()
  if (!name) return null
  if (storeKey === 'instacart') return buildInstacartHomeUrl(region)
  if (storeKey === 'amazon') return buildAmazonSearchUrl(name, region)
  return null
}

// ── Item & checklist helpers ──────────────────────────────────────────────────

/**
 * Filter actionable missing items from useShoppingList().need.
 * Returns full item objects so callers preserve quantities and display text.
 */
export function getOrderableItems(needItems = [], isChecked = () => false) {
  return needItems.filter(item => item && item.name && !item._inFridge && !isChecked(item.name))
}

export function getItemDisplayText(item) {
  if (typeof item === 'string') return item.trim()
  if (!item) return ''
  return (item.original || item.name || '').trim()
}

export function getItemName(item) {
  if (typeof item === 'string') return item.trim()
  if (!item) return ''
  return (item.name || item.original || '').trim()
}

export function formatChecklistText(items = []) {
  return items
    .map(getItemDisplayText)
    .filter(Boolean)
    .map(line => `- [ ] ${line}`)
    .join('\n')
}

export async function copyToClipboard(text) {
  if (!text) return false
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* fallback below */ }

  if (typeof document === 'undefined') return false
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.left = '-9999px'
  document.body.appendChild(ta)
  ta.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.body.removeChild(ta)
  }
}

// ── Future Instacart Developer Platform (IDP) API payload & hook ──────────────

/**
 * Build a shopping_list payload aligned with Instacart's Developer Platform
 * `POST /idp/v1/products/products_link` schema.
 */
export function buildInstacartPayload(items = [], { title = 'Forage Shopping List', region = getStoreRegion() } = {}) {
  const r = getRegionConfig(region)
  const line_items = items
    .map((item) => {
      const name = getItemName(item)
      if (!name) return null
      const display_text = getItemDisplayText(item) || name
      const entry = { name, display_text }
      if (typeof item === 'object' && item !== null && Number.isFinite(Number(item.amount)) && Number(item.amount) > 0) {
        entry.line_item_measurements = [{
          quantity: Number(item.amount),
          unit: (item.unit || 'each').trim() || 'each',
        }]
      }
      return entry
    })
    .filter(Boolean)

  return {
    title,
    link_type: 'shopping_list',
    region: r.code,
    line_items,
  }
}

/**
 * Prepare or call the future `/api/instacart` endpoint.
 * In default template mode (VITE_INSTACART_API_ENABLED !== 'true'), returns
 * the formatted payload and plain homepage fallback without making a network request.
 */
export async function requestInstacartShoppingList(
  items = [],
  { title = 'Forage Shopping List', region = getStoreRegion(), fetchImpl = globalThis.fetch } = {},
) {
  const cfg = getShoppingConfig()
  const r = getRegionConfig(region)
  const payload = buildInstacartPayload(items, { title, region: r.code })
  const fallbackUrl = buildInstacartHomeUrl(r.code)

  if (!cfg.instacartApiEnabled) {
    return {
      mode: 'template',
      configured: false,
      endpoint: INSTACART_API_ENDPOINT,
      payload,
      fallbackUrl,
      region: r,
    }
  }

  const body = cfg.instacartImpactId
    ? { ...payload, impact_id: cfg.instacartImpactId }
    : payload

  const res = await fetchImpl(INSTACART_API_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    throw new Error(`Instacart link request failed (${res.status})`)
  }

  const data = await res.json()
  const productsLinkUrl = data?.products_link_url || data?.url || fallbackUrl
  return {
    mode: 'live',
    configured: true,
    endpoint: INSTACART_API_ENDPOINT,
    productsLinkUrl,
    payload,
    fallbackUrl,
    region: r,
  }
}
