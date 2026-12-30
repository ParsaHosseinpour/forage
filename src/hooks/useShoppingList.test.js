import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useShoppingList } from './useShoppingList'

vi.mock('../lib/supabase', () => ({
  getShoppingChecks: vi.fn(async () => new Set()),
  checkShoppingItem: vi.fn(async () => ({ error: null })),
  uncheckShoppingItem: vi.fn(async () => ({ error: null })),
  clearShoppingChecks: vi.fn(async () => ({ error: null })),
}))

describe('useShoppingList byRecipe keying', () => {
  it('keeps distinct saved recipes with duplicate titles separate in byRecipe', async () => {
    const saved = [
      {
        recipe_id: 101,
        recipe_json: {
          id: 101,
          title: 'Chocolate Cake',
          extendedIngredients: [{ name: 'flour', original: '2 cups flour', amount: 2, unit: 'cup' }],
        },
      },
      {
        recipe_id: 202,
        recipe_json: {
          id: 202,
          title: 'Chocolate Cake',
          extendedIngredients: [{ name: 'cocoa powder', original: '1 cup cocoa powder', amount: 1, unit: 'cup' }],
        },
      },
    ]

    const { result } = renderHook(() => useShoppingList('user-1', saved, [], [], []))
    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.byRecipe.size).toBe(2)
    expect(result.current.byRecipe.has('saved:101')).toBe(true)
    expect(result.current.byRecipe.has('saved:202')).toBe(true)
    expect(result.current.byRecipe.get('saved:101')[0]._recipeLabel).toBe('Chocolate Cake')
    expect(result.current.byRecipe.get('saved:202')[0]._recipeLabel).toBe('Chocolate Cake')
    expect(result.current.need.map((i) => i.name)).toEqual(['cocoa powder', 'flour'])
  })
})
