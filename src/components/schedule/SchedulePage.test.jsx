import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SchedulePage from './SchedulePage'

const mockAddSlot = vi.fn().mockResolvedValue(undefined)
const mockRemoveSlot = vi.fn().mockResolvedValue(undefined)
const mockToast = vi.fn()
const mockClearPlannerWeekCache = vi.fn()
let mockOnline = true
let mockMealPlanState = {}

const emptyGrid = () => ({
  0: { breakfast: [], lunch: [], dinner: [], snack: [] },
  1: { breakfast: [], lunch: [], dinner: [], snack: [] },
  2: { breakfast: [], lunch: [], dinner: [], snack: [] },
  3: { breakfast: [], lunch: [], dinner: [], snack: [] },
  4: { breakfast: [], lunch: [], dinner: [], snack: [] },
  5: { breakfast: [], lunch: [], dinner: [], snack: [] },
  6: { breakfast: [], lunch: [], dinner: [], snack: [] },
})

const mockSavedRecipe = {
  id: 42,
  title: 'Sabzi Polo',
  image: 'https://example.com/sabzi.webp',
  readyInMinutes: 45,
  cuisine: 'Iranian',
  extendedIngredients: [],
}

vi.mock('../../hooks/useMealPlan', () => ({
  DAY_NAMES: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  SLOT_TYPES: ['breakfast', 'lunch', 'dinner', 'snack'],
  parseLocalDate: (iso) => {
    const [y, m, d] = iso.split('-').map(Number)
    return new Date(y, m - 1, d)
  },
  shiftWeek: (iso) => iso,
  dayMonth: () => '21 Dec',
  clearPlannerWeekCache: (...args) => mockClearPlannerWeekCache(...args),
  useMealPlan: () => mockMealPlanState,
}))

vi.mock('../../hooks/useFridge', () => ({
  useFridge: () => ({ items: [{ id: '1', name: 'rice' }], remove: vi.fn(), update: vi.fn() }),
}))
vi.mock('../../hooks/usePantry', () => ({
  usePantry: () => ({ staples: ['salt'] }),
}))
vi.mock('../../hooks/useSavedRecipes', () => ({
  useSavedRecipes: () => ({ saved: [{ recipe_id: 42, recipe_json: mockSavedRecipe }] }),
}))
vi.mock('../../hooks/useCookHistory', () => ({
  useCookHistory: () => ({ logCook: vi.fn() }),
}))
vi.mock('../ui/toastContext', () => ({
  useToast: () => mockToast,
}))
vi.mock('../../hooks/useOnlineStatus', () => ({
  useOnlineStatus: () => mockOnline,
}))
vi.mock('../../hooks/useDeferredDelete', () => ({
  useDeferredDelete: (fn) => ({ pending: new Set(), request: fn }),
}))
vi.mock('../layout/PageHeader', () => ({
  default: ({ title, subtitle, actions }) => (
    <header>
      <h1>{title}</h1>
      <p>{subtitle}</p>
      {actions}
    </header>
  ),
}))
vi.mock('../../lib/recipeEngine', () => ({
  findRecipes: vi.fn(),
}))

import { findRecipes } from '../../lib/recipeEngine'

