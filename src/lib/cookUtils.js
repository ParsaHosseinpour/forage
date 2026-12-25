import { parseIngredientLine, NON_NUMERIC_UNITS } from './recipeParsing.js'
import { ingredientMatches } from './ingredientMatch.js'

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

// ── Lookup helpers ────────────────────────────────────────────────────────────

function lookupTypicalWeight(ingName) {
  const n = ingName.toLowerCase()
  // Longest key first so more-specific entries win
  for (const { key, g } of TYPICAL_WEIGHTS_G) {
    if (n.includes(key)) return g
  }
  return null
}

function lookupTypicalVolume(ingName) {
  const n = ingName.toLowerCase()
  for (const { key, ml } of TYPICAL_VOLUMES_ML) {
    if (n.includes(key)) return ml
  }
  return null
}

// ── Core conversion ───────────────────────────────────────────────────────────

/**
 * Convert `amount recipeUnit` into `fridgeUnit` scale.
 *
 * Returns:
 *   { value: number, isEstimated: false }  — exact conversion
 *   { value: number, isEstimated: true  }  — estimated via typical weight/volume
 *   null                                   — genuinely incompatible, no estimate
 */
export function convertUnits(amount, recipeUnit, fridgeUnit, ingName) {
  const ru = (recipeUnit || '').toLowerCase().trim()
  const fu = (fridgeUnit || '').toLowerCase().trim()
  const exact = (v) => ({ value: v, isEstimated: false })
  const est   = (v) => ({ value: v, isEstimated: true  })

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
    // "2 chicken breasts" → g → fridge unit
    return est((amount * gPerPiece) / TO_GRAMS[fu])
  }
  if (TO_GRAMS[ru] && COUNT_UNITS.has(fu) && gPerPiece != null) {
    // "500g chicken" → pieces
    return est((amount * TO_GRAMS[ru]) / gPerPiece)
  }

  // ── Cross-dimensional: count ↔ volume ──────────────────────────────────────
  const mlPerPiece = lookupTypicalVolume(ingName)

  if (COUNT_UNITS.has(ru) && TO_ML[fu] && mlPerPiece != null) {
    return est((amount * mlPerPiece) / TO_ML[fu])
  }
  if (TO_ML[ru] && COUNT_UNITS.has(fu) && mlPerPiece != null) {
    return est((amount * TO_ML[ru]) / mlPerPiece)
  }

  // ── Unresolvable ───────────────────────────────────────────────────────────
  // e.g. count ingredient not in lookup table, or weight vs volume
  return null
}

// ── Ingredient qty extraction ─────────────────────────────────────────────────

export function extractIngredientQty(ing) {
  if (!ing) return { amount: null, unit: '', name: '' }

  // Even when amount is provided, re-parse `original`/`name` if unit is empty
  // and the text carries a leading unit or "to taste" qualifier (older snapshots).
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

  if (pantryStaples.some(s => ingredientMatches(s, ingName))) {
    return { coverage: 1, haveQty: null, neededQty: recipeAmount, unit: recipeUnit }
  }

  const matching = fridgeItems.filter(f => ingredientMatches(f.name, ingName))
  if (matching.length === 0) {
    return { coverage: 0, haveQty: 0, neededQty: recipeAmount, unit: recipeUnit }
  }

  if (recipeAmount === null || NON_NUMERIC_UNITS.has(recipeUnit)) {
    return { coverage: 1, haveQty: null, neededQty: null, unit: recipeUnit }
  }

  // Sum compatible quantities across matching fridge rows in the first row's unit.
  let totalHave = 0
  let requiredInUnit = null
  let refUnit = ''
  let comparableFound = false

  for (const row of matching) {
    if (row.quantity == null) {
      return { coverage: 1, haveQty: null, neededQty: recipeAmount, unit: recipeUnit }
    }
    const rowQty = Number(row.quantity)
    const rowUnit = (row.unit || '').toLowerCase().trim()
    if (!Number.isFinite(rowQty)) continue

    if (!comparableFound) {
      const conv = convertUnits(recipeAmount, recipeUnit, rowUnit, ingName)
      if (!conv || conv.value <= 0) continue
      comparableFound = true
      refUnit = rowUnit
      requiredInUnit = conv.value
      totalHave += rowQty
    } else {
      const convRow = convertUnits(rowQty, rowUnit, refUnit, ingName)
      if (convRow) totalHave += convRow.value
    }
  }

  if (!comparableFound || requiredInUnit === null || requiredInUnit <= 0) {
    return { coverage: 1, haveQty: null, neededQty: recipeAmount, unit: recipeUnit }
  }

  const coverage = Math.min(1, Math.max(0, totalHave / requiredInUnit))
  return {
    coverage: parseFloat(coverage.toFixed(3)),
    haveQty: parseFloat(totalHave.toFixed(2)),
    neededQty: parseFloat(requiredInUnit.toFixed(2)),
    unit: refUnit,
  }
}

