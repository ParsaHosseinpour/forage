import { Suspense, lazy, useState } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import Navbar from './Navbar'
import { HeaderSlotContext } from './headerSlotContext'
import { hueFor } from '../../lib/hues'
import { usePageTitle } from '../../hooks/usePageTitle'
import OfflineBanner from '../ui/OfflineBanner'
import ErrorBoundary from '../ui/ErrorBoundary'
import SyncNotifier from '../ui/SyncNotifier'
import LoadingScreen from '../ui/LoadingScreen'
import { useSyncManager } from '../../hooks/useSyncManager'
import { useRecipesPrefetch } from '../../hooks/useRecipesPrefetch'

const FridgePage       = lazy(() => import('../fridge/FridgePage'))
const RecipesPage      = lazy(() => import('../fridge/RecipesPage'))
const SharedRecipePage = lazy(() => import('../recipes/SharedRecipePage'))
const SavedPage        = lazy(() => import('../saved/SavedPage'))
const HistoryPage      = lazy(() => import('../history/HistoryPage'))
const SchedulePage     = lazy(() => import('../schedule/SchedulePage'))
const ProfilePage      = lazy(() => import('../profile/ProfilePage'))
const PrivacyPage      = lazy(() => import('../legal/PrivacyPage'))

export default function ProtectedLayout({ user }) {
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
            <Suspense fallback={<LoadingScreen subtitle="Opening your kitchen…" />}>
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
            </Suspense>
          </ErrorBoundary>
        </main>
      </HeaderSlotContext.Provider>
    </div>
  )
}
