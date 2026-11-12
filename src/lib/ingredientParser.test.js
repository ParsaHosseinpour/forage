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
