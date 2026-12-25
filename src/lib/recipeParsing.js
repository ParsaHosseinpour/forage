/**
 * Forage — Shared Recipe Parsing Helpers (Node-ESM & browser safe)
 *
 * Single source of truth for:
 *   - Decoding HTML entities and dangling truncated parens in recipe titles
 *   - Parsing messy ingredient lines (spelled-out units, parentheticals,
 *     "To taste", "Pinch", "Drizzle", size/prep words)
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
}

export function decodeHtmlEntities(text) {
  if (!text) return ''
  return String(text)
    .replace(/&([a-z]+);/gi, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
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
  g: 'g', gram: 'g', grams: 'g', gr: 'g',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  'fl oz': 'fl oz', 'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz',
  ml: 'ml', milliliter: 'ml', millilitre: 'ml', milliliters: 'ml', millilitres: 'ml',
  l: 'L', liter: 'L', litre: 'L', liters: 'L', litres: 'L',
  cup: 'cup', cups: 'cup',
  tbsp: 'tbsp', tbs: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  tsp: 'tsp', ts: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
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
  stalk: 'stalk', stalks: 'stalk',
  sprig: 'sprig', sprigs: 'sprig',
  handful: 'handful', handfuls: 'handful',
  pinch: 'pinch', pinches: 'pinch',
  dash: 'dash', dashes: 'dash',
  splash: 'splash', splashes: 'splash',
  drizzle: 'drizzle', drizzles: 'drizzle',
  drop: 'drop', drops: 'drop',
  sheet: 'sheet', sheets: 'sheet',
  rasher: 'rasher', rashers: 'rasher',
  fillet: 'fillet', fillets: 'fillet',
  pack: 'pack', packs: 'pack',
  package: 'package', packages: 'package',
  packet: 'packet', packets: 'packet',
  box: 'box', boxes: 'box',
  bottle: 'bottle', bottles: 'bottle',
  stick: 'stick', sticks: 'stick',
  loaf: 'loaf', loaves: 'loaf',
}

const UNIT_PATTERN = Object.keys(UNIT_CANONICAL)
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/\s+/g, '\\s+'))
  .join('|')

const NUM_TOKEN = '(?:\\d+\\s+[\\d/½¼¾⅓⅔⅛]+|\\d+[½¼¾⅓⅔⅛]|\\d+/\\d+|\\d+(?:\\.\\d+)?|[½¼¾⅓⅔⅛])'
const LEADING_QTY_RE = new RegExp(`^(${NUM_TOKEN})(?:\\s*[-–—]\\s*${NUM_TOKEN})?\\s*`, 'i')
const LEADING_UNIT_RE = new RegExp(`^(${UNIT_PATTERN})\\b\\.?\\s*`, 'i')
const NON_NUMERIC_MEASURE_RE = /^(to\s+taste|as\s+needed|for\s+serving|for\s+garnish|pinch(?:es)?|dash(?:es)?|splash(?:es)?|drizzle(?:s)?|handful(?:s)?|generous\s+pinch)\b\s*/i
const SIZE_MODIFIER_RE = /^(?:extra[\s-]+large|large|medium|small|heaping|rounded|scant|level|about|approx\.?|roughly)\s+/i
const LEADING_PARENS_RE = /^\([^)]*\)\s*/
const NOISE_PREFIX_RE = /^(?:of|the|a|an|some|into|for|with|about|finely|roughly|coarsely|thinly|thickly|lightly|freshly|peeled|seeded|cored|trimmed|chopped|diced|sliced|minced|grated|crushed|shredded|melted|softened|beaten|whisked|and)\s+/i

export const NON_NUMERIC_UNITS = new Set([
  'to taste', 'as needed', 'for serving', 'for garnish',
  'pinch', 'dash', 'splash', 'drizzle', 'generous pinch',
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

  // Case 1: Leading numeric quantity ("1 teaspoon Cumin", "12 ounces (340g) Brown Lentils", "2 chopped Onion")
  const numMatch = raw.match(LEADING_QTY_RE)
  if (numMatch) {
    const amountVal = parseNumberToken(numMatch[1])
    let rest = raw.slice(numMatch[0].length).trim()
    let unit = ''

    // Optional size modifier before unit (rare, e.g. "2 large cloves garlic")
    const sizeBeforeUnit = rest.match(SIZE_MODIFIER_RE)
    if (sizeBeforeUnit) {
      rest = rest.slice(sizeBeforeUnit[0].length).trim()
    }

    const unitMatch = rest.match(LEADING_UNIT_RE)
    if (unitMatch) {
      unit = canonicalUnit(unitMatch[1])
      rest = rest.slice(unitMatch[0].length).trim()
    }

    const cleanedName = stripLeadingNoise(rest)
    // Preserve unit-bearing "To taste" if it ever follows a measure; otherwise clean name
    return {
      amount: Number.isNaN(amountVal) ? null : Math.round(amountVal * 1000) / 1000,
      unit,
      name: cleanedName || raw,
    }
  }

  // Case 2: Non-numeric leading measure ("To taste Salt", "Pinch Salt", "Drizzle (for cooking) sunflower oil")
  const phraseMatch = raw.match(NON_NUMERIC_MEASURE_RE)
  if (phraseMatch) {
    const phraseUnit = phraseMatch[1].toLowerCase().replace(/\s+/g, ' ').trim()
    const normalizedUnit = UNIT_CANONICAL[phraseUnit] ?? phraseUnit
    const rest = raw.slice(phraseMatch[0].length).trim()
    const cleanedName = stripLeadingNoise(rest)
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
    .replace(/\s+/g, ' ')
    .replace(/\s*(?:pro\s+tips?|tips?|chef'?s?\s+notes?|notes?)\s*:\s*$/i, '')
    .trim()
}

export function parseInstructions(text) {
  if (!text || String(text).trim().length < 50) return []
  const clean = decodeHtmlEntities(String(text)).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()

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

const DURATION_ACTION_RE = /\b(?:chill|rest|marinate|refrigerate|freeze|rise|proof|soak|bake|roast|simmer|boil|cook|braise|steam|fry|saut[eé]|grill|broil|let stand|leave)\b[^.;]{0,45}?\b(?:(\d+(?:\.\d+)?)\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)|half\s+an)\s*(hours?|hrs?|minutes?|mins?)\b/gi

export function estimateCookTime(steps = [], rawText = '') {
  const source = rawText || steps.map((s) => (typeof s === 'string' ? s : s.step || '')).join(' ')
  if (source) {
    let totalExplicit = 0
    let matches = 0
    for (const m of source.matchAll(DURATION_ACTION_RE)) {
      const upper = m[2] ? parseFloat(m[2]) : m[3] ? parseFloat(m[3]) : 0.5
      const unit = m[4].toLowerCase()
      const mins = unit.startsWith('h') ? upper * 60 : upper
      if (mins > 0 && mins <= 480) {
        totalExplicit += mins
        matches += 1
      }
    }
    if (matches > 0 && totalExplicit >= 10) {
      // Add a small active prep buffer when explicit cook/chill durations exist
      const withPrep = totalExplicit + 10
      return Math.round(Math.min(240, Math.max(10, withPrep)) / 5) * 5
    }
  }

  if (!steps.length) return null
  const clamped = Math.min(90, Math.max(10, 10 + steps.length * 5))
  return Math.round(clamped / 5) * 5
}
