import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./supabase', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn() },
}))

const makeRow = (id, overrides = {}) => ({
  id,
  title: `Recipe ${id}`,
  image_url: `https://images.example.test/${id}.jpg`,
  ingredient_lines: ['4 eggs', '2 tomatoes'],
  instructions: 'Step 1. Mix well.\nStep 2. Cook it.',
  tags: [],
  servings: 2,
  cook_time: 20,
  ...overrides,
})

describe('findRecipesInDb pagination', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('requests a page with p_offset and reports hasMore from raw SQL row count', async () => {
    const { supabase } = await import('./supabase')
    const { findRecipesInDb } = await import('./recipeDb')

    const rows = Array.from({ length: 24 }, (_, i) => makeRow(i + 1))
    supabase.rpc.mockResolvedValueOnce({ data: rows, error: null })

    const page1 = await findRecipesInDb(['eggs', 'tomatoes'], { maxTime: '10' }, { limit: 24, offset: 0 })
    expect(supabase.rpc).toHaveBeenCalledWith('search_by_ingredients', {
      p_ingredients: ['egg', 'tomato'],
      p_limit: 24,
      p_diet: null,
      p_offset: 0,
    })
    // Even though maxTime filtered all 24 cards out locally, raw SQL still had 24 rows -> hasMore is true.
    expect(page1.recipes).toEqual([])
    expect(page1.hasMore).toBe(true)
    expect(page1.nextOffset).toBe(24)

    supabase.rpc.mockResolvedValueOnce({ data: [makeRow(25)], error: null })
    const page2 = await findRecipesInDb(['eggs', 'tomatoes'], {}, { limit: 24, offset: 24 })
    expect(page2.recipes).toHaveLength(1)
    expect(page2.hasMore).toBe(false)
    expect(page2.nextOffset).toBe(25)
  })

  it('falls back to the older 4-arg RPC when p_offset is missing (PGRST202)', async () => {
    const { supabase } = await import('./supabase')
    const { findRecipesInDb } = await import('./recipeDb')

    const all30 = Array.from({ length: 30 }, (_, i) => makeRow(i + 1))
    supabase.rpc
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.search_by_ingredients(p_diet, p_ingredients, p_limit, p_offset)' } })
      .mockResolvedValueOnce({ data: all30.slice(0, 24), error: null })
      .mockResolvedValueOnce({ data: all30, error: null })

    const page1 = await findRecipesInDb(['eggs'], {}, { limit: 24, offset: 0 })
    expect(page1.recipes).toHaveLength(24)
    expect(page1.hasMore).toBe(true)
    expect(page1.nextOffset).toBe(24)

    // Subsequent call goes straight to the 4-arg form without retrying p_offset.
    const page2 = await findRecipesInDb(['eggs'], {}, { limit: 24, offset: 24 })
    expect(supabase.rpc).toHaveBeenLastCalledWith('search_by_ingredients', {
      p_ingredients: ['egg'],
      p_limit: 48,
      p_diet: null,
    })
    expect(page2.recipes).toHaveLength(6)
    expect(page2.hasMore).toBe(false)
    expect(page2.nextOffset).toBe(30)
  })

  it('excludes recipes without a valid http(s) image URL', async () => {
    const { supabase } = await import('./supabase')
    const { findRecipesInDb, hasValidImage } = await import('./recipeDb')

    expect(hasValidImage('https://example.com/a.jpg')).toBe(true)
    expect(hasValidImage('http://example.com/a.jpg')).toBe(true)
    expect(hasValidImage(null)).toBe(false)
    expect(hasValidImage('')).toBe(false)
    expect(hasValidImage('   ')).toBe(false)
    expect(hasValidImage('character(0)')).toBe(false)
    expect(hasValidImage('ftp://example.com/a.jpg')).toBe(false)

    supabase.rpc.mockResolvedValueOnce({
      data: [
        makeRow(1, { image_url: null }),
        makeRow(2, { image_url: '' }),
        makeRow(3, { image_url: '   ' }),
        makeRow(4, { image_url: 'character(0)' }),
        makeRow(5, { image_url: 'https://images.example.test/real.jpg' }),
      ],
      error: null,
    })

    const res = await findRecipesInDb(['eggs', 'tomatoes'], {}, { limit: 24, offset: 0 })
    expect(res.recipes.map(r => r.id)).toEqual([5])
  })

  it('ranks full matches strictly first and matches the card ratio meter', async () => {
    const { supabase } = await import('./supabase')
    const { findRecipesInDb } = await import('./recipeDb')

    const fridge = ['eggs', 'tomatoes', 'onion', 'spinach', 'feta']
    supabase.rpc.mockResolvedValueOnce({
      data: [
        // Partial match: 3/5 (60%) — has core chicken missing
        makeRow(1, { title: 'Chicken plate', ingredient_lines: ['eggs', 'tomatoes', 'onion', 'chicken', 'salt'] }),
        // Partial match: 3/4 (75%) — missing core chicken
        makeRow(2, { title: 'Three of four missing chicken', ingredient_lines: ['eggs', 'tomatoes', 'onion', 'chicken'] }),
        // Partial match: 3/4 (75%) — missing minor salt (should beat #2 on tie-breaker)
        makeRow(3, { title: 'Three of four missing salt', ingredient_lines: ['eggs', 'tomatoes', 'onion', 'salt'] }),
        // Full match: 2/2 (100%)
        makeRow(4, { title: 'Two of two', ingredient_lines: ['2 eggs', '2 tomatoes'] }),
        // Full match: 5/5 (100%) — uses more ingredients, so should beat #4
        makeRow(5, { title: 'Five of five', ingredient_lines: ['eggs', 'tomatoes', 'onion', 'spinach', 'feta'] }),
      ],
      error: null,
    })

    const res = await findRecipesInDb(fridge, { sort: 'popularity' }, { limit: 24, offset: 0 })
    expect(res.recipes.map(r => r.id)).toEqual([5, 4, 3, 2, 1])
  })

  it('matches ingredient lines with commas and prep notes', async () => {
    const { ingredientMatches } = await import('./recipeDb')

    expect(ingredientMatches('eggs', 'eggs, lightly beaten')).toBe(true)
    expect(ingredientMatches('olive oil', 'olive oil, divided')).toBe(true)
    expect(ingredientMatches('tomato', 'diced tomatoes, drained')).toBe(true)
    expect(ingredientMatches('cream', 'ice cream, softened')).toBe(false)
  })

  it('counts only visible recipes (quality_score null or > 0)', async () => {
    const { supabase } = await import('./supabase')
    const { countRecipesInDb } = await import('./recipeDb')

    const orMock = vi.fn().mockResolvedValueOnce({ count: 870, error: null })
    const selectMock = vi.fn(() => ({ or: orMock }))
    supabase.from.mockReturnValueOnce({ select: selectMock })

    const count = await countRecipesInDb()
    expect(count).toBe(870)
    expect(supabase.from).toHaveBeenCalledWith('recipes')
    expect(selectMock).toHaveBeenCalledWith('*', { count: 'exact', head: true })
    expect(orMock).toHaveBeenCalledWith('quality_score.is.null,quality_score.gt.0')
  })

  it('clears stale _inFridge and usedIngredients badges when fridge is emptied', async () => {
    const { refreshRecipeMatch } = await import('./recipeDb')
    const staleRecipe = {
      id: 42,
      title: 'Garlic Eggs',
      extendedIngredients: [
        { name: 'eggs', original: '2 eggs', amount: 2, unit: '', _inFridge: true },
        { name: 'garlic', original: '2 cloves garlic', amount: 2, unit: 'clove', _inFridge: true },
      ],
      usedIngredients: [{ name: 'eggs' }, { name: 'garlic' }],
      missedIngredients: [],
      usedIngredientCount: 2,
      missedIngredientCount: 0,
    }

    const refreshed = refreshRecipeMatch(staleRecipe, [])
    expect(refreshed.usedIngredientCount).toBe(0)
    expect(refreshed.missedIngredientCount).toBe(2)
    expect(refreshed.usedIngredients).toEqual([])
    expect(refreshed.extendedIngredients.every(i => i._inFridge === false)).toBe(true)
  })
})
