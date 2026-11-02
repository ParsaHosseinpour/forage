import { useSyncExternalStore } from 'react'
import { pendingCount, subscribeOutbox } from '../lib/outbox'
import { isSyncing, subscribeSync } from '../lib/syncEngine'

/** How many changes are waiting to sync, and whether a sync is running. */
export function useSyncStatus(userId) {
  const pending = useSyncExternalStore(subscribeOutbox, () => pendingCount(userId), () => 0)
  const syncing = useSyncExternalStore(subscribeSync, isSyncing, () => false)
  return { pending, syncing }
}
