/**
 * Forage — Shared Recipe Parsing Helpers (Node-ESM & browser safe)
 *
 * Single source of truth for:
 *   - Decoding HTML entities and dangling truncated parens in recipe titles
 *   - Parsing messy ingredient lines (unit typos like tblsp/tbls/tbs,
 *     "2 parts Yeast", hyphenated mixed numbers "2-1/2 cups", parentheticals,
 *     purpose phrases like "for frying Oil" / "garnish Sugar" / "To Glaze Egg",
 *     size/prep words)
 *   - Parsing recipe instructions (numbered, STEP N, labeled single-line headers,
 *     stripping stray "Pro Tips:" headers)
 *   - Estimating cook time from explicit durations when DB cook_time is null
 */

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  reg: '',
  trade: '',
  deg: '°',
  ndash: '–',
  mdash: '—',
  hellip: '…',
}

function safeFromCodePoint(num, match) {
  if (!Number.isInteger(num) || num < 0 || num > 0x10ffff) return match
  return String.fromCodePoint(num)
}

export function decodeHtmlEntities(text) {
  if (!text) return ''
  return String(text)
    .replace(/&([a-z]+);/gi, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&#(\d+);/g, (match, dec) => safeFromCodePoint(Number(dec), match))
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => safeFromCodePoint(parseInt(hex, 16), match))
}

/** Decode HTML entities and trim truncated dangling parentheticals like " (Adopted". */
export function cleanRecipeTitle(title) {
  if (!title) return ''
  let cleaned = decodeHtmlEntities(title).replace(/\s+/g, ' ').trim()
  const openIdx = cleaned.lastIndexOf('(')
  if (openIdx > 0 && cleaned.indexOf(')', openIdx) === -1) {
    cleaned = cleaned.slice(0, openIdx).trim()
  }
  return cleaned
}

const FRACS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 0.333, '⅔': 0.667, '⅛': 0.125 }

const UNIT_CANONICAL = {
  kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  g: 'g', gm: 'g', gms: 'g', gr: 'g', gram: 'g', grams: 'g',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  'fl oz': 'fl oz', 'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz',
  ml: 'ml', milliliter: 'ml', millilitre: 'ml', milliliters: 'ml', millilitres: 'ml',
  l: 'L', ltr: 'L', liter: 'L', litre: 'L', liters: 'L', litres: 'L',
  cup: 'cup', cups: 'cup',
  tbsp: 'tbsp', tbsps: 'tbsp', tbs: 'tbsp', tbl: 'tbsp', tbls: 'tbsp', tblsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  tsp: 'tsp', tsps: 'tsp', ts: 'tsp', teasp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  quart: 'quart', quarts: 'quart',
  pint: 'pint', pints: 'pint',
  piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece',
  bunch: 'bunch', bunches: 'bunch',
  clove: 'clove', cloves: 'clove',
  slice: 'slice', slices: 'slice',
  can: 'can', cans: 'can', tin: 'can', tins: 'can',
  jar: 'jar', jars: 'jar',
  bag: 'bag', bags: 'bag',
  head: 'head', heads: 'head',
  bulb: 'bulb', bulbs: 'bulb',
  stalk: 'stalk', stalks: 'stalk',
  rib: 'rib', ribs: 'rib',
  stem: 'stem', stems: 'stem',
  sprig: 'sprig', sprigs: 'sprig',
  leaf: 'leaf', leaves: 'leaf',
  wedge: 'wedge', wedges: 'wedge',
  ear: 'ear', ears: 'ear',
  pod: 'pod', pods: 'pod',
  part: 'part', parts: 'part',
  knob: 'knob', knobs: 'knob',
  pat: 'pat', pats: 'pat',
  scoop: 'scoop', scoops: 'scoop',
  dollop: 'dollop', dollops: 'dollop',
  squeeze: 'squeeze', squeezes: 'squeeze',
  handful: 'handful', handfuls: 'handful',
  pinch: 'pinch', pinches: 'pinch',
  dash: 'dash', dashes: 'dash',
  splash: 'splash', splashes: 'splash',
  drizzle: 'drizzle', drizzles: 'drizzle',
  drop: 'drop', drops: 'drop',
  sheet: 'sheet', sheets: 'sheet',
  rasher: 'rasher', rashers: 'rasher',
  fillet: 'fillet', fillets: 'fillet',
  strip: 'strip', strips: 'strip',
  link: 'link', links: 'link',
  block: 'block', blocks: 'block',
  bar: 'bar', bars: 'bar',
  pack: 'pack', packs: 'pack',
  package: 'package', packages: 'package',
  packet: 'packet', packets: 'packet', pkt: 'packet', pkg: 'packet',
  envelope: 'envelope', envelopes: 'envelope',
  sachet: 'sachet', sachets: 'sachet',
  pouch: 'pouch', pouches: 'pouch',
  box: 'box', boxes: 'box',
  bottle: 'bottle', bottles: 'bottle',
  stick: 'stick', sticks: 'stick',
  loaf: 'loaf', loaves: 'loaf',
}

