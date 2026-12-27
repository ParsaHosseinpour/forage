import { parseIngredient } from './ingredientParser.js'
import { normalizeIngredient } from './ingredientNormalize.js'
import { fridgeContains } from './ingredientMatch.js'
import { cleanRecipeTitle, parseInstructions, estimateCookTime } from './recipeParsing.js'
import { computeIngredientCoverage } from './cookUtils.js'

const MAX_INGREDIENTS = 150
const MAX_INSTRUCTIONS = 100

/** Return lowercase hostname without leading "www." for publisher credit. */
export function extractDomain(rawUrl) {
  try {
    return new URL(String(rawUrl || '').trim()).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Allow https:// images only (matches public.user_recipes CHECK constraint). */
export function sanitizeHttpsUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed || trimmed.length > 2048) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

/** Allow http:// and https:// source links only. */
export function sanitizeSourceUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed || trimmed.length > 2048) return ''
  try {
    const parsed = new URL(trimmed)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') ? parsed.toString() : ''
  } catch {
    return ''
  }
}

function clampOptionalMinutes(value) {
  if (value === '' || value == null) return null
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.min(1440, n)
}

function clampServings(value) {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n <= 0) return 4
  return Math.min(100, n)
}

/**
 * Convert a `public.user_recipes` database row into Forage's shared recipe
 * shape so RecipeCard, RecipeDetail, ServingsScaler, CookItModal, CookMode,
 * and useShoppingList all work identically to catalog recipes.
 */
export function userRecipeRowToRecipe(
  row,
  searchIngredients = [],
  { fridgeItems = null, pantryStaples = [] } = {},
) {
  const lines = Array.isArray(row?.ingredient_lines) ? row.ingredient_lines : []
  const extendedIngredients = lines
    .map((raw) => String(raw || '').trim())
    .filter(Boolean)
    .map((line) => {
      const parsed = parseIngredient(line)
      const name = (parsed.name || line).trim()
      const normalized = normalizeIngredient(name)
      const inFridge = searchIngredients?.length
        ? fridgeContains(name, searchIngredients)
        : false
      const entry = {
        name,
        amount: parsed.quantity ?? null,
        unit: parsed.unit || '',
        original: line,
        _normalized: normalized,
        _inFridge: inFridge,
      }
      if (inFridge && Array.isArray(fridgeItems)) {
        const cov = computeIngredientCoverage(entry, fridgeItems, pantryStaples)
        entry._coverage = cov.coverage
        entry._haveQty = cov.haveQty
        entry._neededQty = cov.neededQty
        entry._coverageUnit = cov.unit
      }
      return entry
    })

  const usedIngs = extendedIngredients.filter((i) => i._inFridge)
  const missedIngs = extendedIngredients.filter((i) => !i._inFridge)

  const rawInstructions = Array.isArray(row?.instructions) ? row.instructions : []
  const cleanedInstructions = rawInstructions
    .map((s) => String(s || '').trim())
    .filter(Boolean)
  const steps = cleanedInstructions.length > 0
    ? cleanedInstructions.map((step, idx) => ({ number: idx + 1, step, equipment: [] }))
    : parseInstructions('')

  const prepTime = clampOptionalMinutes(row?.prep_time)
  const cookTime = clampOptionalMinutes(row?.cook_time)
  const totalTime = clampOptionalMinutes(row?.total_time)
  const combined = prepTime != null || cookTime != null ? (prepTime ?? 0) + (cookTime ?? 0) : null
  const readyInMinutes = totalTime ?? combined ?? estimateCookTime(steps) ?? null
  const sourceUrl = sanitizeSourceUrl(row?.source_url) || null

  return {
    id: `private-${row.id}`,
    _userRecipeId: row.id,
    _private: true,
    _source: 'user',
    _qualityScore: 1,
    _createdAt: row?.created_at ?? null,

    title: cleanRecipeTitle(row?.title) || String(row?.title || '').trim() || 'Imported recipe',
    image: sanitizeHttpsUrl(row?.image_url),
    readyInMinutes,
    prepTime,
    cookTime,
    totalTime,
    servings: clampServings(row?.servings),
    sourceUrl,
    sourceDomain: String(row?.source_domain || extractDomain(sourceUrl || '')).trim(),
    diets: [],
    cuisine: null,

    usedIngredientCount: usedIngs.length,
    missedIngredientCount: missedIngs.length,
    usedIngredients: usedIngs,
    missedIngredients: missedIngs,
    extendedIngredients,

    analyzedInstructions: steps.length ? [{ steps }] : [],
    nutrition: null,
  }
}

