import { createClient } from '@supabase/supabase-js'

export const FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1_000     // 30 days
export const NOT_FOUND_TTL_MS = 7 * 24 * 60 * 60 * 1_000  // 7 days

const MAX_CATEGORIES = 25
const MAX_ALLERGENS = 40
const MAX_ADDITIVES = 60
const MAX_NUTRIMENTS_BYTES = 4_096
const PRUNE_MAX_ROWS = 50_000
const PRUNE_SAMPLE_RATE = 0.01 // ~1% of writes opportunistically prune

const ALLOWED_GRADES = new Set(['a', 'b', 'c', 'd', 'e'])
const ALLOWED_IMAGE_HOSTS = new Set([
  'images.openfoodfacts.org',
  'images.openfoodfacts.net',
  'static.openfoodfacts.org',
])

const NUTRIMENT_KEYS = [
  'energy-kcal_100g',
  'energy-kj_100g',
  'energy_100g',
  'sugars_100g',
  'saturated-fat_100g',
  'fat_100g',
  'salt_100g',
  'sodium_100g',
  'proteins_100g',
  'fiber_100g',
  'carbohydrates_100g',
]

const SELECT_COLS = [
  'code',
  'status',
  'product_name',
  'product_name_en',
  'generic_name',
  'brands',
  'quantity',
  'image_front_small_url',
  'categories_tags',
  'fetched_at',
  'expires_at',
].join(', ')

function clampText(value, maxLen) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLen)
}

/** Prefer English tags first so foreign duplicates never evict `en:*` tags. */
export function compactCategoryTags(tags, limit = MAX_CATEGORIES) {
  if (!Array.isArray(tags)) return []
  const cleaned = []
  const seen = new Set()
  const sorted = [...tags]
    .filter((t) => typeof t === 'string')
    .map((t) => t.trim().toLowerCase().slice(0, 120))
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

export function sanitizeNutriscore(value) {
  if (typeof value !== 'string') return null
  const grade = value.trim().toLowerCase()
  return ALLOWED_GRADES.has(grade) ? grade : null
}

export function sanitizeNovaGroup(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  if (!Number.isInteger(num) || num < 1 || num > 4) return null
  return num
}

export function sanitizeImageUrl(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 500) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return null
    if (!ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) return null
    return parsed.toString()
  } catch {
    return null
  }
}

export function sanitizeNutriments(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const result = {}
  for (const key of NUTRIMENT_KEYS) {
    const val = raw[key]
    if (val === null || val === undefined || val === '') continue
    const num = Number(val)
    if (!Number.isFinite(num) || num < 0 || num > 100_000) continue
    result[key] = Math.round(num * 1000) / 1000
  }
  const serialized = JSON.stringify(result)
  if (Buffer.byteLength(serialized, 'utf8') > MAX_NUTRIMENTS_BYTES) {
    return {}
  }
  return result
}

/**
 * Sanitize a full Open Food Facts API v3 payload for storage in the shared
 * `public.product_nutrition_cache` table so Forage misses also populate
 * complete nutrition, allergen, additive, and image fields for Forage Check.
 */
export function sanitizeCachePayload(product, fallbackCode) {
  const productName = clampText(product?.product_name, 300)
  const productNameEn = clampText(product?.product_name_en, 300)
  const genericName = clampText(product?.generic_name, 300)
  const effectiveName = productName || productNameEn || genericName
  if (!effectiveName) return null

  const ingredientsText = clampText(product?.ingredients_text, 4_000)

  return {
    code: String(product?.code || fallbackCode || '').trim(),
    product_name: effectiveName,
    ...(productNameEn ? { product_name_en: productNameEn } : {}),
    ...(genericName ? { generic_name: genericName } : {}),
    brands: clampText(product?.brands, 200),
    quantity: clampText(product?.quantity, 100),
    image_front_small_url: sanitizeImageUrl(product?.image_front_small_url),
    categories_tags: compactCategoryTags(product?.categories_tags, MAX_CATEGORIES),
    allergens_tags: compactCategoryTags(product?.allergens_tags, MAX_ALLERGENS),
    additives_tags: compactCategoryTags(product?.additives_tags, MAX_ADDITIVES),
    nutriscore_grade: sanitizeNutriscore(product?.nutriscore_grade),
    nova_group: sanitizeNovaGroup(product?.nova_group),
    nutriments: sanitizeNutriments(product?.nutriments),
    ingredients_text: ingredientsText || null,
  }
}

