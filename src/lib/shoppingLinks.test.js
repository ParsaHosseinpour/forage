import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  buildAmazonSearchUrl,
  buildInstacartHomeUrl,
  buildInstacartPayload,
  buildItemUrl,
  detectDefaultRegion,
  formatChecklistText,
  getOrderableItems,
  getStoreDisclosureText,
  getStoreRegion,
  hasAffiliateTags,
  isInstacartApiEnabled,
  requestInstacartShoppingList,
  setStoreRegion,
  STORE_REGION_STORAGE_KEY,
} from './shoppingLinks'

describe('shoppingLinks', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.unstubAllEnvs()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('defaults region from browser locale and persists manual overrides', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-CA', 'en'])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-CA')
    expect(detectDefaultRegion()).toBe('CA')
    expect(getStoreRegion()).toBe('CA')

    setStoreRegion('US')
    expect(localStorage.getItem(STORE_REGION_STORAGE_KEY)).toBe('US')
    expect(getStoreRegion()).toBe('US')

    localStorage.clear()
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
    expect(detectDefaultRegion()).toBe('US')
  })

  it('builds plain non-affiliate URLs for CA and US when env vars are blank', () => {
    vi.stubEnv('VITE_AMAZON_CA_TAG', '')
    vi.stubEnv('VITE_AMAZON_US_TAG', '')
    vi.stubEnv('VITE_INSTACART_IMPACT_ID', '')
    vi.stubEnv('VITE_INSTACART_API_ENABLED', 'false')

    expect(isInstacartApiEnabled()).toBe(false)
    expect(hasAffiliateTags()).toBe(false)
    expect(buildInstacartHomeUrl('CA')).toBe('https://www.instacart.ca/')
    expect(buildInstacartHomeUrl('US')).toBe('https://www.instacart.com/')

    const caAmazon = buildAmazonSearchUrl('fresh basil', 'CA')
    const usAmazon = buildAmazonSearchUrl('fresh basil', 'US')
    expect(caAmazon).toBe('https://www.amazon.ca/s?k=fresh+basil&i=grocery')
    expect(usAmazon).toBe('https://www.amazon.com/s?k=fresh+basil&i=grocery')
    expect(caAmazon).not.toContain('tag=')
    expect(usAmazon).not.toContain('tag=')
    expect(buildItemUrl('amazon', 'olive oil', 'CA')).toContain('amazon.ca')
    expect(buildItemUrl('instacart', 'olive oil', 'US')).toBe('https://www.instacart.com/')
  })

  it('attaches regional Amazon Associates tags and updates disclosure when configured', () => {
    expect(getStoreDisclosureText()).toBe('Amazon and Instacart trademarks belong to their respective owners.')

    vi.stubEnv('VITE_AMAZON_CA_TAG', 'forageca-20')
    vi.stubEnv('VITE_AMAZON_US_TAG', 'forageus-20')

    expect(hasAffiliateTags()).toBe(true)
    expect(buildAmazonSearchUrl('saffron', 'CA')).toBe('https://www.amazon.ca/s?k=saffron&i=grocery&tag=forageca-20')
    expect(buildAmazonSearchUrl('saffron', 'US')).toBe('https://www.amazon.com/s?k=saffron&i=grocery&tag=forageus-20')
    expect(getStoreDisclosureText()).toBe(
      'Some grocery links may earn Forage a small commission at no extra cost to you. Amazon and Instacart trademarks belong to their respective owners.'
    )
  })

  it('formats plain-text checklist with quantities and filters orderable items', () => {
    const need = [
      { name: 'flour', original: '2 cups all-purpose flour', amount: 2, unit: 'cups', _inFridge: false },
      { name: 'salt', original: '1 tsp salt', amount: 1, unit: 'tsp', _inFridge: true },
      { name: 'butter', original: '4 tbsp unsalted butter', amount: 4, unit: 'tbsp', _inFridge: false },
    ]
    const orderable = getOrderableItems(need, (name) => name === 'butter')
    expect(orderable.map(i => i.name)).toEqual(['flour'])
    expect(formatChecklistText(need.filter(i => !i._inFridge))).toBe(
      '- [ ] 2 cups all-purpose flour\n- [ ] 4 tbsp unsalted butter'
    )
  })

  it('builds Instacart IDP payload and respects template vs live API mode', async () => {
    const items = [
      { name: 'garlic', original: '3 cloves garlic', amount: 3, unit: 'cloves' },
      { name: 'mint', original: 'Fresh mint' },
    ]
    const payload = buildInstacartPayload(items, { region: 'CA' })
    expect(payload).toEqual({
      title: 'Forage Shopping List',
      link_type: 'shopping_list',
      region: 'CA',
      line_items: [
        {
          name: 'garlic',
          display_text: '3 cloves garlic',
          line_item_measurements: [{ quantity: 3, unit: 'cloves' }],
        },
        {
          name: 'mint',
          display_text: 'Fresh mint',
        },
      ],
    })

    const mockFetch = vi.fn()
    const templateRes = await requestInstacartShoppingList(items, { region: 'CA', fetchImpl: mockFetch })
    expect(templateRes.mode).toBe('template')
    expect(templateRes.fallbackUrl).toBe('https://www.instacart.ca/')
    expect(mockFetch).not.toHaveBeenCalled()

    vi.stubEnv('VITE_INSTACART_API_ENABLED', 'true')
    vi.stubEnv('VITE_INSTACART_IMPACT_ID', 'impact123')
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ products_link_url: 'https://www.instacart.ca/store/list/abc' }),
    })

    const liveRes = await requestInstacartShoppingList(items, { region: 'CA', fetchImpl: mockFetch })
    expect(liveRes.mode).toBe('live')
    expect(liveRes.productsLinkUrl).toBe('https://www.instacart.ca/store/list/abc')
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/instacart',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"impact_id":"impact123"'),
      })
    )
  })
})
