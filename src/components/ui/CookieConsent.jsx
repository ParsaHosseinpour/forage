import { useState, useCallback, useMemo, useSyncExternalStore } from 'react'
import { readConsent, saveConsent, subscribeConsent } from '../../lib/consent'
import { CookieConsentContext } from './cookieConsentContext'

// useSyncExternalStore needs a referentially stable snapshot while storage is unchanged.
let lastRaw = null
let lastParsed = null
function getConsentSnapshot() {
  let raw
  try { raw = localStorage.getItem('forage:v1:consent') } catch { raw = null }
  if (raw !== lastRaw) {
    lastRaw = raw
    lastParsed = readConsent()
  }
  return lastParsed
}

export function CookieConsentProvider({ children }) {
  const consent = useSyncExternalStore(subscribeConsent, getConsentSnapshot, () => null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const openSettings = useCallback(() => setSettingsOpen(true), [])
  const closeSettings = useCallback(() => setSettingsOpen(false), [])

  const acceptAll = useCallback(() => {
    saveConsent({ offlineStorage: true, externalFonts: true })
    setSettingsOpen(false)
  }, [])

  const rejectOptional = useCallback(() => {
    saveConsent({ offlineStorage: false, externalFonts: false })
    setSettingsOpen(false)
  }, [])

  const savePreferences = useCallback((prefs) => {
    saveConsent(prefs)
    setSettingsOpen(false)
  }, [])

  const value = useMemo(() => ({
    consent,
    settingsOpen,
    openSettings,
    closeSettings,
    acceptAll,
    rejectOptional,
    savePreferences,
  }), [consent, settingsOpen, openSettings, closeSettings, acceptAll, rejectOptional, savePreferences])

  return (
    <CookieConsentContext.Provider value={value}>
      {children}
    </CookieConsentContext.Provider>
  )
}
