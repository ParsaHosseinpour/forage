import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PrivacyPage from './PrivacyPage'

vi.mock('../ui/cookieConsentContext', () => ({
  useCookieConsent: () => ({ openSettings: vi.fn() }),
}))

describe('PrivacyPage', () => {
  it('documents Forage Check companion app, local scan storage, nutrition cache, Turnstile, and Open Food Facts', () => {
    render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    )

    expect(screen.getByText('Last updated December 27, 2026')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: /forage check/i })).toBeInTheDocument()
    expect(screen.getByText(/product_nutrition_cache/i)).toBeInTheDocument()
    expect(screen.getByText(/no ads, no trackers, no third-party analytics/i)).toBeInTheDocument()
    expect(screen.getByText(/cloudflare turnstile/i)).toBeInTheDocument()
    expect(screen.getAllByText(/open food facts/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/always check the physical package for allergies and dietary needs/i).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: /forage check/i })[0]).toHaveAttribute('href', 'https://check.forages.cv')
    expect(screen.getByText(/pingjar/i)).toBeInTheDocument()
    expect(screen.getByText(/forages\.cv\/api\/health/i)).toBeInTheDocument()
    expect(screen.getByText(/share forage’s database, supabase project, auth accounts, or user data/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /public status page/i })).toHaveAttribute('href', 'https://pingjar.vercel.app/status/forage')
  })
})
