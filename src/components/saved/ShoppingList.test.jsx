import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import ShoppingList from './ShoppingList'

function makeFixture() {
  const flour = { name: 'flour', original: '2 cups flour', amount: 2, unit: 'cups', _inFridge: false }
  const eggs = { name: 'eggs', original: '3 large eggs', amount: 3, unit: '', _inFridge: false }
  const salt = { name: 'salt', original: '1 tsp salt', amount: 1, unit: 'tsp', _inFridge: true }
  const byRecipe = new Map([
    ['Herbed Flatbread', [flour, salt]],
    ['Weekend Pancakes', [eggs]],
  ])
  return { byRecipe, need: [flour, eggs], have: [salt] }
}

describe('ShoppingList buying flow redesign', () => {
  let writeText

  beforeEach(() => {
    localStorage.clear()
    vi.unstubAllEnvs()
    vi.stubEnv('VITE_INSTACART_API_ENABLED', 'false')
    vi.stubEnv('VITE_INSTACART_IMPACT_ID', '')
    vi.stubEnv('VITE_AMAZON_CA_TAG', '')
    vi.stubEnv('VITE_AMAZON_US_TAG', '')
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-CA'])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-CA')

    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    vi.spyOn(window, 'open').mockImplementation(() => null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('renders a calm top action bar, keeps rows clean, and copies checklist with quantities', async () => {
    const { byRecipe, need, have } = makeFixture()
    render(
      <ShoppingList
        byRecipe={byRecipe}
        need={need}
        have={have}
        isChecked={() => false}
        onToggle={vi.fn()}
        onClearAll={vi.fn()}
        checkedCount={0}
        loading={false}
      />
    )

    // Top action bar shows count, primary Instacart button with real logo, and Copy list
    const shopBtn = screen.getByRole('button', { name: /Shop 2 missing on Instacart/i })
    expect(shopBtn).toBeInTheDocument()
    expect(shopBtn.querySelector('img[src="/brands/instacart.svg"]')).not.toBeNull()

    // Ingredient rows stay uncluttered (no inline Amazon / Instacart links by default)
    expect(screen.queryByRole('link', { name: /Search on Amazon/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Buy on Instacart/i })).not.toBeInTheDocument()

    // Grouping preserved
    expect(screen.getByText('Herbed Flatbread')).toBeInTheDocument()
    expect(screen.getByText('Weekend Pancakes')).toBeInTheDocument()
    expect(screen.queryByText('1 tsp salt')).not.toBeInTheDocument()

    // Honest trademark disclosure shown without claiming commission when tags are blank
    expect(screen.getByText('Amazon and Instacart trademarks belong to their respective owners.')).toBeInTheDocument()

    // Copy list copies quantities and confirms "Copied"
    fireEvent.click(screen.getByRole('button', { name: /Copy list/i }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('- [ ] 2 cups flour\n- [ ] 3 large eggs')
      expect(screen.getByRole('button', { name: /Copied/i })).toBeInTheDocument()
    })
  })

  it('reveals single-item store links on tap with official SVG logos and respects CA / US toggle', () => {
    const { byRecipe, need, have } = makeFixture()
    render(
      <ShoppingList
        byRecipe={byRecipe}
        need={need}
        have={have}
        isChecked={() => false}
        onToggle={vi.fn()}
        onClearAll={vi.fn()}
        checkedCount={0}
        loading={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Store options for flour/i }))
    const menu = screen.getByRole('group', { name: /Store links for flour/i })
    expect(within(menu).getByRole('button', { name: /Buy on Instacart/i }).querySelector('img[src="/brands/instacart.svg"]')).not.toBeNull()

    const amazonLinkCA = within(menu).getByRole('link', { name: /Search on Amazon/i })
    expect(amazonLinkCA.querySelector('img[src="/brands/amazon.svg"]')).not.toBeNull()
    expect(amazonLinkCA).toHaveAttribute('href', 'https://www.amazon.ca/s?k=flour&i=grocery')

    // Switch region from CA to US
    fireEvent.click(screen.getByRole('button', { name: 'United States' }))
    expect(within(menu).getByRole('link', { name: /Search on Amazon/i })).toHaveAttribute(
      'href',
      'https://www.amazon.com/s?k=flour&i=grocery'
    )

    // Escape closes the expanded row menu
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('group', { name: /Store links for flour/i })).not.toBeInTheDocument()
  })

  it('opens the accessible Instacart preview modal and restores focus on Escape', async () => {
    const { byRecipe, need, have } = makeFixture()
    render(
      <ShoppingList
        byRecipe={byRecipe}
        need={need}
        have={have}
        isChecked={() => false}
        onToggle={vi.fn()}
        onClearAll={vi.fn()}
        checkedCount={0}
        loading={false}
      />
    )

    const opener = screen.getByRole('button', { name: /Shop 2 missing on Instacart/i })
    opener.focus()
    fireEvent.click(opener)

    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByText('2 cups flour')).toBeInTheDocument()
    expect(within(dialog).getByText('3 large eggs')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Open instacart\.ca/i })).toHaveAttribute(
      'href',
      'https://www.instacart.ca/'
    )

    fireEvent.click(within(dialog).getByRole('button', { name: /Copy list/i }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('- [ ] 2 cups flour\n- [ ] 3 large eggs')
    })

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(opener)
  })

  it('preserves toggle, fridge items visibility, empty, and all-ticked states', () => {
    const { byRecipe, need, have } = makeFixture()
    const onToggle = vi.fn()
    const onClearAll = vi.fn()

    const { rerender } = render(
      <ShoppingList
        byRecipe={byRecipe}
        need={need}
        have={have}
        isChecked={(name) => name === 'eggs'}
        onToggle={onToggle}
        onClearAll={onClearAll}
        checkedCount={1}
        loading={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Show items I already have/i }))
    expect(screen.getByText('1 tsp salt')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2 cups flour' }))
    expect(onToggle).toHaveBeenCalledWith('flour')

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(onClearAll).toHaveBeenCalledTimes(1)

    rerender(
      <ShoppingList
        byRecipe={byRecipe}
        need={need}
        have={have}
        isChecked={() => true}
        onToggle={onToggle}
        onClearAll={onClearAll}
        checkedCount={2}
        loading={false}
      />
    )
    expect(screen.getByText('You have everything')).toBeInTheDocument()

    rerender(
      <ShoppingList
        byRecipe={new Map()}
        need={[]}
        have={[]}
        isChecked={() => false}
        onToggle={onToggle}
        onClearAll={onClearAll}
        checkedCount={0}
        loading={false}
      />
    )
    expect(screen.getByText('Your list is empty')).toBeInTheDocument()
  })

  it('moves checked items to the fridge from both partial and all-ticked views', async () => {
    const { byRecipe, need, have } = makeFixture()
    const onMoveCheckedToFridge = vi.fn().mockResolvedValue(undefined)

    const { rerender } = render(
      <ShoppingList
        byRecipe={byRecipe}
        need={need}
        have={have}
        isChecked={(name) => name === 'eggs'}
        onToggle={vi.fn()}
        onClearAll={vi.fn()}
        onMoveCheckedToFridge={onMoveCheckedToFridge}
        checkedCount={1}
        loading={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Add 1 checked to fridge/i }))
    await waitFor(() => {
      expect(onMoveCheckedToFridge).toHaveBeenCalledTimes(1)
      expect(onMoveCheckedToFridge).toHaveBeenCalledWith([need[1]])
    })

    onMoveCheckedToFridge.mockClear()
    rerender(
      <ShoppingList
        byRecipe={byRecipe}
        need={need}
        have={have}
        isChecked={() => true}
        onToggle={vi.fn()}
        onClearAll={vi.fn()}
        onMoveCheckedToFridge={onMoveCheckedToFridge}
        checkedCount={2}
        loading={false}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Add 2 items to fridge/i }))
    await waitFor(() => {
      expect(onMoveCheckedToFridge).toHaveBeenCalledWith(need)
    })
  })
})
