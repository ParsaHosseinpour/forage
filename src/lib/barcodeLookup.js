import { detectCategory, parseIngredient } from './ingredientParser.js'
import { normalizeIngredient } from './ingredientNormalize.js'
import { UNITS } from './fridgeConstants.js'

export const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']
export const BARCODE_PATTERN = /^\d{8,14}$/

/** Strip spaces/hyphens and validate an 8-14 digit EAN/UPC barcode. */
export function validateBarcode(raw) {
  const cleaned = String(raw ?? '').replace(/[\s-]+/g, '')
  return BARCODE_PATTERN.test(cleaned) ? cleaned : null
}

/**
 * Collapse simple multipack quantities like "6 x 330 ml" or "2 × 150 g" into
 * a single quantity string ("1980 ml", "300 g") so Forage's ingredient parser
 * keeps the product name clean.
 */
function normalizeQuantityString(rawQty) {
  const q = String(rawQty ?? '').trim()
  if (!q) return ''

  // Strip trailing unit equivalents like "500 g (1.1 lb)" -> "500 g"
  // and European estimated-quantity marks like "400 g e" -> "400 g".
  const primary = q.split(/[,/(]/)[0].trim().replace(/\s+[e℮]$/i, '').trim()

  const multiMatch = primary.match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/i)
  if (multiMatch) {
    const total = Number(multiMatch[1]) * Number(multiMatch[2])
    const unit = multiMatch[3]
    if (Number.isFinite(total) && total > 0) {
      const rounded = Number.isInteger(total) ? total : Math.round(total * 100) / 100
      return `${rounded} ${unit}`
    }
  }

  return primary
}

function matchForageUnit(unit) {
  const u = String(unit ?? '').trim()
  if (!u) return ''
  if (UNITS.includes(u)) return u
  const lower = u.toLowerCase()
  if (lower === 'l' || lower === 'liter' || lower === 'litre' || lower === 'liters' || lower === 'litres') return 'L'
  if (lower === 'gr' || lower === 'gram' || lower === 'grams') return 'g'
  if (lower === 'kilogram' || lower === 'kilograms') return 'kg'
  if (lower === 'milliliter' || lower === 'milliliters' || lower === 'millilitre' || lower === 'millilitres') return 'ml'
  if (lower === 'lbs') return 'lb'
  return u
}

/**
 * Refine Forage's name-based category using Open Food Facts `categories_tags`
 * when the product name alone falls back to `produce` (common for packaged
 * items like spreads, sauces, or beverages).
 */
export function mapCategoryFromTags(categoriesTags, name) {
  const detected = detectCategory(name)
  if (detected !== 'produce') return detected

  const tags = Array.isArray(categoriesTags)
    ? categoriesTags.map((t) => String(t || '').toLowerCase())
    : []
  if (tags.length === 0) return detected

  const has = (re) => tags.some((t) => re.test(t))

  if (has(/^en:(?:frozen|ice-creams|sorbets|gelatos)/)) return 'frozen'
  if (has(/^en:(?:.*-(?:milks|cheeses|yogurts|yoghurts|butters)|dairies|dairy|milks|cheeses|yogurts|yoghurts|eggs|butters|creams|fermented-milk-products)$/)) return 'dairy'
  if (has(/^en:(?:.*-(?:meats|sausages|fishes|seafood)|meats|poultry|seafood|fishes|fish|tofu|egg-substitutes|meat-alternatives|cured-meats|sausages|charcuteries)$/)) return 'protein'
  if (has(/^en:(?:.*-(?:breads|pastas|cereals|flours|noodles|rices)|pastas|breads|cereals|rices|noodles|flours|oats|breakfast-cereals|crackers|biscuits-and-cakes|baked-goods)$/)) return 'grains'
  if (has(/^en:(?:condiments|sauces|.*-sauces|spices|oils|.*-oils|vinegars|legumes|canned-foods|spreads|.*-spreads|sweet-spreads|sugars|honeys|baking-aids|nut-butters|jams|stocks|broths|cocoa-and-its-products)$/)) return 'pantry'
  if (has(/^en:(?:.*-(?:juices|nectars|drinks|sodas|waters|beverages|coffees|teas)|beverages|waters|juices|nectars|sodas|soft-drinks|coffees|teas|plant-based-beverages|snacks|chips|chocolates|confectioneries)$/)) return 'other'
  if (has(/^en:(?:fruits|vegetables|fresh-fruits|fresh-vegetables|produce|herbs|salads)$/)) return 'produce'

  return detected
}

/**
 * Pick the clearest grocery product name when Open Food Facts stores only a
 * short flavor word in `product_name` (for example `"Orange"` on a carton of
 * orange juice whose `generic_name` or `categories_tags` specifies juice).
 */
