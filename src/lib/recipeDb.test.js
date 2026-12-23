import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./supabase', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn() },
}))

const makeRow = (id) => ({
  id,
  title: `Recipe ${id}`,
  image_url: null,
  ingredient_lines: ['4 eggs', '2 tomatoes'],
  instructions: 'Step 1. Mix well.\nStep 2. Cook it.',
  tags: [],
  servings: 2,
  cook_time: 20,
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
})