const UNIT_PATTERN = Object.keys(UNIT_CANONICAL)
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/\s+/g, '\\s+'))
  .join('|')

// Check hyphenated mixed numbers ("2-1/2 cups") BEFORE range matching ("1 -2 tsp").
const HYPHEN_MIXED_RE = /^(\d+)\s*[-–—]\s*(\d+\/\d+|[½¼¾⅓⅔⅛])\s*/
const PACK_UNIT_PATTERN = 'fl\\s+oz|g|gm|gms|grams?|kg|ml|l|oz|ozs|ounces?|lb|lbs|pounds?'
const CONTAINER_WORD = '(?:cans?|tins?|jars?|bags?|boxes?|bottles?|packs?|packages?|packets?|pouches?)'
const OPTIONAL_CONTAINERS = `(?:${CONTAINER_WORD}(?:\\s+${CONTAINER_WORD}){0,2}\\s*)?`
const REQUIRED_CONTAINERS = `${CONTAINER_WORD}(?:\\s+${CONTAINER_WORD}){0,2}\\s+`
// e.g. "2 400g Cans Can of chickpeas", "3 400g Cans Chopped Tomatoes", "1 – 14-ounce can Condensed Milk"
// Deliberately avoids multiplying ranges like "1-2 oz chocolate" and avoids nested quantifiers (ReDoS-safe).
const PACK_COUNT_SIZE_RE = new RegExp(
  `^(\\d+(?:\\.\\d+)?)\\s+(?:[-–—]\\s*)?(\\d+(?:\\.\\d+)?)(?:-(${PACK_UNIT_PATTERN})\\b\\.?\\s*${OPTIONAL_CONTAINERS}|\\s*(${PACK_UNIT_PATTERN})\\b\\.?\\s+${REQUIRED_CONTAINERS})(?:of\\s+)?(.+)$`,
  'i',
)
// e.g. "10 8-inch flour tortillas" — keep count (10) separate from dimension (8-inch)
const COUNT_HYPHEN_DIM_RE = /^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?\s*[-–—]\s*(?:inch|inches|in|cm|mm|foot|ft)\b.*)$/i
// e.g. "8-ounce sliced mushrooms"
const HYPHEN_UNIT_RE = new RegExp(
  `^(\\d+(?:\\.\\d+)?)\\s*[-–—]\\s*(${PACK_UNIT_PATTERN})\\b\\.?\\s*${OPTIONAL_CONTAINERS}(?:of\\s+)?(.+)$`,
  'i',
)
const MEASURED_CONTAINER_UNITS = new Set(['g', 'kg', 'ml', 'L', 'oz', 'lb', 'fl oz'])
const TRAILING_CONTAINER_RE = /^(?:(?:cans?|tins?|jars?|bags?|boxes?|bottles?|packs?|packages?|packets?|pouches?)\s+)+(?:of\s+)?/i
const PREP_BEFORE_UNIT_RE = /^(?:(?:fresh|dried|chopped|diced|sliced|minced|thin|thick|whole|cut\s+into\s+[\d.]+\s*(?:cm|mm|in|inch)[-–—\s]*thick)\s+)+/i
const TRAILING_UNIT_RE = /^(.+?)\s+(stalks?|sprigs?|slices?)$/i
const NUM_TOKEN = '(?:\\d+\\s+[\\d/½¼¾⅓⅔⅛]+|\\d+[½¼¾⅓⅔⅛]|\\d+/\\d+|\\d+(?:\\.\\d+)?|[½¼¾⅓⅔⅛])'
const LEADING_QTY_RE = new RegExp(`^(${NUM_TOKEN})(?:\\s*[-–—]\\s*${NUM_TOKEN})?\\s*`, 'i')
const LEADING_UNIT_RE = new RegExp(`^(${UNIT_PATTERN})\\b\\.?\\s*`, 'i')
const NON_NUMERIC_MEASURE_RE = /^(?:a\s+)?(to\s+(?:taste|serve|glaze|garnish|dust|brush|grease|coat|baste|drizzle|top|fry|sprinkle)|for\s+(?:deep\s+|shallow\s+|pan\s+)?(?:frying|brushing|greasing|dusting|serving|garnish(?:ing)?|glazing|basting|coating|drizzling|topping|cooking|roasting|baking|dipping|saut[eé]ing)|as\s+needed|garnish(?:\s+with)?|topping|sprinkling|dusting|glaze|frying|serving|basting|brushing|greasing|coating|drizzling|generous\s+pinch|pinch(?:es)?(?:\s+of)?|dash(?:es)?(?:\s+of)?|splash(?:es)?(?:\s+of)?|drizzle(?:s)?(?:\s+of)?|handful(?:s)?(?:\s+of)?|knob(?:\s+of)?|squeeze(?:\s+of)?|dollop(?:\s+of)?)\b\s*/i
const SIZE_MODIFIER_RE = /^(?:extra[\s-]+large|large|medium|small|heaping|heaped|rounded|scant|level|about|approx\.?|roughly)\s+/i
const LEADING_PARENS_RE = /^\([^)]*\)\s*/
const NOISE_PREFIX_RE = /^(?:of|the|a|an|some|into|for|with|about|finely|roughly|coarsely|thinly|thickly|lightly|freshly|peeled|seeded|cored|trimmed|chopped|diced|sliced|minced|grated|crushed|shredded|melted|softened|beaten|whisked|and)\s+/i

