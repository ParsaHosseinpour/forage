import { describe, it, expect } from 'vitest'
import { extractTimers, formatCountdown } from './cookTimers'

describe('cookTimers', () => {
  it('extracts minutes, ranges, hours, compound durations, and seconds', () => {
    expect(extractTimers('Simmer gently for 20 minutes.')).toEqual([
      { id: 't-1200', label: '20 min', seconds: 1200 },
    ])

    expect(extractTimers('Bake at 400°F for 12-15 minutes until golden.')).toEqual([
      { id: 't-720', label: '12–15 min', seconds: 720 },
    ])

    expect(extractTimers('Roast for 1 hour 15 minutes, then rest 10 min.')).toEqual([
      { id: 't-4500', label: '1 hr 15 min', seconds: 4500 },
      { id: 't-600', label: '10 min', seconds: 600 },
    ])

    expect(extractTimers('Sear for 45 seconds per side.')).toEqual([
      { id: 't-45', label: '45 sec', seconds: 45 },
    ])
  })

  it('ignores temperatures, fractions, and deduplicates repeated times', () => {
    expect(extractTimers('Preheat to 375°F and add 2 eggs and 1/2 cup milk.')).toEqual([])
    expect(extractTimers('Cook 5 minutes, stir, and cook another 5 mins.')).toEqual([
      { id: 't-300', label: '5 min', seconds: 300 },
    ])
  })

  it('formats countdowns cleanly as M:SS or H:MM:SS', () => {
    expect(formatCountdown(0)).toBe('0:00')
    expect(formatCountdown(65)).toBe('1:05')
    expect(formatCountdown(3661)).toBe('1:01:01')
  })
})
