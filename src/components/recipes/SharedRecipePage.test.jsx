import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import SharedRecipePage from './SharedRecipePage'
import { getRecipeDetails } from '../../lib/recipeEngine'

vi.mock('../../lib/recipeEngine', () => ({
  getRecipeDetails: vi.fn(),
}))

const mockRecipe = {
  id: 1,
  title: 'Ghormeh Sabzi',
  image: 'https://example.com/ghormeh.webp',
  readyInMinutes: 60,
  servings: 4,
  cuisine: 'Iranian',
  extendedIngredients: [
    { name: 'kidney beans', original: '1 cup kidney beans', amount: 1, unit: 'cup' },
    { name: 'fresh herbs', original: '2 bunches fresh herbs', amount: 2, unit: 'bunch' },
  ],
  analyzedInstructions: [
    { steps: [{ number: 1, step: 'Saute herbs until dark green.', equipment: [] }] },
  ],
  nutrition: null,
}

describe('SharedRecipePage', () => {
  beforeEach(() => {
    getRecipeDetails.mockReset()
  })

  it('renders a clean public recipe view and sign-in CTA when signed out', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: mockRecipe })

    render(
      <MemoryRouter initialEntries={['/r/1']}>
        <Routes>
          <Route path="/r/:id" element={<SharedRecipePage user={null} />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByRole('heading', { name: 'Ghormeh Sabzi' })).toBeInTheDocument()
    expect(screen.getByText('Iranian')).toBeInTheDocument()
    expect(screen.getByText('1 cup kidney beans')).toBeInTheDocument()
    expect(screen.getByText('Saute herbs until dark green.')).toBeInTheDocument()
    expect(screen.getByText('See what you already have')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open in Forage' })).toBeInTheDocument()
    expect(screen.getByText('Diet tags are automatic. Check ingredient labels if you have an allergy.')).toBeInTheDocument()
    const reportLink = screen.getByRole('link', { name: /Report a problem/i })
    expect(reportLink).toHaveAttribute('href', expect.stringContaining('github.com/ParsaHosseinpour/forage/issues/new'))
    expect(reportLink).toHaveAttribute('href', expect.stringContaining('Ghormeh+Sabzi'))
  })

  it('shows a friendly not-found state for missing recipes', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: null })

    render(
      <MemoryRouter initialEntries={['/r/999999']}>
        <Routes>
          <Route path="/r/:id" element={<SharedRecipePage user={null} />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByRole('heading', { name: 'Recipe not found' })).toBeInTheDocument()
  })

  it('shows a temporarily unavailable notice for hidden recipes without exposing ingredients', async () => {
    getRecipeDetails.mockResolvedValueOnce({
      detail: { id: 1088, title: 'Dinner Rolls', _qualityScore: 0, _hidden: true },
    })

    render(
      <MemoryRouter initialEntries={['/r/1088']}>
        <Routes>
          <Route path="/r/:id" element={<SharedRecipePage user={null} />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByRole('heading', { name: 'Temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText(/18 tsp salt/i)).not.toBeInTheDocument()
  })
})
