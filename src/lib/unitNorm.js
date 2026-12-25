/**
 * Forage — Unit Normalisation
 *
 * Core principle: store everything in base metric units (g, ml).
 * Display converts back to human-readable form.
 *
 * Also provides ingredient domain classification for unit sanitisation:
 * chicken cannot be measured in litres; milk cannot be measured in grams.
 */

// ─── Conversion tables ────────────────────────────────────────────────────────

export const WEIGHT_TO_G = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 }
export const VOLUME_TO_ML = { ml: 1, L: 1000, l: 1000, 'fl oz': 29.57, cup: 240, tbsp: 15, tsp: 5 }

// Units that are always 1:1 (no conversion needed, just pass through)
export const COUNT_UNITS = new Set([
  'piece', 'bunch', 'clove', 'slice', 'can', 'jar', 'bag', 'head',
  'stalk', 'sprig', 'handful', 'pinch', 'dash', 'drop', 'sheet',
  'rasher', 'fillet', '',
])

export function isWeightUnit(u)  { return !!WEIGHT_TO_G[(u || '').toLowerCase()] }
export function isVolumeUnit(u)  { return !!VOLUME_TO_ML[(u || '').toLowerCase()] }
export function isCountUnit(u)   { return COUNT_UNITS.has((u || '').toLowerCase()) }

// ─── Normalise to base unit ───────────────────────────────────────────────────

/**
 * Convert amount+unit to base unit.
 * Solids → grams, liquids → ml, counts → untouched.
 *
 * Returns { amount: number, unit: string }
 */
export function toBaseUnit(amount, unit) {
  const u = (unit || '').toLowerCase().trim()
  const a = Number(amount) || 0

  if (WEIGHT_TO_G[u]) return { amount: a * WEIGHT_TO_G[u],  unit: 'g'  }
  if (VOLUME_TO_ML[u]) return { amount: a * VOLUME_TO_ML[u], unit: 'ml' }
  return { amount: a, unit: u }  // count units pass through
}

/**
 * Convert base unit (g or ml) back to a human-friendly unit.
 * 1500 g → 1.5 kg, 250 ml → 250 ml, 1000 ml → 1 L
 */
export function fromBaseUnit(amount, baseUnit) {
  const u = (baseUnit || '').toLowerCase()
  const a = Number(amount) || 0

  if (u === 'g') {
    if (a >= 1000) return { amount: round(a / 1000, 2), unit: 'kg' }
    return { amount: round(a, 1), unit: 'g' }
  }
  if (u === 'ml') {
    if (a >= 1000) return { amount: round(a / 1000, 2), unit: 'L' }
    if (a >= 240)  return { amount: round(a / 240, 2),  unit: 'cup' }
    if (a >= 15)   return { amount: round(a / 15, 2),   unit: 'tbsp' }
    return { amount: round(a, 1), unit: 'ml' }
  }
  return { amount: round(a, 3), unit: baseUnit }
}

function round(n, decimals = 1) {
  const factor = 10 ** decimals
  return Math.round(n * factor) / factor
}

// ─── Display helper ───────────────────────────────────────────────────────────

// Common cooking-fraction lookup — matches the decimal remainder of a
// quantity to its closest readable Unicode fraction. Tolerance is kept
// tight (0.02) so genuine decimals like 0.3 or 0.7 stay decimals instead
// of snapping to ⅓ or ⅔, while stored 3-decimal values (0.333, 0.667,
// 0.25, 0.125, 0.375, 0.625, 0.75, 0.875) match accurately.
const _DISPLAY_FRACTIONS = [
  [7, 8, '⅞'], [3, 4, '¾'], [2, 3, '⅔'], [5, 8, '⅝'],
  [1, 2, '½'], [3, 8, '⅜'], [1, 3, '⅓'], [1, 4, '¼'], [1, 8, '⅛'],
]
const _METRIC_UNITS = new Set(['g', 'ml'])

/**
 * Format a number for display, converting common cooking fractions
 * (0.25, 0.125, 0.333, 0.5, 0.667, 0.75, ...) into readable Unicode
 * fractions (¼, ⅛, ⅓, ½, ⅔, ¾, ...) instead of rounding them into
 * misleading decimals like "0.3 cup" or mis-matching 0.25 as "⅓".
 */
export function formatFraction(n) {
  if (n == null || Number.isNaN(Number(n))) return ''
  const numVal = Number(n)
  if (numVal === 0) return '0'
  const sign = numVal < 0 ? '-' : ''
  const abs = Math.abs(numVal)
  const whole = Math.floor(abs)
  const rem = abs - whole

  if (rem >= 0.98) return `${sign}${whole + 1}`
  if (rem <= 0.02) {
    if (whole > 0) return `${sign}${whole}`
    return `${sign}${parseFloat(abs.toFixed(2))}`
  }

  let bestLabel = null
  let bestDiff = Infinity
  for (const [num, den, label] of _DISPLAY_FRACTIONS) {
    const diff = Math.abs(rem - num / den)
    if (diff < bestDiff) {
      bestDiff = diff
      bestLabel = label
    }
  }
  if (bestLabel && bestDiff <= 0.02) {
    return `${sign}${whole > 0 ? `${whole} ${bestLabel}` : bestLabel}`
  }

  // No clean fraction match — fall back to a compact decimal
  return `${sign}${parseFloat(abs.toFixed(2))}`
}