export const NON_NUMERIC_UNITS = new Set([
  'to taste', 'as needed',
  'to serve', 'for serving', 'serving',
  'to garnish', 'for garnish', 'for garnishing', 'garnish', 'garnish with',
  'to glaze', 'for glazing', 'glaze',
  'to dust', 'for dusting', 'dusting',
  'to brush', 'for brushing', 'brushing',
  'to grease', 'for greasing', 'greasing',
  'to coat', 'for coating', 'coating',
  'to baste', 'for basting', 'basting',
  'to drizzle', 'for drizzling', 'drizzle',
  'to top', 'for topping', 'topping',
  'to fry', 'for frying', 'for deep frying', 'for shallow frying', 'for pan frying', 'frying',
  'to sprinkle', 'sprinkling',
  'for cooking', 'for roasting', 'for baking', 'for dipping', 'for sauteing', 'for sautéing',
  'pinch', 'dash', 'splash', 'generous pinch', 'knob', 'squeeze', 'dollop',
  'part',
])

function parseNumberToken(token) {
  const clean = String(token || '').trim()
  if (!clean) return NaN

  // Handle "1½" with no space
  const tightMixed = clean.match(/^(\d+)([½¼¾⅓⅔⅛])$/)
  if (tightMixed) {
    return Number(tightMixed[1]) + (FRACS[tightMixed[2]] ?? 0)
  }

  const parts = clean.split(/\s+/).filter(Boolean)
  const parsePart = (p) => {
    if (FRACS[p] != null) return FRACS[p]
    for (const [f, v] of Object.entries(FRACS)) {
      if (p.includes(f)) return v
    }
    if (p.includes('/')) {
      const [num, den] = p.split('/').map(Number)
      return den ? num / den : NaN
    }
    return parseFloat(p)
  }

  if (parts.length === 2) {
    const whole = parsePart(parts[0])
    const frac = parsePart(parts[1])
    return (Number.isNaN(whole) ? 0 : whole) + (Number.isNaN(frac) ? 0 : frac)
  }
  return parsePart(clean)
}

