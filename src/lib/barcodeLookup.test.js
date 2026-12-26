import { describe, expect, it, vi } from 'vitest'
import {
  BARCODE_FORMATS,
  lookupBarcode,
  mapCategoryFromTags,
  normalizeBarcodeProduct,
  validateBarcode,
} from './barcodeLookup'

describe('barcodeLookup', () => {
  it('restricts scanner formats to retail EAN/UPC codes', () => {
    expect(BARCODE_FORMATS).toEqual(['ean_13', 'ean_8', 'upc_a', 'upc_e'])
  })

  it('validates 8 to 14 digit barcodes and strips spaces/hyphens', () => {
    expect(validateBarcode('3017 6204-22003')).toBe('3017620422003')
    expect(validateBarcode('12345678')).toBe('12345678')
    expect(validateBarcode('1234567')).toBeNull()
    expect(validateBarcode('123456789012345')).toBeNull()
    expect(validateBarcode('30176abc')).toBeNull()
  })

  it('normalizes Open Food Facts products through Forage ingredient parser', () => {
    expect(
      normalizeBarcodeProduct({
        code: '0123456789012',
        product_name: 'Greek Yogurt',
        quantity: '500 g',
        brands: 'Fage',
        categories_tags: ['en:dairies', 'en:yogurts'],
      }),
    ).toMatchObject({
      name: 'Greek Yogurt',
      quantity: '500',
      unit: 'g',
      category: 'dairy',
      brand: 'Fage',
      code: '0123456789012',
    })

    expect(
      normalizeBarcodeProduct({
        code: '000000000001',
        product_name: 'Organic Whole Milk',
        quantity: '1 l',
      }),
    ).toMatchObject({
      name: 'Whole Milk',
      quantity: '1',
      unit: 'L',
      category: 'dairy',
    })

    expect(
      normalizeBarcodeProduct({
        code: '5449000000996',
        product_name: 'Coca-Cola',
        quantity: '6 x 330 ml',
        categories_tags: ['en:beverages', 'en:sodas'],
      }),
    ).toMatchObject({
      name: 'Coca-Cola',
      quantity: '1980',
      unit: 'ml',
      category: 'other',
    })

    expect(
      normalizeBarcodeProduct({
        code: '3017620422003',
        product_name: 'Nutella',
        quantity: '400g (14.1 oz)',
        categories_tags: ['en:spreads', 'en:sweet-spreads'],
      }),
    ).toMatchObject({
      name: 'Nutella',
      quantity: '400',
      unit: 'g',
      category: 'pantry',
    })

    expect(
      normalizeBarcodeProduct({
        code: '3017620422003',
        product_name: 'Nutella',
        quantity: '400 g e',
        categories_tags: ['en:spreads', 'en:sweet-spreads'],
      }),
    ).toMatchObject({
      name: 'Nutella',
      quantity: '400',
      unit: 'g',
      category: 'pantry',
    })

    expect(
      normalizeBarcodeProduct({
        code: '12345678',
        product_name: 'Organic Rolled Oats',
        quantity: '1kg',
      }),
    ).toMatchObject({
      name: 'Rolled Oats',
      quantity: '1',
      unit: 'kg',
      category: 'grains',
    })

    expect(
      normalizeBarcodeProduct({
        code: '0058800123456',
        product_name: 'Orange',
        quantity: '1 L',
        brands: 'Oasis',
        categories_tags: ['en:orange-juices', 'en:fruit-juices'],
      }),
    ).toMatchObject({
      name: 'Orange juice',
      quantity: '1',
      unit: 'L',
      category: 'other',
      rawName: 'Orange',
    })

    expect(
      normalizeBarcodeProduct({
        code: '0058800123457',
        product_name: 'Orange',
        generic_name: 'Orange juice',
        quantity: '1.75 L',
        categories_tags: ['en:fruit-juices'],
      }),
    ).toMatchObject({
      name: 'Orange juice',
      quantity: '1.75',
      unit: 'L',
      category: 'other',
    })
  })

  it('uses categories_tags when product name alone falls back to produce', () => {
    expect(mapCategoryFromTags(['en:frozen-foods'], 'Mystery Bites')).toBe('frozen')
    expect(mapCategoryFromTags(['en:sweet-spreads'], 'Hazelnut Twist')).toBe('pantry')
    expect(mapCategoryFromTags(['en:orange-juices'], 'Orange')).toBe('other')
    expect(mapCategoryFromTags(['en:fresh-fruits'], 'Honeycrisp Apples')).toBe('produce')
  })

  it('handles lookupBarcode found, not_found, rate_limited, unavailable, 401, missing token, and invalid states', async () => {
    const mockFetch = vi.fn()

    expect(await lookupBarcode('123', { fetchImpl: mockFetch, accessToken: 'test-jwt' })).toMatchObject({ status: 'invalid' })
    expect(mockFetch).not.toHaveBeenCalled()

    expect(
      await lookupBarcode('3017620422003', { fetchImpl: mockFetch, getAccessToken: async () => '' }),
    ).toEqual({
      status: 'unavailable',
      code: '3017620422003',
      message: 'Please sign in again to look up barcodes.',
    })
    expect(mockFetch).not.toHaveBeenCalled()

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        found: true,
        product: { code: '3017620422003', product_name: 'Nutella', quantity: '400 g', categories_tags: ['en:spreads'] },
      }),
    })
    const hit = await lookupBarcode('3017620422003', { fetchImpl: mockFetch, accessToken: 'test-jwt' })
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/barcode?code=3017620422003',
      expect.objectContaining({
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer test-jwt',
        },
      }),
    )
    expect(hit.status).toBe('found')
    expect(hit.draft.name).toBe('Nutella')
    expect(hit.draft.category).toBe('pantry')

    mockFetch.mockResolvedValueOnce({ ok: false, status: 401 })
    expect(await lookupBarcode('3017620422003', { fetchImpl: mockFetch, accessToken: 'expired-jwt' })).toEqual({
      status: 'unavailable',
      code: '3017620422003',
      message: 'Please sign in again to look up barcodes.',
    })

    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 })
    expect(await lookupBarcode('00000000', { fetchImpl: mockFetch, accessToken: 'test-jwt' })).toEqual({ status: 'not_found', code: '00000000' })

    mockFetch.mockResolvedValueOnce({ ok: false, status: 429 })
    expect((await lookupBarcode('3017620422003', { fetchImpl: mockFetch, accessToken: 'test-jwt' })).status).toBe('rate_limited')

    mockFetch.mockResolvedValueOnce({ ok: false, status: 503 })
    expect((await lookupBarcode('3017620422003', { fetchImpl: mockFetch, accessToken: 'test-jwt' })).status).toBe('unavailable')

    mockFetch.mockRejectedValueOnce(new Error('offline'))
    expect((await lookupBarcode('3017620422003', { fetchImpl: mockFetch, accessToken: 'test-jwt' })).status).toBe('unavailable')
  })
})
