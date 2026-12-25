import { parseIngredientLine, NON_NUMERIC_UNITS } from './recipeParsing.js'
import { ingredientMatches, findBestFridgeMatch, findAllFridgeMatches } from './ingredientMatch.js'
import { formatFraction } from './unitNorm.js'

/**
 * Forage — Cook It deduction utilities.
 *
 * Unit conversion strategy:
 *
 *   1. Same unit / same dimension  → exact conversion (g↔kg, ml↔L, etc.)
 *   2. Both count-like             → 1:1 compatible (piece ↔ clove ↔ slice …)
 *   3. Cross-dimensional (count↔weight, count↔volume)
 *        → look up TYPICAL_WEIGHTS / TYPICAL_VOLUMES for the ingredient name
 *          and estimate; mark result isEstimated:true so the UI can flag it
 *        → if ingredient not in table: canCompute:false — shown in modal with
 *          editable input so user decides the deduction manually
 *   4. Weight ↔ volume             → genuinely incompatible, canCompute:false
 */

// ── Unit tables (all keys lowercase) ─────────────────────────────────────────

const TO_GRAMS = {
  g: 1, gram: 1, grams: 1,
  kg: 1000, kilogram: 1000, kilograms: 1000,
  oz: 28.35, ounce: 28.35, ounces: 28.35,
  lb: 453.6, lbs: 453.6, pound: 453.6, pounds: 453.6,
}

const TO_ML = {
  ml: 1, milliliter: 1, millilitre: 1, milliliters: 1, millilitres: 1,
  l: 1000, liter: 1000, litre: 1000, liters: 1000, litres: 1000,
  'fl oz': 29.57, 'fluid ounce': 29.57, 'fluid ounces': 29.57,
  cup: 240, cups: 240,
  tbsp: 15, tablespoon: 15, tablespoons: 15, tbs: 15,
  tsp: 5,  teaspoon: 5,  teaspoons: 5,
}

const COUNT_UNITS = new Set([
  '', 'piece', 'pieces', 'pcs', 'pc', 'count', 'whole',
  'clove', 'cloves', 'slice', 'slices', 'bunch', 'bunches',
  'can', 'cans', 'tin', 'tins', 'jar', 'jars', 'bag', 'bags',
  'head', 'heads', 'stalk', 'stalks', 'sprig', 'sprigs',
  'handful', 'handfuls', 'pinch', 'pinches', 'dash', 'dashes',
  'rasher', 'rashers', 'fillet', 'fillets',
])

// ── Typical weight per piece (grams) ──────────────────────────────────────────
//
// Used when recipe says "2 chicken breasts" but fridge has "500g chicken breast".
// Keys are lowercase substrings; longest matching key wins.
// Source: common culinary references / average supermarket weights.

