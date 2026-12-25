/**
 * Forage — Smart Ingredient Parser
 *
 * Parses natural language ingredient strings into structured objects.
 *
 * Handles:
 *   "500g chicken"          → { name: "chicken",   quantity: 500, unit: "g" }
 *   "2 tomatoes"            → { name: "tomatoes",  quantity: 2,   unit: "" }
 *   "1.5 kg beef mince"     → { name: "beef mince",quantity: 1.5, unit: "kg" }
 *   "1 cup olive oil"       → { name: "olive oil", quantity: 1,   unit: "cup" }
 *   "handful basil"         → { name: "basil",     quantity: 1,   unit: "handful" }
 *   "3 cloves garlic"       → { name: "garlic",    quantity: 3,   unit: "clove" }
 *   "a pinch of salt"       → { name: "salt",      quantity: 1,   unit: "pinch" }
 *   "eggs"                  → { name: "eggs",      quantity: null, unit: "" }
 *   "2 cans chopped tomato" → { name: "chopped tomato", quantity: 2, unit: "can" }
 *
 * Bulk parse: splits on commas, newlines, or semicolons.
 */

// Recognised units — order matters: longer aliases before shorter ones
const UNIT_MAP = {
  // Weight
  'kilogram':   'kg', 'kilograms': 'kg', 'kg': 'kg',
  'gram':       'g',  'grams':     'g',  'gr': 'g', 'g': 'g',
  'ounce':      'oz', 'ounces':    'oz', 'oz': 'oz',
  'pound':      'lb', 'pounds':    'lb', 'lb': 'lb', 'lbs': 'lb',
  // Volume
  'litre':      'L',  'litres':  'L',  'liter': 'L', 'liters': 'L', 'l': 'L',
  'millilitre': 'ml', 'millilitres': 'ml', 'milliliter': 'ml', 'ml': 'ml',
  'cup':        'cup',  'cups': 'cup',
  'tablespoon': 'tbsp', 'tablespoons': 'tbsp', 'tbsp': 'tbsp', 'tbs': 'tbsp',
  'teaspoon':   'tsp',  'teaspoons': 'tsp',    'tsp':  'tsp',   'ts': 'tsp',
  'fluid ounce':'fl oz','fluid ounces': 'fl oz', 'fl oz': 'fl oz',
  // Count
  'piece':   'piece', 'pieces': 'piece',
  'bunch':   'bunch', 'bunches': 'bunch',
  'clove':   'clove', 'cloves': 'clove',
  'slice':   'slice', 'slices': 'slice',
  'can':     'can',   'cans': 'can', 'tin': 'can', 'tins': 'can',
  'jar':     'jar',   'jars': 'jar',
  'bag':     'bag',   'bags': 'bag',
  'head':    'head',  'heads': 'head',
  'stalk':   'stalk', 'stalks': 'stalk',
  'sprig':   'sprig', 'sprigs': 'sprig',
  'handful': 'handful', 'handfuls': 'handful',
  'pinch':   'pinch',   'pinches': 'pinch',
  'dash':    'dash',    'dashes': 'dash',
  'drop':    'drop',    'drops': 'drop',
  'sheet':   'sheet',   'sheets': 'sheet',
  'rasher':  'rasher',  'rashers': 'rasher',
  'fillet':  'fillet',  'fillets': 'fillet',
}

// Sorted by length descending so "tablespoon" matches before "table"
const UNIT_KEYS = Object.keys(UNIT_MAP).sort((a, b) => b.length - a.length)

// Fraction characters → decimal
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 0.333, '⅔': 0.667, '⅛': 0.125 }

// Articles and noise words to strip from ingredient names
const NOISE = /^(of|the|a|an|some|fresh|dried|frozen|organic|large|small|medium|big|ripe|raw|cooked|minced|chopped|diced|sliced|grated|crushed)\s+/gi

const round3 = (x) => Math.round(x * 1000) / 1000

function normaliseNum(s) {
  // Mixed numbers come first, while their pieces are still intact:
  // "1½" / "1 ½" -> 1.5   and   "1 1/2" -> 1.5
  s = s.replace(/(\d+)\s*(½|¼|¾|⅓|⅔|⅛)/g, (_, n, f) => String(round3(Number(n) + FRACTIONS[f])))
  s = s.replace(/(\d+)\s+(\d+)\/(\d+)/g, (_, w, n, d) => String(round3(Number(w) + Number(n) / Number(d))))
  // Then a lone fraction character ("½ cup") and "1/2" style
  for (const [frac, val] of Object.entries(FRACTIONS)) {
    s = s.replace(frac, String(val))
  }
  s = s.replace(/(\d+)\/(\d+)/g, (_, n, d) => String(round3(Number(n) / Number(d))))
  return s
}

/**
 * Parse a single ingredient string.
 * @param {string} raw
 * @returns {{ name: string, quantity: number|null, unit: string, original: string }}
 */
