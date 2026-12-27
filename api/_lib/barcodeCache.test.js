import { describe, expect, it, vi } from 'vitest'
import {
  FOUND_TTL_MS,
  NOT_FOUND_TTL_MS,
  compactCategoryTags,
  createBarcodeCacheClient,
  rowToProduct,
  sanitizeCachePayload,
  sanitizeImageUrl,
  sanitizeNovaGroup,
  sanitizeNutriments,
  sanitizeNutriscore,
} from './barcodeCache.js'

describe('api/_lib/barcodeCache (shared product_nutrition_cache)', () => {
  it('defines 30-day found TTL and 7-day not_found TTL', () => {
    expect(FOUND_TTL_MS).toBe(30 * 24 * 60 * 60 * 1_000)
    expect(NOT_FOUND_TTL_MS).toBe(7 * 24 * 60 * 60 * 1_000)
  })

  it('compactCategoryTags prioritizes en:* tags, lowercases, deduplicates, trims, and enforces cap', () => {
    const tags = [
      'fr:tartinables',
      '  EN:Spreads  ',
      'de:brotaufstriche',
      'en:sweet-spreads',
      'en:spreads',
      '',
      null,
      ...Array.from({ length: 30 }, (_, i) => `es:tag-${i}`),
    ]
    const out = compactCategoryTags(tags)
    expect(out).toHaveLength(25)
    expect(out[0]).toBe('en:spreads')
    expect(out[1]).toBe('en:sweet-spreads')
    expect(out.filter((t) => t === 'en:spreads')).toHaveLength(1)
    expect(compactCategoryTags('not-an-array')).toEqual([])
  })

  it('sanitizes nutrition fields and restricts image URLs to https Open Food Facts hosts', () => {
    expect(sanitizeNutriscore('B')).toBe('b')
    expect(sanitizeNutriscore('z')).toBeNull()
    expect(sanitizeNovaGroup('4')).toBe(4)
    expect(sanitizeNovaGroup(5)).toBeNull()
    expect(sanitizeImageUrl('https://images.openfoodfacts.org/images/1.jpg')).toBe(
      'https://images.openfoodfacts.org/images/1.jpg',
    )
    expect(sanitizeImageUrl('http://images.openfoodfacts.org/images/1.jpg')).toBeNull()
    expect(sanitizeImageUrl('https://evil.example.com/images/1.jpg')).toBeNull()
    expect(sanitizeNutriments({ 'energy-kcal_100g': 539.1234, bad_key: 9, sugars_100g: -1 })).toEqual({
      'energy-kcal_100g': 539.123,
    })

    const full = sanitizeCachePayload(
      {
        code: '3017620422003',
        product_name: 'Nutella',
        product_name_en: 'Nutella',
        generic_name: 'Hazelnut spread',
        brands: 'Ferrero',
        quantity: '400 g',
        image_front_small_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
        categories_tags: ['fr:pates', 'en:spreads'],
        allergens_tags: ['en:milk', 'en:nuts'],
        additives_tags: ['en:e322'],
        nutriscore_grade: 'E',
        nova_group: 4,
        nutriments: { 'energy-kcal_100g': 539, sugars_100g: 56.3 },
        ingredients_text: 'Sugar, palm oil, hazelnuts',
      },
      '3017620422003',
    )
    expect(full.nutriscore_grade).toBe('e')
    expect(full.nova_group).toBe(4)
    expect(full.nutriments).toEqual({ 'energy-kcal_100g': 539, sugars_100g: 56.3 })
    expect(full.ingredients_text).toBe('Sugar, palm oil, hazelnuts')
    expect(full.image_front_small_url).toBe('https://images.openfoodfacts.org/images/nutella.jpg')
  })

  it('rowToProduct maps database rows to Forage shape with optional image_url', () => {
    expect(rowToProduct(null)).toBeNull()
    expect(rowToProduct({ code: '12345678', product_name: null })).toBeNull()
    expect(
      rowToProduct({
        code: ' 3017620422003 ',
        product_name: ' Nutella ',
        product_name_en: ' Nutella spread ',
        generic_name: '',
        quantity: ' 400 g ',
        brands: ' Ferrero ',
        image_front_small_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
        categories_tags: ['en:spreads'],
        nutriments: { 'energy-kcal_100g': 539 },
      }),
    ).toEqual({
      code: '3017620422003',
      product_name: 'Nutella',
      product_name_en: 'Nutella spread',
      quantity: '400 g',
      brands: 'Ferrero',
      categories_tags: ['en:spreads'],
      image_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
    })
  })

  it('returns null when service role config is incomplete', () => {
    const createClientImpl = vi.fn()
    expect(
      createBarcodeCacheClient({
        createClientImpl,
        config: { url: 'https://example.supabase.co', serviceKey: '', configured: false },
      }),
    ).toBeNull()
    expect(createClientImpl).not.toHaveBeenCalled()
  })

  it('reads/writes product_nutrition_cache, records hits, prunes, and swallows cache errors', async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null })
    const rpc = vi.fn().mockResolvedValue({ error: null })
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { code: '3017620422003', status: 'found', product_name: 'Nutella' },
      error: null,
    })
    const from = vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle }) }),
      upsert,
    }))
    const createClientImpl = vi.fn(() => ({ from, rpc }))
    const nowMs = Date.parse('2026-12-27T12:00:00Z')

    const client = createBarcodeCacheClient({
      createClientImpl,
      config: { url: 'https://example.supabase.co', serviceKey: 'srv-key', configured: true },
      now: () => nowMs,
      random: () => 0, // force opportunistic prune
    })

    expect(await client.read('3017620422003')).toEqual({
      code: '3017620422003',
      status: 'found',
      product_name: 'Nutella',
    })
    expect(from).toHaveBeenCalledWith('product_nutrition_cache')

    await client.writeFound('3017620422003', {
      product_name: 'Nutella',
      quantity: '400 g',
      brands: 'Ferrero',
      image_front_small_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
      categories_tags: ['fr:spreads', 'en:spreads'],
      nutriscore_grade: 'e',
      nova_group: 4,
      nutriments: { 'energy-kcal_100g': 539 },
    })
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        code: '3017620422003',
        status: 'found',
        source: 'open_food_facts',
        image_front_small_url: 'https://images.openfoodfacts.org/images/nutella.jpg',
        categories_tags: ['en:spreads', 'fr:spreads'],
        allergens_tags: [],
        additives_tags: [],
        nutriscore_grade: 'e',
        nova_group: 4,
        nutriments: { 'energy-kcal_100g': 539 },
        ingredients_text: null,
        expires_at: new Date(nowMs + FOUND_TTL_MS).toISOString(),
      }),
      { onConflict: 'code' },
    )
    expect(rpc).toHaveBeenCalledWith('prune_product_nutrition_cache', { p_max_rows: 50_000 })

    await client.writeNotFound('00000000')
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        code: '00000000',
        status: 'not_found',
        product_name: null,
        image_front_small_url: null,
        allergens_tags: [],
        additives_tags: [],
        nutriments: {},
        ingredients_text: null,
        expires_at: new Date(nowMs + NOT_FOUND_TTL_MS).toISOString(),
      }),
      { onConflict: 'code' },
    )

    await client.touchHit('3017620422003')
    expect(rpc).toHaveBeenCalledWith('record_product_nutrition_cache_hit', { p_code: '3017620422003' })

    // Error swallowing
    maybeSingle.mockRejectedValueOnce(new Error('db offline'))
    upsert.mockRejectedValueOnce(new Error('db offline'))
    rpc.mockRejectedValueOnce(new Error('db offline'))
    expect(await client.read('3017620422003')).toBeNull()
    await expect(client.writeNotFound('99999999')).resolves.toBeUndefined()
    await expect(client.touchHit('3017620422003')).resolves.toBeUndefined()
  })
})
