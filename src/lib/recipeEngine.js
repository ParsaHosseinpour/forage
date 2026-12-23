/**
 * Forage Recipe Engine — DB-only, zero external API calls.
 *
 * All recipe search and detail resolution goes through our own
 * Supabase `recipes` table. Spoonacular is gone.
 */

import { findRecipesInDb, getRecipeFromDb, RECIPE_PAGE_SIZE } from './recipeDb'

export { RECIPE_PAGE_SIZE }

/**
 * Find recipes matching fridge ingredients, one page at a time.
 *
 * @returns {{ recipes: Recipe[], hasMore: boolean, nextOffset: number, fromDb: true }}
 */
export async function findRecipes(ingredients, filters = {}, limitOrOptions = RECIPE_PAGE_SIZE) {
  const { recipes, hasMore, nextOffset } = await findRecipesInDb(ingredients, filters, limitOrOptions)
  return { recipes, hasMore, nextOffset, fromDb: true, fromMock: false }
}

/**
 * Get full recipe detail by ID.
 *
 * @returns {{ detail: Recipe, fromDb: true }}
 */
export async function getRecipeDetails(id) {
  // Already embedded in the search result — if caller passes a full recipe
  // object, wrap it directly to avoid a redundant round-trip.
  const detail = await getRecipeFromDb(Number(id))
  return { detail: detail ?? null, fromDb: true, fromMock: false }
}
