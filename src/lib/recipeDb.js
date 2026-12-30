/**
 * Forage — Local Recipe Database (Supabase-only)
 *
 * Client-side normalization mirrors the Postgres normalize_ingredient() function
 * so match percentages are consistent between the DB query and the UI display.
 */

import { supabase } from './supabase'
import { normalizeIngredient } from './ingredientNormalize'
import { ingredientMatches, fridgeContains } from './ingredientMatch'
import { cleanRecipeTitle, parseIngredientLine, parseInstructions, estimateCookTime } from './recipeParsing'
import { computeIngredientCoverage } from './cookUtils'
import { weightedMatchPct } from './recipeUtils'

// Re-exported so existing callers importing from './recipeDb' keep working unchanged.
export { normalizeIngredient, ingredientMatches, fridgeContains }

// ─── Count ────────────────────────────────────────────────────────────────────

export const countRecipesInDb = async () => {
  try {
    const { count, error } = await supabase
      .from('recipes')
      .select('*', { count: 'exact', head: true })
      .or('quality_score.is.null,quality_score.gt.0')
    if (error) return 0
    return count ?? 0
  } catch { return 0 }
}

// ─── Search ───────────────────────────────────────────────────────────────────

export const RECIPE_PAGE_SIZE = 24

// Curated cuisines using exact values stored in public.recipes.cuisine.
// (Some Food.com imports store category words like 'Dessert' or 'France'.)
export const CUISINE_OPTIONS = [
  { value: '',              label: 'All cuisines' },
  { value: 'Iranian',       label: 'Iranian' },
  { value: 'Italian',       label: 'Italian' },
  { value: 'Chinese',       label: 'Chinese' },
  { value: 'Thai',          label: 'Thai' },
  { value: 'Vietnamese',    label: 'Vietnamese' },
  { value: 'Turkish',       label: 'Turkish' },
  { value: 'Mexican',       label: 'Mexican' },
  { value: 'Greek',         label: 'Greek' },
  { value: 'Moroccan',      label: 'Moroccan' },
  { value: 'Japanese',      label: 'Japanese' },
  { value: 'Spanish',       label: 'Spanish' },
  { value: 'British',       label: 'British' },
  { value: 'France',        label: 'French' },
  { value: 'India',         label: 'Indian' },
  { value: 'United States', label: 'American' },
  { value: 'Saudi Arabian', label: 'Saudi' },
]

// Flips to false if the deployed Supabase function does not have p_offset yet
// (before supabase_step22_recipe_pagination.sql is run).
let rpcSupportsOffset = true
let rpcSupportsSearchFilters = true

function isMissingOffsetParam(error) {
  return error?.code === 'PGRST202' || /p_offset|could not find the function/i.test(error?.message ?? '')
}

function isMissingSearchParams(error) {
  return error?.code === 'PGRST202' || /p_query|p_cuisine/i.test(error?.message ?? '')
}

export function hasValidImage(url) {
  if (typeof url !== 'string') return false
  return /^https?:\/\//i.test(url.trim())
}

export function sortRecipes(recipes, sort) {
  // Exclude quality_score=0 recipes (no instructions AND few ingredients)
  // unless they still have a high match — in that case, show them but at the end.
  const goodRecipes = recipes.filter(r => (r._qualityScore ?? 1) >= 1)
  const poorRecipes = recipes.filter(r => (r._qualityScore ?? 1) === 0)

  return [
    ...goodRecipes.sort((a, b) => _clientSortFn(a, b, sort)),
    ...poorRecipes.sort((a, b) => _clientSortFn(a, b, sort)),
  ]
}

