import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ErrorBoundary from './ErrorBoundary'

let explode = true
function Bomb() {
  if (explode) throw new Error('boom')
  return <p>All fine</p>
}

beforeEach(() => {
  explode = true
  vi.spyOn(console, 'error').mockImplementation(() => {})   // React logs caught errors
})
afterEach(() => vi.restoreAllMocks())

describe('ErrorBoundary', () => {
  it('renders its children when nothing goes wrong', () => {
    explode = false
    render(<ErrorBoundary><Bomb /></ErrorBoundary>)
    expect(screen.getByText('All fine')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('replaces a broken screen with a friendly message', () => {
    render(<ErrorBoundary><Bomb /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.getByText(/saved data are safe/i)).toBeInTheDocument()
    expect(screen.queryByText('All fine')).not.toBeInTheDocument()
  })

  it('does not show the technical error to the person', () => {
    render(<ErrorBoundary><Bomb /></ErrorBoundary>)
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument()
  })

  it('still logs the error for debugging', () => {
    render(<ErrorBoundary><Bomb /></ErrorBoundary>)
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Forage hit an error'), expect.any(Error), expect.anything())
  })

  it('recovers when "Try again" is pressed and the problem is gone', async () => {
    render(<ErrorBoundary><Bomb /></ErrorBoundary>)
    explode = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('All fine')).toBeInTheDocument()
  })

  it('shows the message again if "Try again" does not fix it', async () => {
    render(<ErrorBoundary><Bomb /></ErrorBoundary>)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('clears itself when the reset key changes, so leaving a broken page recovers it', () => {
    const { rerender } = render(<ErrorBoundary resetKey="/fridge"><Bomb /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    explode = false
    rerender(<ErrorBoundary resetKey="/recipes"><Bomb /></ErrorBoundary>)
    expect(screen.getByText('All fine')).toBeInTheDocument()
  })

  it('stays broken when re-rendered with the same key', () => {
    const { rerender } = render(<ErrorBoundary resetKey="/fridge"><Bomb /></ErrorBoundary>)
    explode = false
    rerender(<ErrorBoundary resetKey="/fridge"><Bomb /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('offers a full reload', async () => {
    const reload = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload } })
    render(<ErrorBoundary><Bomb /></ErrorBoundary>)
    await userEvent.click(screen.getByRole('button', { name: 'Reload the page' }))
    expect(reload).toHaveBeenCalledTimes(1)
    Object.defineProperty(window, 'location', { configurable: true, value: original })
  })
})
