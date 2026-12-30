import { describe, it, expect } from 'vitest'
import { parseIngredient, parseBulkIngredients } from './ingredientParser'

describe('parseIngredient: quantities and units', () => {
  it.each([
    ['2 eggs',              { name: 'Eggs',           quantity: 2,   unit: ''      }],
    ['500g chicken breast', { name: 'Chicken breast', quantity: 500, unit: 'g'     }],
    ['1.5 L milk',          { name: 'Milk',           quantity: 1.5, unit: 'L'     }],
    ['3 tbsp olive oil',    { name: 'Olive oil',      quantity: 3,   unit: 'tbsp'  }],
  ])('reads "%s"', (text, expected) => {
    expect(parseIngredient(text)).toMatchObject(expected)
  })

  it('keeps the original text', () => {
    expect(parseIngredient('2 eggs').original).toBe('2 eggs')
  })
})

describe('parseIngredient: fractions', () => {
  // Regression: "1½" used to read as 10.5 and "1 1/2" as 1 with "0.5" left in the name.
  it.each([
    ['1 1/2 cups flour', 'Flour', 1.5,   'cup'],
    ['1½ cups flour',    'Flour', 1.5,   'cup'],
    ['1 ½ cups sugar',   'Sugar', 1.5,   'cup'],
    ['2 3/4 kg rice',    'Rice',  2.75,  'kg'],
    ['1 1/3 cups oats',  'Oats',  1.333, 'cup'],
    ['½ cup milk',       'Milk',  0.5,   'cup'],
    ['1/2 cup sugar',    'Sugar', 0.5,   'cup'],
  ])('reads "%s"', (text, name, quantity, unit) => {
    expect(parseIngredient(text)).toMatchObject({ name, quantity, unit })
  })

  it('never leaves a stray number in the name', () => {
    expect(parseIngredient('1 1/2 cups flour').name).not.toMatch(/\d/)
  })
})

describe('parseBulkIngredients', () => {
  it('splits a pasted list on commas', () => {
    const rows = parseBulkIngredients('500g chicken, 2 eggs, handful basil')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ name: 'Chicken', quantity: 500, unit: 'g' })
    expect(rows[1]).toMatchObject({ name: 'Eggs', quantity: 2 })
  })

  it('splits on new lines and ignores blank lines and stray spaces', () => {
    const rows = parseBulkIngredients('2 eggs\n1 L milk\n\n  rice  ')
    expect(rows.map(r => r.name)).toEqual(['Eggs', 'Milk', 'Rice'])
  })

  it('returns nothing for empty input', () => {
    expect(parseBulkIngredients('')).toEqual([])
    expect(parseBulkIngredients('  \n ,, ')).toEqual([])
  })
})

describe('detectCategory and non-numeric measures', () => {
  it('classifies chickpeas, spaghetti, spices, bell peppers, and frozen peas accurately', async () => {
    const { detectCategory } = await import('./ingredientParser')
    expect(detectCategory('Chickpeas')).toBe('pantry')
    expect(detectCategory('Spaghetti')).toBe('grains')
    expect(detectCategory('Penne rigate')).toBe('grains')
    expect(detectCategory('Black pepper')).toBe('pantry')
    expect(detectCategory('Red bell pepper')).toBe('produce')
    expect(detectCategory('Green peas')).toBe('frozen')
    expect(detectCategory('Cumin')).toBe('pantry')
    expect(detectCategory('Coconut milk')).toBe('pantry')
    expect(detectCategory('Peanut butter')).toBe('pantry')
    expect(detectCategory('Green beans')).toBe('produce')
  })

  it('strips leading "To taste" and "Drizzle" from names', () => {
    expect(parseIngredient('To taste pepper')).toMatchObject({ name: 'Pepper', quantity: null, unit: 'to taste' })
    expect(parseIngredient('Drizzle olive oil')).toMatchObject({ name: 'Olive oil', quantity: null, unit: 'drizzle' })
  })
})

