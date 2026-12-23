import { useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import Button from './Button'
import { useDialog } from '../../hooks/useDialog'
import { useCookieConsent } from './cookieConsentContext'

function ToggleRow({ id, title, description, checked, onChange }) {
  return (
    <div className="py-4 flex items-start justify-between gap-4" style={{ borderTop: '1px solid var(--border)' }}>
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[15px] font-bold cursor-pointer">
          {title}
        </label>
        <p className="text-[14px] mt-1 leading-snug" style={{ color: 'var(--ink-muted)' }}>
          {description}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex-shrink-0 w-12 h-7 rounded-full border-2 p-0.5 transition-colors cursor-pointer"
        style={{
          borderColor: 'var(--ink)',
          background: checked ? 'var(--fresh)' : 'var(--bg-sunk)',
        }}
      >
        <span
          className="block w-5 h-5 rounded-full transition-transform duration-150"
          style={{
            background: '#fff',
            border: '1.5px solid var(--ink)',
            transform: checked ? 'translateX(19px)' : 'translateX(0)',
          }}
        />
      </button>
    </div>
  )
}

function DialogBody({ initialOffline, initialFonts, onSave, onAcceptAll, onRejectOptional, onClose }) {
  const dialogRef = useDialog(onClose)
  const [offlineStorage, setOfflineStorage] = useState(initialOffline)
  const [externalFonts, setExternalFonts] = useState(initialFonts)

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Cookie and storage settings"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'rgba(43,33,24,0.55)' }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[14px] p-5 sm:p-6 fade-in"
        style={{
          background: 'var(--bg)',
          border: '2.5px solid var(--ink)',
          boxShadow: '0 6px 0 var(--ink)',
        }}
      >
        <div className="flex items-start gap-3 mb-3">
          <h2 className="text-[28px] flex-1 min-w-0">Cookie &amp; storage settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -mr-2 -mt-1 rounded-full hover:bg-[var(--bg-sunk)]"
          >
            <X size={20} />
          </button>
        </div>

        <p className="text-[14px] mb-4 leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
          Forage does not use advertising, marketing, or analytics cookies. Choose which optional browser
          storage and third-party fonts you allow on this device.{' '}
          <Link
            to="/privacy"
            onClick={onClose}
            className="font-semibold underline underline-offset-2"
            style={{ color: 'var(--brand)' }}
          >
            Read the privacy policy
          </Link>
        </p>

        <div className="py-4 flex items-start justify-between gap-4" style={{ borderTop: '1px solid var(--border)' }}>
          <div className="min-w-0">
            <p className="text-[15px] font-bold">Strictly necessary</p>
            <p className="text-[14px] mt-1 leading-snug" style={{ color: 'var(--ink-muted)' }}>
              Keeps you signed in and remembers this privacy choice in browser storage. Required for Forage to work.
            </p>
          </div>
          <span
            className="flex-shrink-0 text-[12px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap"
            style={{ background: 'var(--fresh-tint)', color: 'var(--fresh)', border: '1.5px solid var(--ink)' }}
          >
            Always on
          </span>
        </div>

        <ToggleRow
          id="consent-offline"
          title="Offline fridge storage"
          description="Saves a copy of your fridge and pantry staples in this browser so they open without internet. Cleared on sign-out, or immediately when switched off."
          checked={offlineStorage}
          onChange={setOfflineStorage}
        />

        <ToggleRow
          id="consent-fonts"
          title="Google Fonts"
          description="Loads Young Serif and Albert Sans from Google Fonts, which sends your IP address to Google. Switching this off uses built-in system fonts and clears cached font files."
          checked={externalFonts}
          onChange={setExternalFonts}
        />

        <div className="pt-5 flex flex-wrap gap-2" style={{ borderTop: '1px solid var(--border)' }}>
          <Button size="sm" onClick={() => onSave({ offlineStorage, externalFonts })}>
            Save settings
          </Button>
          <Button size="sm" variant="secondary" onClick={onRejectOptional}>
            Essential only
          </Button>
          <Button size="sm" variant="secondary" onClick={onAcceptAll}>
            Accept all
          </Button>
        </div>
      </div>
    </div>
  )
}

export default function CookieSettingsModal() {
  const { consent, settingsOpen, closeSettings, savePreferences, acceptAll, rejectOptional } = useCookieConsent()
  if (!settingsOpen) return null

  return (
    <DialogBody
      initialOffline={consent?.offlineStorage !== false}
      initialFonts={consent?.externalFonts !== false}
      onSave={savePreferences}
      onAcceptAll={acceptAll}
      onRejectOptional={rejectOptional}
      onClose={closeSettings}
    />
  )
}
