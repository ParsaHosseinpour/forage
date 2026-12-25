import { useEffect, useRef } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useToast } from './toastContext'
import { useCookieConsent } from './cookieConsentContext'

/**
 * Registers the service worker (production builds only) and tells people when
 * a new version is ready, instead of swapping code under them.
 *
 * Waits to show the one-time "ready offline" toast until the visitor has
 * dismissed the Cookie & Storage banner so first mobile load never stacks two
 * bottom overlays on top of each other.
 */
export default function PwaUpdater() {
  const toast = useToast()
  const { consent, settingsOpen } = useCookieConsent()
  const shownOfflineRef = useRef(false)
  const {
    needRefresh:  [needRefresh],
    offlineReady: [offlineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Look for a new version hourly while the app stays open.
      if (registration) setInterval(() => registration.update(), 60 * 60 * 1000)
    },
  })

  useEffect(() => {
    if (needRefresh) {
      toast({
        message: 'A new version of Forage is ready.',
        duration: 0,
        action: { label: 'Reload', onClick: () => updateServiceWorker(true) },
      })
    }
  }, [needRefresh, toast, updateServiceWorker])

  useEffect(() => {
    if (!offlineReady || shownOfflineRef.current) return
    if (consent === null || settingsOpen) return
    shownOfflineRef.current = true
    toast({ type: 'success', message: 'Forage can now open without a connection.', duration: 6000 })
  }, [offlineReady, consent, settingsOpen, toast])

  return null
}
