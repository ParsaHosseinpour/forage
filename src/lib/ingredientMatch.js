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

// When a multi-word ingredient ends in one of these head nouns, it is a
// fundamentally different product from its modifier (e.g. "beef broth" != "beef",
// "olive oil" != "olive", "tomato paste" != "tomato", "garlic powder" != "garlic").
// Note: 'cheese' and 'leaf' are intentionally omitted so varieties like
// "Mozzarella" <-> "Mozzarella cheese" and "Basil" <-> "Basil leaves" match.
const DERIVED_HEAD_NOUNS = new Set([
  'broth', 'stock', 'bouillon', 'soup', 'consomme', 'gravy',
  'sauce', 'paste', 'puree', 'powder', 'granule', 'seasoning', 'rub', 'mix',
  'extract', 'essence', 'vinegar', 'wine', 'beer', 'cider', 'water',
  'oil', 'butter', 'milk', 'cream', 'yogurt', 'yoghurt',
  'jam', 'jelly', 'syrup', 'glaze', 'wash', 'salt', 'sugar', 'flour', 'starch',
  'chip', 'cracker', 'noodle', 'pasta', 'bread', 'bun', 'cake', 'cookie',
  'cube', 'seed', 'flake', 'tea', 'coffee', 'soda', 'ice',
  'juice', 'zest', 'peel', 'rind', 'drink',
])

// Compounds where a bare modifier must NOT match the compound (e.g. "cream" != "cream cheese",
// "curry" != "curry leaf", "goat" != "goat cheese").
const COMPOUND_REQUIRE_HEAD = new Set([
  'cream cheese', 'cottage cheese', 'blue cheese', 'goat cheese', 'mac and cheese',
  'curry leaf', 'bay leaf',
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
  new Set([
    'broth',
    'stock',
  ]),
]

const CANONICAL_ALIASES = new Map([
  ['garlic clove', 'garlic'],
  ['clove garlic', 'garlic'],
  ['yellow onion', 'onion'],
  ['brown onion', 'onion'],
  ['celery stalk', 'celery'],
])

const LEADING_QTY_NOISE = /^\s*(?:to\s+(?:taste|serve|glaze|garnish|dust|brush|grease|coat|baste|drizzle|top|fry|sprinkle)|for\s+(?:deep\s+|shallow\s+|pan\s+)?(?:frying|brushing|greasing|dusting|serving|garnish(?:ing)?|glazing|basting|coating|drizzling|topping|cooking|roasting|baking|dipping|saut[eé]ing)|garnish(?:\s+with)?|topping|sprinkling|dusting|glaze|frying|serving|basting|brushing|greasing|coating|drizzling|pinch(?:\s+of)?|dash(?:\s+of)?|splash(?:\s+of)?|drizzle(?:\s+of)?|handful(?:\s+of)?|knob(?:\s+of)?|part(?:s)?\s+(?:of\s+)?)\s+/i

export function cleanForMatch(str) {
  if (!str) return ''
  const raw = String(str)
  const head = raw.includes(',') ? raw.split(',')[0].trim() : raw
  let withoutNotes = (head || raw).replace(/\([^)]*\)/g, ' ')
  let prev
  do {
    prev = withoutNotes
    withoutNotes = withoutNotes.replace(LEADING_QTY_NOISE, '')
  } while (withoutNotes !== prev)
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

function hasDerivedHeadMismatch(shorter, longer) {
  const longTokens = longer.split(' ').filter(Boolean)
  if (longTokens.length < 2) return false
  const head = longTokens[longTokens.length - 1]
  if (!DERIVED_HEAD_NOUNS.has(head)) return false
  const shortTokens = new Set(shorter.split(' ').filter(Boolean))
  if (shortTokens.has(head)) return false
  // Allow "broth" <-> "stock" head-noun equivalence (e.g. "beef broth" <-> "beef stock")
  if ((head === 'broth' && shortTokens.has('stock')) || (head === 'stock' && shortTokens.has('broth'))) {
    return false
  }
  return true
}

function matchScore(a, b) {
  if (!a || !b) return 0
  const rawA = String(a).toLowerCase().trim()
  const rawB = String(b).toLowerCase().trim()
  if (!rawA || !rawB) return 0
  if (rawA === rawB) return 100

  const f = cleanForMatch(a)
  const r = cleanForMatch(b)
  if (!f || !r) return 0
  if (f === r) return 90

  const cf = CANONICAL_ALIASES.get(f) ?? f
  const cr = CANONICAL_ALIASES.get(r) ?? r
  if (cf === cr) return 80

  // Guard pepper spice against bell/chili pepper vegetables before synonym/substring checks
  const isBarePepper = (x) => x === 'pepper' || x === 'black pepper'
  const isVegPepper = (x) =>
    /^(bell|red|green|yellow|orange|sweet|chili|chilli|jalapeno|serrano|poblano)\s+(?:bell\s+)?pepper$/.test(x)
  if ((isBarePepper(f) && isVegPepper(r)) || (isBarePepper(r) && isVegPepper(f))) {
    return 0
  }

  if (sameSynonymGroup(f, r)) return 70

  // Match "beef broth" <-> "beef stock"
  const fTokens = f.split(' ')
  const rTokens = r.split(' ')
  const fHead = fTokens[fTokens.length - 1]
  const rHead = rTokens[rTokens.length - 1]
  if (
    ((fHead === 'broth' && rHead === 'stock') || (fHead === 'stock' && rHead === 'broth')) &&
    fTokens.slice(0, -1).join(' ') === rTokens.slice(0, -1).join(' ')
  ) {
    return 70
  }

  const rContainsF = ` ${r} `.includes(` ${f} `)
  const fContainsR = ` ${f} `.includes(` ${r} `)
  if (!rContainsF && !fContainsR) return 0

  const longer = f.length >= r.length ? f : r
  const shorter = f.length < r.length ? f : r
  if (COMPOUND_EXACT.has(longer)) {
    if (!(longer.startsWith(`${shorter} `) || longer === shorter)) return 0
  }
  if (COMPOUND_REQUIRE_HEAD.has(longer) && shorter !== longer) {
    const head = longer.split(' ').pop()
    if (!shorter.split(' ').includes(head)) return 0
  }
  if (hasDerivedHeadMismatch(shorter, longer)) return 0

  // Prefer closer token-count matches over looser ones
  const tokenDiff = Math.abs(fTokens.length - rTokens.length)
  return Math.max(10, 60 - tokenDiff * 10)
}

export function ingredientMatches(a, b) {
  return matchScore(a, b) > 0
}

/**
 * Return the highest-specificity matching fridge row for an ingredient name,
 * avoiding arbitrary insertion-order hits (e.g. picking "Beef broth" over "Ground Beef").
 */
export function findBestFridgeMatch(ingredientName, fridgeItems = []) {
  let best = null
  let bestScore = 0
  for (const item of fridgeItems) {
    const score = matchScore(item?.name, ingredientName)
    if (score > bestScore) {
      bestScore = score
      best = item
    }
  }
  return best
}

export function findAllFridgeMatches(ingredientName, fridgeItems = []) {
  return fridgeItems
    .map((item) => ({ item, score: matchScore(item?.name, ingredientName) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item)
}

export function fridgeContains(ingredientName, fridgeIngredients = []) {
  return fridgeIngredients.some((f) => ingredientMatches(f, ingredientName))
}
