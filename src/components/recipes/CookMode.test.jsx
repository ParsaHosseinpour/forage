import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import CookMode from './CookMode'

const steps = [
  { number: 1, step: 'Saute onions for 5 minutes until soft.', equipment: [{ name: 'skillet' }] },
  { number: 2, step: 'Simmer the stew gently for 20 seconds to warm through.', equipment: [] },
]

const ingredients = [
  { name: 'onion', display: '2 onions' },
  { name: 'olive oil', display: '2 tbsp olive oil' },
]

describe('CookMode', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('navigates between steps, toggles ingredient checklist, and invokes onFinishCook on the final step', () => {
    const onClose = vi.fn()
    const onFinishCook = vi.fn()

    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={onClose}
        onFinishCook={onFinishCook}
      />
    )

    const dialog = screen.getByRole('dialog', { name: 'Cook mode: Test Stew' })
    expect(dialog).toBeInTheDocument()
    expect(dialog.parentElement).toBe(document.body)
    expect(screen.getByText('Saute onions for 5 minutes until soft.')).toBeInTheDocument()
    expect(screen.getByText('skillet')).toBeInTheDocument()

    // Open ingredients drawer & check off an item
    fireEvent.click(screen.getByRole('button', { name: 'Toggle ingredients checklist' }))
    const onionBtn = screen.getByRole('button', { name: '2 onions' })
    fireEvent.click(onionBtn)
    expect(onionBtn).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Back to step 1' }))

    // Advance to final step via Next step
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }))
    expect(screen.getByText('Simmer the stew gently for 20 seconds to warm through.')).toBeInTheDocument()

    // Finish invokes onFinishCook
    fireEvent.click(screen.getByRole('button', { name: 'I cooked this' }))
    expect(onFinishCook).toHaveBeenCalledTimes(1)
  })

  it('starts auto-detected timers, keeps them running across steps, and alerts when finished', () => {
    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Start 5 min timer' }))
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('5:00')

    // Move to step 2 — timer stays visible and keeps ticking
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }))
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('4:57')

    // Pause timer
    fireEvent.click(screen.getByRole('button', { name: 'Pause 5 min timer' }))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('4:57')

    // Start short 20 sec timer on step 2 and let it complete
    fireEvent.click(screen.getByRole('button', { name: 'Start 20 sec timer' }))
    act(() => {
      vi.advanceTimersByTime(20_000)
    })
    expect(screen.getByLabelText('Active cooking timers')).toHaveTextContent('Done!')
  })

  it('closes on Escape and navigates via Arrow keys', () => {
    const onClose = vi.fn()
    render(
      <CookMode
        title="Test Stew"
        steps={steps}
        ingredients={ingredients}
        onClose={onClose}
      />
    )

    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(screen.getByText('Simmer the stew gently for 20 seconds to warm through.')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(screen.getByText('Saute onions for 5 minutes until soft.')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
