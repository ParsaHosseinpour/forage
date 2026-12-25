import { useEffect, useRef } from 'react'
import { getFridgeItems, getPantryStaples } from '../lib/supabase'
import { findRecipes, RECIPE_PAGE_SIZE } from '../lib/recipeEngine'
import { sortRecipes } from '../lib/recipeDb'
import { getPrefs } from '../lib/preferences'
import {
  applyOps,
  applyStaples,
  readCache,
  readOutbox,
  subscribeOutbox,
  CACHE_EVENT,
} from '../lib/outbox'
import { SYNCED_EVENT } from './useSyncManager'
import {
  ingredientCacheKey,
  filtersCacheKey,
  getRecipesViewCache,
  setRecipesViewCache,
  clearRecipesViewCache,
  runDedupedInitialSearch,
  fetchRecipeBatch,
} from '../lib/recipesViewCache'

const DEFAULT_PREFETCH_SORT = 'popularity'
const DEBOUNCE_MS = 350

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false
const toArray = (val) => (Array.isArray(val) ? val : [])

/**
 * Quietly warms the first 24 matching recipes in the in-memory cache while
 * the user is on any authenticated tab outside /recipes, so tapping Recipes
 * renders immediately with zero waiting.
 */
export function useRecipesPrefetch(user, { activePath = '' } = {}) {
  const userId = user?.id ?? null
  const activePathRef = useRef(activePath)
  const serverFridgeRef = useRef(null)
  const serverPantryRef = useRef(null)
  const timerRef = useRef(null)

  useEffect(() => {
    activePathRef.current = activePath
  }, [activePath])

  useEffect(() => {
    if (!userId) return undefined

    let cancelled = false
    const prefs = getPrefs(user)
    const defaultFilters = {
      diet: prefs.defaultDiet ?? '',
      maxTime: '',
      sort: DEFAULT_PREFETCH_SORT,
      query: '',
      cuisine: '',
      useSoon: false,
    }
    const filtersKey = filtersCacheKey(defaultFilters)

    const resolveIngredients = () => {
      const cachedFridge = readCache(userId, 'fridge')
      const cachedPantry = readCache(userId, 'pantry')
      const baseFridge = cachedFridge ? toArray(cachedFridge.data) : toArray(serverFridgeRef.current)
      const basePantry = cachedPantry ? toArray(cachedPantry.data) : toArray(serverPantryRef.current)
      const ops = readOutbox(userId)

      const fridgeItems = applyOps(baseFridge, ops.filter(o => o.type.startsWith('fridge/')))
      const staples = toArray(applyStaples(basePantry, ops))
      const names = [...new Set([...fridgeItems.map(i => i.name), ...staples])]
      return {
        names,
        hasFridgeSource: Boolean(cachedFridge) || serverFridgeRef.current !== null,
        hasPantrySource: Boolean(cachedPantry) || serverPantryRef.current !== null,
      }
    }

    const warmCache = async () => {
      if (cancelled || isOffline() || activePathRef.current === '/recipes') return

      let { names, hasFridgeSource, hasPantrySource } = resolveIngredients()

      // Only hit the network for fridge/pantry when no local cache exists yet
      // (e.g. fresh session or offline storage disabled).
      if (!hasFridgeSource || !hasPantrySource) {
        const [fridgeRes, pantryRes] = await Promise.all([
          hasFridgeSource ? Promise.resolve(null) : getFridgeItems(userId),
          hasPantrySource ? Promise.resolve(null) : getPantryStaples(userId),
        ])
        if (cancelled || isOffline() || activePathRef.current === '/recipes') return
        if (fridgeRes && !fridgeRes.error) serverFridgeRef.current = toArray(fridgeRes.data)
        if (pantryRes && !pantryRes.error) serverPantryRef.current = toArray(pantryRes.data)
        if (
          (fridgeRes?.error && !hasFridgeSource) ||
          (pantryRes?.error && !hasPantrySource)
        ) {
          return
        }
        ;({ names } = resolveIngredients())
      }

      if (names.length < 1) {
        clearRecipesViewCache(userId)
        return
      }

      const key = ingredientCacheKey(names)
      const existing = getRecipesViewCache(userId)
      // Preserve existing cache whenever ingredients haven't changed (keeps
      // custom filters, loaded pages, and scroll position untouched).
      if (existing && existing.ingredientKey === key) return

      try {
        const { added, hasMore, nextOffset } = await runDedupedInitialSearch(
          userId,
          key,
          filtersKey,
          () => fetchRecipeBatch({
            findRecipes,
            sortRecipes,
            pageSize: RECIPE_PAGE_SIZE,
            ingredients: names,
            filters: defaultFilters,
            startOffset: 0,
            existingIds: [],
          }),
        )
        if (cancelled) return

        // Re-check before writing so we never overwrite a newer RecipesPage
        // search (e.g. user clicked Recipes and picked a filter mid-prefetch).
        const latest = getRecipesViewCache(userId)
        if (latest && latest.ingredientKey === key) return

        setRecipesViewCache(userId, {
          ingredientKey: key,
          ingredients: names,
          recipes: added,
          hasMore,
          nextOffset,
          filters: defaultFilters,
          globalServings: prefs.defaultServings ?? null,
          showAllChips: false,
          scrollY: 0,
        })
      } catch {
        // Prefetch is best-effort; RecipesPage surfaces real errors when opened.
      }
    }

    const scheduleWarm = (delay = DEBOUNCE_MS) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        warmCache()
      }, delay)
    }

    // Immediate warmup on initial app load; debounced on edits afterwards.
    scheduleWarm(0)

    const onCache = (e) => {
      if (!e.detail || e.detail.userId === userId) scheduleWarm(DEBOUNCE_MS)
    }
    const onOnlineOrSync = () => scheduleWarm(DEBOUNCE_MS)
    const unsubscribe = subscribeOutbox(() => scheduleWarm(DEBOUNCE_MS))

    window.addEventListener(CACHE_EVENT, onCache)
    window.addEventListener('online', onOnlineOrSync)
    window.addEventListener(SYNCED_EVENT, onOnlineOrSync)

    return () => {
      cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
      unsubscribe()
      window.removeEventListener(CACHE_EVENT, onCache)
      window.removeEventListener('online', onOnlineOrSync)
      window.removeEventListener(SYNCED_EVENT, onOnlineOrSync)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, user?.user_metadata?.default_diet, user?.user_metadata?.default_servings, activePath])
}
