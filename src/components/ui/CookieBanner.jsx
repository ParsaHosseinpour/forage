import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import Button from './Button'
import { useCookieConsent } from './cookieConsentContext'

const CLEARANCE_VAR = '--cookie-banner-clearance'

/**
 * Unobtrusive banner shown until the visitor picks a storage preference.
 * Publishes `--cookie-banner-clearance` on `:root` so toasts always stack
 * cleanly above the banner on both mobile and desktop viewports.
 */
export default function CookieBanner({ hasBottomNav = false }) {
  const { consent, settingsOpen, acceptAll, rejectOptional, openSettings } = useCookieConsent()
  const bannerRef = useRef(null)
  const visible = consent === null && !settingsOpen

  useEffect(() => {
    const root = document.documentElement
    if (!visible || !bannerRef.current) {
      root.style.setProperty(CLEARANCE_VAR, '0px')
      return undefined
    }

    const update = () => {
      const el = bannerRef.current
      if (!el) return
      const height = Math.ceil(el.getBoundingClientRect().height || 0)
      const baseBottom = hasBottomNav ? 65 : 0
      root.style.setProperty(CLEARANCE_VAR, `${baseBottom + height + 12}px`)
    }

    update()
    let observer
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update)
      observer.observe(bannerRef.current)
    }
    window.addEventListener('resize', update)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
      root.style.setProperty(CLEARANCE_VAR, '0px')
    }
  }, [visible, hasBottomNav])

  if (!visible) return null

  return (
    <>
      <div
        aria-hidden="true"
        className={hasBottomNav ? 'h-28 md:h-[72px]' : 'h-32 sm:h-[72px]'}
      />
      <div
        ref={bannerRef}
        role="region"
        aria-label="Cookie and storage choices"
        className={`fixed left-0 right-0 z-40 px-4 py-3 sm:px-6 sm:py-3.5 border-t-[2.5px] fade-in ${
          hasBottomNav
            ? 'bottom-[calc(4.05rem+env(safe-area-inset-bottom,0px))] md:bottom-0'
            : 'bottom-0'
        }`}
        style={{
          background: 'var(--bg)',
          borderColor: 'var(--ink)',
        }}
      >
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-6">
          <p className="text-[13px] sm:text-[14px] leading-snug" style={{ color: 'var(--ink)' }}>
            Forage uses browser storage to keep you signed in and let your fridge work offline.
            No ad or analytics cookies.{' '}
            <Link to="/privacy" className="font-semibold underline underline-offset-2 whitespace-nowrap" style={{ color: 'var(--brand)' }}>
              Privacy policy
            </Link>
          </p>
          <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
            <Button size="sm" onClick={acceptAll}>Accept all</Button>
            <Button size="sm" variant="secondary" onClick={rejectOptional}>Essential only</Button>
            <button
              type="button"
              onClick={openSettings}
              className="px-2 py-1.5 text-[13px] font-semibold underline underline-offset-2 whitespace-nowrap"
              style={{ color: 'var(--ink-muted)' }}
            >
              Cookie settings
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
