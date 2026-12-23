import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  getFridgeItems,
  addFridgeItem,
  deleteFridgeItem,
  updateFridgeItem,
} from '../lib/supabase'
import { planAdd } from '../lib/fridgePlan'
import { applyOps, enqueue, readOutbox, readCache, writeCache, newId, subscribeOutbox } from '../lib/outbox'
import { isRetryable } from '../lib/syncEngine'
import { SYNCED_EVENT } from './useSyncManager'

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/**
 * The fridge. Online it talks to the server directly. Offline (or when a request
 * fails because the network is down) changes are queued and shown at once, and
 * the sync manager replays them on reconnect. What you see is always the last
 * known server data with queued changes applied on top.
 */
export function useFridge(userId) {
  const cached = useMemo(() => readCache(userId, 'fridge'), [userId])
  const [snapshot, setSnapshot] = useState(() => cached?.data ?? [])
  const [ops, setOps]           = useState(() => readOutbox(userId))
  const [loading, setLoading]   = useState(() => !cached)
  const [error, setError]       = useState(null)
  const [savedAt, setSavedAt]   = useState(null)     // set while showing a saved copy, not live data
  const snapshotRef = useRef(snapshot)

  const commit = useCallback((next) => {
    snapshotRef.current = next
    setSnapshot(next)
    writeCache(userId, 'fridge', next)
  }, [userId])

  // Keep the queue in step with storage (this tab and others).
  useEffect(() => {
    const sync = () => setOps(readOutbox(userId))
    sync()
    return subscribeOutbox(sync)
  }, [userId])

  const load = useCallback(async () => {
    if (!userId) return
    if (!readCache(userId, 'fridge')) setLoading(true)
    const { data, error } = await getFridgeItems(userId)
    if (error) {
      const hit = readCache(userId, 'fridge')
      if (hit) { snapshotRef.current = hit.data; setSnapshot(hit.data); setSavedAt(hit.savedAt); setError(null) }
      else setError(error.message)
    } else {
      commit(data ?? [])
      setSavedAt(null)
      setError(null)
    }
    setLoading(false)
  }, [userId, commit])

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    getFridgeItems(userId).then(({ data, error }) => {
      if (cancelled) return
      if (error) {
        const hit = readCache(userId, 'fridge')
        if (hit) { snapshotRef.current = hit.data; setSnapshot(hit.data); setSavedAt(hit.savedAt); setError(null) }
        else setError(error.message)
      } else {
        commit(data ?? [])
        setSavedAt(null)
        setError(null)
      }
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [userId, commit])

  // Refresh when the connection returns or the sync manager has pushed changes.
  useEffect(() => {
    window.addEventListener('online', load)
    window.addEventListener(SYNCED_EVENT, load)
    return () => {
      window.removeEventListener('online', load)
      window.removeEventListener(SYNCED_EVENT, load)
    }
  }, [load])

  const items = useMemo(
    () => applyOps(snapshot, ops.filter(o => o.type.startsWith('fridge/'))),
    [snapshot, ops],
  )

  // Changes go straight to the server only when nothing is waiting in the queue,
  // so they can never overtake an earlier offline change.
  const canGoDirect = () => !isOffline() && readOutbox(userId).length === 0

  /**
   * Smart add: merge into an existing row for the same ingredient when the
   * units are compatible, otherwise insert. The decision lives in planAdd so
   * online and offline behave identically.
   */
  const add = async (input) => {
    const plan = planAdd(input, items)
    if (plan.kind === 'merge') return update(plan.id, plan.patch)

    const id = newId()               // the row keeps this id, so a retry can never duplicate it
    if (canGoDirect()) {
      const { data, error } = await addFridgeItem({ id, user_id: userId, ...plan.row })
      if (!error) { commit([data, ...snapshotRef.current]); return data }
      if (!isRetryable(error)) throw new Error(error.message)
    }
    enqueue(userId, { type: 'fridge/insert', id, row: plan.row })
    return { id, user_id: userId, ...plan.row, _pending: true }
  }

  const remove = async (id) => {
    if (canGoDirect()) {
      const { error } = await deleteFridgeItem(id)
      if (!error) { commit(snapshotRef.current.filter(i => i.id !== id)); return }
      if (!isRetryable(error)) throw new Error(error.message)
    }
    enqueue(userId, { type: 'fridge/delete', id })
  }

  const update = async (id, updates) => {
    if (canGoDirect()) {
      const { data, error } = await updateFridgeItem(id, updates)
      if (!error) { commit(snapshotRef.current.map(i => (i.id === id ? data : i))); return data }
      if (!isRetryable(error)) throw new Error(error.message)
    }
    enqueue(userId, { type: 'fridge/update', id, patch: updates })
    return { ...items.find(i => i.id === id), ...updates, _pending: true }
  }

  return {
    items, loading, error, add, remove, update, reload: load,
    fromCache: savedAt !== null,
    savedAt,
    pending: ops.filter(o => o.type.startsWith('fridge/')).length,
  }
}
