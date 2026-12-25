import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SchedulePage from './SchedulePage'

const mockAddSlot = vi.fn().mockResolvedValue(undefined)
const mockRemoveSlot = vi.fn().mockResolvedValue(undefined)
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
  useMealPlan: () => ({
    slots: [],
    grid: {
      0: { breakfast: [], lunch: [], dinner: [], snack: [] },
      1: { breakfast: [], lunch: [], dinner: [], snack: [] },
      2: { breakfast: [], lunch: [], dinner: [], snack: [] },
      3: { breakfast: [], lunch: [], dinner: [], snack: [] },
      4: { breakfast: [], lunch: [], dinner: [], snack: [] },
      5: { breakfast: [], lunch: [], dinner: [], snack: [] },
      6: { breakfast: [], lunch: [], dinner: [], snack: [] },
    },
    weekStart: '2026-12-21',
    addSlot: mockAddSlot,
    removeSlot: mockRemoveSlot,
    loading: false,
  }),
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
  useToast: () => vi.fn(),
}))
vi.mock('../../hooks/useOnlineStatus', () => ({
  useOnlineStatus: () => true,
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
    findRecipes.mockResolvedValue({ recipes: [mockSavedRecipe], hasMore: false, nextOffset: 1 })
  })

  it('shows real day numbers across all 7 mobile day tabs instead of repeating the month', () => {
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
})