function stripLeadingNoise(text) {
  let name = String(text || '').trim()
  let prev
  do {
    prev = name
    name = name
      .replace(LEADING_PARENS_RE, '')
      .replace(SIZE_MODIFIER_RE, '')
      .replace(NOISE_PREFIX_RE, '')
      .trim()
  } while (name !== prev)
  return name
}

function canonicalUnit(rawUnit) {
  const key = String(rawUnit || '').toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, '').trim()
  return UNIT_CANONICAL[key] ?? key
}

export function parseIngredientLine(line) {
  if (!line) return { amount: null, unit: '', name: '' }
  const raw = decodeHtmlEntities(String(line)).replace(/\s+/g, ' ').trim()
  if (!raw) return { amount: null, unit: '', name: '' }

  // Case 1a0: Count + hyphenated dimension ("10 8-inch flour tortillas")
  const dimMatch = raw.match(COUNT_HYPHEN_DIM_RE)
  if (dimMatch) {
    return {
      amount: Math.round(parseFloat(dimMatch[1]) * 1000) / 1000,
      unit: '',
      name: stripLeadingNoise(dimMatch[2]) || dimMatch[2].trim(),
    }
  }

  // Case 1a0b: Count + pack size ("2 400g Cans Can of chickpeas", "1 – 14-ounce can Condensed Milk")
  const packMatch = raw.match(PACK_COUNT_SIZE_RE)
  if (packMatch) {
    const total = parseFloat(packMatch[1]) * parseFloat(packMatch[2])
    const unit = canonicalUnit(packMatch[3] || packMatch[4])
    const name = stripLeadingNoise(packMatch[5]) || packMatch[5].trim()
    return {
      amount: Math.round(total * 1000) / 1000,
      unit,
      name,
    }
  }

  // Case 1a0c: Hyphenated weight/volume unit ("8-ounce sliced mushrooms")
  const hyphenUnitMatch = raw.match(HYPHEN_UNIT_RE)
  if (hyphenUnitMatch) {
    const amt = parseFloat(hyphenUnitMatch[1])
    const unit = canonicalUnit(hyphenUnitMatch[2])
    const name = stripLeadingNoise(hyphenUnitMatch[3]) || hyphenUnitMatch[3].trim()
    return {
      amount: Math.round(amt * 1000) / 1000,
      unit,
      name,
    }
  }

  // Case 1a: Hyphenated mixed number ("2-1/2 cups Flour")
  let amountVal = NaN
  let rest = raw
  const mixedMatch = raw.match(HYPHEN_MIXED_RE)
  if (mixedMatch) {
    const whole = parseFloat(mixedMatch[1])
    const frac = parseNumberToken(mixedMatch[2])
    amountVal = (Number.isNaN(whole) ? 0 : whole) + (Number.isNaN(frac) ? 0 : frac)
    rest = raw.slice(mixedMatch[0].length).trim()
  } else {
    // Case 1b: Leading numeric quantity ("1 teaspoon Cumin", "6 tblsp Butter", "1 -2 tsp pepper", "2 parts Yeast")
    const numMatch = raw.match(LEADING_QTY_RE)
    if (numMatch) {
      amountVal = parseNumberToken(numMatch[1])
      rest = raw.slice(numMatch[0].length).trim()
    }
  }

  if (!Number.isNaN(amountVal)) {
    let unit = ''

    const sizeBeforeUnit = rest.match(SIZE_MODIFIER_RE)
    if (sizeBeforeUnit) {
      rest = rest.slice(sizeBeforeUnit[0].length).trim()
    }

    const parenBeforeUnit = rest.match(LEADING_PARENS_RE)
    if (parenBeforeUnit) {
      rest = rest.slice(parenBeforeUnit[0].length).trim()
    }

    let unitMatch = rest.match(LEADING_UNIT_RE)
    if (unitMatch) {
      unit = canonicalUnit(unitMatch[1])
      rest = rest.slice(unitMatch[0].length).trim()
    } else {
      // Handle prep adjectives right before a unit (e.g. "5 chopped cloves Garlic", "1 fresh sprig Rosemary")
      const prepMatch = rest.match(PREP_BEFORE_UNIT_RE)
      if (prepMatch) {
        const afterPrep = rest.slice(prepMatch[0].length).trim()
        const prepUnitMatch = afterPrep.match(LEADING_UNIT_RE)
        if (prepUnitMatch) {
          unit = canonicalUnit(prepUnitMatch[1])
          rest = afterPrep.slice(prepUnitMatch[0].length).trim()
          unitMatch = prepUnitMatch
        }
      }
    }

    // Strip redundant container word after weight/volume size ("400ml can Coconut cream", "14 oz jar Chickpeas")
    if (MEASURED_CONTAINER_UNITS.has(unit)) {
      rest = rest.replace(TRAILING_CONTAINER_RE, '').trim()
    }

    const roundedAmt = Math.round(amountVal * 1000) / 1000
    let cleanedName = stripLeadingNoise(rest)

    // Standalone whole cloves spice ("3 Cloves", "1/4 clove") — never leave unit='clove' + name='1/4 clove'
    if (unit === 'clove' && !cleanedName) {
      const isPlural = unitMatch && /cloves/i.test(unitMatch[1])
      return {
        amount: roundedAmt,
        unit: '',
        name: isPlural || roundedAmt > 1 ? 'cloves' : 'clove',
      }
    }

    // Trailing stalk/sprig/slice unit ("4 celery stalk", "2 Lemongrass Stalks", "2 rosemary sprigs")
    if (!unit && cleanedName) {
      const trailMatch = cleanedName.match(TRAILING_UNIT_RE)
      if (trailMatch) {
        unit = canonicalUnit(trailMatch[2])
        cleanedName = trailMatch[1].trim()
      }
    }

    return {
      amount: roundedAmt,
      unit,
      name: cleanedName || raw,
    }
  }

  // Case 2: Non-numeric leading measure or purpose ("To taste Salt", "for frying Oil", "garnish Sugar", "To Glaze Egg")
  const phraseMatch = raw.match(NON_NUMERIC_MEASURE_RE)
  if (phraseMatch) {
    const phraseUnit = phraseMatch[1]
      .toLowerCase()
      .replace(/\s+of$/, '')
      .replace(/\s+/g, ' ')
      .trim()
    const normalizedUnit = UNIT_CANONICAL[phraseUnit] ?? phraseUnit
    const afterPhrase = raw.slice(phraseMatch[0].length).trim()
    const cleanedName = stripLeadingNoise(afterPhrase)
    if (cleanedName) {
      return {
        amount: null,
        unit: normalizedUnit,
        name: cleanedName,
      }
    }
  }

  return {
    amount: null,
    unit: '',
    name: stripLeadingNoise(raw) || raw,
  }
}

