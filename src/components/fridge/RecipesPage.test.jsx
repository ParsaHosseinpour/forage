import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom'
import RecipesPage from './RecipesPage'
import { clearRecipesViewCache } from '../../lib/recipesViewCache'
import { findRecipes } from '../../lib/recipeEngine'

let mockFridge = { items: [{ id: '1', name: 'egg' }, { id: '2', name: 'milk' }], loading: false }
let mockPantry = { staples: ['salt'], loading: false }

vi.mock('../../hooks/useFridge', () => ({
  useFridge: () => ({ ...mockFridge, remove: vi.fn(), update: vi.fn() }),
}))
vi.mock('../../hooks/usePantry', () => ({
  usePantry: () => mockPantry,
}))
vi.mock('../../hooks/useSavedRecipes', () => ({
  useSavedRecipes: () => ({ isSaved: () => false, toggle: vi.fn() }),
}))
vi.mock('../../hooks/useCookHistory', () => ({
  useCookHistory: () => ({ logCook: vi.fn() }),
}))
vi.mock('../../hooks/useMealPlan', () => ({
  useMealPlan: () => ({ addSlot: vi.fn() }),
  weekPhrase: () => 'next week',
}))
vi.mock('../ui/toastContext', () => ({
  useToast: () => vi.fn(),
}))
vi.mock('../../lib/recipeEngine', () => ({
  RECIPE_PAGE_SIZE: 24,
  findRecipes: vi.fn(),
}))
vi.mock('../../lib/preferences', () => ({
  getPrefs: () => ({ defaultDiet: '', defaultServings: null }),
}))
vi.mock('../recipes/RecipeCard', () => ({
  default: ({ recipe, onClick }) => (
    <button type="button" onClick={() => onClick(recipe)}>
      {recipe.title}
    </button>
  ),
  RecipeCardSkeleton: () => <div data-testid="skeleton" />,
}))
vi.mock('../recipes/RecipeDetail', () => ({
  default: ({ recipe, onBack }) => (
    <div>
      <h2>{recipe.title}</h2>
      <button type="button" onClick={onBack}>Back to recipes</button>
    </div>
  ),
}))
vi.mock('../recipes/FilterBar', () => ({
  default: ({ resultCount }) => <div data-testid="filter-count">{resultCount}</div>,
}))
vi.mock('../layout/PageHeader', () => ({
  default: ({ title }) => <h1>{title}</h1>,
}))

function makeRecipes(start, count) {
  return Array.from({ length: count }, (_, idx) => {
    const id = start + idx
    return { id, title: `Recipe ${id}`, _qualityScore: 2, matchPct: 100 - idx, usedCount: 2, missedCount: 0 }
  })
}

function Harness() {
  const navigate = useNavigate()
  return (
    <>
      <nav>
        <button type="button" onClick={() => navigate('/recipes')}>Go Recipes</button>
        <button type="button" onClick={() => navigate('/fridge')}>Go Fridge</button>
      </nav>
      <Routes>
        <Route path="/recipes" element={<RecipesPage user={{ id: 'u1' }} />} />
        <Route path="/fridge" element={<div>Fridge View</div>} />
      </Routes>
    </>
  )
}

describe('RecipesPage scroll & list persistence across tab switches', () => {
  beforeEach(() => {
    clearRecipesViewCache()
    mockFridge = { items: [{ id: '1', name: 'egg' }, { id: '2', name: 'milk' }], loading: false }
    mockPantry = { staples: ['salt'], loading: false }
    findRecipes.mockReset()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('preserves loaded pages and restores scroll position when returning from another tab', async () => {
    findRecipes
      .mockResolvedValueOnce({ recipes: makeRecipes(1, 24), hasMore: true, nextOffset: 24 })
      .mockResolvedValueOnce({ recipes: makeRecipes(25, 24), hasMore: false, nextOffset: 48 })

    render(
      <MemoryRouter initialEntries={['/recipes']}>
        <Harness />
      </MemoryRouter>
    )

    expect(await screen.findByText('Recipe 1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show more recipes' }))
    expect(await screen.findByText('Recipe 48')).toBeInTheDocument()
    expect(findRecipes).toHaveBeenCalledTimes(2)

    // Simulate scrolling down to recipe #40 before switching to Fridge
    window.scrollY = 2450
    fireEvent.scroll(window)

    fireEvent.click(screen.getByRole('button', { name: 'Go Fridge' }))
    expect(await screen.findByText('Fridge View')).toBeInTheDocument()

    // Router/browser resets scrollY while on another tab
    window.scrollY = 0
    window.scrollTo.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Go Recipes' }))
    expect(await screen.findByText('Recipe 48')).toBeInTheDocument()
    // Should NOT re-fetch and SHOULD restore exact scroll position
    expect(findRecipes).toHaveBeenCalledTimes(2)
    expect(window.scrollTo).toHaveBeenCalledWith(0, 2450)
  })

  it('re-fetches from the top if fridge ingredients changed while away', async () => {
    findRecipes
      .mockResolvedValueOnce({ recipes: makeRecipes(1, 24), hasMore: false, nextOffset: 24 })
      .mockResolvedValueOnce({ recipes: makeRecipes(100, 12), hasMore: false, nextOffset: 12 })

    render(
      <MemoryRouter initialEntries={['/recipes']}>
        <Harness />
      </MemoryRouter>
    )

    expect(await screen.findByText('Recipe 1')).toBeInTheDocument()
    window.scrollY = 1200
    fireEvent.scroll(window)

    fireEvent.click(screen.getByRole('button', { name: 'Go Fridge' }))
    expect(await screen.findByText('Fridge View')).toBeInTheDocument()

    // Add a new ingredient while away on Fridge
    mockFridge = {
      items: [{ id: '1', name: 'egg' }, { id: '2', name: 'milk' }, { id: '3', name: 'tomato' }],
      loading: false,
    }
    window.scrollTo.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Go Recipes' }))
    await waitFor(() => expect(findRecipes).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Recipe 100')).toBeInTheDocument()
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it('restores scroll position after opening and closing a recipe detail view', async () => {
    findRecipes.mockResolvedValueOnce({ recipes: makeRecipes(1, 24), hasMore: false, nextOffset: 24 })

    render(
      <MemoryRouter initialEntries={['/recipes']}>
        <Harness />
      </MemoryRouter>
    )

    expect(await screen.findByText('Recipe 12')).toBeInTheDocument()
    window.scrollY = 980
    fireEvent.scroll(window)

    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Recipe 12' }))
    expect(await screen.findByRole('button', { name: 'Back to recipes' })).toBeInTheDocument()
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)

    window.scrollY = 300
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Back to recipes' }))
    expect(await screen.findByText('Recipe 12')).toBeInTheDocument()
    expect(window.scrollTo).toHaveBeenCalledWith(0, 980)
  })
})
