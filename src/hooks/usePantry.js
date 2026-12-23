import { useState, useEffect, useCallback, useMemo } from 'react'
import { getPantryStaples, setPantryStaples } from '../lib/supabase'
import { applyStaples, enqueue, readOutbox, readCache, writeCache, subscribeOutbox } from '../lib/outbox'
import { isRetryable } from '../lib/syncEngine'
import { SYNCED_EVENT } from './useSyncManager'

export const DEFAULT_STAPLES = [
  'salt', 'black pepper', 'olive oil', 'vegetable oil', 'butter',
  'water', 'sugar', 'flour', 'garlic', 'onion', 'eggs', 'milk',
  'soy sauce', 'vinegar', 'lemon juice', 'baking powder',
]

// Always coerce DB response to a plain array: guards against null,
// undefined, or unexpected Supabase response shapes.
const toArray = (val) => (Array.isArray(val) ? val : [])

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/** Pantry staples, with the same offline behaviour as the fridge. */
export function usePantry(userId) {
  const cached = useMemo(() => readCache(userId, 'pantry'), [userId])
  const [snapshot, setSnapshot] = useState(() => toArray(cached?.data))
  const [ops, setOps]           = useState(() => readOutbox(userId))
  const [loading, setLoading]   = useState(() => Boolean(userId) && !cached)

  useEffect(() => {
    const sync = () => setOps(readOutbox(userId))
    sync()
    return subscribeOutbox(sync)
  }, [userId])

  const load = useCallback(async () => {
    if (!userId) { setLoading(false); return }
    const { data, error } = await getPantryStaples(userId)
    if (!error) {                       // a failed read keeps what we have, it does not mean "no staples"
      const list = toArray(data)
      setSnapshot(list)
      writeCache(userId, 'pantry', list)
    }
    setLoading(false)
  }, [userId])

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    getPantryStaples(userId).then(({ data, error }) => {
      if (cancelled) return
      if (!error) {                       // a failed read keeps what we have, it does not mean "no staples"
        const list = toArray(data)
        setSnapshot(list)
        writeCache(userId, 'pantry', list)
      }
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [userId])

  useEffect(() => {
    window.addEventListener('online', load)
    window.addEventListener(SYNCED_EVENT, load)
    return () => {
      window.removeEventListener('online', load)
      window.removeEventListener(SYNCED_EVENT, load)
    }
  }, [load])

  const staples = useMemo(() => toArray(applyStaples(snapshot, ops)), [snapshot, ops])

  const toggle = useCallback(async (name) => {
    const next = staples.includes(name) ? staples.filter(s => s !== name) : [...staples, name]
    if (!isOffline() && readOutbox(userId).length === 0) {
      const { error } = await setPantryStaples(userId, next)
      if (!error) { setSnapshot(next); writeCache(userId, 'pantry', next); return }
      if (!isRetryable(error)) { console.error(error); return }
    }
    enqueue(userId, { type: 'pantry/set', staples: next })
  }, [userId, staples])

  // Safe guard: never calls .includes on a non-array
  const isActive = useCallback((name) => staples.includes(name), [staples])

  return { staples, loading, toggle, isActive }
}
