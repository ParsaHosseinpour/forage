import { signOut } from './supabase'
import { pendingCount } from './outbox'
import { clearRecipesViewCache } from './recipesViewCache'

/**
 * Sign out, but never silently throw away changes that have not synced yet.
 * (Signing out clears the offline data stored for the account.)
 */
export function signOutWithGuard(userId) {
  const n = pendingCount(userId)
  if (n > 0) {
    const plural = n !== 1
    const ok = window.confirm(
      `You have ${n} change${plural ? 's' : ''} that ${plural ? 'have' : 'has'} not synced yet. ` +
      `Signing out will discard ${plural ? 'them' : 'it'}. Sign out anyway?`,
    )
    if (!ok) return Promise.resolve()
  }
  clearRecipesViewCache(userId)
  return signOut()
}
