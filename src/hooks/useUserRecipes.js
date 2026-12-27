import { useState, useEffect, useCallback } from 'react'
import {
  getUserRecipes,
  insertUserRecipe,
  updateUserRecipe,
  deleteUserRecipe,
} from '../lib/supabase'

/**
 * Manages the signed-in user's private imported recipes (`public.user_recipes`).
 * Protected by Supabase RLS (`auth.uid() = user_id`); never mixed with public catalog.
 */
export function useUserRecipes(userId) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(Boolean(userId))
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setError('')
    try {
      const { data, error: err } = await getUserRecipes(userId)
      if (err) {
        setError(err.message || 'Could not load imported recipes.')
      } else {
        setRows(data ?? [])
      }
    } catch {
      // Offline or aborted — fail quietly so SavedPage stays usable.
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    getUserRecipes(userId)
      .then(({ data, error: err }) => {
        if (cancelled) return
        if (err) setError(err.message || 'Could not load imported recipes.')
        else setRows(data ?? [])
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [userId])

  const add = useCallback(async (payload) => {
    if (!userId) throw new Error('Please sign in to save imported recipes.')
    const { data, error: err } = await insertUserRecipe(userId, payload)
    if (err) throw new Error(err.message || 'Could not save imported recipe.')
    setRows((prev) => [data, ...prev])
    return data
  }, [userId])

  const update = useCallback(async (id, updates) => {
    const { data, error: err } = await updateUserRecipe(id, updates)
    if (err) throw new Error(err.message || 'Could not update imported recipe.')
    setRows((prev) => prev.map((r) => (r.id === id ? data : r)))
    return data
  }, [])

  const remove = useCallback(async (id) => {
    const { error: err } = await deleteUserRecipe(id)
    if (err) throw new Error(err.message || 'Could not delete imported recipe.')
    setRows((prev) => prev.filter((r) => r.id !== id))
  }, [])

  return { rows, loading, error, add, update, remove, reload: load }
}