export function parseIngredient(raw) {
  let s = normaliseNum(raw.trim())
  const original = raw.trim()
  let quantity = null
  let unit = ''

  // Strip leading non-numeric taste/pour phrases ("To taste pepper", "Drizzle olive oil")
  const tasteMatch = s.match(/^(to\s+taste|as\s+needed|a\s+pinch\s+of|splash|drizzle)\s+/i)
  if (tasteMatch) {
    const phrase = tasteMatch[1].toLowerCase().replace(/\s+/g, ' ')
    unit = phrase.includes('pinch') ? 'pinch' : phrase
    s = s.slice(tasteMatch[0].length).trim()
  } else {
    // Strip leading "a pinch of" / "a handful of"
    s = s.replace(/^a\s+/i, '')

    // Extract leading number (incl. decimals)
    const numMatch = s.match(/^([\d.]+)\s*/)
    if (numMatch) {
      quantity = parseFloat(numMatch[1])
      s = s.slice(numMatch[0].length).trim()
    }

    // Extract unit from the start of what's left
    const lc = s.toLowerCase()
    for (const key of UNIT_KEYS) {
      if (lc.startsWith(key) && (lc.length === key.length || /[\s,.]/.test(lc[key.length]))) {
        unit = UNIT_MAP[key]
        s = s.slice(key.length).trim()
        break
      }
    }
  }

  // Strip noise adjectives from the start of the ingredient name
  let name = s.replace(NOISE, '').trim()

  // Capitalise first letter
  name = name.charAt(0).toUpperCase() + name.slice(1)

  // If nothing parsed as a name, use the whole raw string
  if (!name) name = original

  return { name, quantity, unit, original }
}

/**
 * Parse a bulk input string (comma/newline/semicolon separated) into an array.
 * Filters out blank lines.
 * @param {string} text
 * @returns {Array<{ name, quantity, unit, original }>}
 */
export function parseBulkIngredients(text) {
  return text
    .split(/[,\n;]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(parseIngredient)
    .filter(item => item.name.length > 0)
}

/**
 * Auto-detect the likely category of an ingredient name.
 * Returns one of the CATEGORIES values.
 */
export function detectCategory(name) {
  const n = String(name || '').toLowerCase().replace(/[-‐‑–—]+/g, ' ').trim()

  // Non-dairy plant milks / nut butters and canned/dry legumes go to pantry
  // before dairy/frozen regexes run (prevents "chickpeas" matching "peas").
  if (/\b(peanut butter|almond butter|cashew butter|coconut milk|coconut cream|almond milk|oat milk|soy milk|rice milk|chickpeas?|lentils?|split peas?|black eyed peas?|black beans?|kidney beans?|cannellini|pinto beans?|navy beans?|beans?)\b/.test(n)
    && !/\b(green beans?|french beans?|runner beans?|string beans?)\b/.test(n)) {
    return 'pantry'
  }

  if (/\b(chicken|beef|pork|lamb|turkey|salmon|tuna|shrimp|prawns?|bacon|ham|sausages?|mince|steak|fillets?|duck|veal|cod|tofu|tempeh|seitan|tilapia|trout|halibut|crab|lobster|clams?|mussels?|scallops?|chorizo|pancetta|salami|prosciutto|squid|octopus)\b/.test(n)) {
    return 'protein'
  }

  if (/\b(milk|cheese|butter|cream|yogurt|yoghurt|eggs?|parmesan|mozzarella|feta|cheddar|ricotta|paneer|halloumi|ghee|kefir|buttermilk|mascarpone|brie|gruyere|gouda|monterey jack)\b/.test(n)
    && !/\b(ice cream|butterhead)\b/.test(n)) {
    return 'dairy'
  }

  if (/\b(pasta|spaghetti|linguine|fettuccine|penne|rigatoni|macaroni|lasagna|lasagne|orzo|gnocchi|tagliatelle|fusilli|farfalle|ramen|udon|soba|vermicelli|rice|bread|baguette|sourdough|ciabatta|pita|naan|bagel|brioche|roti|chapati|flour|oats?|noodles?|quinoa|couscous|tortillas?|crackers?|cereal|barley|bulgur|rye|farro|polenta|semolina|cornmeal|breadcrumbs?|breadcrumb|panko)\b/.test(n)) {
    return 'grains'
  }

  if (/\b(bell peppers?|red peppers?|green peppers?|yellow peppers?|orange peppers?|sweet peppers?|jalapenos?|serrano|poblano|green beans?|french beans?|runner beans?)\b/.test(n)
    && !/\b(flakes?|powder|paste|sauce)\b/.test(n)) {
    return 'produce'
  }

  if (/\b(salt|black pepper|white pepper|ground pepper|peppercorns?|cayenne|paprika|cumin|turmeric|cinnamon|oregano|thyme|rosemary|curry|coriander|cardamom|saffron|sumac|nutmeg|allspice|star anise|fennel seeds?|sesame seeds?|oil|vinegar|soy|tamari|worcestershire|sauce|spices?|sugar|honey|syrup|stock|broth|extract|baking|yeast|cornstarch|cornflour|cocoa|chocolate|mustard|ketchup|mayo|mayonnaise|paste|powder|seasoning|olives?|capers?|tahini|miso|canned|tinned|lard|bay lea(?:f|ves)|red pepper flakes?|pepper flakes?)\b/.test(n)) {
    return 'pantry'
  }

  // Bare "pepper" (not bell/red/green/etc.) is the pantry spice.
  if (/\bpepper\b/.test(n)) {
    return 'pantry'
  }

  if (/\b(frozen|ice cream|gelato|sorbet|popsicles?|peas|garden peas|green peas|petit pois)\b/.test(n)) {
    return 'frozen'
  }

  return 'produce'
}
