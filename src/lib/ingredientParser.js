import { parseIngredientLine } from './recipeParsing.js'

/**
 * Forage — Smart Ingredient Parser
 *
 * Parses natural language ingredient strings into structured objects.
 * Delegates line parsing to recipeParsing.js so fridge adds and recipe
 * parsing always share the same canonical rules.
 *
 * Bulk parse: splits on commas, newlines, or semicolons.
 */

/**
 * Parse a single ingredient string.
 * @param {string} raw
 * @returns {{ name: string, quantity: number|null, unit: string, original: string }}
 */
export function parseIngredient(raw) {
  const original = String(raw || '').trim()
  if (!original) return { name: '', quantity: null, unit: '', original: '' }

  const parsed = parseIngredientLine(original)
  // Strip common leading fresh/dried adjectives for clean fridge labels
  let name = (parsed.name || original)
    .replace(/^(fresh|dried|frozen|organic|large|small|medium|big|ripe|raw|cooked)\s+/gi, '')
    .trim()
  name = name ? name.charAt(0).toUpperCase() + name.slice(1) : original

  return {
    name,
    quantity: parsed.amount,
    unit: parsed.unit || '',
    original,
  }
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
