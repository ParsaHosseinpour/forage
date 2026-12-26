import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ConfigMissing from './components/ui/ConfigMissing.jsx'
import { ToastProvider } from './components/ui/Toast.jsx'
import PwaUpdater from './components/ui/PwaUpdater.jsx'
import { isSupabaseConfigured } from './lib/supabaseConfig'
import './lib/installPrompt'
import ErrorBoundary from './components/ui/ErrorBoundary.jsx'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { initConsent } from './lib/consent'
import { CookieConsentProvider } from './components/ui/CookieConsent.jsx'
import { installChunkRecovery } from './lib/chunkRecovery'

installChunkRecovery()
initConsent()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isSupabaseConfigured ? (
      <ErrorBoundary fullPage>
        <ToastProvider>
          <CookieConsentProvider>
            <App />
            <PwaUpdater />
            <Analytics />
            <SpeedInsights />
          </CookieConsentProvider>
        </ToastProvider>
      </ErrorBoundary>
    ) : (
      <ConfigMissing />
    )}
  </StrictMode>,
)

window.__FORAGE_BOOTED__ = true
