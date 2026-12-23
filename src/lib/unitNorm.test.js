import { describe, it, expect } from 'vitest'
import { toBaseUnit, mergeQuantity, sanitiseUnit } from './unitNorm'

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
