import { useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import LandingPage from './components/landing/LandingPage'
import AuthPage from './components/auth/AuthPage'
import ResetPasswordPage from './components/auth/ResetPasswordPage'
import FridgePage from './components/fridge/FridgePage'
import RecipesPage from './components/fridge/RecipesPage'
import SavedPage from './components/saved/SavedPage'
import HistoryPage from './components/history/HistoryPage'
import SchedulePage from './components/schedule/SchedulePage'
import ProfilePage from './components/profile/ProfilePage'
import PrivacyPage from './components/legal/PrivacyPage'
import Navbar from './components/layout/Navbar'
import { HeaderSlotContext } from './components/layout/headerSlotContext'
import { hueFor } from './lib/hues'
import { usePageTitle } from './hooks/usePageTitle'
import OfflineBanner from './components/ui/OfflineBanner'
import ErrorBoundary from './components/ui/ErrorBoundary'
import SyncNotifier from './components/ui/SyncNotifier'
import CookieBanner from './components/ui/CookieBanner'
import CookieSettingsModal from './components/ui/CookieSettingsModal'
import { useSyncManager } from './hooks/useSyncManager'
import { useRecipesPrefetch } from './hooks/useRecipesPrefetch'
import LoadingScreen from './components/ui/LoadingScreen'
import SharedRecipePage from './components/recipes/SharedRecipePage'
import OAuthConsentPage from './components/auth/OAuthConsentPage'

function ProtectedLayout({ user }) {
  usePageTitle()
  useSyncManager(user.id)
  const { pathname } = useLocation()
  useRecipesPrefetch(user, { activePath: pathname })
  const { hue, ink } = hueFor(pathname)
  const [slot, setSlot] = useState(null)

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)', '--hue': hue, '--hue-ink': ink }}>
      <HeaderSlotContext.Provider value={slot}>
        <Navbar user={user} />
        <OfflineBanner userId={user.id} />
        <SyncNotifier />
        <div ref={setSlot} />
        <main className="pb-24 md:pb-0">
          <ErrorBoundary resetKey={pathname}>
            <Routes>
              <Route path="/fridge"   element={<FridgePage  user={user} />} />
              <Route path="/recipes"  element={<RecipesPage user={user} />} />
              <Route path="/r/:id"    element={<SharedRecipePage user={user} />} />
              <Route path="/saved"    element={<SavedPage   user={user} />} />
              <Route path="/history"  element={<HistoryPage  user={user} />} />
              <Route path="/schedule" element={<SchedulePage user={user} />} />
              <Route path="/profile"  element={<ProfilePage  user={user} />} />
              <Route path="/privacy"  element={<PrivacyPage  user={user} />} />
              <Route path="*"         element={<Navigate to="/fridge" replace />} />
            </Routes>
          </ErrorBoundary>
        </main>
      </HeaderSlotContext.Provider>
    </div>
  )
}

export default function App() {
  const { user, loading, passwordRecovery, clearPasswordRecovery } = useAuth()

  if (loading) {
    return <LoadingScreen subtitle="Opening your kitchen…" />
  }

  // Supabase establishes a temporary session the moment the user clicks the
  // password-reset email link (event: PASSWORD_RECOVERY). We intercept that
  // here — regardless of which route they land on — and force the
  // "set a new password" screen before letting them into the app normally.
  if (passwordRecovery) {
    return (
      <BrowserRouter>
        <ResetPasswordPage onComplete={clearPasswordRecovery} />
      </BrowserRouter>
    )
  }

  return (
    <BrowserRouter>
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
      <CookieBanner hasBottomNav={Boolean(user)} />
      <CookieSettingsModal />
    </BrowserRouter>
  )
}
