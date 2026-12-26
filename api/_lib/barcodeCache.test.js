import { describe, expect, it, vi } from 'vitest'
import {
  FOUND_TTL_MS,
  NOT_FOUND_TTL_MS,
  compactCategoryTags,
  createBarcodeCacheClient,
  rowToProduct,
} from './barcodeCache.js'

describe('api/_lib/barcodeCache', () => {
  it('defines 30-day found TTL and 7-day not_found TTL', () => {
    expect(FOUND_TTL_MS).toBe(30 * 24 * 60 * 60 * 1_000)
    expect(NOT_FOUND_TTL_MS).toBe(7 * 24 * 60 * 60 * 1_000)
  })

  it('compactCategoryTags prioritizes en:* tags, deduplicates, trims, and enforces cap', () => {
    const tags = [
      'fr:tartinables',
      '  en:spreads  ',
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

  it('rowToProduct maps database rows and returns null for missing product_name', () => {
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
        categories_tags: ['en:spreads'],
      }),
    ).toEqual({
      code: '3017620422003',
      product_name: 'Nutella',
      product_name_en: 'Nutella spread',
      quantity: '400 g',
      brands: 'Ferrero',
      categories_tags: ['en:spreads'],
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

  it('reads, writes, records hits, opportunistically prunes, and swallows cache errors', async () => {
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
    const nowMs = Date.parse('2026-12-25T12:00:00Z')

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

    await client.writeFound('3017620422003', {
      product_name: 'Nutella',
      quantity: '400 g',
      brands: 'Ferrero',
      categories_tags: ['fr:spreads', 'en:spreads'],
    })
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        code: '3017620422003',
        status: 'found',
        source: 'open_food_facts',
        categories_tags: ['en:spreads', 'fr:spreads'],
        expires_at: new Date(nowMs + FOUND_TTL_MS).toISOString(),
      }),
      { onConflict: 'code' },
    )
    expect(rpc).toHaveBeenCalledWith('prune_barcode_cache', { p_max_rows: 100_000 })

    await client.writeNotFound('00000000')
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        code: '00000000',
        status: 'not_found',
        product_name: null,
        expires_at: new Date(nowMs + NOT_FOUND_TTL_MS).toISOString(),
      }),
      { onConflict: 'code' },
    )

    await client.touchHit('3017620422003')
    expect(rpc).toHaveBeenCalledWith('record_barcode_cache_hit', { p_code: '3017620422003' })

    // Error swallowing
    maybeSingle.mockRejectedValueOnce(new Error('db offline'))
    upsert.mockRejectedValueOnce(new Error('db offline'))
    rpc.mockRejectedValueOnce(new Error('db offline'))
    expect(await client.read('3017620422003')).toBeNull()
    await expect(client.writeNotFound('99999999')).resolves.toBeUndefined()
    await expect(client.touchHit('3017620422003')).resolves.toBeUndefined()
  })
})