// ── Deduction plan ────────────────────────────────────────────────────────────

/**
 * Build a deduction plan for a recipe against the current fridge inventory.
 *
 * Each plan item:
 *   fridgeItem   — the matched fridge row
 *   recipeQty    — { amount, unit } as stated in the recipe
 *   deductedQty  — amount to remove, expressed in the fridge's unit
 *   remaining    — fridgeQty - deductedQty
 *   willDelete   — true ONLY if canCompute && remaining ≤ 0
 *   canCompute   — true if deductedQty is a real number
 *   isEstimated  — true if the deduction used a typical weight/volume estimate
 *   typicalNote  — human-readable explanation of the estimate (e.g. "~200g/piece")
 */
export function buildDeductionPlan(recipeIngredients, fridgeItems, pantryStaples = []) {
  const isStaple = (name) => pantryStaples.some(s => ingredientMatches(s, name))
  const plan = []
  const indexByFridgeId = new Map()

  for (const ing of recipeIngredients) {
    const { amount: recipeAmount, unit: recipeUnit, name: ingName } = extractIngredientQty(ing)
    if (!ingName) continue
    if (isStaple(ingName)) continue

    // Normalized word-boundary + synonym match against fridge
    const fridgeItem = fridgeItems.find(f => ingredientMatches(f.name, ingName))
    if (!fridgeItem) continue
    // If the matched fridge item itself is marked as a pantry staple, leave it alone
    if (isStaple(fridgeItem.name)) continue

    const fridgeQty      = fridgeItem.quantity != null ? Number(fridgeItem.quantity) : null
    const fridgeUnit     = (fridgeItem.unit || '').toLowerCase().trim()
    const recipeUnitNorm = (recipeUnit || '').toLowerCase().trim()

    // Non-numeric recipe measure ("To taste", "Pinch", etc.) or missing qty:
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

    const { value: deductedQty, isEstimated } = result

    // If an earlier line already targeted this fridge row, accumulate deductions
    if (indexByFridgeId.has(fridgeItem.id)) {
      const existing = plan[indexByFridgeId.get(fridgeItem.id)]
      if (existing.canCompute) {
        const nextDeducted = existing.deductedQty + deductedQty
        const nextRemaining = fridgeQty - nextDeducted
        existing.deductedQty = parseFloat(nextDeducted.toFixed(4))
        existing.remaining   = parseFloat(nextRemaining.toFixed(4))
        existing.willDelete  = nextRemaining <= 0
        existing.isEstimated = existing.isEstimated || isEstimated
        continue
      }
      // Replace an earlier non-computable entry (e.g. "to taste Salt") with the real qty
      const remaining = fridgeQty - deductedQty
      let typicalNote = null
      if (isEstimated) {
        const gpp = lookupTypicalWeight(ingName)
        const mpp = lookupTypicalVolume(ingName)
        if (gpp != null) typicalNote = `~${gpp}g per piece`
        else if (mpp != null) typicalNote = `~${mpp}ml per unit`
      }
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

    // Build a human note for estimates
    let typicalNote = null
    if (isEstimated) {
      const gpp = lookupTypicalWeight(ingName)
      const mpp = lookupTypicalVolume(ingName)
      if (gpp != null) typicalNote = `~${gpp}g per piece`
      else if (mpp != null) typicalNote = `~${mpp}ml per unit`
    }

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

/** Format a quantity + unit nicely for display */
export function formatQty(amount, unit) {
  if (amount == null) return ''
  const n = Number.isInteger(amount) ? amount : parseFloat(amount.toFixed(1))
  return unit ? `${n} ${unit}` : String(n)
}
