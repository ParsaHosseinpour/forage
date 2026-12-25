import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  ingredientCacheKey,
  filtersCacheKey,
  getRecipesViewCache,
  setRecipesViewCache,
  updateRecipesViewScroll,
  clearRecipesViewCache,
  runDedupedInitialSearch,
  fetchRecipeBatch,
} from './recipesViewCache'

beforeEach(() => {
  clearRecipesViewCache()
})

describe('recipesViewCache', () => {
  it('builds order- and case-insensitive ingredient keys', () => {
    expect(ingredientCacheKey(['Onion', ' garlic ', 'onion', ''])).toBe(
      ingredientCacheKey(['garlic', 'onion'])
    )
  })

  it('builds normalized filter keys', () => {
    expect(filtersCacheKey({ diet: 'Vegan', maxTime: '30', sort: 'popularity' })).toBe(
      filtersCacheKey({ diet: 'vegan', maxTime: 30, sort: 'popularity' })
    )
  })

  it('scopes cache strictly to the owning user', () => {
    setRecipesViewCache('u1', { ingredientKey: '["egg"]', recipes: [{ id: 1 }], scrollY: 420 })
    expect(getRecipesViewCache('u1')?.scrollY).toBe(420)
    expect(getRecipesViewCache('u2')).toBeNull()
  })

  it('updates scroll position without dropping other cached fields', () => {
    setRecipesViewCache('u1', { ingredientKey: '["egg"]', recipes: [{ id: 1 }], scrollY: 0 })
    updateRecipesViewScroll('u1', 1280)
    expect(getRecipesViewCache('u1')).toMatchObject({
      ingredientKey: '["egg"]',
      recipes: [{ id: 1 }],
      scrollY: 1280,
    })
  })

  it('ignores scroll updates for a different user', () => {
    setRecipesViewCache('u1', { ingredientKey: '["egg"]', recipes: [], scrollY: 500 })
    updateRecipesViewScroll('u2', 0)
    expect(getRecipesViewCache('u1')?.scrollY).toBe(500)
  })

  it('clears cache for the matching user only', () => {
    setRecipesViewCache('u1', { ingredientKey: '["egg"]', recipes: [], scrollY: 100 })
    clearRecipesViewCache('u2')
    expect(getRecipesViewCache('u1')).not.toBeNull()
    clearRecipesViewCache('u1')
    expect(getRecipesViewCache('u1')).toBeNull()
  })

  it('deduplicates concurrent initial searches for the same user, ingredients, and filters', async () => {
    const start = vi.fn(async () => ({ added: [{ id: 1 }], hasMore: false, nextOffset: 1 }))
    const p1 = runDedupedInitialSearch('u1', '["egg"]', '{"diet":""}', start)
    const p2 = runDedupedInitialSearch('u1', '["egg"]', '{"diet":""}', start)

    expect(p1).toBe(p2)
    const [r1, r2] = await Promise.all([p1, p2])
    expect(start).toHaveBeenCalledTimes(1)
    expect(r1).toEqual(r2)

    // After settling, a new call starts fresh
    await runDedupedInitialSearch('u1', '["egg"]', '{"diet":""}', start)
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('collects unique recipes across pages up to pageSize', async () => {
    const findRecipes = vi.fn()
      .mockResolvedValueOnce({ recipes: [{ id: 1 }, { id: 2 }], hasMore: true, nextOffset: 2 })
      .mockResolvedValueOnce({ recipes: [{ id: 2 }, { id: 3 }, { id: 4 }], hasMore: false, nextOffset: 5 })

    const res = await fetchRecipeBatch({
      findRecipes,
      sortRecipes: (list) => list,
      pageSize: 4,
      ingredients: ['egg'],
      filters: { sort: 'popularity' },
      startOffset: 0,
      existingIds: [],
    })

    expect(findRecipes).toHaveBeenCalledTimes(2)
    expect(res.added.map(r => r.id)).toEqual([1, 2, 3, 4])
    expect(res.hasMore).toBe(false)
    expect(res.nextOffset).toBe(5)
  })
})
