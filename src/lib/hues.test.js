import { describe, it, expect } from 'vitest'
import { HUES, hueFor } from './hues'

describe('hues', () => {
  it('gives each section a hue and a readable ink colour', () => {
    for (const [path, { hue, ink }] of Object.entries(HUES)) {
      expect(path.startsWith('/')).toBe(true)
      expect(hue).toMatch(/^#[0-9A-F]{6}$/i)
      expect(ink).toMatch(/^#[0-9A-F]{6}$/i)
    }
  })
  it('looks a section up by path', () => {
    expect(hueFor('/recipes')).toEqual(HUES['/recipes'])
  })
  it('falls back to the fridge hue for unknown paths', () => {
    expect(hueFor('/nowhere')).toEqual(HUES['/fridge'])
  })
  it('gives every main section a different hue', () => {
    const main = ['/fridge', '/recipes', '/saved', '/schedule', '/history'].map(p => HUES[p].hue)
    expect(new Set(main).size).toBe(main.length)
  })
})