export function resolveProductName(product) {
  const primary = String(product?.product_name ?? '').trim()
  const english = String(product?.product_name_en ?? '').trim()
  const generic = String(product?.generic_name ?? '').trim()
  const tags = Array.isArray(product?.categories_tags)
    ? product.categories_tags.map((t) => String(t || '').toLowerCase())
    : []

  let candidate = primary || english || generic
  if (!candidate) return ''

  const wordCount = candidate.split(/\s+/).filter(Boolean).length

  // If primary is a single terse word (e.g. "Orange"), prefer a richer English
  // or generic name that contains it (e.g. "Orange juice", "100% orange juice").
  if (wordCount === 1) {
    const lc = candidate.toLowerCase()
    const richer = [english, generic].find((alt) => {
      if (!alt) return false
      const altWords = alt.split(/\s+/).filter(Boolean).length
      return altWords > 1 && altWords <= 6 && alt.toLowerCase().includes(lc)
    })
    if (richer) {
      candidate = richer
    } else if (tags.some((t) => /^en:(?:.*-juices|juices|fruit-juices)$/.test(t)) && !/\bjuice\b/i.test(candidate)) {
      candidate = `${candidate} juice`
    } else if (tags.some((t) => /^en:(?:.*-nectars|nectars)$/.test(t)) && !/\bnectar\b/i.test(candidate)) {
      candidate = `${candidate} nectar`
    } else if (tags.some((t) => /^en:(?:.*-yogurts|.*-yoghurts|yogurts|yoghurts)$/.test(t)) && !/\byogh?urt\b/i.test(candidate)) {
      candidate = `${candidate} yogurt`
    } else if (tags.some((t) => /^en:(?:.*-milks|milks|plant-based-beverages)$/.test(t)) && !/\bmilk\b/i.test(candidate)) {
      candidate = `${candidate} milk`
    } else if (tags.some((t) => /^en:(?:.*-sauces|sauces)$/.test(t)) && !/\bsauce\b/i.test(candidate)) {
      candidate = `${candidate} sauce`
    } else if (tags.some((t) => /^en:(?:.*-soups|soups)$/.test(t)) && !/\bsoup\b/i.test(candidate)) {
      candidate = `${candidate} soup`
    } else if (tags.some((t) => /^en:(?:.*-jams|jams)$/.test(t)) && !/\bjam\b/i.test(candidate)) {
      candidate = `${candidate} jam`
    }
  }

  return candidate.trim()
}

/**
 * Convert an Open Food Facts v3 product payload into an editable Forage
 * fridge draft using the existing ingredient parser & normalizer.
 */
export function normalizeBarcodeProduct(product) {
  const rawName = resolveProductName(product)
  const rawQuantity = String(product?.quantity ?? '').trim()
  const cleanQty = normalizeQuantityString(rawQuantity)
  const combined = cleanQty ? `${cleanQty} ${rawName}` : rawName

  const parsed = parseIngredient(combined)
  const name = (parsed.name || rawName).trim()
  const unit = matchForageUnit(parsed.unit)
  const category = mapCategoryFromTags(product?.categories_tags, name)

  return {
    name,
    normalizedName: normalizeIngredient(name),
    quantity: parsed.quantity != null && Number.isFinite(parsed.quantity) ? String(parsed.quantity) : '',
    unit,
    category,
    expires_on: '',
    brand: typeof product?.brands === 'string' ? product.brands.trim() : '',
    code: String(product?.code ?? '').trim(),
    rawName: String(product?.product_name ?? rawName).trim(),
    rawQuantity,
  }
}

async function getDefaultAccessToken() {
  try {
    const { supabase } = await import('./supabase.js')
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token || ''
  } catch {
    return ''
  }
}

/**
 * Look up a barcode via Forage's authenticated `/api/barcode` proxy.
 */
export async function lookupBarcode(
  raw,
  { fetchImpl = fetch, accessToken, getAccessToken = getDefaultAccessToken } = {},
) {
  const code = validateBarcode(raw)
  if (!code) {
    return { status: 'invalid', code: '', message: 'Enter an 8 to 14 digit barcode.' }
  }

  const token = accessToken !== undefined ? accessToken : await getAccessToken()
  if (!token) {
    return {
      status: 'unavailable',
      code,
      message: 'Please sign in again to look up barcodes.',
    }
  }

  try {
    const res = await fetchImpl(`/api/barcode?code=${encodeURIComponent(code)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    })

    if (res.status === 401) {
      return {
        status: 'unavailable',
        code,
        message: 'Please sign in again to look up barcodes.',
      }
    }
    if (res.status === 404) {
      return { status: 'not_found', code }
    }
    if (res.status === 429) {
      return {
        status: 'rate_limited',
        code,
        message: 'Too many lookups right now. Please wait a moment or add the item manually.',
      }
    }
    if (res.status === 400) {
      return { status: 'invalid', code, message: 'Enter an 8 to 14 digit barcode.' }
    }
    if (!res.ok) {
      return {
        status: 'unavailable',
        code,
        message: 'Barcode lookup is temporarily unavailable. You can add it manually.',
      }
    }

    const data = await res.json()
    if (!data?.found || !data?.product?.product_name) {
      return { status: 'not_found', code }
    }

    return {
      status: 'found',
      code,
      product: data.product,
      draft: normalizeBarcodeProduct(data.product),
    }
  } catch {
    return {
      status: 'unavailable',
      code,
      message: 'Could not reach barcode lookup. Check your connection or add it manually.',
    }
  }
}
