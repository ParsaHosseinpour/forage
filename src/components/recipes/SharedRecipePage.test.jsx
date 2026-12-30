import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import SharedRecipePage from './SharedRecipePage'
import { getRecipeDetails } from '../../lib/recipeEngine'
import { supabase } from '../../lib/supabase'

vi.mock('../../lib/recipeEngine', () => ({
  getRecipeDetails: vi.fn(),
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
  },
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

function renderSharedRoute(path = '/r/1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/r/:id" element={<SharedRecipePage user={null} />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('SharedRecipePage', () => {
  beforeEach(() => {
    getRecipeDetails.mockReset()
    supabase.rpc.mockReset()
  })

  it('renders a clean public recipe view and sign-in CTA when signed out', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: mockRecipe })

    renderSharedRoute('/r/1')

    expect(await screen.findByRole('heading', { name: 'Ghormeh Sabzi' })).toBeInTheDocument()
    expect(screen.getByText('Iranian')).toBeInTheDocument()
    expect(screen.getByText('1 cup kidney beans')).toBeInTheDocument()
    expect(screen.getByText('Saute herbs until dark green.')).toBeInTheDocument()
    expect(screen.getByText('See what you already have')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open in Forage' })).toBeInTheDocument()
    expect(screen.getByText('Diet tags are automatic. Check ingredient labels if you have an allergy.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Report a problem/i })).toBeInTheDocument()
  })

  it('opens the in-app report dialog, submits to submit_recipe_report RPC, and confirms', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: mockRecipe })
    supabase.rpc.mockResolvedValueOnce({ data: { ok: true, id: 42 }, error: null })

    renderSharedRoute('/r/1')

    fireEvent.click(await screen.findByRole('button', { name: /Report a problem/i }))
    expect(screen.getByRole('dialog', { name: 'Report a problem' })).toBeInTheDocument()

    // Submitting without choosing a category shows inline validation.
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Please choose what looks wrong.')
    expect(supabase.rpc).not.toHaveBeenCalled()

    fireEvent.click(screen.getByLabelText('Wrong quantity or unit'))
    fireEvent.change(screen.getByLabelText(/Details/i), { target: { value: '  Salt looks too high.  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }))

    await waitFor(() => {
      expect(supabase.rpc).toHaveBeenCalledWith('submit_recipe_report', {
        p_recipe_id: 1,
        p_category: 'wrong_quantity',
        p_details: 'Salt looks too high.',
      })
    })
    expect(await screen.findByRole('heading', { name: 'Thanks — report sent!' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('displays server rate-limit errors inline without wiping user text', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: mockRecipe })
    supabase.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'You already reported this recipe recently. Thank you!' },
    })

    renderSharedRoute('/r/1')

    fireEvent.click(await screen.findByRole('button', { name: /Report a problem/i }))
    fireEvent.click(screen.getByLabelText('Other'))
    const textarea = screen.getByLabelText(/Details/i)
    fireEvent.change(textarea, { target: { value: 'Step 2 is cut off' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('You already reported this recipe recently. Thank you!')
    expect(textarea).toHaveValue('Step 2 is cut off')
  })

  it('silently ignores submissions when the hidden honeypot field is filled', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: mockRecipe })

    renderSharedRoute('/r/1')

    fireEvent.click(await screen.findByRole('button', { name: /Report a problem/i }))
    fireEvent.click(screen.getByLabelText('Wrong diet or allergen tag'))
    const honeypot = document.querySelector('input[name="website"]')
    fireEvent.change(honeypot, { target: { value: 'https://spam.example' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }))

    expect(await screen.findByRole('heading', { name: 'Thanks — report sent!' })).toBeInTheDocument()
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  it('closes the report modal when pressing Escape', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: mockRecipe })

    renderSharedRoute('/r/1')

    fireEvent.click(await screen.findByRole('button', { name: /Report a problem/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows a friendly not-found state for missing recipes', async () => {
    getRecipeDetails.mockResolvedValueOnce({ detail: null })

    renderSharedRoute('/r/999999')

    expect(await screen.findByRole('heading', { name: 'Recipe not found' })).toBeInTheDocument()
  })

  it('shows a temporarily unavailable notice for hidden recipes without exposing ingredients', async () => {
    getRecipeDetails.mockResolvedValueOnce({
      detail: { id: 1088, title: 'Dinner Rolls', _qualityScore: 0, _hidden: true },
    })

    renderSharedRoute('/r/1088')

    expect(await screen.findByRole('heading', { name: 'Temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText(/18 tsp salt/i)).not.toBeInTheDocument()
  })

  it('does not render unsafe javascript: source links or non-https image URLs', async () => {
    getRecipeDetails.mockResolvedValueOnce({
      detail: {
        ...mockRecipe,
        image: 'javascript:alert(1)',
        sourceUrl: 'javascript:alert(2)',
      },
    })

    renderSharedRoute('/r/1')

    expect(await screen.findByRole('heading', { name: 'Ghormeh Sabzi' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Source/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Ghormeh Sabzi' })).not.toBeInTheDocument()
  })
})
