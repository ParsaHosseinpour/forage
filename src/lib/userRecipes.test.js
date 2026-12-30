import { describe, expect, it, vi } from 'vitest'
import {
  buildUserRecipePayload,
  extractDomain,
  importRecipeFromUrl,
  userRecipeRowToRecipe,
} from './userRecipes.js'

describe('extractDomain', () => {
  it('strips www. and lowercases the hostname', () => {
    expect(extractDomain('https://WWW.SeriousEats.com/pasta')).toBe('seriouseats.com')
    expect(extractDomain('not-a-url')).toBe('')
  })
})

describe('userRecipeRowToRecipe', () => {
  it('transforms a private row into a Forage recipe with fridge matching and private flags', () => {
    const row = {
      id: '11111111-2222-3333-4444-555555555555',
      title: 'Garlic &amp; Chickpea Skillet',
      source_url: 'https://www.example.com/skillet',
      source_domain: 'example.com',
      image_url: 'https://cdn.example.com/skillet.jpg',
      servings: 4,
      prep_time: 10,
      cook_time: 20,
      total_time: 30,
      ingredient_lines: [
        '2 cloves garlic',
        '1 can chickpeas',
        '1 lemon',
      ],
      instructions: [
        'Sauté garlic until fragrant.',
        'Add chickpeas and lemon juice.',
      ],
      created_at: '2026-12-27T00:00:00Z',
    }

    const recipe = userRecipeRowToRecipe(row, ['garlic', 'chickpeas'])
    expect(recipe.id).toBe('private-11111111-2222-3333-4444-555555555555')
    expect(recipe._userRecipeId).toBe(row.id)
    expect(recipe._private).toBe(true)
    expect(recipe._source).toBe('user')
    expect(recipe.title).toBe('Garlic & Chickpea Skillet')
    expect(recipe.sourceDomain).toBe('example.com')
    expect(recipe.sourceUrl).toBe('https://www.example.com/skillet')
    expect(recipe.readyInMinutes).toBe(30)
    expect(recipe.usedIngredientCount).toBe(2)
    expect(recipe.missedIngredientCount).toBe(1)
    expect(recipe.analyzedInstructions[0].steps).toHaveLength(2)
    expect(recipe.analyzedInstructions[0].steps[0].number).toBe(1)
  })

  it('drops non-https image URLs', () => {
    const recipe = userRecipeRowToRecipe({
      id: 'abc',
      title: 'Test',
      source_url: 'https://example.com/test',
      source_domain: 'example.com',
      image_url: 'http://example.com/insecure.jpg',
      ingredient_lines: ['1 onion'],
      instructions: ['Chop onion.'],
    })
    expect(recipe.image).toBeNull()
  })
})

describe('buildUserRecipePayload', () => {
  it('validates and clamps fields for user_recipes', () => {
    const payload = buildUserRecipePayload({
      title: '  Simple Pasta  ',
      sourceUrl: 'https://www.example.com/pasta',
      imageUrl: 'https://cdn.example.com/pasta.jpg',
      servings: 2,
      totalTime: 25,
      ingredients: ['200 g pasta', '  ', '2 cloves garlic'],
      instructions: ['Boil pasta.', ''],
    })
    expect(payload).toEqual({
      title: 'Simple Pasta',
      source_url: 'https://www.example.com/pasta',
      source_domain: 'example.com',
      image_url: 'https://cdn.example.com/pasta.jpg',
      servings: 2,
      prep_time: null,
      cook_time: null,
      total_time: 25,
      ingredient_lines: ['200 g pasta', '2 cloves garlic'],
      instructions: ['Boil pasta.'],
    })
  })

  it('rejects empty ingredients and steps or http:// images', () => {
    expect(() => buildUserRecipePayload({
      title: 'Bad',
      sourceUrl: 'https://example.com/bad',
      ingredients: [],
      instructions: [],
    })).toThrow(/at least one ingredient/i)

    expect(() => buildUserRecipePayload({
      title: 'Bad Img',
      sourceUrl: 'https://example.com/bad',
      imageUrl: 'http://example.com/img.jpg',
      ingredients: ['1 egg'],
      instructions: ['Fry.'],
    })).toThrow(/https:\/\//i)
  })
})

describe('importRecipeFromUrl', () => {
  it('sends Bearer token to POST /api/import-recipe and returns extracted recipe', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ recipe: { title: 'Test Soup', sourceDomain: 'example.com' } }),
    })

    const res = await importRecipeFromUrl('https://example.com/soup', {
      fetchImpl,
      accessToken: 'jwt-123',
    })
    expect(res).toEqual({ ok: true, recipe: { title: 'Test Soup', sourceDomain: 'example.com' } })
    expect(fetchImpl).toHaveBeenCalledWith('/api/import-recipe', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer jwt-123' }),
    }))
  })

  it('returns 422 message cleanly when upstream rejects', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({ error: 'no_recipe_found', message: 'No readable recipe data.' }),
    })

    const res = await importRecipeFromUrl('https://example.com/blog', {
      fetchImpl,
      accessToken: 'jwt-123',
    })
    expect(res).toEqual({
      ok: false,
      status: 422,
      code: 'no_recipe_found',
      message: 'No readable recipe data.',
    })
  })
})

describe('URL sanitizers', () => {
  it('blocks javascript:, data:, vbscript:, and non-https image URLs', async () => {
    const { sanitizeHttpsUrl, sanitizeSourceUrl } = await import('./userRecipes.js')
    expect(sanitizeSourceUrl('https://example.com/recipe')).toBe('https://example.com/recipe')
    expect(sanitizeSourceUrl('http://example.com/recipe')).toBe('http://example.com/recipe')
    expect(sanitizeSourceUrl('javascript:alert(1)')).toBe('')
    expect(sanitizeSourceUrl('data:text/html,<script>alert(1)</script>')).toBe('')
    expect(sanitizeSourceUrl('vbscript:msgbox(1)')).toBe('')

    expect(sanitizeHttpsUrl('https://cdn.example.com/pic.jpg')).toBe('https://cdn.example.com/pic.jpg')
    expect(sanitizeHttpsUrl('http://cdn.example.com/pic.jpg')).toBeNull()
    expect(sanitizeHttpsUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeHttpsUrl('data:image/svg+xml,<svg/>')).toBeNull()
  })
})