const TYPICAL_WEIGHTS_G = [
  // Proteins — ordered longest-first so "chicken breast" beats "chicken"
  { key: 'chicken breast',    g: 200 },
  { key: 'chicken thigh',     g: 130 },
  { key: 'chicken leg',       g: 250 },
  { key: 'chicken wing',      g:  90 },
  { key: 'chicken drumstick', g: 120 },
  { key: 'chicken',           g: 200 },   // fallback for plain "chicken"
  { key: 'beef steak',        g: 250 },
  { key: 'pork chop',         g: 200 },
  { key: 'lamb chop',         g: 120 },
  { key: 'salmon fillet',     g: 180 },
  { key: 'cod fillet',        g: 150 },
  { key: 'fish fillet',       g: 150 },
  { key: 'sausage',           g:  80 },
  { key: 'rasher',            g:  25 },
  { key: 'bacon',             g:  25 },   // per rasher
  // Dairy / eggs
  { key: 'large egg',         g:  70 },
  { key: 'egg',               g:  60 },
  // Produce — alliums
  { key: 'garlic clove',      g:   5 },
  { key: 'garlic',            g:   5 },
  { key: 'shallot',           g:  30 },
  { key: 'red onion',         g: 140 },
  { key: 'onion',             g: 150 },
  { key: 'leek',              g: 100 },
  // Tomatoes
  { key: 'cherry tomato',     g:  15 },
  { key: 'plum tomato',       g:  80 },
  { key: 'roma tomato',       g:  80 },
  { key: 'tomato',            g: 120 },
  // Other veg
  { key: 'bell pepper',       g: 150 },
  { key: 'red pepper',        g: 150 },
  { key: 'green pepper',      g: 150 },
  { key: 'yellow pepper',     g: 150 },
  { key: 'pepper',            g: 150 },
  { key: 'chilli',            g:  15 },
  { key: 'chili',             g:  15 },
  { key: 'jalapeno',          g:  15 },
  { key: 'portobello',        g:  80 },
  { key: 'mushroom',          g:  20 },
  { key: 'carrot',            g:  80 },
  { key: 'sweet potato',      g: 200 },
  { key: 'potato',            g: 150 },
  { key: 'zucchini',          g: 200 },
  { key: 'courgette',         g: 200 },
  { key: 'eggplant',          g: 300 },
  { key: 'aubergine',         g: 300 },
  { key: 'corn',              g: 150 },
  { key: 'cob',               g: 150 },
  { key: 'beetroot',          g: 200 },
  { key: 'turnip',            g: 150 },
  { key: 'parsnip',           g: 100 },
  { key: 'celery stalk',      g:  40 },
  { key: 'celery',            g:  40 },
  // Fruit
  { key: 'lemon',             g: 100 },
  { key: 'lime',              g:  70 },
  { key: 'orange',            g: 150 },
  { key: 'avocado',           g: 200 },
  { key: 'apple',             g: 180 },
  { key: 'pear',              g: 160 },
  { key: 'banana',            g: 120 },
  { key: 'mango',             g: 300 },
  { key: 'fig',               g:  50 },
  { key: 'date',              g:  25 },
]

// Typical volume per piece (ml) — for count↔volume mismatches
const TYPICAL_VOLUMES_ML = [
  { key: 'can of tomato',     ml: 400 },
  { key: 'can of coconut',    ml: 400 },
  { key: 'can of chickpea',   ml: 400 },
  { key: 'can of bean',       ml: 400 },
  { key: 'can of lentil',     ml: 400 },
  { key: 'can',               ml: 400 },
  { key: 'tin',               ml: 400 },
]