function shapeAndFilter(rows, ingredients, filters) {
  // Never show recipes without a real http(s) image URL.
  let allRecipes = (rows ?? [])
    .filter(row => hasValidImage(row.image_url))
    .map(row => dbRowToRecipe(row, ingredients))

  // Apply the time filter here, client-side, using the same estimated value.
  if (filters.maxTime) {
    const maxMinutes = parseInt(filters.maxTime)
    allRecipes = allRecipes.filter(r => (r.readyInMinutes ?? 999) <= maxMinutes)
  }

  return sortRecipes(allRecipes, filters.sort)
}

export const findRecipesInDb = async (ingredients, filters = {}, limitOrOptions = RECIPE_PAGE_SIZE) => {
  const { limit = RECIPE_PAGE_SIZE, offset = 0 } = typeof limitOrOptions === 'number'
    ? { limit: limitOrOptions, offset: 0 }
    : (limitOrOptions ?? {})

  const pIngredients = (ingredients ?? []).map(i => normalizeIngredient(i.trim())).filter(Boolean)
  const pDiet = filters.diet ? filters.diet.toLowerCase() : null
  const pQuery = filters.query ? String(filters.query).trim() : null
  const pCuisine = filters.cuisine ? String(filters.cuisine).trim() : null

  // Not passing p_max_time to the RPC — the DB's cook_time column is
  // often null (TheMealDB doesn't supply it), so the time filter is applied
  // client-side against the same estimate shown on each card.
  let data
  let error
  let usedOffset = rpcSupportsOffset

  if (usedOffset) {
    const params = {
      p_ingredients: pIngredients,
      p_limit:       limit,
      p_diet:        pDiet,
      p_offset:      offset,
    }
    if (rpcSupportsSearchFilters && (pQuery || pCuisine)) {
      if (pQuery) params.p_query = pQuery
      if (pCuisine) params.p_cuisine = pCuisine
    }
    ;({ data, error } = await supabase.rpc('search_by_ingredients', params))
    if (error && (pQuery || pCuisine) && isMissingSearchParams(error)) {
      rpcSupportsSearchFilters = false
      ;({ data, error } = await supabase.rpc('search_by_ingredients', {
        p_ingredients: pIngredients,
        p_limit:       limit,
        p_diet:        pDiet,
        p_offset:      offset,
      }))
    }
    if (error && isMissingOffsetParam(error)) {
      rpcSupportsOffset = false
      usedOffset = false
      error = null
    }
  }

  if (!usedOffset) {
    const askLimit = offset + limit
    ;({ data, error } = await supabase.rpc('search_by_ingredients', {
      p_ingredients: pIngredients,
      p_limit:       askLimit,
      p_diet:        pDiet,
    }))
    if (error) throw new Error(`DB search failed: ${error.message}`)
    const rawRows = data ?? []
    const pageRows = rawRows.slice(offset)
    return {
      recipes:    shapeAndFilter(pageRows, ingredients, filters),
      hasMore:    rawRows.length >= askLimit,
      nextOffset: rawRows.length,
    }
  }

  if (error) throw new Error(`DB search failed: ${error.message}`)

  const rawRows = data ?? []
  return {
    recipes:    shapeAndFilter(rawRows, ingredients, filters),
    hasMore:    rawRows.length >= limit,
    nextOffset: offset + rawRows.length,
  }
}

// ─── Detail ───────────────────────────────────────────────────────────────────

export const getRecipeFromDb = async (id) => {
  try {
    const { data, error } = await supabase
      .from('recipes')
      .select('*')
      .eq('id', id)
      .single()
    if (error || !data) return null
    if ((data.quality_score ?? 1) <= 0) {
      return {
        id: data.id,
        _dbId: data.id,
        title: cleanRecipeTitle(data.title),
        image: null,
        _qualityScore: 0,
        _hidden: true,
      }
    }
    return dbRowToRecipe({ ...data, used_count: 0, miss_count: 0 }, [])
  } catch { return null }
}

// ─── Shape transformer ────────────────────────────────────────────────────────

