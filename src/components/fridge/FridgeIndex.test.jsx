import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../lib/supabase', () => ({ getPantryStaples: vi.fn(), setPantryStaples: vi.fn(), supabase: {} }))
import FridgeIndex from './FridgeIndex'

const items = [
  { id: '1', name: 'Tomatoes', quantity: 4,    unit: null, category: 'produce' },
  { id: '2', name: 'Apples',   quantity: 5,    unit: null, category: 'produce' },
  { id: '3', name: 'Milk',     quantity: 1,    unit: 'L',  category: 'dairy'   },
  { id: '4', name: 'Eggs',     quantity: null, unit: null, category: 'protein' },
  { id: '5', name: 'Peas',     quantity: 500,  unit: 'g',  category: 'frozen'  },
]

function setup(props = {}) {
  const handlers = { onOpen: vi.fn(), onToggle: vi.fn() }
  render(<FridgeIndex items={items} query="" isActive={(n) => n === 'salt'} loadingStaples={false} {...handlers} {...props} />)
  return handlers
}
const headings = () => screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)
const itemNames = () => screen.getAllByRole('button', { name: /Edit or remove/ }).map(b => b.getAttribute('aria-label').split(',')[0].split('.')[0])

describe('FridgeIndex: layout', () => {
  it('lists fresh categories first, then the freezer, then staples; empty categories are left out', () => {
    setup()
    expect(headings()).toEqual(['Produce', 'Dairy', 'Protein', 'Frozen', 'Staples'])
  })

  it('sorts alphabetically within a category', () => {
    setup()
    expect(itemNames().slice(0, 2)).toEqual(['Apples', 'Tomatoes'])
  })

  it('counts the items in each category', () => {
    setup()
    const produce = screen.getByRole('region', { name: 'Produce' })
    expect(within(produce).getByText('2 items')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Dairy' })).getByText('1 item')).toBeInTheDocument()
  })

  it('shows quantity and unit, and omits them when there is none', () => {
    setup()
    expect(screen.getByRole('button', { name: /^Milk, 1 L/ })).toHaveTextContent('1 L')
    expect(screen.getByRole('button', { name: /^Eggs\./ })).not.toHaveTextContent(/\d/)
  })
})

describe('FridgeIndex: search', () => {
  it('keeps only matching items and hides categories with no match', () => {
    setup({ query: 'tom' })
    expect(itemNames()).toEqual(['Tomatoes'])
    expect(headings()).not.toContain('Dairy')
  })

  it('ignores case and surrounding spaces', () => {
    setup({ query: '  MILK ' })
    expect(itemNames()).toEqual(['Milk'])
  })

  it('also filters the staples', () => {
    setup({ query: 'salt' })
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /^olive oil/ })).not.toBeInTheDocument()
  })

  it('shows no sections at all when nothing matches', () => {
    setup({ query: 'zzzz' })
    expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0)
  })
})

describe('FridgeIndex: interaction', () => {
  it('opens an item for editing', async () => {
    const { onOpen } = setup()
    await userEvent.click(screen.getByRole('button', { name: /^Milk/ }))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: '3', name: 'Milk' }))
  })

  it('shows which staples are switched on and counts them', () => {
    setup()
    expect(screen.getByRole('button', { name: /^salt\./ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^butter\./ })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('1 of 16 on')).toBeInTheDocument()
  })

  it('toggles a staple', async () => {
    const { onToggle } = setup()
    await userEvent.click(screen.getByRole('button', { name: /^butter\./ }))
    expect(onToggle).toHaveBeenCalledWith('butter')
  })

  it('ignores staple taps while staples are still loading', async () => {
    const { onToggle } = setup({ loadingStaples: true })
    await userEvent.click(screen.getByRole('button', { name: /^butter\./ }))
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('still shows the staples when the fridge is empty', () => {
    setup({ items: [] })
    expect(headings()).toEqual(['Staples'])
  })
})