export function getServiceRoleConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  return { url, serviceKey, configured: Boolean(url && serviceKey) }
}

/**
 * Creates a server-only Supabase client backed by SUPABASE_SERVICE_ROLE_KEY
 * for reading/writing the shared `public.product_nutrition_cache` table
 * (created by forage-check). Returns null when unset so local dev and previews
 * fall back gracefully to live Open Food Facts calls.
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
      await supabase.rpc('prune_product_nutrition_cache', { p_max_rows: PRUNE_MAX_ROWS })
    } catch {
      // Opportunistic cleanup should never affect lookups.
    }
  }

  return {
    async read(code) {
      try {
        const { data, error } = await supabase
          .from('product_nutrition_cache')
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
        brands: clampText(product?.brands, 200),
        quantity: clampText(product?.quantity, 100),
        image_front_small_url: sanitizeImageUrl(product?.image_front_small_url ?? product?.image_url),
        categories_tags: compactCategoryTags(product?.categories_tags, MAX_CATEGORIES),
        allergens_tags: compactCategoryTags(product?.allergens_tags, MAX_ALLERGENS),
        additives_tags: compactCategoryTags(product?.additives_tags, MAX_ADDITIVES),
        nutriscore_grade: sanitizeNutriscore(product?.nutriscore_grade),
        nova_group: sanitizeNovaGroup(product?.nova_group),
        nutriments: sanitizeNutriments(product?.nutriments),
        ingredients_text: clampText(product?.ingredients_text, 4_000) || null,
        source: 'open_food_facts',
        fetched_at: new Date(ts).toISOString(),
        expires_at: new Date(ts + ttlMs).toISOString(),
        last_hit_at: new Date(ts).toISOString(),
      }
      try {
        await supabase.from('product_nutrition_cache').upsert(row, { onConflict: 'code' })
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
        brands: '',
        quantity: '',
        image_front_small_url: null,
        categories_tags: [],
        allergens_tags: [],
        additives_tags: [],
        nutriscore_grade: null,
        nova_group: null,
        nutriments: {},
        ingredients_text: null,
        source: 'open_food_facts',
        fetched_at: new Date(ts).toISOString(),
        expires_at: new Date(ts + ttlMs).toISOString(),
        last_hit_at: new Date(ts).toISOString(),
      }
      try {
        await supabase.from('product_nutrition_cache').upsert(row, { onConflict: 'code' })
        await maybePrune()
      } catch {
        // Cache write errors must not break the user's lookup.
      }
    },

    async touchHit(code) {
      try {
        await supabase.rpc('record_product_nutrition_cache_hit', { p_code: code })
      } catch {
        // Non-critical stats update.
      }
    },
  }
}

/**
 * Convert a `public.product_nutrition_cache` row (or sanitized OFF payload)
 * into Forage's compact barcode lookup response shape.
 */
export function rowToProduct(row) {
  if (!row || !row.product_name) return null
  const imageUrl = sanitizeImageUrl(row.image_front_small_url ?? row.image_url)
  return {
    code: String(row.code || '').trim(),
    product_name: String(row.product_name).trim(),
    ...(row.product_name_en ? { product_name_en: String(row.product_name_en).trim() } : {}),
    ...(row.generic_name ? { generic_name: String(row.generic_name).trim() } : {}),
    quantity: typeof row.quantity === 'string' ? row.quantity.trim() : '',
    brands: typeof row.brands === 'string' ? row.brands.trim() : '',
    categories_tags: Array.isArray(row.categories_tags) ? row.categories_tags : [],
    ...(imageUrl ? { image_url: imageUrl } : {}),
  }
}
