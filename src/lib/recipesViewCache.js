/**
 * Lightweight in-memory cache and in-flight deduplicator for RecipesPage.
 *
 * - Switching tabs (e.g. /recipes → /fridge → /recipes) preserves loaded
 *   recipes, pagination cursor, filters, and scroll position.
 * - Background prefetching (useRecipesPrefetch) warms the first 24 recipes
 *   even before the user opens /recipes so navigating there is instant.
 * - If the user opens /recipes while a prefetch is still running, both share
 *   the exact same in-flight promise instead of firing a duplicate request.
 *
 * Invalidated automatically when the user's fridge/pantry ingredients
 * change, when signing out, or when a different user signs in.
 */

let cachedView = null
let inFlightInitial = null

export function ingredientCacheKey(ingredients = []) {
  const normalized = [...new Set(
    ingredients
      .map(item => String(item ?? '').trim().toLowerCase())
      .filter(Boolean)
  )].sort()
  return JSON.stringify(normalized)
}

export function filtersCacheKey(filters = {}) {
  return JSON.stringify({
    diet:    String(filters.diet ?? '').trim().toLowerCase(),
    maxTime: String(filters.maxTime ?? '').trim(),
    sort:    String(filters.sort ?? 'popularity'),
    query:   String(filters.query ?? '').trim().toLowerCase(),
    cuisine: String(filters.cuisine ?? '').trim().toLowerCase(),
    useSoon: Boolean(filters.useSoon),
  })
}

export function getRecipesViewCache(userId) {
  if (!userId || !cachedView || cachedView.userId !== userId) return null
  return cachedView
}

export function setRecipesViewCache(userId, entry) {
  if (!userId) return
  cachedView = { ...entry, userId }
}

export function updateRecipesViewScroll(userId, scrollY) {
  if (!userId || !cachedView || cachedView.userId !== userId) return
  cachedView.scrollY = Math.max(0, Number(scrollY) || 0)
}

export function clearRecipesViewCache(userId) {
  if (!userId || cachedView?.userId === userId) {
    cachedView = null
  }
  if (!userId || inFlightInitial?.userId === userId) {
    inFlightInitial = null
  }
}

/**
 * Deduplicate initial first-page fetches across background prefetching and
 * RecipesPage mount so two callers with identical user/ingredients/filters
 * share one network round-trip.
 */
export function runDedupedInitialSearch(userId, ingredientKey, filtersKey, start) {
  if (
    inFlightInitial &&
    inFlightInitial.userId === userId &&
    inFlightInitial.ingredientKey === ingredientKey &&
    inFlightInitial.filtersKey === filtersKey
  ) {
    return inFlightInitial.promise
  }

  const promise = Promise.resolve().then(start)
  const record = { userId, ingredientKey, filtersKey, promise }
  inFlightInitial = record

  promise.finally(() => {
    if (inFlightInitial === record) {
      inFlightInitial = null
    }
  })

  return promise
}

/**
 * Fetch up to 3 pages in one go when image or client-side maxTime filtering
 * trims a batch, so the grid stays full while matches remain.
 */
export async function fetchRecipeBatch({
  findRecipes,
  sortRecipes,
  pageSize,
  ingredients,
  filters,
  startOffset = 0,
  existingIds = [],
}) {
  let offset = startOffset
  let more = true
  const collected = []
  const seen = new Set(existingIds)
  let tries = 0

  while (more && collected.length < pageSize && tries < 3) {
    const res = await findRecipes(ingredients, filters, { limit: pageSize, offset })
    tries += 1
    offset = res.nextOffset
    more = res.hasMore
    for (const r of res.recipes) {
      if (!seen.has(r.id)) {
        seen.add(r.id)
        collected.push(r)
      }
    }
  }
  return { added: sortRecipes(collected, filters.sort), hasMore: more, nextOffset: offset }
}
