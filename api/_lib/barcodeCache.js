import { createClient } from '@supabase/supabase-js'

export const FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1_000     // 30 days
export const NOT_FOUND_TTL_MS = 7 * 24 * 60 * 60 * 1_000  // 7 days
const MAX_TAGS = 25
const PRUNE_MAX_ROWS = 100_000
const PRUNE_SAMPLE_RATE = 0.01 // ~1% of writes opportunistically prune

const SELECT_COLS =
  'code, status, product_name, product_name_en, generic_name, quantity, brands, categories_tags, fetched_at, expires_at'

function clampText(value, maxLen) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLen)
}

/** Prefer English tags first so foreign duplicates never evict `en:*` tags. */
export function compactCategoryTags(tags, limit = MAX_TAGS) {
  if (!Array.isArray(tags)) return []
  const cleaned = []
  const seen = new Set()
  const sorted = [...tags]
    .filter((t) => typeof t === 'string')
    .map((t) => t.trim().slice(0, 120))
    .filter((t) => t.length > 0)
    .sort((a, b) => {
      const aEn = a.startsWith('en:') ? 0 : 1
      const bEn = b.startsWith('en:') ? 0 : 1
      return aEn - bEn
    })
  for (const trimmed of sorted) {
    if (seen.has(trimmed)) continue
    seen.add(trimmed)
    cleaned.push(trimmed)
    if (cleaned.length >= limit) break
  }
  return cleaned
}

export function getServiceRoleConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  return { url, serviceKey, configured: Boolean(url && serviceKey) }
}

/**
 * Creates a server-only Supabase client backed by SUPABASE_SERVICE_ROLE_KEY
 * for reading/writing `public.barcode_cache`. Returns null when unset so
 * local dev and previews fall back gracefully to live Open Food Facts calls.
 */
export function createBarcodeCacheClient({
  createClientImpl = createClient,
  config,
  now = () => Date.now(),
  random = Math.random,
} = {}) {
  const { url, serviceKey, configured } = config ?? getServiceRoleConfig()
  if (!configured) return null

  const supabase = createClientImpl(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })

  async function maybePrune() {
    if (random() >= PRUNE_SAMPLE_RATE) return
    try {
      await supabase.rpc('prune_barcode_cache', { p_max_rows: PRUNE_MAX_ROWS })
    } catch {
      // Opportunistic cleanup should never affect lookups.
    }
  }

  return {
    async read(code) {
      try {
        const { data, error } = await supabase
          .from('barcode_cache')
          .select(SELECT_COLS)
          .eq('code', code)
          .maybeSingle()
        if (error || !data) return null
        return data
      } catch {
        return null
      }
    },

    async writeFound(code, product, ttlMs = FOUND_TTL_MS) {
      const ts = now()
      const row = {
        code,
        status: 'found',
        product_name: clampText(product?.product_name, 300) || null,
        product_name_en: clampText(product?.product_name_en, 300) || null,
        generic_name: clampText(product?.generic_name, 300) || null,
        quantity: clampText(product?.quantity, 100),
        brands: clampText(product?.brands, 200),
        categories_tags: compactCategoryTags(product?.categories_tags),
        source: 'open_food_facts',
        fetched_at: new Date(ts).toISOString(),
        expires_at: new Date(ts + ttlMs).toISOString(),
        last_hit_at: new Date(ts).toISOString(),
      }
      try {
        await supabase.from('barcode_cache').upsert(row, { onConflict: 'code' })
        await maybePrune()
      } catch {
        // Cache write errors must not break the user's lookup.
      }
    },

    async writeNotFound(code, ttlMs = NOT_FOUND_TTL_MS) {
      const ts = now()
      const row = {
        code,
        status: 'not_found',
        product_name: null,
        product_name_en: null,
        generic_name: null,
        quantity: '',
        brands: '',
        categories_tags: [],
        source: 'open_food_facts',
        fetched_at: new Date(ts).toISOString(),
        expires_at: new Date(ts + ttlMs).toISOString(),
        last_hit_at: new Date(ts).toISOString(),
      }
      try {
        await supabase.from('barcode_cache').upsert(row, { onConflict: 'code' })
        await maybePrune()
      } catch {
        // Cache write errors must not break the user's lookup.
      }
    },

    async touchHit(code) {
      try {
        await supabase.rpc('record_barcode_cache_hit', { p_code: code })
      } catch {
        // Non-critical stats update.
      }
    },
  }
}

export function rowToProduct(row) {
  if (!row || !row.product_name) return null
  return {
    code: String(row.code || '').trim(),
    product_name: String(row.product_name).trim(),
    ...(row.product_name_en ? { product_name_en: String(row.product_name_en).trim() } : {}),
    ...(row.generic_name ? { generic_name: String(row.generic_name).trim() } : {}),
    quantity: typeof row.quantity === 'string' ? row.quantity.trim() : '',
    brands: typeof row.brands === 'string' ? row.brands.trim() : '',
    categories_tags: Array.isArray(row.categories_tags) ? row.categories_tags : [],
  }
}
