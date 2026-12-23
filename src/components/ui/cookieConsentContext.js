import { createContext, useContext } from 'react'

export const CookieConsentContext = createContext(null)

export function useCookieConsent() {
  const ctx = useContext(CookieConsentContext)
  if (!ctx) throw new Error('useCookieConsent must be used inside <CookieConsentProvider>')
  return ctx
}
