import { useEffect } from 'react'
import { useToast } from './toastContext'
import { onSyncDropped } from '../../lib/syncEngine'
import { SYNCED_EVENT } from '../../hooks/useSyncManager'

/** Tells the person when offline changes landed, or when one had to be discarded. */
export default function SyncNotifier() {
  const toast = useToast()

  useEffect(() => {
    const onSynced = (e) => {
      const { done = 0 } = e.detail ?? {}
      if (done > 0) toast({ type: 'success', message: `${done} offline change${done !== 1 ? 's' : ''} synced.`, duration: 3500 })
    }
    window.addEventListener(SYNCED_EVENT, onSynced)
    const off = onSyncDropped((op) => {
      const what = op.row?.name ?? op.patch?.name ?? 'an item'
      toast({ type: 'error', message: `Couldn’t sync your change to ${what}, so it was discarded.`, duration: 6000 })
    })
    return () => { window.removeEventListener(SYNCED_EVENT, onSynced); off() }
  }, [toast])

  return null
}
