import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../lib/supabase', () => ({
  getMealPlan: vi.fn(), getMealPlanRange: vi.fn(), addMealPlanSlot: vi.fn(), deleteMealPlanSlot: vi.fn(), supabase: {},
}))
import { getMondayOf, shiftWeek, parseLocalDate, plannedDate, dayMonth, weekPhrase, DAY_NAMES } from './useMealPlan'

afterEach(() => vi.useRealTimers())

describe('week helpers', () => {
  it('finds the Monday of the current week from any day', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 15, 12))          // Thursday 15 Oct 2026
    expect(getMondayOf()).toBe('2026-10-12')
    vi.setSystemTime(new Date(2026, 9, 18, 23, 30))      // Sunday: still the same week
    expect(getMondayOf()).toBe('2026-10-12')
    vi.setSystemTime(new Date(2026, 9, 12, 0, 5))        // Monday itself
    expect(getMondayOf()).toBe('2026-10-12')
  })

  it('shifts a date by whole weeks and across month and year ends', () => {
    expect(shiftWeek('2026-10-12', 7)).toBe('2026-10-19')
    expect(shiftWeek('2026-10-26', 7)).toBe('2026-11-02')
    expect(shiftWeek('2026-12-28', 7)).toBe('2027-01-04')
    expect(shiftWeek('2026-10-12', -7)).toBe('2026-10-05')
    expect(shiftWeek('2026-10-12', 0)).toBe('2026-10-12')
  })

  it('parses a date as local midnight, not UTC', () => {
    const d = parseLocalDate('2026-10-12')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 9, 12, 0])
  })

  it('describes a planned slot by its real date', () => {
    expect(plannedDate('2026-10-12', 0)).toMatch(/Mon/)
    expect(plannedDate('2026-10-12', 0)).toMatch(/12/)
    expect(plannedDate('2026-10-12', 2)).toMatch(/Wed/)
    expect(plannedDate('2026-10-12', 2)).toMatch(/14/)
  })

  it('formats a day and month', () => {
    expect(dayMonth('2026-11-02')).toMatch(/2/)
    expect(dayMonth('2026-11-02')).toMatch(/Nov/)
  })

  it('says which week an offset means', () => {
    expect(weekPhrase(0)).toBe('this week')
    expect(weekPhrase(1)).toBe('next week')
    expect(weekPhrase(3)).toBe('in 3 weeks')
  })

  it('has seven day names starting on Monday', () => {
    expect(DAY_NAMES).toHaveLength(7)
    expect(DAY_NAMES[0]).toMatch(/Mon/)
  })
})