export function dbRowToRecipe(row, searchIngredients = [], { fridgeItems = null, pantryStaples = [] } = {}) {
  const extendedIngredients = (row.ingredient_lines ?? []).map(line => {
    const parsed   = parseIngredientLine(line)
    const inFridge = fridgeContains(parsed.name, searchIngredients)
    const entry    = { ...parsed, original: line, _inFridge: inFridge }
    if (inFridge && Array.isArray(fridgeItems)) {
      const cov = computeIngredientCoverage(entry, fridgeItems, pantryStaples)
      entry._coverage = cov.coverage
      entry._haveQty = cov.haveQty
      entry._neededQty = cov.neededQty
      entry._coverageUnit = cov.unit
    }
    return entry
  })

  const usedIngs   = extendedIngredients.filter(i => i._inFridge)
  const missedIngs = extendedIngredients.filter(i => !i._inFridge)
  const steps = parseInstructions(row.instructions)
  const instructions = steps.length
    ? [{ steps: steps.map(s => ({ ...s, equipment: [] })) }]
    : []

  return {
    id:    row.id,
    _dbId: row.id,

    title:          cleanRecipeTitle(row.title),
    image:          row.image_url  || null,
    readyInMinutes: row.cook_time || estimateCookTime(steps, row.instructions),
    servings:       row.servings   || 4,
    sourceUrl:      row.source_url || null,
    diets:          row.tags       ?? [],
    cuisine:        row.cuisine    || null,

    usedIngredientCount:   usedIngs.length,
    missedIngredientCount: missedIngs.length,
    usedIngredients:       usedIngs,
    missedIngredients:     missedIngs,
    extendedIngredients,

    analyzedInstructions: instructions,

    // Populated only for recipes with real nutrition data (currently the
    // Food.com import — TheMealDB has none). RecipeDetail.jsx reads
    // detail.nutrition.nutrients as an array of {name, amount} — this
    // mirrors the shape Forage originally used for Spoonacular results,
    // kept for compatibility so the UI needed zero changes.
    nutrition: row.calories != null ? {
      nutrients: [
        { name: 'Calories',      amount: Number(row.calories)  },
        { name: 'Protein',       amount: Number(row.protein_g ?? 0) },
        { name: 'Carbohydrates', amount: Number(row.carbs_g   ?? 0) },
        { name: 'Fat',           amount: Number(row.fat_g     ?? 0) },
      ],
    } : null,

    _qualityScore: row.quality_score ?? 1,
    _source: 'db',
  }
}

/**
 * Recompute match for a recipe snapshot against the CURRENT fridge contents.
 * Call this on SavedPage / HistoryPage to avoid showing stale match percentages
 * from when the recipe was originally saved.
 */
export function refreshRecipeMatch(recipe, currentFridgeIngredients) {
  if (!recipe) return recipe
  const ings = recipe.extendedIngredients ?? []
  if (!ings.length) return recipe
  const searchList = Array.isArray(currentFridgeIngredients) ? currentFridgeIngredients : []

  const refreshed = ings.map(ing => {
    const parsed = parseIngredientLine(ing.original || ing.name || '')
    const name = parsed.name || ing.name || ''
    return {
      ...ing,
      name,
      unit: ing.unit || parsed.unit || '',
      amount: ing.amount ?? parsed.amount ?? null,
      _inFridge: searchList.length > 0 ? fridgeContains(name, searchList) : false,
    }
  })
  const used   = refreshed.filter(i => i._inFridge)
  const missed = refreshed.filter(i => !i._inFridge)

  return {
    ...recipe,
    title:                 cleanRecipeTitle(recipe.title),
    extendedIngredients:   refreshed,
    usedIngredients:       used,
    missedIngredients:     missed,
    usedIngredientCount:   used.length,
    missedIngredientCount: missed.length,
  }
}

