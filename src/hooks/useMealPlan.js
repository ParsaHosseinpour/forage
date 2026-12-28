import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { getMealPlan, getMealPlanRange, addMealPlanSlot, deleteMealPlanSlot } from '../lib/supabase'
import { readCache, writeCache } from '../lib/outbox'

const PLANNER_CACHE_NAME = 'planner'
const MAX_CACHED_WEEKS = 8
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/** Keep only the lightweight slot + recipe metadata needed to render the planner offline. */
export function slimMealPlanSlot(slot) {
  const r = slot?.recipe_json ?? {}
  return {
    id: slot.id,
    user_id: slot.user_id,
    week_start: slot.week_start,
    slot_day: slot.slot_day,
    slot_type: slot.slot_type,
    recipe_id: slot.recipe_id,
    recipe_json: {
      id: r.id ?? slot.recipe_id ?? null,
      title: r.title ?? 'Recipe',
      image: r.image ?? null,
      readyInMinutes: r.readyInMinutes ?? null,
      servings: r.servings ?? null,
      cuisine: r.cuisine ?? null,
    },
  }
}

export function readPlannerWeekCache(userId, weekStart) {
  if (!userId || !weekStart) return null
  const hit = readCache(userId, PLANNER_CACHE_NAME)
  const entry = hit?.data?.weeks?.[weekStart]
  if (!entry || !Array.isArray(entry.slots)) return null
  return { slots: entry.slots, savedAt: entry.savedAt ?? hit.savedAt ?? null }
}

export function writePlannerWeekCache(userId, weekStart, slots) {
  if (!userId || !weekStart) return false
  const prevWeeks = readCache(userId, PLANNER_CACHE_NAME)?.data?.weeks ?? {}
  const nextWeeks = {
    ...prevWeeks,
    [weekStart]: {
      slots: (slots ?? []).map(slimMealPlanSlot),
      savedAt: Date.now(),
    },
  }
  const trimmed = Object.fromEntries(
    Object.entries(nextWeeks)
      .sort((a, b) => (b[1]?.savedAt ?? 0) - (a[1]?.savedAt ?? 0))
      .slice(0, MAX_CACHED_WEEKS),
  )
  return writeCache(userId, PLANNER_CACHE_NAME, { weeks: trimmed })
}

export function clearPlannerWeekCache(userId, weekStart) {
  if (!userId || !weekStart) return
  const prevWeeks = readCache(userId, PLANNER_CACHE_NAME)?.data?.weeks
  if (!prevWeeks || !(weekStart in prevWeeks)) return
  const nextWeeks = { ...prevWeeks }
  delete nextWeeks[weekStart]
  writeCache(userId, PLANNER_CACHE_NAME, { weeks: nextWeeks })
}

/**
 * ISO date string (YYYY-MM-DD) for Monday of the week containing `date`.
 * Uses LOCAL calendar date to avoid UTC-offset timezone bugs.
 */
