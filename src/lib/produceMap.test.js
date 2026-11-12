import { describe, it, expect } from 'vitest'
import { produceKey, CATEGORY_ART } from './produceMap'

describe('produceKey: which illustration fits an ingredient', () => {
  it.each([
    ['Tomatoes', 'Tomatoes'], ['cherry tomato', 'Tomatoes'], ['Red onion', 'Onion'], ['shallots', 'Onion'],
    ['Eggs', 'Eggs'], ['egg', 'Eggs'], ['feta cheese', 'Feta'], ['Parmesan', 'Feta'],
    ['baby spinach', 'Spinach'], ['basmati rice', 'Rice'], ['spaghetti', 'Rice'], ['oats', 'Rice'],
    ['chicken thighs', 'Chicken'], ['ground beef', 'Steak'], ['bacon', 'Steak'], ['salmon', 'Fish'],
    ['Greek yogurt', 'Yogurt'], ['yoghurt', 'Yogurt'], ['milk', 'Milk'], ['butter', 'Butter'],
    ['lemon juice', 'Lemon'], ['lentils', 'Lentils'], ['chickpeas', 'Lentils'], ['garlic', 'Garlic'],
    ['frozen peas', 'Peas'], ['carrots', 'Carrot'], ['potatoes', 'Potato'], ['sweet potato', 'Potato'],
    ['mushrooms', 'Mushroom'], ['apples', 'Apple'], ['pear', 'Apple'], ['bell pepper', 'Pepper'],
    ['broccoli', 'Broccoli'], ['cucumber', 'Cucumber'], ['zucchini', 'Cucumber'], ['bread', 'Bread'],
    ['olive oil', 'Bottle'], ['soy sauce', 'Bottle'], ['honey', 'Honey'], ['tomato paste', 'Can'],
    ['salt', 'Shaker'], ['black pepper', 'Shaker'], ['flour', 'Bag'], ['baking powder', 'Bag'],
  ])('%s -> %s', (name, key) => expect(produceKey(name)).toBe(key))

  it('is not fooled by look-alike words', () => {
    expect(produceKey('eggplant')).toBeNull()     // not an egg
    expect(produceKey('licorice')).toBeNull()     // not rice
    expect(produceKey('Parsley')).toBeNull()      // nothing drawn for it
  })

  it('ignores case and surrounding spaces', () => {
    expect(produceKey('  TOMATOES ')).toBe('Tomatoes')
  })

  it('returns null for empty input', () => {
    expect(produceKey('')).toBeNull()
    expect(produceKey()).toBeNull()
  })

  it('has art for every fridge category', () => {
    for (const cat of ['produce', 'protein', 'dairy', 'grains', 'pantry', 'frozen', 'other']) {
      expect(CATEGORY_ART[cat]).toBeTruthy()
    }
  })
})