/**
 * Normalize and validate an editable import preview before inserting into
 * `public.user_recipes`. Throws an Error with a user-facing message on bad input.
 */
export function buildUserRecipePayload(draft) {
  const title = String(draft?.title || '').trim().slice(0, 200)
  if (!title) throw new Error('Please enter a recipe title.')

  const sourceUrl = sanitizeSourceUrl(draft?.sourceUrl)
  if (!sourceUrl) throw new Error('A valid original recipe URL is required.')

  const sourceDomain = (String(draft?.sourceDomain || '').trim() || extractDomain(sourceUrl)).slice(0, 255)
  if (!sourceDomain) throw new Error('Could not determine the source domain.')

  const rawImage = String(draft?.imageUrl || '').trim()
  const imageUrl = rawImage ? sanitizeHttpsUrl(rawImage) : null
  if (rawImage && !imageUrl) {
    throw new Error('Image URL must start with https:// (or leave it blank).')
  }

  const ingredientLines = (Array.isArray(draft?.ingredients) ? draft.ingredients : [])
    .map((line) => String(line || '').trim())
    .filter(Boolean)
    .slice(0, MAX_INGREDIENTS)

  const instructions = (Array.isArray(draft?.instructions) ? draft.instructions : [])
    .map((step) => String(step || '').trim())
    .filter(Boolean)
    .slice(0, MAX_INSTRUCTIONS)

  if (ingredientLines.length === 0 && instructions.length === 0) {
    throw new Error('Add at least one ingredient or cooking step.')
  }

  return {
    title,
    source_url: sourceUrl,
    source_domain: sourceDomain,
    image_url: imageUrl,
    servings: clampServings(draft?.servings),
    prep_time: clampOptionalMinutes(draft?.prepTime),
    cook_time: clampOptionalMinutes(draft?.cookTime),
    total_time: clampOptionalMinutes(draft?.totalTime ?? draft?.readyInMinutes),
    ingredient_lines: ingredientLines,
    instructions,
  }
}

async function getDefaultAccessToken() {
  try {
    const { supabase } = await import('./supabase.js')
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token || ''
  } catch {
    return ''
  }
}

/**
 * Call Forage's authenticated `POST /api/import-recipe` serverless endpoint
 * and return `{ ok: true, recipe }` or `{ ok: false, status, code, message }`.
 */
export async function importRecipeFromUrl(
  rawUrl,
  { fetchImpl = fetch, accessToken, getAccessToken = getDefaultAccessToken } = {},
) {
  const url = sanitizeSourceUrl(rawUrl)
  if (!url) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_url',
      message: 'Please paste a full recipe link starting with https://.',
    }
  }

  const token = accessToken !== undefined ? accessToken : await getAccessToken()
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Please sign in again to import recipes.',
    }
  }

  try {
    const res = await fetchImpl('/api/import-recipe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ url }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: data?.error || 'import_failed',
        message: data?.message || 'Could not import a recipe from that link. Try another site.',
      }
    }

    if (!data?.recipe) {
      return {
        ok: false,
        status: 422,
        code: 'no_recipe_found',
        message: 'No readable recipe data was found on that page.',
      }
    }

    return { ok: true, recipe: data.recipe }
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'network_error',
      message: 'Could not reach the recipe importer. Check your connection and try again.',
    }
  }
}
