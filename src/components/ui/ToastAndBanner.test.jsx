import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import { ToastProvider } from './Toast'
import { CookieConsentProvider } from './CookieConsent'
import CookieBanner from './CookieBanner'
import PwaUpdater from './PwaUpdater'

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => {
    const [needRefresh, setNeedRefresh] = useState(false)
    const [offlineReady, setOfflineReady] = useState(true)
    return {
      needRefresh: [needRefresh, setNeedRefresh],
      offlineReady: [offlineReady, setOfflineReady],
      updateServiceWorker: vi.fn(),
    }
  },
}))

describe('Toast + CookieBanner collision prevention', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.style.removeProperty('--cookie-banner-clearance')
  })

  it('holds the offline-ready toast until the cookie banner is dismissed, then shows it once', () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <CookieConsentProvider>
            <CookieBanner />
            <PwaUpdater />
          </CookieConsentProvider>
        </ToastProvider>
      </MemoryRouter>,
    )

    // First load: banner is visible, offline-ready toast must NOT collide on top of it.
    expect(screen.getByRole('region', { name: 'Cookie and storage choices' })).toBeInTheDocument()
    expect(screen.queryByText('Forage can now open without a connection.')).not.toBeInTheDocument()

    // Dismiss banner -> offline-ready toast appears cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(screen.queryByRole('region', { name: 'Cookie and storage choices' })).not.toBeInTheDocument()
    expect(screen.getByText('Forage can now open without a connection.')).toBeInTheDocument()
  })

  it('sets --cookie-banner-clearance while the banner is visible and resets to 0px when dismissed', () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 120,
      width: 390,
      top: 0,
      left: 0,
      right: 390,
      bottom: 120,
      x: 0,
      y: 0,
      toJSON: () => {},
    })

    try {
      render(
        <MemoryRouter>
          <ToastProvider>
            <CookieConsentProvider>
              <CookieBanner />
            </CookieConsentProvider>
          </ToastProvider>
        </MemoryRouter>,
      )

      expect(document.documentElement.style.getPropertyValue('--cookie-banner-clearance')).toBe('132px')

      fireEvent.click(screen.getByRole('button', { name: 'Essential only' }))
      expect(document.documentElement.style.getPropertyValue('--cookie-banner-clearance')).toBe('0px')
    } finally {
      rectSpy.mockRestore()
    }
  })
})
