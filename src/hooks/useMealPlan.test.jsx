import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

const mockGetMealPlan = vi.fn()
const mockAddMealPlanSlot = vi.fn()
const mockDeleteMealPlanSlot = vi.fn()

vi.mock('../lib/supabase', () => ({
  getMealPlan: (...args) => mockGetMealPlan(...args),
  getMealPlanRange: vi.fn(),
  addMealPlanSlot: (...args) => mockAddMealPlanSlot(...args),
  deleteMealPlanSlot: (...args) => mockDeleteMealPlanSlot(...args),
  supabase: {},
}))

import {
  useMealPlan,
  getMondayOf,
  readPlannerWeekCache,
  writePlannerWeekCache,
  clearPlannerWeekCache,
  slimMealPlanSlot,
} from './useMealPlan'
import { clearUserData } from '../lib/outbox'
import { saveConsent } from '../lib/consent'

const makeSlot = (overrides = {}) => ({
  id: 1,
  user_id: 'u1',
  week_start: getMondayOf(),
  slot_day: 0,
  slot_type: 'dinner',
  recipe_id: 42,
  recipe_json: {
    id: 42,
    title: 'Ghormeh Sabzi',
    image: 'https://example.com/ghormeh.jpg',
    readyInMinutes: 90,
    servings: 4,
    cuisine: 'Persian',
    extendedIngredients: [{ name: 'herbs', original: '2 bunches herbs' }],
    analyzedInstructions: [{ steps: [{ number: 1, step: 'Simmer slowly.' }] }],
  },
  ...overrides,
})

describe('planner offline cache', () => {
  const weekStart = getMondayOf()

  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('stores lightweight slot metadata scoped to the user with a savedAt timestamp', () => {
    const slot = makeSlot()
    expect(slimMealPlanSlot(slot).recipe_json).toEqual({
      id: 42,
      title: 'Ghormeh Sabzi',
      image: 'https://example.com/ghormeh.jpg',
      readyInMinutes: 90,
      servings: 4,
      cuisine: 'Persian',
    })

    writePlannerWeekCache('u1', weekStart, [slot])

    const hit = readPlannerWeekCache('u1', weekStart)
    expect(hit.slots).toHaveLength(1)
    expect(hit.slots[0].recipe_json.title).toBe('Ghormeh Sabzi')
    expect(hit.slots[0].recipe_json.extendedIngredients).toBeUndefined()
    expect(hit.slots[0].recipe_json.analyzedInstructions).toBeUndefined()
    expect(typeof hit.savedAt).toBe('number')

    // Isolated per user.
    expect(readPlannerWeekCache('u2', weekStart)).toBeNull()
  })

  it('respects offline storage consent and clears cached planner on opt-out', () => {
    writePlannerWeekCache('u1', weekStart, [makeSlot()])
    expect(readPlannerWeekCache('u1', weekStart)).not.toBeNull()

    saveConsent({ offlineStorage: false, externalFonts: true })
    expect(readPlannerWeekCache('u1', weekStart)).toBeNull()

    expect(writePlannerWeekCache('u1', weekStart, [makeSlot()])).toBe(false)
    expect(readPlannerWeekCache('u1', weekStart)).toBeNull()
  })

  it('clears cached planner data on sign-out via clearUserData', () => {
    writePlannerWeekCache('u1', weekStart, [makeSlot()])
    writePlannerWeekCache('u2', weekStart, [makeSlot({ id: 2, user_id: 'u2' })])

    clearUserData('u1')

    expect(readPlannerWeekCache('u1', weekStart)).toBeNull()
    expect(readPlannerWeekCache('u2', weekStart)).not.toBeNull()
  })

  it('clearPlannerWeekCache removes only the targeted week', () => {
    writePlannerWeekCache('u1', '2026-12-21', [makeSlot({ id: 1, week_start: '2026-12-21' })])
    writePlannerWeekCache('u1', '2026-12-28', [makeSlot({ id: 2, week_start: '2026-12-28' })])

    clearPlannerWeekCache('u1', '2026-12-28')

    expect(readPlannerWeekCache('u1', '2026-12-21')).not.toBeNull()
    expect(readPlannerWeekCache('u1', '2026-12-28')).toBeNull()
  })

  it('caches fetched planner slots online and falls back to saved copy when offline', async () => {
    const slot = makeSlot()
    mockGetMealPlan.mockResolvedValueOnce({ data: [slot], error: null })

    const { result, unmount } = renderHook(() => useMealPlan('u1', 0))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.slots).toEqual([slot])
    expect(result.current.fromCache).toBe(false)
    expect(readPlannerWeekCache('u1', weekStart)?.slots).toHaveLength(1)
    unmount()

    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    mockGetMealPlan.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } })

    const offline = renderHook(() => useMealPlan('u1', 0))
    await waitFor(() => expect(offline.result.current.fromCache).toBe(true))
    expect(offline.result.current.slots[0].recipe_json.title).toBe('Ghormeh Sabzi')
    expect(typeof offline.result.current.savedAt).toBe('number')
    expect(offline.result.current.error).toBeNull()

    // Reconnecting refreshes live data and clears fromCache.
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    mockGetMealPlan.mockResolvedValueOnce({ data: [slot], error: null })
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() => expect(offline.result.current.fromCache).toBe(false))
    expect(offline.result.current.savedAt).toBeNull()
  })

  it('returns empty slots and error when offline with no cached plan', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    mockGetMealPlan.mockResolvedValueOnce({ data: null, error: { message: 'Network down' } })

    const { result } = renderHook(() => useMealPlan('u1', 0))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.slots).toEqual([])
    expect(result.current.fromCache).toBe(false)
    expect(result.current.savedAt).toBeNull()
    expect(result.current.error).toBe('Network down')
  })
})
