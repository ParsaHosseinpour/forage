import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { applyRouteSeo } from './lib/seo'
import LandingPage from './components/landing/LandingPage'
import OfflineBanner from './components/ui/OfflineBanner'
import CookieBanner from './components/ui/CookieBanner'
import LoadingScreen from './components/ui/LoadingScreen'
import { useCookieConsent } from './components/ui/cookieConsentContext'

const ProtectedLayout    = lazy(() => import('./components/layout/ProtectedLayout'))
const AuthPage           = lazy(() => import('./components/auth/AuthPage'))
const ResetPasswordPage  = lazy(() => import('./components/auth/ResetPasswordPage'))
const SharedRecipePage   = lazy(() => import('./components/recipes/SharedRecipePage'))
const PrivacyPage        = lazy(() => import('./components/legal/PrivacyPage'))
const OAuthConsentPage   = lazy(() => import('./components/auth/OAuthConsentPage'))
const CookieSettingsModal = lazy(() => import('./components/ui/CookieSettingsModal'))

function LazyCookieSettingsModal() {
  const { settingsOpen } = useCookieConsent()
  if (!settingsOpen) return null
  return (
    <Suspense fallback={null}>
      <CookieSettingsModal />
    </Suspense>
  )
}

function AppRoutes() {
  const { pathname } = useLocation()
  const { user, loading, passwordRecovery, clearPasswordRecovery } = useAuth(pathname)

  useEffect(() => {
    applyRouteSeo(passwordRecovery ? '/reset-password' : pathname)
  }, [pathname, passwordRecovery])

  if (loading) {
    return <LoadingScreen subtitle="Opening your kitchen…" />
  }

  // Supabase establishes a temporary session the moment the user clicks the
  // password-reset email link (event: PASSWORD_RECOVERY). We intercept that
  // here — regardless of which route they land on — and force the
  // "set a new password" screen before letting them into the app normally.
  if (passwordRecovery) {
    return (
      <Suspense fallback={<LoadingScreen subtitle="Opening your kitchen…" />}>
        <ResetPasswordPage onComplete={clearPasswordRecovery} />
      </Suspense>
    )
  }

  return (
    <>
      <Suspense fallback={<LoadingScreen subtitle="Opening your kitchen…" />}>
        <Routes>
          <Route path="/oauth/consent" element={<OAuthConsentPage user={user} />} />
          <Route
            path="*"
            element={
              user
                ? <ProtectedLayout user={user} />
                : (
                  <>
                    <OfflineBanner />
                    <Routes>
                      <Route path="/"        element={<LandingPage />} />
                      {/* Forgot-password flow only ever needs the request form here;
                          the actual reset UI is the passwordRecovery branch above. */}
                      <Route path="/login"   element={<AuthPage />} />
                      <Route path="/r/:id"   element={<SharedRecipePage user={null} />} />
                      <Route path="/privacy" element={<PrivacyPage />} />
                      <Route path="*"        element={<Navigate to="/login" replace />} />
                    </Routes>
                  </>
                )
            }
          />
        </Routes>
      </Suspense>
      <CookieBanner hasBottomNav={Boolean(user)} />
      <LazyCookieSettingsModal />
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
