import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import { useSyncStatus } from '../../hooks/useSyncStatus'

const plural = (n, word) => `${n} ${word}${n !== 1 ? 's' : ''}`

/**
 * A slim bar shown while the connection is down, or while offline changes are
 * still waiting to be sent. Pass `userId` inside the signed-in app.
 */
export default function OfflineBanner({ userId }) {
  const online = useOnlineStatus()
  const { pending, syncing } = useSyncStatus(userId)
  if (online && pending === 0) return null

  let text
  if (!online && pending > 0) text = `You’re offline. ${plural(pending, 'change')} will sync when you reconnect.`
  else if (!online && userId) text = 'You’re offline. You can still view and edit your fridge and staples, and changes sync when you reconnect. Everything else needs a connection.'
  else if (!online)           text = 'You’re offline. You can look around, but nothing can be saved until you reconnect.'
  else if (syncing)           text = `Syncing ${plural(pending, 'change')}…`
  else                        text = `${plural(pending, 'change')} waiting to sync.`

  return (
    <div
      role="status"
      className="px-5 py-2 text-center text-[14px] font-semibold"
      style={{ background: 'var(--carrot-tint)', color: 'var(--ink)', borderBottom: '1.5px solid var(--ink)' }}
    >
      {text}
    </div>
  )
}
