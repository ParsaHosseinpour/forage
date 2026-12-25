import { useState } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import Navbar from './Navbar'
import { HeaderSlotContext } from './headerSlotContext'
import { hueFor } from '../../lib/hues'
import { usePageTitle } from '../../hooks/usePageTitle'
import OfflineBanner from '../ui/OfflineBanner'
import ErrorBoundary from '../ui/ErrorBoundary'
import SyncNotifier from '../ui/SyncNotifier'
import { useSyncManager } from '../../hooks/useSyncManager'
import { useRecipesPrefetch } from '../../hooks/useRecipesPrefetch'
import FridgePage from '../fridge/FridgePage'
import RecipesPage from '../fridge/RecipesPage'
import SharedRecipePage from '../recipes/SharedRecipePage'
import SavedPage from '../saved/SavedPage'
import HistoryPage from '../history/HistoryPage'
import SchedulePage from '../schedule/SchedulePage'
import ProfilePage from '../profile/ProfilePage'
import PrivacyPage from '../legal/PrivacyPage'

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
