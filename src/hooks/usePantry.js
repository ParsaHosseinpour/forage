import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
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
  const snapshotRef = useRef(snapshot)
  const writeChainRef = useRef(Promise.resolve())

  const commit = useCallback((list) => {
    snapshotRef.current = list
    setSnapshot(list)
    writeCache(userId, 'pantry', list)
  }, [userId])

  useEffect(() => {
    const sync = () => setOps(readOutbox(userId))
    sync()
    return subscribeOutbox(sync)
  }, [userId])

  const load = useCallback(async () => {
    if (!userId) { setLoading(false); return }
    const { data, error } = await getPantryStaples(userId)
    if (!error) {                       // a failed read keeps what we have, it does not mean "no staples"
      commit(toArray(data))
    }
    setLoading(false)
  }, [userId, commit])

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    getPantryStaples(userId).then(({ data, error }) => {
      if (cancelled) return
      if (!error) {                       // a failed read keeps what we have, it does not mean "no staples"
        commit(toArray(data))
      }
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [userId, commit])

  useEffect(() => {
    window.addEventListener('online', load)
    window.addEventListener(SYNCED_EVENT, load)
    return () => {
      window.removeEventListener('online', load)
      window.removeEventListener(SYNCED_EVENT, load)
    }
  }, [load])

  const staples = useMemo(() => toArray(applyStaples(snapshot, ops)), [snapshot, ops])

  const toggle = useCallback((name) => {
    const runToggle = async () => {
      const current = toArray(applyStaples(snapshotRef.current, readOutbox(userId)))
      const next = current.includes(name) ? current.filter(s => s !== name) : [...current, name]
      if (!isOffline() && readOutbox(userId).length === 0) {
        const { error } = await setPantryStaples(userId, next)
        if (!error) { commit(next); return }
        if (!isRetryable(error)) { console.error(error); return }
      }
      enqueue(userId, { type: 'pantry/set', staples: next })
    }
    const task = writeChainRef.current.then(runToggle, runToggle)
    writeChainRef.current = task.catch(() => {})
    return task
  }, [userId, commit])

  // Safe guard: never calls .includes on a non-array
  const isActive = useCallback((name) => staples.includes(name), [staples])

  return { staples, loading, toggle, isActive }
}
