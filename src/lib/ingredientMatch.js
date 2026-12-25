import { normalizeIngredient } from './ingredientNormalize.js'

const COMPOUND_EXACT = new Set([
  'ice cream', 'sour cream', 'whipped cream',
  'peanut butter', 'almond butter', 'cashew butter',
  'coconut milk', 'coconut cream', 'coconut oil',
  'almond milk', 'oat milk', 'rice milk', 'soy milk',
  'sweet potato',
  'sesame oil', 'truffle oil', 'chili oil', 'chilli oil', 'walnut oil', 'flaxseed oil',
  'bell pepper', 'green bell pepper', 'red bell pepper', 'yellow bell pepper',
  'red pepper', 'green pepper', 'yellow pepper',
  'chili pepper', 'chilli pepper', 'jalapeno pepper', 'cayenne pepper',
])

const SYNONYM_GROUPS = [
  new Set([
    'yeast',
    'active dry yeast',
    'instant yeast',
    'dry yeast',
    'fast acting yeast',
    'rapid rise yeast',
    'bread yeast',
    'fresh yeast',
    'baker yeast',
    'bakers yeast',
  ]),
  new Set([
    'oil',
    'olive oil',
    'vegetable oil',
    'sunflower oil',
    'canola oil',
    'rapeseed oil',
    'corn oil',
    'cooking oil',
    'neutral oil',
    'grapeseed oil',
    'avocado oil',
  ]),
  new Set([
    'pepper',
    'black pepper',
    'cracked pepper',
    'cracked black pepper',
    'black peppercorn',
    'peppercorn',
  ]),
  new Set([
    'onion',
    'yellow onion',
    'brown onion',
    'white onion',
  ]),
]

const CANONICAL_ALIASES = new Map([
  ['garlic clove', 'garlic'],
  ['clove garlic', 'garlic'],
  ['yellow onion', 'onion'],
  ['brown onion', 'onion'],
  ['celery stalk', 'celery'],
])

const LEADING_QTY_NOISE = /^\s*(?:to\s+taste|pinch(?:\s+of)?|dash(?:\s+of)?|splash(?:\s+of)?|drizzle(?:\s+of)?|handful(?:\s+of)?)\s+/i

export function cleanForMatch(str) {
  if (!str) return ''
  const raw = String(str)
  const head = raw.includes(',') ? raw.split(',')[0].trim() : raw
  const withoutNotes = (head || raw)
    .replace(/\([^)]*\)/g, ' ')
    .replace(LEADING_QTY_NOISE, '')
  return normalizeIngredient(withoutNotes)
    .replace(/[,;:.!?()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Canonical key for deduplicating fridge items and shopping list rows.
 * Collapses plurals/adjectives ("Carrots" -> "carrot"), "Garlic Clove" -> "garlic",
 * and "Yellow Onion" -> "onion", while keeping distinct items separate.
 */
export function canonicalIngredientKey(str) {
  const cleaned = cleanForMatch(str)
  if (!cleaned) return ''
  return CANONICAL_ALIASES.get(cleaned) ?? cleaned
}

function sameSynonymGroup(a, b) {
  for (const group of SYNONYM_GROUPS) {
    if (group.has(a) && group.has(b)) return true
  }
  return false
}

export function ingredientMatches(a, b) {
  const f = cleanForMatch(a)
  const r = cleanForMatch(b)
  if (!f || !r) return false
  if (f === r) return true

  // Check canonical aliases (e.g. garlic <-> garlic clove, onion <-> yellow onion)
  const cf = CANONICAL_ALIASES.get(f) ?? f
  const cr = CANONICAL_ALIASES.get(r) ?? r
  if (cf === cr) return true

  // Guard pepper spice against bell/chili pepper vegetables before synonym/substring checks
  const isBarePepper = (x) => x === 'pepper' || x === 'black pepper'
  const isVegPepper = (x) =>
    /^(bell|red|green|yellow|orange|sweet|chili|chilli|jalapeno|serrano|poblano)\s+(?:bell\s+)?pepper$/.test(x)
  if ((isBarePepper(f) && isVegPepper(r)) || (isBarePepper(r) && isVegPepper(f))) {
    return false
  }

  if (sameSynonymGroup(f, r)) return true

  const rContainsF = ` ${r} `.includes(` ${f} `)
  const fContainsR = ` ${f} `.includes(` ${r} `)
  if (!rContainsF && !fContainsR) return false

  const longer = f.length >= r.length ? f : r
  const shorter = f.length < r.length ? f : r
  if (COMPOUND_EXACT.has(longer)) {
    return longer.startsWith(`${shorter} `) || longer === shorter
  }
  return true
}

export function fridgeContains(ingredientName, fridgeIngredients = []) {
  return fridgeIngredients.some((f) => ingredientMatches(f, ingredientName))
}