/** "500 g", "1 ½ kg", "2 cup", "¼ tsp", "⅛ tsp" */
export function displayQty(amount, unit) {
  if (amount == null || amount === '') return ''
  const { amount: a, unit: u } = fromBaseUnit(Number(amount), unit)
  const formatted = _METRIC_UNITS.has((u || '').toLowerCase())
    ? String(parseFloat(a.toFixed(1)))
    : formatFraction(a)
  return u ? `${formatted} ${u}` : formatted
}

// ─── Domain classification (for unit sanitisation) ────────────────────────────

/**
 * Physical domain of an ingredient name.
 * Used to reject nonsensical unit assignments (e.g. "1L chicken").
 *
 * 'weight'  → sold by weight only (meat, flour, cheese, vegetables)
 * 'volume'  → sold by volume only (milk, oil, wine, broth)
 * 'count'   → sold by count (eggs, lemons, cans)
 * 'any'     → no restriction (salt, sugar — can be measured both ways)
 */

const WEIGHT_ONLY = [
  'chicken', 'beef', 'pork', 'lamb', 'turkey', 'duck', 'veal', 'mince',
  'salmon', 'tuna', 'cod', 'tilapia', 'halibut', 'fish', 'shrimp', 'prawn',
  'bacon', 'ham', 'sausage', 'chorizo', 'pancetta', 'steak', 'fillet',
  'tofu', 'tempeh',
  'cheese', 'parmesan', 'mozzarella', 'cheddar', 'feta', 'ricotta',
  'butter',
  'pasta', 'spaghetti', 'linguine', 'penne', 'rice', 'flour', 'oats',
  'quinoa', 'couscous', 'breadcrumbs', 'chocolate',
  'tomato', 'onion', 'carrot', 'potato', 'spinach', 'broccoli',
  'mushroom', 'pepper', 'zucchini', 'eggplant', 'cabbage', 'cucumber',
  'apple', 'banana', 'mango', 'strawberries',
]

const VOLUME_ONLY = [
  'milk', 'cream', 'coconut milk', 'coconut cream', 'almond milk', 'oat milk',
  'wine', 'beer', 'stock', 'broth',
  'juice',
]

const COUNT_ONLY = [
  'egg', 'eggs', 'lemon', 'lime', 'orange',
]

export function getIngredientDomain(name) {
  const n = (name || '').toLowerCase()
  if (WEIGHT_ONLY.some(w => n.includes(w))) return 'weight'
  if (VOLUME_ONLY.some(v => n.includes(v))) return 'volume'
  if (COUNT_ONLY.some(c => n === c || n.startsWith(c))) return 'count'
  return 'any'
}

/**
 * Sanitise a unit against the ingredient's physical domain.
 * Returns the corrected unit (may be empty string if the unit is nonsensical).
 *
 * Examples:
 *   sanitiseUnit('chicken', 'L')   → ''    (volume on weight-domain ingredient)
 *   sanitiseUnit('milk',    'g')   → ''    (weight on volume-domain ingredient)
 *   sanitiseUnit('milk',    'ml')  → 'ml'  ✓
 *   sanitiseUnit('chicken', 'g')   → 'g'   ✓
 *   sanitiseUnit('salt',    'tsp') → 'tsp' ✓  (any domain)
 *   sanitiseUnit('eggs',    '')    → ''    ✓  (count, no unit fine)
 */
export function sanitiseUnit(ingredientName, unit) {
  if (!unit) return ''
  const domain = getIngredientDomain(ingredientName)
  const u = unit.toLowerCase().trim()

  if (domain === 'weight' && isVolumeUnit(u)) return ''
  if (domain === 'volume' && isWeightUnit(u)) return ''
  if (domain === 'count' && (isWeightUnit(u) || isVolumeUnit(u))) return ''
  return unit
}

// ─── Aggregation helper ───────────────────────────────────────────────────────

/**
 * Attempt to merge incoming ingredient into existing fridge item.
 *
 * Returns null if the units are incompatible (caller should insert new row).
 * Returns { quantity, unit } update payload if merge is possible.
 */
export function mergeQuantity(existing, incoming) {
  const existQty  = Number(existing.quantity) || 0
  const existUnit = (existing.unit || '').toLowerCase()
  const inQty     = Number(incoming.quantity) || 0
  const inUnit    = (incoming.unit || '').toLowerCase()

  // Neither has a quantity → nothing to merge
  if (existQty === 0 && inQty === 0) return { quantity: null, unit: existing.unit }

  // Convert both to base, then back to the existing unit
  const { amount: existBase, unit: baseUnit } = toBaseUnit(existQty, existUnit)
  const { amount: inBase,    unit: baseIn   } = toBaseUnit(inQty,    inUnit)

  // Incompatible domains (weight vs volume, weight vs count, or unit vs unit-less)
  if (baseUnit !== baseIn) return null

  const sumBase = existBase + inBase
  const display = fromBaseUnit(sumBase, baseUnit)
  return { quantity: display.amount, unit: display.unit }
}
