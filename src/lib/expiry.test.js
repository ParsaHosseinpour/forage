import { describe, it, expect } from 'vitest'
import { daysUntilExpiry, expiryInfo, getExpiringItems, earlierExpiryDate } from './expiry'

describe('expiry helpers', () => {
  const today = new Date(2026, 11, 24) // Dec 24, 2026 local

  it('computes calendar days safely without UTC drift', () => {
    expect(daysUntilExpiry('2026-12-23', today)).toBe(-1)
    expect(daysUntilExpiry('2026-12-24', today)).toBe(0)
    expect(daysUntilExpiry('2026-12-25', today)).toBe(1)
    expect(daysUntilExpiry('2026-12-27', today)).toBe(3)
    expect(daysUntilExpiry('2026-12-30', today)).toBe(6)
    expect(daysUntilExpiry(null, today)).toBeNull()
  })

  it('formats urgent and non-urgent labels accurately', () => {
    expect(expiryInfo('2026-12-22', today)).toMatchObject({ status: 'expired', label: 'Expired', urgent: true })
    expect(expiryInfo('2026-12-24', today)).toMatchObject({ status: 'today', label: 'Today', urgent: true })
    expect(expiryInfo('2026-12-25', today)).toMatchObject({ status: 'soon', label: 'Tomorrow', urgent: true })
    expect(expiryInfo('2026-12-26', today)).toMatchObject({ status: 'soon', label: '2d left', urgent: true })
    expect(expiryInfo('2026-12-30', today)).toMatchObject({ status: 'fresh', label: '6d left', urgent: false })
  })

  it('filters and sorts expiring items soonest first', () => {
    const items = [
      { id: '1', name: 'Milk', expires_on: '2026-12-26' },
      { id: '2', name: 'Spinach', expires_on: '2026-12-24' },
      { id: '3', name: 'Rice', expires_on: null },
      { id: '4', name: 'Eggs', expires_on: '2027-01-05' },
      { id: '5', name: 'Yogurt', expires_on: '2026-12-23' },
    ]
    expect(getExpiringItems(items, 3, today).map(i => i.name)).toEqual(['Yogurt', 'Spinach', 'Milk'])
  })

  it('picks the earlier expiry date when merging duplicate fridge items', () => {
    expect(earlierExpiryDate('2026-12-28', '2026-12-25')).toBe('2026-12-25')
    expect(earlierExpiryDate(null, '2026-12-25')).toBe('2026-12-25')
    expect(earlierExpiryDate('2026-12-25', null)).toBe('2026-12-25')
    expect(earlierExpiryDate(null, null)).toBeNull()
  })
})