const TIP_HEADER_RE = /^(?:pro\s+tips?|tips?|chef'?s?\s+notes?|notes?)\s*:?\s*$/i
const LABELED_STEP_RE = /^([A-Z][A-Za-z0-9 &'-]{1,32}):\s+(.+)$/

function normalizeStepText(step) {
  return decodeHtmlEntities(String(step || ''))
    .replace(/[\u25a2\u25a1\u25aa]/g, ' ')
    .replace(/\t+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*(?:pro\s+tips?|tips?|chef'?s?\s+notes?|notes?)\s*:\s*$/i, '')
    .trim()
}

export function parseInstructions(text) {
  if (!text || String(text).trim().length < 50) return []
  const clean = decodeHtmlEntities(String(text))
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]*[\u25a2\u25a1\u25aa][ \t]*/g, '\n\n')
    .replace(/\t+/g, ' ')
    .trim()

  // Strategy 1: numbered steps (1. ... or 1) ...)
  const numbered = clean.match(/(?:^|\n)\s*\d+[.)]\s+[^\n]+/g)
  if (numbered && numbered.length >= 2) {
    const steps = numbered
      .map((s, i) => ({
        number: i + 1,
        step: normalizeStepText(s.replace(/^\s*\d+[.)]\s*/, '')),
      }))
      .filter((s) => s.step.length > 15)
    if (steps.length > 0) return steps
  }

  // Strategy 1b: bare numbered lines ("1\nSieve flour...\n2\nAdd water...")
  const bareNumHeaders = clean.match(/(?:^|\n)\s*\d+\s*\n/g)
  if (bareNumHeaders && bareNumHeaders.length >= 2) {
    const parts = clean
      .split(/(?:^|\n)\s*\d+\s*\n/)
      .map((s) => normalizeStepText(s))
      .filter((s) => s.length > 15)
    if (parts.length >= 2) {
      return parts.map((step, i) => ({ number: i + 1, step }))
    }
  }

  // Strategy 2: "STEP N" style headers (TheMealDB)
  const stepHeader = clean.split(/\n\s*(?:STEP|Step)\s+\d+\s*\n/)
  if (stepHeader.length >= 2) {
    const steps = stepHeader
      .map((s) => normalizeStepText(s))
      .filter((s) => s.length > 20)
      .map((s, i) => ({ number: i + 1, step: s }))
    if (steps.length >= 2) return steps
  }

  // Strategy 3: labeled single-newline steps ("Make the Dough: ...", "Prepare the Filling: ...")
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean)
  const labeledCount = lines.filter((l) => LABELED_STEP_RE.test(l) && !TIP_HEADER_RE.test(l)).length
  if (labeledCount >= 2) {
    const steps = []
    let inTips = false
    for (const line of lines) {
      if (TIP_HEADER_RE.test(line)) {
        inTips = true
        continue
      }
      const normalized = normalizeStepText(line)
      if (normalized.length <= 15) continue
      steps.push(inTips ? `Tip: ${normalized}` : normalized)
    }
    if (steps.length >= 2) {
      return steps.map((step, i) => ({ number: i + 1, step }))
    }
  }

  // Strategy 4: paragraph split on double newline (dropping standalone "Pro Tips:" headers)
  const paras = clean
    .split(/\n\n+/)
    .map((s) => s.split('\n').map((l) => l.trim()).filter((l) => l && !TIP_HEADER_RE.test(l)).join(' '))
    .map((s) => normalizeStepText(s))
    .filter((s) => s.length > 25)
  if (paras.length >= 2) {
    return paras.map((step, i) => ({ number: i + 1, step }))
  }

  // Strategy 5: sentence split
  const sentences = clean
    .split(/\.\s+/)
    .map((s) => normalizeStepText(s))
    .filter((s) => s.length > 25)
  if (sentences.length >= 2) {
    return sentences.map((s, i) => ({
      number: i + 1,
      step: s.endsWith('.') ? s : `${s}.`,
    }))
  }

  if (clean.length > 80) {
    return [{ number: 1, step: normalizeStepText(clean) }]
  }
  return []
}

