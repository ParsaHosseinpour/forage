/**
 * Lightweight in-memory cache for RecipesPage so switching tabs
 * (e.g. /recipes → /fridge or /history → /recipes) preserves loaded
 * recipes, pagination cursor, filters, and scroll position.
 *
 * Invalidated automatically when the user's fridge/pantry ingredients
 * change, when signing out, or when a different user signs in.
 */

let cachedView = null

export function ingredientCacheKey(ingredients = []) {
  const normalized = [...new Set(
    ingredients
      .map(item => String(item ?? '').trim().toLowerCase())
      .filter(Boolean)
  )].sort()
  return JSON.stringify(normalized)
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
}