// Standard culinary densities (g per ml) for volume ↔ weight estimates
// (e.g. "1 tsp cumin" vs "50 g cumin" or "1 cup flour" vs "500 g flour").
// Longest key wins via whole-word matching; always marked isEstimated: true.
const DENSITY_G_PER_ML = [
  // Spices & seasonings (ordered longest-first)
  { key: 'chilli powder', gPerMl: 0.50 },
  { key: 'chili powder',  gPerMl: 0.50 },
  { key: 'curry powder',  gPerMl: 0.42 },
  { key: 'garlic powder', gPerMl: 0.62 },
  { key: 'onion powder',  gPerMl: 0.48 },
  { key: 'black pepper',  gPerMl: 0.46 },
  { key: 'white pepper',  gPerMl: 0.46 },
  { key: 'cayenne',       gPerMl: 0.36 },
  { key: 'pepper flakes', gPerMl: 0.36 },
  { key: 'kosher salt',   gPerMl: 0.60 },
  { key: 'sea salt',      gPerMl: 1.00 },
  { key: 'salt',          gPerMl: 1.20 },
  { key: 'baking powder', gPerMl: 0.92 },
  { key: 'baking soda',   gPerMl: 0.96 },
  { key: 'turmeric',      gPerMl: 0.60 },
  { key: 'cinnamon',      gPerMl: 0.52 },
  { key: 'paprika',       gPerMl: 0.46 },
  { key: 'sumac',         gPerMl: 0.46 },
  { key: 'pepper',        gPerMl: 0.46 },
  { key: 'nutmeg',        gPerMl: 0.44 },
  { key: 'cumin',         gPerMl: 0.42 },
  { key: 'clove',         gPerMl: 0.42 },
  { key: 'cloves',        gPerMl: 0.42 },
  { key: 'cardamom',      gPerMl: 0.40 },
  { key: 'allspice',      gPerMl: 0.38 },
  { key: 'coriander',     gPerMl: 0.36 },
  { key: 'ginger',        gPerMl: 0.36 },
  { key: 'saffron',       gPerMl: 0.14 },
  // Dried herbs (~1.2 g/tsp)
  { key: 'oregano',       gPerMl: 0.24 },
  { key: 'thyme',         gPerMl: 0.24 },
  { key: 'rosemary',      gPerMl: 0.24 },
  { key: 'basil',         gPerMl: 0.24 },
  { key: 'parsley',       gPerMl: 0.24 },
  { key: 'dill',          gPerMl: 0.24 },
  { key: 'mint',          gPerMl: 0.24 },
  { key: 'sage',          gPerMl: 0.24 },
  // Baking, sugars, grains
  { key: 'powdered sugar', gPerMl: 0.50 },
  { key: 'icing sugar',    gPerMl: 0.50 },
  { key: 'brown sugar',    gPerMl: 0.83 },
  { key: 'caster sugar',   gPerMl: 0.85 },
  { key: 'sugar',          gPerMl: 0.85 },
  { key: 'cornstarch',     gPerMl: 0.54 },
  { key: 'cornflour',      gPerMl: 0.54 },
  { key: 'yeast',          gPerMl: 0.62 },
  { key: 'cocoa',          gPerMl: 0.36 },
  { key: 'flour',          gPerMl: 0.50 },
  { key: 'rice',           gPerMl: 0.78 },
  { key: 'couscous',       gPerMl: 0.72 },
  { key: 'quinoa',         gPerMl: 0.71 },
  { key: 'breadcrumbs',    gPerMl: 0.45 },
  { key: 'panko',          gPerMl: 0.25 },
  { key: 'oats',           gPerMl: 0.38 },
  // Fats, sweeteners, condiments, liquids
  { key: 'peanut butter',  gPerMl: 1.06 },
  { key: 'tahini',         gPerMl: 1.06 },
  { key: 'butter',         gPerMl: 0.95 },
  { key: 'shortening',     gPerMl: 0.85 },
  { key: 'lard',           gPerMl: 0.85 },
  { key: 'oil',            gPerMl: 0.91 },
  { key: 'honey',          gPerMl: 1.42 },
  { key: 'maple syrup',    gPerMl: 1.33 },
  { key: 'syrup',          gPerMl: 1.38 },
  { key: 'molasses',       gPerMl: 1.42 },
  { key: 'treacle',        gPerMl: 1.42 },
  { key: 'tomato paste',   gPerMl: 1.08 },
  { key: 'mustard',        gPerMl: 1.05 },
  { key: 'mayonnaise',     gPerMl: 0.92 },
  { key: 'mayo',           gPerMl: 0.92 },
  { key: 'soy sauce',      gPerMl: 1.05 },
  { key: 'sour cream',     gPerMl: 1.00 },
  { key: 'yogurt',         gPerMl: 1.00 },
  { key: 'yoghurt',        gPerMl: 1.00 },
  { key: 'cream',          gPerMl: 1.00 },
  { key: 'buttermilk',     gPerMl: 1.00 },
  { key: 'milk',           gPerMl: 1.03 },
  { key: 'vinegar',        gPerMl: 1.01 },
  { key: 'broth',          gPerMl: 1.00 },
  { key: 'stock',          gPerMl: 1.00 },
  { key: 'water',          gPerMl: 1.00 },
  { key: 'wine',           gPerMl: 0.99 },
  { key: 'juice',          gPerMl: 1.03 },
]

// ── Lookup helpers ────────────────────────────────────────────────────────────

function lookupTypicalWeight(ingName) {
  const n = (ingName || '').toLowerCase()
  for (const { key, g } of TYPICAL_WEIGHTS_G) {
    if (n.includes(key)) return g
  }
  return null
}

function lookupTypicalVolume(ingName) {
  const n = (ingName || '').toLowerCase()
  for (const { key, ml } of TYPICAL_VOLUMES_ML) {
    if (n.includes(key)) return ml
  }
  return null
}