const EST_WORD_NUMS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45,
  fifty: 50, sixty: 60, a: 1, an: 1, half: 0.5,
}

const EST_COOK_ACTION_RE = /\b(?:chill|rest|marinate|refrigerat(?:e|or)|fridge|freeze|rise|proof|soak|bake|roast|simmer|boil|cook|braise|steam|fry|saut[eé]|grill|broil|poach|stew|heat|warm|brown|sear|toast|microwave|let\s+stand|let\s+sit|let\s+rest|let\s+cool|cool|set\s+aside|leave|steep|infuse|reduce|caramelize|sweat|soften|blanch)\b/i
const EST_STORAGE_RE = /\b(?:keep|keeps|store|lasts?|shelf|ahead|in\s+advance|before\s+serving|eat\s+within|consume\s+within|defrost|up\s+to\s+\d+\s+(?:days?|weeks?|months?)|refrigerate\s+for\s+up\s+to|freeze\s+for\s+up\s+to)\b/i
const EST_DURATION_RE = /(?:\b(\d+)\s*(?:hours?|hrs?)\s*(?:and\s*)?(\d+)\s*(?:minutes?|mins?)\b|\b(\d+)\s*(?:and\s+a\s+half|½)\s*(hours?|hrs?)\b|\b(one|two|three|four|an?)\s+and\s+(?:a\s+)?half\s*(hours?|hrs?)\b|\b(\d+(?:\.\d+)?)\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)\b|\b(\d+\s*\/\s*\d+)\s*(hours?|hrs?|minutes?|mins?)\b|\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)\b|\b(half\s+an|an?)\s*(hour|hr)\b|\b(one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty(?:-five)?|fifty|sixty)\s*(hours?|hrs?|minutes?|mins?)\b)/gi

