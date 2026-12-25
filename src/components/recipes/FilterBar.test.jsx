import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import FilterBar from './FilterBar'

const baseFilters = { diet: '', maxTime: '', sort: 'popularity', query: '', cuisine: '', useSoon: false }

describe('FilterBar compact layout and Filters sheet', () => {
  it('keeps the top area compact with search, Filters trigger, Use soon, and count', () => {
    render(
      <FilterBar
        filters={baseFilters}
        onChange={vi.fn()}
        resultCount={24}
        loading={false}
        searchInput=""
        onSearchInputChange={vi.fn()}
        expiringCount={1}
        globalServings={null}
        onGlobalServingsChange={vi.fn()}
        ingredientChips={[{ name: 'Garlic', kind: 'fridge' }, { name: 'Salt', kind: 'staple' }]}
      />
    )

    expect(screen.getByPlaceholderText('Search recipes…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use soon (1)' })).toBeInTheDocument()
    expect(screen.getByText('24 recipes')).toBeInTheDocument()
    // Wall of cuisine/diet/ingredient chips stays hidden until Filters is opened
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Garlic')).not.toBeInTheDocument()
  })

  it('opens the accessible Filters sheet, updates filters, expands ingredients, and closes on Escape', () => {
    const onChange = vi.fn()
    const onServings = vi.fn()
    render(
      <FilterBar
        filters={baseFilters}
        onChange={onChange}
        resultCount={18}
        loading={false}
        searchInput=""
        onSearchInputChange={vi.fn()}
        expiringCount={0}
        globalServings={null}
        onGlobalServingsChange={onServings}
        ingredientChips={[{ name: 'Garlic', kind: 'fridge' }]}
      />
    )

    const trigger = screen.getByRole('button', { name: 'Filters' })
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = screen.getByRole('dialog', { name: 'Filter recipes' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Iranian' }))
    expect(onChange).toHaveBeenCalledWith({ ...baseFilters, cuisine: 'Iranian' })

    fireEvent.click(within(dialog).getByRole('button', { name: /Matching ingredients \(1\)/i }))
    expect(within(dialog).getByText('Garlic')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(trigger)
  })

  it('shows active filter count badge and allows one-tap chip removal', () => {
    const onChange = vi.fn()
    const activeFilters = { ...baseFilters, cuisine: 'Iranian', diet: 'vegetarian' }
    render(
      <FilterBar
        filters={activeFilters}
        onChange={onChange}
        resultCount={8}
        loading={false}
        searchInput=""
        onSearchInputChange={vi.fn()}
        expiringCount={0}
        globalServings={null}
        onGlobalServingsChange={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: 'Filters (2)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Iranian' }))
    expect(onChange).toHaveBeenCalledWith({ ...activeFilters, cuisine: '' })
  })
})