// ─── Sort (runs on transformed recipes, primary key = weighted match %) ───────
//
// FIX: the displayed match % on each card (RecipeCard.jsx) comes from
// weightedMatchPct() — tier-weighted (core ×5, supporting ×2, minor ×0.5).
// This sort previously used only raw used/missed COUNTS, completely
// independent of that weighting. A recipe could show a higher % on its
// card than the recipe above it in the list, because the order and the
// number were computed by two unrelated formulas.
//
// Fix: every sort mode now uses the SAME weightedMatchPct() as the primary
// sort key, so the list order and the displayed percentage always agree.
// Each mode's original signal (fewest missing, most used, quickest) is kept
// as the tiebreaker for recipes that land on the exact same percentage.

// ─── Sort ──────────────────────────────────────────────────────────────────────
//
// v1 bug: sort used only raw used/missed COUNTS, completely independent of
// the tier-weighted match % shown on each card — list order and the
// displayed number could flatly disagree.
//
// v2 bug: making weighted match % the primary key for EVERY mode fixed that,
// but collapsed "Fewest missing", "Most matching", and "Popular" into nearly
// identical orderings — clicking between them stopped visibly changing
// anything, which looked just as broken from the other direction.
//
// v3: each named mode keeps its OWN distinct primary signal (so the buttons
// are visibly different again), with weighted match % as the tiebreaker
// everywhere. "Popular" has no real data behind it (our recipe DB has no
// popularity signal) — repurposed as the genuine "best match %" option,
// since that's the single most useful generic ranking we have.

function compareMatchRatio(aUsed, aMissed, bUsed, bMissed) {
  const aTotal = aUsed + aMissed
  const bTotal = bUsed + bMissed
  if (aTotal === 0 && bTotal === 0) return 0
  if (aTotal === 0) return 1
  if (bTotal === 0) return -1
  // Cross-multiply to compare aUsed/aTotal vs bUsed/bTotal without float rounding.
  return (bUsed * aTotal) - (aUsed * bTotal)
}

function _clientSortFn(a, b, sort) {
  const aPct = weightedMatchPct(a.usedIngredients, a.missedIngredients) ?? 0
  const bPct = weightedMatchPct(b.usedIngredients, b.missedIngredients) ?? 0

  const aUsed   = a.usedIngredientCount   ?? 0
  const bUsed   = b.usedIngredientCount   ?? 0
  const aMissed = a.missedIngredientCount ?? 0
  const bMissed = b.missedIngredientCount ?? 0
  const ratioCmp = compareMatchRatio(aUsed, aMissed, bUsed, bMissed)

  if (sort === 'max-used-ingredients') {
    // "Most matching" — most ingredients you already have, first.
    if (bUsed !== aUsed) return bUsed - aUsed
    if (ratioCmp !== 0) return ratioCmp
    return aMissed - bMissed || bPct - aPct
  }

  if (sort === 'min-missing-ingredients') {
    // "Fewest missing" — closest to complete by absolute count, first.
    if (aMissed !== bMissed) return aMissed - bMissed
    if (ratioCmp !== 0) return ratioCmp
    return bUsed - aUsed || bPct - aPct
  }

  if (sort === 'time') {
    // "Quickest" — shortest estimated cook time, first.
    const aTime = a.readyInMinutes ?? 999
    const bTime = b.readyInMinutes ?? 999
    if (aTime !== bTime) return aTime - bTime
    if (ratioCmp !== 0) return ratioCmp
    return aMissed - bMissed || bUsed - aUsed || bPct - aPct
  }

  // "Best match" (default, 'popularity'):
  // Matches the RecipeCard meter ("X of Y in your fridge") and SQL ranking:
  // 100% full matches always come first, then highest match ratio,
  // then fewest missing, then most used, then weightedMatchPct to break ties
  // (e.g. missing a spice ranks ahead of missing a main protein).
  if (ratioCmp !== 0) return ratioCmp
  if (aMissed !== bMissed) return aMissed - bMissed
  if (bUsed !== aUsed) return bUsed - aUsed
  return bPct - aPct
}