function lookupDensityGPerMl(ingName) {
  const n = (ingName || '').toLowerCase().replace(/[-‐‑–—]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!n) return null
  const isVegPepper = /\b(bell|red|green|yellow|orange|sweet|jalapeno|serrano|poblano)\s+(?:bell\s+)?pepper\b/.test(n)
  const padded = ` ${n} `
  for (const { key, gPerMl } of DENSITY_G_PER_ML) {
    if (key === 'pepper' && isVegPepper) continue
    if (padded.includes(` ${key} `)) return { gPerMl, key }
  }
  return null
}

// ── Core conversion ───────────────────────────────────────────────────────────

/**
 * Convert `amount recipeUnit` into `fridgeUnit` scale.
 *
 * Returns:
 *   { value: number, isEstimated: false }        — exact conversion
 *   { value: number, isEstimated: true, note? }  — estimated via typical weight/volume/density
 *   null                                         — genuinely incompatible, no estimate
 */
export function convertUnits(amount, recipeUnit, fridgeUnit, ingName) {
  const ru = (recipeUnit || '').toLowerCase().trim()
  const fu = (fridgeUnit || '').toLowerCase().trim()
  const exact = (v) => ({ value: v, isEstimated: false })
  const est   = (v, note = null) => (note ? { value: v, isEstimated: true, note } : { value: v, isEstimated: true })

  // ── Identical ──────────────────────────────────────────────────────────────
  if (ru === fu) return exact(amount)

  // ── Both count-like ────────────────────────────────────────────────────────
  if (COUNT_UNITS.has(ru) && COUNT_UNITS.has(fu)) return exact(amount)

  // ── Same physical dimension ────────────────────────────────────────────────
  if (TO_GRAMS[ru] && TO_GRAMS[fu]) {
    return exact((amount * TO_GRAMS[ru]) / TO_GRAMS[fu])
  }
  if (TO_ML[ru] && TO_ML[fu]) {
    return exact((amount * TO_ML[ru]) / TO_ML[fu])
  }

  // ── Cross-dimensional: count ↔ weight ──────────────────────────────────────
  const gPerPiece = lookupTypicalWeight(ingName)

  if (COUNT_UNITS.has(ru) && TO_GRAMS[fu] && gPerPiece != null) {
    return est((amount * gPerPiece) / TO_GRAMS[fu], `~${gPerPiece}g per piece`)
  }
  if (TO_GRAMS[ru] && COUNT_UNITS.has(fu) && gPerPiece != null) {
    return est((amount * TO_GRAMS[ru]) / gPerPiece, `~${gPerPiece}g per piece`)
  }

  // ── Cross-dimensional: count ↔ volume ──────────────────────────────────────
  const mlPerPiece = lookupTypicalVolume(ingName)

  if (COUNT_UNITS.has(ru) && TO_ML[fu] && mlPerPiece != null) {
    return est((amount * mlPerPiece) / TO_ML[fu], `~${mlPerPiece}ml per unit`)
  }
  if (TO_ML[ru] && COUNT_UNITS.has(fu) && mlPerPiece != null) {
    return est((amount * TO_ML[ru]) / mlPerPiece, `~${mlPerPiece}ml per unit`)
  }

  // ── Cross-dimensional: volume ↔ weight via culinary density ────────────────
  const density = lookupDensityGPerMl(ingName)
  if (density) {
    const { gPerMl } = density
    if (TO_ML[ru] && TO_GRAMS[fu]) {
      const ml = amount * TO_ML[ru]
      const g = ml * gPerMl
      const gPerUnit = parseFloat((TO_ML[ru] * gPerMl).toFixed(1))
      return est(g / TO_GRAMS[fu], `~${gPerUnit}g per ${ru} (estimate)`)
    }
    if (TO_GRAMS[ru] && TO_ML[fu]) {
      const g = amount * TO_GRAMS[ru]
      const ml = g / gPerMl
      return est(ml / TO_ML[fu], `~${gPerMl}g/ml (estimate)`)
    }
  }

  // ── Unresolvable ───────────────────────────────────────────────────────────
  return null
}