export function getMondayOf(date = new Date()) {
  const d   = new Date(date)
  const day = d.getDay()                // 0=Sun, 1=Mon … 6=Sat
  const diff = day === 0 ? -6 : 1 - day // how many days back to Monday
  d.setDate(d.getDate() + diff)
  // Format as YYYY-MM-DD using LOCAL date parts (not UTC)
  const y  = d.getFullYear()
  const m  = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

function toISO(d) {
  const y  = d.getFullYear()
  const m  = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

/** Parse a YYYY-MM-DD string into a local Date object (avoids UTC-midnight offset) */
export function parseLocalDate(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** ISO date `days` days after the given ISO date (local calendar). */
export function shiftWeek(iso, days) {
  const d = parseLocalDate(iso)
  d.setDate(d.getDate() + days)
  return toISO(d)
}

const shortDate = (d) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/** "Tue 21 Oct" for a planned slot (week start + day index). */
export function plannedDate(weekStart, slotDay) {
  return shortDate(parseLocalDate(shiftWeek(weekStart, slotDay)))
}

/** "27 Oct" style label for a Monday ISO date. */
export function dayMonth(iso) {
  return parseLocalDate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** "this week", "next week", "in 3 weeks" (offset is weeks from the current one). */
export function weekPhrase(offset) {
  return offset === 0 ? 'this week' : offset === 1 ? 'next week' : `in ${offset} weeks`
}

export const DAY_NAMES  = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const SLOT_TYPES = ['breakfast', 'lunch', 'dinner', 'snack']

/**
 * Everything planned from the current week through the next `weeks` weeks,
 * for the shopping list. `reload` refetches after something is scheduled.
 */
export function usePlannedMeals(userId, weeks = 2) {
  const [slots, setSlots]     = useState([])
  const [loading, setLoading] = useState(Boolean(userId))
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    const from = getMondayOf()
    const to   = shiftWeek(from, (weeks - 1) * 7)
    getMealPlanRange(userId, from, to).then(({ data, error }) => {
      if (cancelled) return
      if (!error) setSlots(data ?? [])
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [userId, weeks, version])

  const reload = useCallback(() => setVersion(v => v + 1), [])

  return { slots, loading, reload }
}

/**
 * `weekOffset` = how many weeks from the current one to show (0 = this week).
 */
export function useMealPlan(userId, weekOffset = 0) {
  const weekStart = useMemo(() => shiftWeek(getMondayOf(), weekOffset * 7), [weekOffset])
  const currentKey = `${userId}:${weekStart}`

  const [state, setState] = useState(() => {
    const hit = userId ? readPlannerWeekCache(userId, weekStart) : null
    if (!hit) return { key: null, slots: [], savedAt: null, fromCache: false, error: null }
    return {
      key: null,
      slots: hit.slots,
      savedAt: isOffline() ? hit.savedAt : null,
      fromCache: isOffline(),
      error: null,
    }
  })

  const cachedForKey = useMemo(
    () => (userId ? readPlannerWeekCache(userId, weekStart) : null),
    [userId, weekStart],
  )
  const hasStateForKey = state.key === currentKey
  const slots = useMemo(
    () => (hasStateForKey ? state.slots : (cachedForKey?.slots ?? [])),
    [hasStateForKey, state.slots, cachedForKey],
  )
  const savedAt = hasStateForKey ? state.savedAt : (cachedForKey?.savedAt ?? null)
  const fromCache = hasStateForKey ? state.fromCache : Boolean(cachedForKey && isOffline())
  const error = hasStateForKey ? state.error : null
  const loading = Boolean(userId) && !hasStateForKey && !cachedForKey

  const slotsRef = useRef(slots)
  useEffect(() => {
    slotsRef.current = slots
  }, [slots])

  const applyResponse = useCallback((data, fetchError) => {
    if (fetchError) {
      const hit = readPlannerWeekCache(userId, weekStart)
      if (hit) {
        setState({ key: currentKey, slots: hit.slots, savedAt: hit.savedAt, fromCache: true, error: null })
      } else {
        setState({ key: currentKey, slots: [], savedAt: null, fromCache: false, error: fetchError.message })
      }
      return
    }
    const next = data ?? []
    writePlannerWeekCache(userId, weekStart, next)
    setState({ key: currentKey, slots: next, savedAt: null, fromCache: false, error: null })
  }, [userId, weekStart, currentKey])

  const load = useCallback(async () => {
    if (!userId) return
    const { data, error: fetchError } = await getMealPlan(userId, weekStart)
    applyResponse(data, fetchError)
  }, [userId, weekStart, applyResponse])

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    getMealPlan(userId, weekStart).then(({ data, error: fetchError }) => {
      if (cancelled) return
      applyResponse(data, fetchError)
    })
    return () => { cancelled = true }
  }, [userId, weekStart, applyResponse])

  // Refresh when the connection returns so the read-only cached view becomes live again.
  useEffect(() => {
    if (!userId) return undefined
    const onOnline = () => { load() }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [userId, load])

  // `extraWeeks` adds to a week other than the one being viewed (0 = same).
  const addSlot = useCallback(async (slotDay, slotType, recipe, extraWeeks = 0) => {
    const target = shiftWeek(weekStart, extraWeeks * 7)
    const { data, error: addError } = await addMealPlanSlot(userId, target, slotDay, slotType, recipe)
    if (addError) throw new Error(addError.message)
    if (extraWeeks === 0) {
      const next = [...slotsRef.current, data]
      slotsRef.current = next
      writePlannerWeekCache(userId, weekStart, next)
      setState({ key: currentKey, slots: next, savedAt: null, fromCache: false, error: null })
    } else {
      clearPlannerWeekCache(userId, target)
    }
    return data
  }, [userId, weekStart, currentKey])

  const removeSlot = useCallback(async (id) => {
    const { error: removeError } = await deleteMealPlanSlot(id)
    if (removeError) throw new Error(removeError.message)
    const next = slotsRef.current.filter(s => s.id !== id)
    slotsRef.current = next
    writePlannerWeekCache(userId, weekStart, next)
    setState({ key: currentKey, slots: next, savedAt: null, fromCache: false, error: null })
  }, [userId, weekStart, currentKey])

  // Grid: { [dayIdx 0-6]: { [slotType]: MealPlanRow[] } }
  const grid = useMemo(() => {
    const g = {}
    for (let d = 0; d < 7; d++) {
      g[d] = {}
      for (const t of SLOT_TYPES) {
        g[d][t] = slots.filter(s => s.slot_day === d && s.slot_type === t)
      }
    }
    return g
  }, [slots])

  return { slots, grid, loading, weekStart, addSlot, removeSlot, reload: load, fromCache, savedAt, error }
}
