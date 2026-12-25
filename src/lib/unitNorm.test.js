import { describe, it, expect } from 'vitest'
import { toBaseUnit, fromBaseUnit, mergeQuantity, sanitiseUnit, formatFraction, displayQty } from './unitNorm'
import { formatQty } from './cookUtils'

describe('toBaseUnit', () => {
  it('converts weights to grams', () => {
    expect(toBaseUnit(2, 'kg')).toEqual({ amount: 2000, unit: 'g' })
    expect(toBaseUnit(500, 'g')).toEqual({ amount: 500, unit: 'g' })
  })
  it('converts volumes to millilitres', () => {
    expect(toBaseUnit(1, 'L')).toEqual({ amount: 1000, unit: 'ml' })
  })
})

describe('sanitiseUnit', () => {
  it('drops a unit that makes no physical sense for the ingredient', () => {
    expect(sanitiseUnit('Chicken', 'L')).toBeFalsy()
  })
  it('keeps a sensible unit', () => {
    expect(sanitiseUnit('Milk', 'L')).toBeTruthy()
    expect(sanitiseUnit('Flour', 'kg')).toBeTruthy()
  })
})

describe('mergeQuantity', () => {
  it('adds weights and chooses a readable unit', () => {
    expect(mergeQuantity({ quantity: 500, unit: 'g' }, { quantity: 500, unit: 'g' })).toEqual({ quantity: 1, unit: 'kg' })
  })
  it('adds plain counts', () => {
    expect(mergeQuantity({ quantity: 3, unit: '' }, { quantity: 2, unit: '' })).toEqual({ quantity: 5, unit: '' })
  })
  it('refuses to add a weight to a volume', () => {
    expect(mergeQuantity({ quantity: 500, unit: 'g' }, { quantity: 1, unit: 'L' })).toBeNull()
  })
  it('refuses to add a unit-less quantity to a measured quantity', () => {
    expect(mergeQuantity({ quantity: 500, unit: 'g' }, { quantity: 2, unit: '' })).toBeNull()
    expect(mergeQuantity({ quantity: 2, unit: '' }, { quantity: 500, unit: 'g' })).toBeNull()
  })
})

describe('fraction display (formatFraction, displayQty, formatQty)', () => {
  it('keeps ¼ and ⅛ exact instead of rounding to 0.3 / ⅓ or 0.1', () => {
    expect(formatFraction(0.25)).toBe('¼')
    expect(formatFraction(0.125)).toBe('⅛')
    expect(displayQty(0.25, 'cup')).toBe('¼ cup')
    expect(displayQty(0.25, 'tsp')).toBe('¼ tsp')
    expect(displayQty(0.125, 'tsp')).toBe('⅛ tsp')
    expect(formatQty(0.25, 'cup')).toBe('¼ cup')
    expect(formatQty(0.25, 'tsp')).toBe('¼ tsp')
    expect(formatQty(0.125, 'tsp')).toBe('⅛ tsp')
  })

  it('formats common cooking fractions and mixed quantities accurately', () => {
    expect(displayQty(1 / 3, 'cup')).toBe('⅓ cup')
    expect(displayQty(0.333, 'cup')).toBe('⅓ cup')
    expect(displayQty(0.375, 'cup')).toBe('⅜ cup')
    expect(displayQty(0.5, 'cup')).toBe('½ cup')
    expect(displayQty(0.625, 'cup')).toBe('⅝ cup')
    expect(displayQty(2 / 3, 'cup')).toBe('⅔ cup')
    expect(displayQty(0.667, 'cup')).toBe('⅔ cup')
    expect(displayQty(0.75, 'cup')).toBe('¾ cup')
    expect(displayQty(0.875, 'cup')).toBe('⅞ cup')
    expect(displayQty(1.25, 'cup')).toBe('1 ¼ cup')
    expect(formatQty(2.125, 'tsp')).toBe('2 ⅛ tsp')
    expect(fromBaseUnit(300, 'ml')).toEqual({ amount: 1.25, unit: 'cup' })
    expect(displayQty(300, 'ml')).toBe('1 ¼ cup')
  })

  it('does not falsely snap genuine decimals like 0.3 or 0.7 and keeps g/ml decimal', () => {
    expect(formatFraction(0.3)).toBe('0.3')
    expect(formatFraction(0.7)).toBe('0.7')
    expect(displayQty(12.5, 'g')).toBe('12.5 g')
    expect(formatQty(12.5, 'g')).toBe('12.5 g')
    expect(formatQty(0.25, 'g')).toBe('0.3 g')
    expect(formatQty(500, 'g')).toBe('500 g')
  })
})