// ── Ingredient qty extraction ─────────────────────────────────────────────────

export function extractIngredientQty(ing) {
  if (!ing) return { amount: null, unit: '', name: '' }

  if (ing.amount !== undefined && ing.amount !== null) {
    const parsedName = parseIngredientLine(ing.name || ing.original || '')
    const unit = (ing.unit || parsedName.unit || '').toLowerCase().trim()
    return {
      amount: Number(ing.amount) || null,
      unit,
      name: parsedName.name || ing.name || '',
    }
  }

  const parsed = parseIngredientLine(ing.original || ing.name || '')
  return {
    amount: parsed.amount,
    unit: (parsed.unit || '').toLowerCase().trim(),
    name: parsed.name || ing.name || ing.original || '',
  }
}

// ── Quantity coverage helper (used by weighted match %) ───────────────────────

/**
 * Estimate how much of a recipe ingredient the user's fridge covers (0..1).
 * Returns { coverage: 1 } when the ingredient is a staple, has no numeric
 * quantity on either side, or has incompatible units.
 */
export function computeIngredientCoverage(ing, fridgeItems = [], pantryStaples = []) {
  const { amount: recipeAmount, unit: recipeUnit, name: ingName } = extractIngredientQty(ing)
  if (!ingName) return { coverage: 1, haveQty: null, neededQty: null, unit: '' }

  const isStaple = pantryStaples.some(s => ingredientMatches(s, ingName))
  const matching = findAllFridgeMatches(ingName, fridgeItems)
  if (matching.length === 0) {
    if (isStaple) return { coverage: 1, haveQty: null, neededQty: recipeAmount, unit: recipeUnit }
    return { coverage: 0, haveQty: 0, neededQty: recipeAmount, unit: recipeUnit }
  }

  if (recipeAmount === null || NON_NUMERIC_UNITS.has(recipeUnit)) {
    return { coverage: 1, haveQty: null, neededQty: null, unit: recipeUnit }
  }

  // Only combine rows matching the best specificity tier (e.g. avoid summing unrelated rows)
  const bestRow = matching[0]
  const bestIsStaple = isStaple || pantryStaples.some(s => ingredientMatches(s, bestRow.name))
  if (bestRow.quantity == null) {
    return { coverage: 1, haveQty: null, neededQty: recipeAmount, unit: recipeUnit }
  }

  const refUnit = (bestRow.unit || '').toLowerCase().trim()
  const reqConv = convertUnits(recipeAmount, recipeUnit, refUnit, ingName)
  if (!reqConv || reqConv.value <= 0) {
    return { coverage: 1, haveQty: null, neededQty: recipeAmount, unit: recipeUnit }
  }

  // Sum compatible quantities across matching fridge rows that share the best row's base identity
  let totalHave = Number(bestRow.quantity)
  for (let i = 1; i < matching.length; i += 1) {
    const row = matching[i]
    if (row.quantity == null) continue
    if (!ingredientMatches(row.name, bestRow.name)) continue
    const convRow = convertUnits(Number(row.quantity), (row.unit || '').toLowerCase().trim(), refUnit, ingName)
    if (convRow) totalHave += convRow.value
  }

  const coverage = Math.min(1, Math.max(0, totalHave / reqConv.value))
  // If user explicitly tracks a staple below what's needed, still show shortfall
  if (bestIsStaple && coverage >= 1) {
    return { coverage: 1, haveQty: parseFloat(totalHave.toFixed(2)), neededQty: parseFloat(reqConv.value.toFixed(2)), unit: refUnit }
  }
  return {
    coverage: parseFloat(coverage.toFixed(3)),
    haveQty: parseFloat(totalHave.toFixed(2)),
    neededQty: parseFloat(reqConv.value.toFixed(2)),
    unit: refUnit,
  }
}

// ── Deduction plan ────────────────────────────────────────────────────────────

