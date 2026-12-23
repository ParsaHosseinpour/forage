import { Link } from 'react-router-dom'
import Button from './Button'
import { useCookieConsent } from './cookieConsentContext'

/**
 * Unobtrusive banner shown until the visitor picks a storage preference.
 * On desktop it sits bottom-left so toasts at bottom-right never collide with it.
 */
export default function CookieBanner({ hasBottomNav = false }) {
  const { consent, settingsOpen, acceptAll, rejectOptional, openSettings } = useCookieConsent()
  if (consent !== null || settingsOpen) return null

  return (
    <>
      <div
        aria-hidden="true"
        className={hasBottomNav ? 'h-28 md:h-[72px]' : 'h-32 sm:h-[72px]'}
      />
      <div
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