function parseDurationTokenMinutes(m) {
  if (m[1] && m[2]) {
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10)
  }
  if (m[3] && m[4]) {
    return (parseInt(m[3], 10) + 0.5) * 60
  }
  if (m[5] && m[6]) {
    return ((EST_WORD_NUMS[m[5].toLowerCase()] ?? 1) + 0.5) * 60
  }
  if (m[7] && m[8] && m[9]) {
    const hi = parseFloat(m[8])
    return m[9].toLowerCase().startsWith('h') ? hi * 60 : hi
  }
  if (m[10] && m[11]) {
    const [a, b] = m[10].split('/').map((x) => parseFloat(x.trim()))
    const val = b ? a / b : a
    return m[11].toLowerCase().startsWith('h') ? val * 60 : val
  }
  if (m[12] && m[13]) {
    const val = parseFloat(m[12])
    return m[13].toLowerCase().startsWith('h') ? val * 60 : val
  }
  if (m[14] && m[15]) {
    return m[14].toLowerCase().startsWith('half') ? 30 : 60
  }
  if (m[16] && m[17]) {
    const val = EST_WORD_NUMS[m[16].toLowerCase()] ?? 0
    return m[17].toLowerCase().startsWith('h') ? val * 60 : val
  }
  return 0
}

export function estimateCookTime(steps = [], rawText = '') {
  const source = String(rawText || steps.map((s) => (typeof s === 'string' ? s : s.step || '')).join(' '))
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
  if (source.trim()) {
    const sentences = source.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean)
    let totalExplicit = 0
    let matches = 0
    for (const sent of sentences) {
      if (EST_STORAGE_RE.test(sent)) continue
      if (!EST_COOK_ACTION_RE.test(sent)) continue
      for (const m of sent.matchAll(EST_DURATION_RE)) {
        const prefix = sent.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0)
        // Skip back-references like "After two hours, remove the lid..."
        if (/\bafter\s+(?:about\s+|roughly\s+)?$/i.test(prefix)) continue
        const mins = parseDurationTokenMinutes(m)
        if (mins > 0 && mins <= 480) {
          totalExplicit += mins
          matches += 1
        }
      }
    }
    if (matches > 0 && totalExplicit >= 10) {
      const withPrep = totalExplicit + 10
      return Math.round(Math.min(240, Math.max(10, withPrep)) / 5) * 5
    }
  }

  if (!steps.length) return null
  const clamped = Math.min(90, Math.max(10, 10 + steps.length * 5))
  return Math.round(clamped / 5) * 5
}