describe('SchedulePage redesigned planner', () => {
  beforeEach(() => {
    mockAddSlot.mockClear()
    mockRemoveSlot.mockClear()
    mockToast.mockClear()
    mockClearPlannerWeekCache.mockClear()
    mockOnline = true
    mockMealPlanState = {
      slots: [],
      grid: emptyGrid(),
      weekStart: '2026-12-21',
      addSlot: mockAddSlot,
      removeSlot: mockRemoveSlot,
      loading: false,
      fromCache: false,
      savedAt: null,
      error: null,
    }
    findRecipes.mockResolvedValue({ recipes: [mockSavedRecipe], hasMore: false, nextOffset: 1 })
  })

  it('shows real day numbers across all 7 mobile day tabs and renders one action per empty slot', () => {
    render(
      <MemoryRouter>
        <SchedulePage user={{ id: 'u1' }} />
      </MemoryRouter>
    )

    const dayStrip = screen.getByRole('tablist', { name: 'Days of the week' })
    for (const num of ['21', '22', '23', '24', '25', '26', '27']) {
      expect(within(dayStrip).getByText(num)).toBeInTheDocument()
    }
    expect(within(dayStrip).queryByText('Dec')).not.toBeInTheDocument()

    // One single button per empty mobile slot (no duplicate "+ Add" + "+ Plan X" buttons).
    for (const slot of ['breakfast', 'lunch', 'dinner', 'snack']) {
      expect(screen.getAllByRole('button', { name: `Plan ${slot}` })).toHaveLength(1)
    }
  })

  it('lets users plan a meal directly from an empty slot via PlanMealModal', async () => {
    render(
      <MemoryRouter>
        <SchedulePage user={{ id: 'u1' }} />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Plan dinner' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Sabzi Polo')).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => {
      expect(mockAddSlot).toHaveBeenCalledTimes(1)
      expect(mockAddSlot.mock.calls[0][1]).toBe('dinner')
      expect(mockAddSlot.mock.calls[0][2]).toMatchObject({ id: 42, title: 'Sabzi Polo' })
    })
  })

  it('surfaces planned meals on another day with a quick-jump banner and mobile Week view toggle', () => {
    const fridaySlot = {
      id: 10,
      user_id: 'u1',
      week_start: '2026-12-21',
      slot_day: 4,
      slot_type: 'dinner',
      recipe_id: 42,
      recipe_json: mockSavedRecipe,
    }
    const g = emptyGrid()
    g[4].dinner = [fridaySlot]
    mockMealPlanState = {
      ...mockMealPlanState,
      slots: [fridaySlot],
      grid: g,
    }

    render(
      <MemoryRouter>
        <SchedulePage user={{ id: 'u1' }} />
      </MemoryRouter>
    )

    // Day strip exposes the exact meal count in the accessible label.
    expect(screen.getByRole('tab', { name: /Friday 25, 1 meal planned/i })).toBeInTheDocument()

    // Quick-jump pill appears on an open day when another day has meals.
    const jumpBtn = screen.getByRole('button', { name: /1 meal planned on Fri 25/i })
    fireEvent.click(jumpBtn)
    expect(screen.getByRole('tab', { name: /Friday 25/i })).toHaveAttribute('aria-selected', 'true')

    // Week view toggle shows the overview list.
    fireEvent.click(screen.getByRole('button', { name: 'Week' }))
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByText('Sabzi Polo').length).toBeGreaterThan(0)
  })

  it('renders the saved plan read-only when offline and explains why mutations are blocked', () => {
    const slot = {
      id: 99,
      user_id: 'u1',
      week_start: '2026-12-21',
      slot_day: 0,
      slot_type: 'dinner',
      recipe_id: 42,
      recipe_json: { id: 42, title: 'Sabzi Polo', readyInMinutes: 45 },
    }
    const g = emptyGrid()
    g[0].dinner = [slot]
    mockOnline = false
    mockMealPlanState = {
      ...mockMealPlanState,
      slots: [slot],
      grid: g,
      fromCache: true,
      savedAt: new Date(2026, 11, 25, 10, 30).getTime(),
    }

    render(
      <MemoryRouter>
        <SchedulePage user={{ id: 'u1' }} />
      </MemoryRouter>
    )

    expect(screen.getByRole('status')).toHaveTextContent(/Offline · showing saved plan from/)
    expect(screen.queryByRole('heading', { name: 'You’re offline' })).not.toBeInTheDocument()
    expect(screen.getAllByText('Sabzi Polo').length).toBeGreaterThan(0)

    const copyBtn = screen.getByRole('button', { name: 'Copy week' })
    expect(copyBtn).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(copyBtn)
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringMatching(/offline/i),
    }))

    const addBtn = screen.getByRole('button', { name: 'Add Breakfast on Monday' })
    expect(addBtn).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(addBtn)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const cookBtn = screen.getAllByRole('button', { name: /Cook/i })[0]
    expect(cookBtn).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(cookBtn)
    expect(mockRemoveSlot).not.toHaveBeenCalled()

    const removeBtn = screen.getAllByRole('button', { name: 'Remove Sabzi Polo' })[0]
    expect(removeBtn).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(removeBtn)
    expect(mockRemoveSlot).not.toHaveBeenCalled()
    expect(mockAddSlot).not.toHaveBeenCalled()
  })

  it('keeps the existing offline empty state when no cached plan exists yet', () => {
    mockOnline = false
    mockMealPlanState = {
      ...mockMealPlanState,
      slots: [],
      grid: emptyGrid(),
      fromCache: false,
      savedAt: null,
      error: 'Failed to fetch',
    }

    render(
      <MemoryRouter>
        <SchedulePage user={{ id: 'u1' }} />
      </MemoryRouter>
    )

    expect(screen.getByRole('heading', { name: 'You’re offline' })).toBeInTheDocument()
    expect(screen.getByText('Your meal plan can’t load until you’re back online.')).toBeInTheDocument()
  })
})