describe('recipeParsing regression fixes (audit batch)', () => {
  it('handles pack-counts, hyphenated sizes, container words, cloves, HTML entities, and trailing units', async () => {
    const { parseIngredientLine } = await import('./recipeParsing')
    expect(parseIngredientLine('10 8-inch flour tortillas')).toEqual({ amount: 10, unit: '', name: '8-inch flour tortillas' })
    expect(parseIngredientLine('2 400g Cans Can of chickpeas')).toEqual({ amount: 800, unit: 'g', name: 'chickpeas' })
    expect(parseIngredientLine('3 400g Cans Chopped Tomatoes')).toEqual({ amount: 1200, unit: 'g', name: 'Tomatoes' })
    expect(parseIngredientLine('1 – 14-ounce can Condensed Milk')).toEqual({ amount: 14, unit: 'oz', name: 'Condensed Milk' })
    expect(parseIngredientLine('8-ounce sliced mushrooms')).toEqual({ amount: 8, unit: 'oz', name: 'mushrooms' })
    expect(parseIngredientLine('400ml can Coconut cream')).toEqual({ amount: 400, unit: 'ml', name: 'Coconut cream' })
    expect(parseIngredientLine('14 oz jar Chickpeas')).toEqual({ amount: 14, unit: 'oz', name: 'Chickpeas' })
    expect(parseIngredientLine('1-2 oz chocolate')).toEqual({ amount: 1, unit: 'oz', name: 'chocolate' })
    expect(parseIngredientLine('3 Cloves')).toEqual({ amount: 3, unit: '', name: 'cloves' })
    expect(parseIngredientLine('1/4 clove')).toEqual({ amount: 0.25, unit: '', name: 'clove' })
    expect(parseIngredientLine('5 chopped cloves Garlic')).toEqual({ amount: 5, unit: 'clove', name: 'Garlic' })
    expect(parseIngredientLine('4 celery stalk')).toEqual({ amount: 4, unit: 'stalk', name: 'celery' })
    expect(parseIngredientLine('3 DOLE&reg; Banana')).toEqual({ amount: 3, unit: '', name: 'DOLE Banana' })
  })

  it('splits bare numbered MealDB steps and strips ▢ checkboxes and tabs', async () => {
    const { parseInstructions } = await import('./recipeParsing')
    const raw = '1\r\nSieve flour and mix together with baking powder and salt.\r\n2\r\nAdd water and knead the dough for 10 minutes.\r\n3\r\nCover and let rise until doubled.'
    expect(parseInstructions(raw)).toEqual([
      { number: 1, step: 'Sieve flour and mix together with baking powder and salt.' },
      { number: 2, step: 'Add water and knead the dough for 10 minutes.' },
      { number: 3, step: 'Cover and let rise until doubled.' },
    ])
    const boxRaw = 'Cook potatoes until tender.\r\n▢\r\n\tMash with butter and cream until smooth.\r\n▢\r\n\tRoll thin and cook on griddle.'
    const steps = parseInstructions(boxRaw)
    expect(steps.length).toBeGreaterThanOrEqual(2)
    expect(steps.map((s) => s.step).join(' ')).not.toMatch(/▢|\t/)
  })

  it('estimates cook times from full sentences, word/fraction durations, and ignores back-references and storage notes', async () => {
    const { estimateCookTime } = await import('./recipeParsing')
    // Long gap (>45 chars) between "Bake" and "1 hour" (Golabki regression)
    const golabki = 'Cook and stir onion in hot butter until tender, 5 to 10 minutes. Bake in the preheated oven until cabbage is tender and meat is cooked through, about 1 hour.'
    expect(estimateCookTime([], golabki)).toBe(80)
    // Word numbers, mixed fractions, and compound durations
    expect(estimateCookTime([], 'Simmer covered for two and a half hours. Let rest half an hour.')).toBe(190)
    expect(estimateCookTime([], 'Cover and bake 1 hr 30 mins. Let cool in the refrigerator for 1 – 2 hours.')).toBe(220)
    // Back-reference "After two hours" must not double-count
    const stew = 'Cover and cook for about two hours, or until tender. After two hours, remove the lid and cook for a further 20 minutes.'
    expect(estimateCookTime([], stew)).toBe(150)
    // Fridge chill / set aside phrases count; shelf-life storage notes do not
    expect(estimateCookTime([], 'Let the soup cool in the fridge for 1 hr or so.')).toBe(70)
    expect(estimateCookTime([], 'Set aside for an hour or so to brine. Keeps in the fridge for 3 days.')).toBe(70)
  })

  it('guards decodeHtmlEntities against out-of-range code points and avoids ReDoS in PACK_COUNT_SIZE_RE', async () => {
    const { decodeHtmlEntities, parseIngredientLine } = await import('./recipeParsing')
    expect(decodeHtmlEntities('&#999999999; &#xFFFFFFFF; &#x1F345; &amp;')).toBe('&#999999999; &#xFFFFFFFF; 🍅 &')
    // Long repeated container words should complete almost instantaneously (no catastrophic backtracking).
    const t0 = performance.now()
    const pathological = `2 400-g ${'can '.repeat(40)}tomatoes`
    parseIngredientLine(pathological)
    expect(performance.now() - t0).toBeLessThan(200)
    expect(parseIngredientLine('2 400g cans chopped tomatoes')).toEqual({ amount: 800, unit: 'g', name: 'tomatoes' })
  })
})

