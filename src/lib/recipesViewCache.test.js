import { describe, it, expect, beforeEach } from 'vitest'
import {
  ingredientCacheKey,
  getRecipesViewCache,
  setRecipesViewCache,
  updateRecipesViewScroll,
  clearRecipesViewCache,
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
})
