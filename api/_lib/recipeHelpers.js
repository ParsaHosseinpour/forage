import { normalizeIngredient } from '../../src/lib/ingredientNormalize.js'
import { weightedMatchPct, getMissingTier } from '../../src/lib/recipeUtils.js'
import { displayQty } from '../../src/lib/unitNorm.js'

const COMPOUND_EXACT = new Set([
  'ice cream', 'sour cream', 'whipped cream',
  'peanut butter', 'almond butter', 'cashew butter',
  'coconut milk', 'coconut cream', 'coconut oil',
  'almond milk', 'oat milk', 'rice milk', 'soy milk',
  'sweet potato',
])

const UNIT_RE = /^([\d½¼¾⅓⅔⅛./\s]+)\s*(kg|g|ml|l|L|oz|lb|cups?|tbsps?|tsps?|tsp|pieces?|bunches?|cloves?|slices?|cans?|handfuls?|pinch(?:es)?|fl\s*oz)\b\s*/i
const NOISE_PREFIX = /^(of|the|a|an|some|into|for|with|about)\s+/gi
const FRACS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 0.333, '⅔': 0.667, '⅛': 0.125 }

export const PUBLIC_RECIPE_BASE_URL = 'https://forages.cv/r'

function cleanForMatch(str) {
  if (!str) return ''
  const raw = String(str)
  const head = raw.includes(',') ? raw.split(',')[0].trim() : raw
  return normalizeIngredient(head || raw)
    .replace(/[,;:.!?()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function ingredientMatches(a, b) {
  const f = cleanForMatch(a)
  const r = cleanForMatch(b)
  if (!f || !r) return false
  if (f === r) return true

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

export function fridgeContains(ingredientName, fridgeIngredients) {
  return fridgeIngredients.some((f) => ingredientMatches(f, ingredientName))
}

export function hasValidImage(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim())
}

function parsePart(p) {
  for (const [f, v] of Object.entries(FRACS)) {
    if (p.includes(f)) return v
  }
  if (p.includes('/')) {
    const [num, den] = p.split('/').map(Number)
    return den ? num / den : NaN
  }
  return parseFloat(p)
}

export function parseIngredientLine(line) {
  if (!line) return { amount: null, unit: '', name: '' }
  const raw = String(line).trim()
  const m = raw.match(UNIT_RE)

  if (m) {
    const rawNum = m[1].trim()
    const parts = rawNum.split(/\s+/).filter(Boolean)
    let amount
    if (parts.length === 2) {
      const whole = parsePart(parts[0])
      const frac = parsePart(parts[1])
      amount = (Number.isNaN(whole) ? 0 : whole) + (Number.isNaN(frac) ? 0 : frac)
    } else {
      amount = parsePart(rawNum)
    }
    const unit = m[2].replace(/s$/, '').toLowerCase()
    let name = raw.slice(m[0].length)
    let prev
    do {
      prev = name
      name = name.replace(NOISE_PREFIX, '')
    } while (name !== prev)
    return { amount: Number.isNaN(amount) ? null : amount, unit, name: name.trim() || raw }
  }

  const numOnly = raw.match(/^([\d.]+)\s+(.+)/)
  if (numOnly) {
    return { amount: parseFloat(numOnly[1]) || null, unit: '', name: numOnly[2].trim() }
  }
  return { amount: null, unit: '', name: raw }
}

export function parseInstructions(text) {
  if (!text || String(text).trim().length < 50) return []
  const clean = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()

  const numbered = clean.match(/(?:^|\n)\s*\d+[.)]\s+[^\n]+/g)
  if (numbered && numbered.length >= 2) {
    const steps = numbered
      .map((s, i) => ({
        number: i + 1,
        step: s.replace(/^\s*\d+[.)]\s*/, '').trim(),
      }))
      .filter((s) => s.step.length > 15)
    if (steps.length > 0) return steps
  }

  const stepHeader = clean.split(/\n\s*(?:STEP|Step)\s+\d+\s*\n/)
  if (stepHeader.length >= 2) {
    const steps = stepHeader
      .map((s) => s.trim())
      .filter((s) => s.length > 20)
      .map((s, i) => ({ number: i + 1, step: s.replace(/\n+/g, ' ') }))
    if (steps.length >= 2) return steps
  }

  const paras = clean
    .split(/\n\n+/)
    .map((s) => s.replace(/\n/g, ' ').trim())
    .filter((s) => s.length > 25)
  if (paras.length >= 2) {
    return paras.map((s, i) => ({ number: i + 1, step: s }))
  }

  const sentences = clean
    .split(/\.\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 25)
  if (sentences.length >= 2) {
    return sentences.map((s, i) => ({
      number: i + 1,
      step: s.endsWith('.') ? s : `${s}.`,
    }))
  }

  if (clean.length > 80) {
    return [{ number: 1, step: clean.replace(/\n+/g, ' ') }]
  }
  return []
}

function estimateCookTime(steps) {
  if (!steps.length) return null
  const clamped = Math.min(90, Math.max(10, 10 + steps.length * 5))
  return Math.round(clamped / 5) * 5
}

export function dbRowToRecipe(row, searchIngredients = []) {
  const extendedIngredients = (row.ingredient_lines ?? []).map((line) => {
    const parsed = parseIngredientLine(line)
    const inFridge = fridgeContains(parsed.name, searchIngredients)
    return { ...parsed, original: line, _inFridge: inFridge }
  })

  const usedIngredients = extendedIngredients.filter((i) => i._inFridge)
  const missedIngredients = extendedIngredients.filter((i) => !i._inFridge)
  const steps = parseInstructions(row.instructions)

  return {
    id: row.id,
    _dbId: row.id,
    title: row.title,
    image: row.image_url || null,
    readyInMinutes: row.cook_time || estimateCookTime(steps),
    servings: row.servings || 4,
    sourceUrl: row.source_url || null,
    diets: row.tags ?? [],
    cuisine: row.cuisine || null,
    usedIngredientCount: usedIngredients.length,
    missedIngredientCount: missedIngredients.length,
    usedIngredients,
    missedIngredients,
    extendedIngredients,
    analyzedInstructions: steps.length ? [{ steps }] : [],
    nutrition:
      row.calories != null
        ? {
            calories: Number(row.calories),
            protein_g: Number(row.protein_g ?? 0),
            carbs_g: Number(row.carbs_g ?? 0),
            fat_g: Number(row.fat_g ?? 0),
          }
        : null,
    _qualityScore: row.quality_score ?? 1,
  }
}

export function scaleIngredient(ing, multiplier = 1) {
  const scaledAmount = ing.amount != null ? Math.round(ing.amount * multiplier * 1000) / 1000 : null
  const scaledDisplay = scaledAmount != null ? displayQty(scaledAmount, ing.unit || '') : null
  return {
    name: ing.name,
    original: ing.original || ing.name,
    amount: scaledAmount,
    unit: ing.unit || '',
    display: scaledDisplay ? `${scaledDisplay} ${ing.name}`.trim() : ing.original || ing.name,
    tier: getMissingTier(ing.name || ing.original),
  }
}

function compareMatchRatio(aUsed, aMissed, bUsed, bMissed) {
  const aTotal = aUsed + aMissed
  const bTotal = bUsed + bMissed
  if (aTotal === 0 && bTotal === 0) return 0
  if (aTotal === 0) return 1
  if (bTotal === 0) return -1
  return bUsed * aTotal - aUsed * bTotal
}

export function sortRecipes(recipes, sort = 'best_match') {
  const compare = (a, b) => {
    const aPct = weightedMatchPct(a.usedIngredients, a.missedIngredients) ?? 0
    const bPct = weightedMatchPct(b.usedIngredients, b.missedIngredients) ?? 0
    const aUsed = a.usedIngredientCount ?? 0
    const bUsed = b.usedIngredientCount ?? 0
    const aMissed = a.missedIngredientCount ?? 0
    const bMissed = b.missedIngredientCount ?? 0
    const ratioCmp = compareMatchRatio(aUsed, aMissed, bUsed, bMissed)

    if (sort === 'max-used-ingredients' || sort === 'most_matching') {
      return bUsed - aUsed || ratioCmp || aMissed - bMissed || bPct - aPct
    }
    if (sort === 'min-missing-ingredients' || sort === 'fewest_missing') {
      return aMissed - bMissed || ratioCmp || bUsed - aUsed || bPct - aPct
    }
    if (sort === 'time' || sort === 'quickest') {
      return (a.readyInMinutes ?? 999) - (b.readyInMinutes ?? 999) || ratioCmp || aMissed - bMissed || bPct - aPct
    }
    return ratioCmp || aMissed - bMissed || bUsed - aUsed || bPct - aPct
  }

  const good = recipes.filter((r) => (r._qualityScore ?? 1) >= 1).sort(compare)
  const poor = recipes.filter((r) => (r._qualityScore ?? 1) === 0).sort(compare)
  return [...good, ...poor]
}

export function toRecipeSummary(recipe, servings) {
  const baseServings = recipe.servings || 4
  const targetServings = servings || baseServings
  return {
    id: recipe.id,
    title: recipe.title,
    url: `${PUBLIC_RECIPE_BASE_URL}/${recipe.id}`,
    cuisine: recipe.cuisine,
    diets: recipe.diets,
    ready_in_minutes: recipe.readyInMinutes,
    servings: targetServings,
    base_servings: baseServings,
    match_pct: weightedMatchPct(recipe.usedIngredients, recipe.missedIngredients),
    used_count: recipe.usedIngredientCount,
    missed_count: recipe.missedIngredientCount,
    missing_ingredients: recipe.missedIngredients.map((i) => i.name),
    calories: recipe.nutrition?.calories ?? null,
    image_url: recipe.image,
  }
}

export function getMondayIso(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

export function shiftIsoDate(iso, days) {
  const [y, m, d] = iso.split('-').map(Number)
  const next = new Date(y, m - 1, d)
  next.setDate(next.getDate() + days)
  const ny = next.getFullYear()
  const nm = String(next.getMonth() + 1).padStart(2, '0')
  const nd = String(next.getDate()).padStart(2, '0')
  return `${ny}-${nm}-${nd}`
}
