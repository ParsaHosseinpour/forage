import { useEffect } from 'react'
import { readOutbox, subscribeOutbox } from '../lib/outbox'
import { flushOutbox } from '../lib/syncEngine'
import { syncApi } from '../lib/syncApi'

/** Fired on `window` after queued changes were pushed, so screens refresh from the server. */
export const SYNCED_EVENT = 'forage:synced'

const RETRY_MS = 20000

/**
 * Runs once for the whole signed-in app. Replays queued offline changes when the
 * app opens, when the connection returns, when something new is queued while
 * online, and on a timer after a failed attempt.
 */
export function useSyncManager(userId) {
  useEffect(() => {
    if (!userId) return undefined
    let timer = null
    let running = false
    let stopped = false

    const run = async () => {
      clearTimeout(timer)
      if (running || stopped) return
      if (navigator.onLine === false || readOutbox(userId).length === 0) return
      running = true
      try {
        const result = await flushOutbox({ userId, api: syncApi })
        if (result.done || result.dropped) {
          window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail: result }))
        }
        if (result.stopped === 'network' && !stopped) timer = setTimeout(run, RETRY_MS)
      } finally {
        running = false
      }
    }

    run()
    window.addEventListener('online', run)
    const off = subscribeOutbox(run)
    return () => {
      stopped = true
      clearTimeout(timer)
      window.removeEventListener('online', run)
      off()
    }
  }, [userId])
}