/**
 * Build a deduction plan for a recipe against the current fridge inventory.
 *
 * By default (`deductTrackedStaples: true`), pantry staples that the user
 * explicitly tracks in `fridge_items` WITH a numeric quantity are still
 * deducted when a recipe specifies a numeric quantity (while non-numeric
 * lines like "To taste Salt" or "garnish Sugar" are never auto-deleted).
 * Untracked or absent pantry staples are skipped cleanly.
 */
export function buildDeductionPlan(
  recipeIngredients,
  fridgeItems,
  pantryStaples = [],
  { deductTrackedStaples = true } = {},
) {
  const isStaple = (name) => pantryStaples.some(s => ingredientMatches(s, name))
  const plan = []
  const indexByFridgeId = new Map()

  for (const ing of recipeIngredients) {
    const { amount: recipeAmount, unit: recipeUnit, name: ingName } = extractIngredientQty(ing)
    if (!ingName) continue

    const fridgeItem = findBestFridgeMatch(ingName, fridgeItems)
    if (!fridgeItem) continue

    const fridgeQty = fridgeItem.quantity != null ? Number(fridgeItem.quantity) : null
    const stapleMatch = isStaple(ingName) || isStaple(fridgeItem.name)

    // Skip staples when untracked or when caller opts out of deducting tracked staples
    if (stapleMatch && (!deductTrackedStaples || fridgeQty === null)) {
      continue
    }

    const fridgeUnit     = (fridgeItem.unit || '').toLowerCase().trim()
    const recipeUnitNorm = (recipeUnit || '').toLowerCase().trim()

    // Non-numeric recipe measure ("To taste", "Pinch", "for frying", "garnish", etc.) or missing qty:
    // NEVER auto-delete the user's fridge row.
    if (fridgeQty === null || recipeAmount === null || NON_NUMERIC_UNITS.has(recipeUnitNorm)) {
      if (!indexByFridgeId.has(fridgeItem.id)) {
        indexByFridgeId.set(fridgeItem.id, plan.length)
        plan.push({
          fridgeItem,
          recipeQty:   { amount: recipeAmount, unit: recipeUnit },
          deductedQty: null,
          remaining:   null,
          willDelete:  false,
          canCompute:  false,
          isEstimated: false,
          typicalNote: null,
        })
      }
      continue
    }

    const result = convertUnits(recipeAmount, recipeUnitNorm, fridgeUnit, ingName)

    if (result === null) {
      if (!indexByFridgeId.has(fridgeItem.id)) {
        indexByFridgeId.set(fridgeItem.id, plan.length)
        plan.push({
          fridgeItem,
          recipeQty:   { amount: recipeAmount, unit: recipeUnit },
          deductedQty: null,
          remaining:   null,
          willDelete:  false,
          canCompute:  false,
          isEstimated: false,
          typicalNote: null,
        })
      }
      continue
    }

    const { value: deductedQty, isEstimated, note } = result
    const typicalNote = isEstimated ? (note || null) : null

    if (indexByFridgeId.has(fridgeItem.id)) {
      const existing = plan[indexByFridgeId.get(fridgeItem.id)]
      if (existing.canCompute) {
        const nextDeducted = existing.deductedQty + deductedQty
        const nextRemaining = fridgeQty - nextDeducted
        existing.deductedQty = parseFloat(nextDeducted.toFixed(4))
        existing.remaining   = parseFloat(nextRemaining.toFixed(4))
        existing.willDelete  = nextRemaining <= 0
        existing.isEstimated = existing.isEstimated || isEstimated
        existing.typicalNote = existing.typicalNote || typicalNote
        continue
      }
      const remaining = fridgeQty - deductedQty
      plan[indexByFridgeId.get(fridgeItem.id)] = {
        fridgeItem,
        recipeQty:   { amount: recipeAmount, unit: recipeUnit },
        deductedQty: parseFloat(deductedQty.toFixed(4)),
        remaining:   parseFloat(remaining.toFixed(4)),
        willDelete:  remaining <= 0,
        canCompute:  true,
        isEstimated,
        typicalNote,
      }
      continue
    }

    const remaining = fridgeQty - deductedQty

    indexByFridgeId.set(fridgeItem.id, plan.length)
    plan.push({
      fridgeItem,
      recipeQty:   { amount: recipeAmount, unit: recipeUnit },
      deductedQty: parseFloat(deductedQty.toFixed(4)),
      remaining:   parseFloat(remaining.toFixed(4)),
      willDelete:  remaining <= 0,
      canCompute:  true,
      isEstimated,
      typicalNote,
    })
  }

  return plan
}

