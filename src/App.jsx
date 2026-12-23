import { useState, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import Navbar from './components/layout/Navbar'
import { HeaderSlotContext } from './components/layout/headerSlotContext'
import { hueFor } from './lib/hues'
import { usePageTitle } from './hooks/usePageTitle'
import OfflineBanner from './components/ui/OfflineBanner'
import ErrorBoundary from './components/ui/ErrorBoundary'
import SyncNotifier from './components/ui/SyncNotifier'
import { useSyncManager } from './hooks/useSyncManager'

const LandingPage       = lazy(() => import('./components/landing/LandingPage'))
const AuthPage          = lazy(() => import('./components/auth/AuthPage'))
const ResetPasswordPage = lazy(() => import('./components/auth/ResetPasswordPage'))
const FridgePage        = lazy(() => import('./components/fridge/FridgePage'))
const RecipesPage       = lazy(() => import('./components/fridge/RecipesPage'))
const SavedPage         = lazy(() => import('./components/saved/SavedPage'))
const HistoryPage       = lazy(() => import('./components/history/HistoryPage'))
const SchedulePage      = lazy(() => import('./components/schedule/SchedulePage'))
const ProfilePage       = lazy(() => import('./components/profile/ProfilePage'))

function PageSpinner() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <span className="spinner" style={{ color: 'var(--brand)', width: 24, height: 24 }} />
    </div>
  )
}

function ProtectedLayout({ user }) {
  usePageTitle()
  useSyncManager(user.id)
  const { pathname } = useLocation()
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
            <Suspense fallback={<PageSpinner />}>
              <Routes>
                <Route path="/fridge"   element={<FridgePage  user={user} />} />
                <Route path="/recipes"  element={<RecipesPage user={user} />} />
                <Route path="/saved"    element={<SavedPage   user={user} />} />
                <Route path="/history"  element={<HistoryPage  user={user} />} />
                <Route path="/schedule" element={<SchedulePage user={user} />} />
                <Route path="/profile"  element={<ProfilePage  user={user} />} />
                <Route path="*"         element={<Navigate to="/fridge" replace />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </main>
      </HeaderSlotContext.Provider>
    </div>
  )
}

export default function App() {
  const { user, loading, passwordRecovery, clearPasswordRecovery } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
        <span className="spinner" style={{ color: 'var(--brand)', width: 28, height: 28 }} />
      </div>
    )
  }

  // Supabase establishes a temporary session the moment the user clicks the
  // password-reset email link (event: PASSWORD_RECOVERY). We intercept that
  // here — regardless of which route they land on — and force the
  // "set a new password" screen before letting them into the app normally.
  if (passwordRecovery) {
    return (
      <BrowserRouter>
        <Suspense fallback={<PageSpinner />}>
          <ResetPasswordPage onComplete={clearPasswordRecovery} />
        </Suspense>
      </BrowserRouter>
    )
  }

  return (
    <BrowserRouter>
      {user
        ? <ProtectedLayout user={user} />
        : (
          <>
          <OfflineBanner />
          <Suspense fallback={<PageSpinner />}>
            <Routes>
              <Route path="/"      element={<LandingPage />} />
              {/* Forgot-password flow only ever needs the request form here;
                  the actual reset UI is the passwordRecovery branch above. */}
              <Route path="/login" element={<AuthPage />} />
              <Route path="*"      element={<Navigate to="/login" replace />} />
            </Routes>
          </Suspense>
          </>
        )
      }
    </BrowserRouter>
  )
}
