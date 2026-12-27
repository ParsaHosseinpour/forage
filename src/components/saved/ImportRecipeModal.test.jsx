import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ImportRecipeModal from './ImportRecipeModal'

describe('ImportRecipeModal', () => {
  it('fetches a recipe, renders editable preview with source credit and parsed count, and saves payload', async () => {
    const importRecipe = vi.fn().mockResolvedValue({
      ok: true,
      recipe: {
        title: 'Herb Chickpea Stew',
        sourceUrl: 'https://www.example.com/stew',
        sourceDomain: 'example.com',
        imageUrl: 'https://cdn.example.com/stew.jpg',
        servings: 4,
        prepTime: 10,
        cookTime: 25,
        totalTime: 35,
        ingredients: ['2 cups chickpeas', '1 onion'],
        instructions: ['Sauté onion.', 'Simmer chickpeas 20 minutes.'],
      },
    })
    const onSave = vi.fn().mockResolvedValue({})
    const onClose = vi.fn()

    render(<ImportRecipeModal importRecipe={importRecipe} onSave={onSave} onClose={onClose} />)

    fireEvent.change(screen.getByLabelText(/recipe url/i), {
      target: { value: 'https://www.example.com/stew' },
    })
    fireEvent.click(screen.getByRole('button', { name: /fetch recipe/i }))

    await waitFor(() => {
      expect(screen.getByText(/review imported recipe/i)).toBeInTheDocument()
    })

    expect(screen.getByText(/original recipe on example\.com/i)).toHaveAttribute(
      'href',
      'https://www.example.com/stew',
    )
    expect(screen.getByText('2 parsed')).toBeInTheDocument()
    expect(screen.getByText('2 steps')).toBeInTheDocument()

    // Edit title before saving
    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'My Chickpea Stew' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save to my recipes/i }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1)
    })
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      title: 'My Chickpea Stew',
      source_url: 'https://www.example.com/stew',
      source_domain: 'example.com',
      image_url: 'https://cdn.example.com/stew.jpg',
      servings: 4,
      total_time: 35,
      ingredient_lines: ['2 cups chickpeas', '1 onion'],
      instructions: ['Sauté onion.', 'Simmer chickpeas 20 minutes.'],
    }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows a clear error message when the site has no readable recipe data', async () => {
    const importRecipe = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      code: 'no_recipe_found',
      message: 'No readable recipe data (schema.org/Recipe) was found on that page.',
    })

    render(<ImportRecipeModal importRecipe={importRecipe} onSave={vi.fn()} onClose={vi.fn()} />)

    fireEvent.change(screen.getByLabelText(/recipe url/i), {
      target: { value: 'https://example.com/not-a-recipe' },
    })
    fireEvent.click(screen.getByRole('button', { name: /fetch recipe/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/no readable recipe data/i)
    })
  })
})
