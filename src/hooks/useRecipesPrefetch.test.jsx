import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useRecipesPrefetch } from './useRecipesPrefetch'
import {
  clearRecipesViewCache,
  getRecipesViewCache,
  ingredientCacheKey,
  setRecipesViewCache,
} from '../lib/recipesViewCache'
import { writeCache } from '../lib/outbox'
import { findRecipes } from '../lib/recipeEngine'

vi.mock('../lib/recipeEngine', () => ({
  RECIPE_PAGE_SIZE: 24,
  findRecipes: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({
  getFridgeItems: vi.fn(async () => ({ data: [], error: null })),
  getPantryStaples: vi.fn(async () => ({ data: [], error: null })),
}))
vi.mock('../lib/preferences', () => ({
  getPrefs: () => ({ defaultDiet: '', defaultServings: 2 }),
}))

describe('useRecipesPrefetch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    clearRecipesViewCache()
    findRecipes.mockReset()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('warms the first 24 recipes while on /fridge so /recipes opens instantly', async () => {
    writeCache('u1', 'fridge', [{ id: '1', name: 'egg' }, { id: '2', name: 'tomato' }])
    writeCache('u1', 'pantry', ['salt'])

    const page = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, title: `Recipe ${i + 1}`, _qualityScore: 2 }))
    findRecipes.mockResolvedValueOnce({ recipes: page, hasMore: true, nextOffset: 24 })

    renderHook(() => useRecipesPrefetch({ id: 'u1', user_metadata: {} }, { activePath: '/fridge' }))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })

    expect(findRecipes).toHaveBeenCalledTimes(1)
    expect(findRecipes).toHaveBeenCalledWith(
      expect.arrayContaining(['egg', 'tomato', 'salt']),
      { diet: '', maxTime: '', sort: 'popularity', query: '', cuisine: '', useSoon: false },
      { limit: 24, offset: 0 },
    )
    const cached = getRecipesViewCache('u1')
    expect(cached?.recipes).toHaveLength(24)
    expect(cached?.hasMore).toBe(true)
    expect(cached?.scrollY).toBe(0)
  })

  it('skips prefetching when cache already matches the current ingredients', async () => {
    writeCache('u1', 'fridge', [{ id: '1', name: 'egg' }])
    writeCache('u1', 'pantry', ['salt'])
    setRecipesViewCache('u1', {
      ingredientKey: ingredientCacheKey(['egg', 'salt']),
      ingredients: ['egg', 'salt'],
      recipes: [{ id: 99, title: 'Cached Recipe' }],
      hasMore: false,
      nextOffset: 1,
      filters: { diet: 'vegetarian', maxTime: '', sort: 'time' },
      scrollY: 1400,
    })

    renderHook(() => useRecipesPrefetch({ id: 'u1', user_metadata: {} }, { activePath: '/history' }))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })

    expect(findRecipes).not.toHaveBeenCalled()
    expect(getRecipesViewCache('u1')?.scrollY).toBe(1400)
  })

  it('does not prefetch while already on /recipes', async () => {
    writeCache('u1', 'fridge', [{ id: '1', name: 'egg' }])
    writeCache('u1', 'pantry', [])

    renderHook(() => useRecipesPrefetch({ id: 'u1', user_metadata: {} }, { activePath: '/recipes' }))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })

    expect(findRecipes).not.toHaveBeenCalled()
  })

  it('refreshes the cached first 24 recipes when fridge cache changes on another tab', async () => {
    writeCache('u1', 'fridge', [{ id: '1', name: 'egg' }])
    writeCache('u1', 'pantry', [])
    findRecipes
      .mockResolvedValueOnce({ recipes: [{ id: 1, title: 'Omelette', _qualityScore: 2 }], hasMore: false, nextOffset: 1 })
      .mockResolvedValueOnce({ recipes: [{ id: 2, title: 'Shakshuka', _qualityScore: 2 }], hasMore: false, nextOffset: 1 })

    renderHook(() => useRecipesPrefetch({ id: 'u1', user_metadata: {} }, { activePath: '/fridge' }))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(getRecipesViewCache('u1')?.recipes[0].title).toBe('Omelette')

    await act(async () => {
      writeCache('u1', 'fridge', [{ id: '1', name: 'egg' }, { id: '2', name: 'tomato' }])
      await vi.advanceTimersByTimeAsync(400)
    })

    expect(findRecipes).toHaveBeenCalledTimes(2)
    expect(getRecipesViewCache('u1')?.recipes[0].title).toBe('Shakshuka')
  })
})
