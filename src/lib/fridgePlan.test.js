import { describe, it, expect } from 'vitest'
import { planAdd } from './fridgePlan'

const fridge = [
  { id: 'a', name: 'Eggs',  quantity: 6,    unit: null },
  { id: 'b', name: 'Flour', quantity: 500,  unit: 'g'  },
  { id: 'c', name: 'Milk',  quantity: 1000, unit: 'ml' },
]

describe('planAdd: merging into what you already have', () => {
  it('merges the same ingredient regardless of case and stray spaces', () => {
    expect(planAdd({ name: ' eggs ', quantity: 6, unit: '' }, fridge))
      .toEqual({ kind: 'merge', id: 'a', patch: { quantity: 12, unit: '' } })
  })

  it('adds weights in the same family and picks a readable unit', () => {
    expect(planAdd({ name: 'Flour', quantity: 0.5, unit: 'kg' }, fridge))
      .toEqual({ kind: 'merge', id: 'b', patch: { quantity: 1, unit: 'kg' } })
  })

  it('adds volumes in the same family', () => {
    expect(planAdd({ name: 'MILK', quantity: 1, unit: 'L' }, fridge))
      .toEqual({ kind: 'merge', id: 'c', patch: { quantity: 2, unit: 'L' } })
  })

  it('merges Onion with Yellow Onion and Garlic with Garlic Clove', () => {
    const pantry = [
      { id: 'o1', name: 'Onion', quantity: 2, unit: '' },
      { id: 'g1', name: 'Garlic', quantity: 3, unit: 'clove' },
    ]
    expect(planAdd({ name: 'Yellow Onion', quantity: 1, unit: '' }, pantry))
      .toEqual({ kind: 'merge', id: 'o1', patch: { quantity: 3, unit: '' } })
    expect(planAdd({ name: 'Garlic Clove', quantity: 2, unit: 'clove' }, pantry))
      .toEqual({ kind: 'merge', id: 'g1', patch: { quantity: 5, unit: 'clove' } })
  })
})

describe('planAdd: inserting a new row', () => {
  it('stores quantities in base metric units', () => {
    expect(planAdd({ name: 'Rice', quantity: 2, unit: 'kg', category: 'grains' }, fridge))
      .toEqual({ kind: 'insert', row: { name: 'Rice', quantity: 2000, unit: 'g', category: 'grains' } })
  })

  it('drops units that make no sense for the ingredient', () => {
    const plan = planAdd({ name: 'Chicken', quantity: 1, unit: 'L' }, fridge)
    expect(plan.kind).toBe('insert')
    expect(plan.row.unit).toBeNull()
    expect(plan.row.quantity).toBe(1)
  })

  it('defaults the category to "other" and keeps empty quantity and unit as null', () => {
    expect(planAdd({ name: 'Basil' }, fridge))
      .toEqual({ kind: 'insert', row: { name: 'Basil', quantity: null, unit: null, category: 'other' } })
  })

  it('trims the name', () => {
    expect(planAdd({ name: '  Basil  ' }, fridge).row.name).toBe('Basil')
  })

  it('does not merge 2 cup flour into 500 g flour as 502 g', () => {
    const plan = planAdd({ name: 'Flour', quantity: 2, unit: 'cup', category: 'pantry' }, fridge)
    expect(plan.kind).toBe('insert')
    expect(plan.row.quantity).toBe(2)
  })

  it('does not change the list it was given', () => {
    const copy = JSON.parse(JSON.stringify(fridge))
    planAdd({ name: 'Eggs', quantity: 6 }, fridge)
    expect(fridge).toEqual(copy)
  })
})