const _METRIC_UNITS = new Set(['g', 'ml'])

/** Format a quantity + unit nicely for display */
export function formatQty(amount, unit) {
  if (amount == null) return ''
  const num = Number(amount)
  const u = (unit || '').trim()
  const formatted = _METRIC_UNITS.has(u.toLowerCase())
    ? String(Number.isInteger(num) ? num : parseFloat(num.toFixed(1)))
    : formatFraction(num)
  return u ? `${formatted} ${u}` : formatted
}

/**
 * Merge a duplicate shopping list ingredient entry into an existing entry
 * without losing numeric amounts (e.g. "Carrot" + "12 oz Carrots" -> keeps 12 oz,
 * "200 g" + "12 oz" -> sums to ~540 g, "2" + "12 oz" -> "2 + 12 oz").
 */
export function mergeShoppingEntry(existing, incoming, recipeLabel) {
  if (recipeLabel && !existing.recipes.includes(recipeLabel)) {
    existing.recipes.push(recipeLabel)
  }

  const inAmt = incoming.amount != null && Number.isFinite(Number(incoming.amount))
    ? Number(incoming.amount)
    : null
  const inUnit = (incoming.unit || '').trim()
  const isInNumeric = inAmt !== null && !NON_NUMERIC_UNITS.has(inUnit.toLowerCase())

  if (!isInNumeric) return existing

  const exAmt = existing.amount != null && Number.isFinite(Number(existing.amount))
    ? Number(existing.amount)
    : null
  const exUnit = (existing.unit || '').trim()
  const isExNumeric = exAmt !== null && !NON_NUMERIC_UNITS.has(exUnit.toLowerCase())

  if (!isExNumeric) {
    existing.amount = inAmt
    existing.unit = inUnit
    existing.original = incoming.original || `${formatQty(inAmt, inUnit)} ${existing.name}`.trim()
    existing.quantities = [{ amount: inAmt, unit: inUnit, display: formatQty(inAmt, inUnit) }]
    existing.display = formatQty(inAmt, inUnit)
    return existing
  }

  // Do not sum two unitless numbers whose magnitudes differ by 10x or more
  // (e.g. "1 tomato paste" + "125 tomato paste" likely have different missing units).
  const bothUnitless = !exUnit && !inUnit
  const ratio = bothUnitless && exAmt > 0 && inAmt > 0
    ? Math.max(exAmt, inAmt) / Math.min(exAmt, inAmt)
    : 1
  const safeToSum = !bothUnitless || ratio < 10

  // Prefer exact same-dimension conversions (do not invent density guesses on a shopping list)
  const conv = safeToSum ? convertUnits(inAmt, inUnit, exUnit, existing.name) : null
  if (conv && !conv.isEstimated) {
    const sum = parseFloat((exAmt + conv.value).toFixed(2))
    existing.amount = sum
    existing.unit = exUnit
    existing.display = formatQty(sum, exUnit)
    existing.quantities = [{ amount: sum, unit: exUnit, display: existing.display }]
    existing.original = `${existing.display} ${existing.name}`.trim()
    return existing
  }

  // Incompatible units (e.g. "2" carrots + "12 oz" carrots): keep every quantity explicitly
  const list = Array.isArray(existing.quantities) && existing.quantities.length > 0
    ? [...existing.quantities]
    : [{ amount: exAmt, unit: exUnit, display: formatQty(exAmt, exUnit) }]
  list.push({ amount: inAmt, unit: inUnit, display: formatQty(inAmt, inUnit) })
  existing.quantities = list
  existing.display = list.map((q) => q.display).filter(Boolean).join(' + ')
  existing.original = `${existing.display} ${existing.name}`.trim()
  return existing
}
