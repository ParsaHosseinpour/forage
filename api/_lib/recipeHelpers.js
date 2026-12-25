import { ingredientMatches, fridgeContains } from '../../src/lib/ingredientMatch.js'
import {
  cleanRecipeTitle,
  parseIngredientLine,
  parseInstructions,
  estimateCookTime,
} from '../../src/lib/recipeParsing.js'
import { computeIngredientCoverage } from '../../src/lib/cookUtils.js'
import { weightedMatchPct, getMissingTier } from '../../src/lib/recipeUtils.js'
import { displayQty } from '../../src/lib/unitNorm.js'

export const PUBLIC_RECIPE_BASE_URL = 'https://forages.cv/r'

export { ingredientMatches, fridgeContains, cleanRecipeTitle, parseIngredientLine, parseInstructions }

export function hasValidImage(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim())
}

export function dbRowToRecipe(row, searchIngredients = [], { fridgeItems = null, pantryStaples = [] } = {}) {
  const extendedIngredients = (row.ingredient_lines ?? []).map((line) => {
    const parsed = parseIngredientLine(line)
    const inFridge = fridgeContains(parsed.name, searchIngredients)
    const entry = { ...parsed, original: line, _inFridge: inFridge }
    if (inFridge && Array.isArray(fridgeItems)) {
      const cov = computeIngredientCoverage(entry, fridgeItems, pantryStaples)
      entry._coverage = cov.coverage
      entry._haveQty = cov.haveQty
      entry._neededQty = cov.neededQty
      entry._coverageUnit = cov.unit
    }
    return entry
  })

  const usedIngredients = extendedIngredients.filter((i) => i._inFridge)
  const missedIngredients = extendedIngredients.filter((i) => !i._inFridge)
  const steps = parseInstructions(row.instructions)

  return {
    id: row.id,
    _dbId: row.id,
    title: cleanRecipeTitle(row.title),
    image: row.image_url || null,
    readyInMinutes: row.cook_time || estimateCookTime(steps, row.instructions),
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
  const result = {
    name: ing.name,
    original: ing.original || ing.name,
    amount: scaledAmount,
    unit: ing.unit || '',
    display: scaledDisplay ? `${scaledDisplay} ${ing.name}`.trim() : ing.original || ing.name,
    tier: getMissingTier(ing.name || ing.original),
  }
  if (typeof ing._coverage === 'number' && ing._coverage < 1) {
    result.coverage_pct = Math.round(ing._coverage * 100)
    result.have_qty = ing._haveQty ?? null
    result.needed_qty = ing._neededQty != null ? Math.round(ing._neededQty * multiplier * 100) / 100 : null
    result.coverage_unit = ing._coverageUnit || ing.unit || ''
  }
  return result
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
    return bPct - aPct || ratioCmp || aMissed - bMissed || bUsed - aUsed
  }

  const good = recipes.filter((r) => (r._qualityScore ?? 1) >= 1).sort(compare)
  const poor = recipes.filter((r) => (r._qualityScore ?? 1) === 0).sort(compare)
  return [...good, ...poor]
}

export function toRecipeSummary(recipe, servings) {
  const baseServings = recipe.servings || 4
  const targetServings = servings || baseServings
  const multiplier = targetServings / baseServings
  const shortIngredients = (recipe.usedIngredients ?? [])
    .filter((i) => typeof i._coverage === 'number' && i._coverage < 1)
    .map((i) => ({
      name: i.name,
      have_qty: i._haveQty ?? null,
      needed_qty: i._neededQty != null ? Math.round(i._neededQty * multiplier * 100) / 100 : null,
      unit: i._coverageUnit || i.unit || '',
      coverage_pct: Math.round(i._coverage * 100),
    }))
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
    short_ingredients: shortIngredients,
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
