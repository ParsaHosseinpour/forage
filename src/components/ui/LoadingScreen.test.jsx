import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import LoadingScreen, { LoadingMoreIndicator } from './LoadingScreen'

describe('LoadingScreen', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders the full-page Forage loading screen with status role', () => {
    render(<LoadingScreen subtitle="Opening your kitchen…" />)
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText('Forage')).toBeInTheDocument()
    expect(screen.getByText('Opening your kitchen…')).toBeInTheDocument()
  })

  it('renders the inline recipe loading banner and cycles produce cleanly', () => {
    render(<LoadingScreen variant="inline" subtitle="Checking 6 ingredients across our recipes" />)
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText('Matching recipes to your fridge…')).toBeInTheDocument()
    expect(screen.getByText('Checking 6 ingredients across our recipes')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(1150)
    })
    expect(screen.getByText('Matching recipes to your fridge…')).toBeInTheDocument()
  })

  it('renders LoadingMoreIndicator with custom label', () => {
    render(<LoadingMoreIndicator label="Preparing the next 24 recipes…" />)
    expect(screen.getByRole('status')).toHaveTextContent('Preparing the next 24 recipes…')
  })
})
