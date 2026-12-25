import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ChevronLeft, RefreshCw, Users } from 'lucide-react'
import { useFridge } from '../../hooks/useFridge'
import { useSavedRecipes } from '../../hooks/useSavedRecipes'
import { usePantry } from '../../hooks/usePantry'
import { useCookHistory } from '../../hooks/useCookHistory'
import { useMealPlan, weekPhrase } from '../../hooks/useMealPlan'
import { useToast } from '../ui/toastContext'
import { findRecipes, RECIPE_PAGE_SIZE } from '../../lib/recipeEngine'
import { sortRecipes, ingredientMatches } from '../../lib/recipeDb'
import { getExpiringItems } from '../../lib/expiry'
import {
  ingredientCacheKey,
  filtersCacheKey,
  getRecipesViewCache,
  setRecipesViewCache,
  updateRecipesViewScroll,
  clearRecipesViewCache,
  runDedupedInitialSearch,
  fetchRecipeBatch,
} from '../../lib/recipesViewCache'
import RecipeCard, { RecipeCardSkeleton } from '../recipes/RecipeCard'
import RecipeDetail from '../recipes/RecipeDetail'
import FilterBar from '../recipes/FilterBar'
import Button from '../ui/Button'
import LoadingScreen, { LoadingMoreIndicator } from '../ui/LoadingScreen'
import { IconTile } from '../ui/glyphs'
import { getPrefs } from '../../lib/preferences'
import { useBackToClose } from '../../hooks/useBackToClose'
import PageHeader from '../layout/PageHeader'

// 'popularity' is the best-match-% sort mode (see recipeDb.js) — used as the
// default so the initial view's order always agrees with the % shown on
// each card. The other three named modes remain available and distinct
// for anyone who explicitly wants "fewest missing" or "most matching" etc.
const DEFAULT_FILTERS = { diet: '', maxTime: '', sort: 'popularity', query: '', cuisine: '', useSoon: false }

const SERVING_OPTIONS = [
  { label: '1 Person',    value: 1 },
  { label: '2 People',    value: 2 },
  { label: '4 People',    value: 4 },
  { label: '6+ Family',   value: 6 },
]

function QuickServingSelector({ value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm font-semibold flex items-center gap-1.5" style={{ whiteSpace: 'nowrap' }}>
        <Users size={15} strokeWidth={1.75} style={{ color: 'var(--ink-muted)' }} />
        Servings
      </span>
      <div className="flex gap-1 overflow-x-auto no-scrollbar">
        {SERVING_OPTIONS.map(opt => {
          const active = value === opt.value
          return (
            <button
              key={opt.value}
              onClick={() => onChange(active ? null : opt.value)}
              className="px-3 py-1 rounded-full text-[13px] border-[1.5px] transition-colors duration-100 whitespace-nowrap"
              aria-pressed={active}
              style={{
                background:  active ? 'var(--saffron)' : 'var(--surface)',
                borderColor: 'var(--ink)',
                color:       active ? 'var(--ink)'     : 'var(--ink-muted)',
                fontWeight:  active ? 600 : 500,
              }}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function RecipesPage({ user }) {
  const fridgeHook                            = useFridge(user.id)
  const location                              = useLocation()
  const { items, loading: fridgeLoading }     = fridgeHook
  const { isSaved, toggle: toggleSave }       = useSavedRecipes(user.id)
  const { staples, loading: pantryLoading }   = usePantry(user.id)
  const { logCook }                           = useCookHistory(user.id)
  const { addSlot }                            = useMealPlan(user.id)
  const navigate = useNavigate()
  const toast    = useToast()

  const prefs        = getPrefs(user)
  const startFilters = { ...DEFAULT_FILTERS, diet: prefs.defaultDiet }
  const [initialCache] = useState(() => getRecipesViewCache(user.id))

  const [recipes, setRecipes]             = useState(() => initialCache?.recipes ?? [])
  const [hasMore, setHasMore]             = useState(() => initialCache?.hasMore ?? false)
  const [loading, setLoading]             = useState(false)
  const [loadingMore, setLoadingMore]     = useState(false)
  const [loadMoreError, setLoadMoreError] = useState('')
  const [initialDone, setInitialDone]     = useState(() => Boolean(initialCache))
  const [error, setError]                 = useState('')
  const [selected, setSelected]           = useState(() => location.state?.cookAgain ?? null)
  const [filters, setFilters]             = useState(() => ({ ...DEFAULT_FILTERS, ...(initialCache?.filters ?? startFilters) }))
  const [searchInput, setSearchInput]     = useState(() => initialCache?.filters?.query ?? '')
  // BUG 2: global serving override — null = use recipe's own default
  const [globalServings, setGlobalServings] = useState(() => (initialCache ? initialCache.globalServings : prefs.defaultServings))

  const fridgeNames          = items.map(i => i.name)
  const expiringItems        = getExpiringItems(items)
  const expiringNames        = expiringItems.map(i => i.name)
  const allIngredients       = [...new Set([...fridgeNames, ...staples])]
  const currentIngredientKey = ingredientCacheKey(allIngredients)
  const hasBrowseFilter      = Boolean(filters.query?.trim() || filters.cuisine)
  const showLoading          = loading || (!selected && !initialDone && !fridgeLoading && !pantryLoading && (allIngredients.length >= 1 || hasBrowseFilter))

  const matchExpiringName = (recipe) => {
    if (expiringNames.length === 0) return ''
    const ings = recipe.usedIngredients?.length
      ? recipe.usedIngredients
      : recipe.extendedIngredients ?? []
    for (const exp of expiringNames) {
      if (ings.some(ing => ingredientMatches(exp, ing.name || ''))) {
        return exp
      }
    }
    return ''
  }

  const displayedRecipes = filters.useSoon && expiringNames.length > 0
    ? recipes.filter(r => Boolean(matchExpiringName(r)))
    : recipes

  // Chips: fridge items first, then pantry staples. Past a few extra, collapse.
  const CHIP_LIMIT = 8
  const [showAllChips, setShowAllChips] = useState(() => initialCache?.showAllChips ?? false)
  const chips = [
    ...fridgeNames.map(name => ({ name, kind: 'fridge' })),
    ...staples.filter(n => !fridgeNames.includes(n)).map(name => ({ name, kind: 'staple' })),
  ]
  const collapsible = chips.length > CHIP_LIMIT + 2
  const visibleChips = showAllChips || !collapsible ? chips : chips.slice(0, CHIP_LIMIT)
  const hiddenChipCount = chips.length - visibleChips.length

  const hasSearched             = useRef(Boolean(initialCache))
  const mountedRef              = useRef(true)
  const sentinelRef             = useRef(null)
  const loadingMoreRef          = useRef(false)
  const listScrollRef           = useRef(initialCache?.scrollY ?? 0)
  const pendingRestoreScrollRef = useRef(Boolean(initialCache && !location.state?.cookAgain && (initialCache.scrollY ?? 0) > 0))
  const activeIngredientKeyRef  = useRef(initialCache?.ingredientKey ?? '')
  const selectedRef             = useRef(selected)
  const recipesRef              = useRef(recipes)
  const queryRef                = useRef({
    ingredients: initialCache?.ingredients ?? [],
    filters:     initialCache?.filters ?? startFilters,
    nextOffset:  initialCache?.nextOffset ?? 0,
    hasMore:     initialCache?.hasMore ?? false,
    gen:         0,
  })

  useEffect(() => {
    selectedRef.current = selected
  }, [selected])

  useEffect(() => {
    recipesRef.current = recipes
  }, [recipes])

  const openRecipe = useCallback((recipe) => {
    const y = window.scrollY ?? 0
    listScrollRef.current = y
    updateRecipesViewScroll(user.id, y)
    setSelected(recipe)
    window.scrollTo(0, 0)
  }, [user.id])

  const closeRecipe = useCallback(() => {
    pendingRestoreScrollRef.current = listScrollRef.current > 0
    setSelected(null)
  }, [])

  useBackToClose(!!selected, closeRecipe)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Track grid scroll position continuously so tab switches preserve it
  // even if the router or browser resets window.scrollY before unmount.
  useEffect(() => {
    if (selected || showLoading) return undefined
    const onScroll = () => {
      if (pendingRestoreScrollRef.current) return
      const y = window.scrollY ?? 0
      listScrollRef.current = y
      updateRecipesViewScroll(user.id, y)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [user.id, selected, showLoading])

  // Restore scroll position synchronously once the cached or previously
  // scrolled recipe grid is rendered.
  useLayoutEffect(() => {
    if (showLoading || selected || !pendingRestoreScrollRef.current || recipes.length === 0) return
    pendingRestoreScrollRef.current = false
    window.scrollTo(0, listScrollRef.current)
  }, [showLoading, selected, recipes.length])

  // Persist view state in memory for the active account.
  useEffect(() => {
    if (!initialDone || loading || fridgeLoading || pantryLoading) return
    if (!activeIngredientKeyRef.current || queryRef.current.ingredients.length < 1) return
    setRecipesViewCache(user.id, {
      ingredientKey:  activeIngredientKeyRef.current,
      ingredients:    queryRef.current.ingredients,
      recipes,
      hasMore,
      nextOffset:     queryRef.current.nextOffset,
      filters,
      globalServings,
      showAllChips,
      scrollY:        listScrollRef.current,
    })
  }, [user.id, initialDone, loading, fridgeLoading, pantryLoading, recipes, hasMore, filters, globalServings, showAllChips])

  const fetchBatch = useCallback((ing, activeFilters, startOffset, existingIds) => (
    fetchRecipeBatch({
      findRecipes,
      sortRecipes,
      pageSize: RECIPE_PAGE_SIZE,
      ingredients: ing,
      filters: activeFilters,
      startOffset,
      existingIds,
    })
  ), [])

  const search = useCallback(async (activeFilters, ingredients, options = {}) => {
    const ing = ingredients ?? allIngredients
    const browseMode = Boolean(activeFilters?.query?.trim() || activeFilters?.cuisine)
    if (ing.length < 1 && !browseMode) return
    const key = ingredientCacheKey(ing)
    const gen = queryRef.current.gen + 1
    activeIngredientKeyRef.current = key
    queryRef.current = { ingredients: ing, filters: activeFilters, nextOffset: 0, hasMore: false, gen }
    loadingMoreRef.current = false
    listScrollRef.current = 0
    pendingRestoreScrollRef.current = false
    setLoading(true)
    setLoadingMore(false)
    setLoadMoreError('')
    setError('')
    if (!options.keepSelected) {
      setSelected(null)
      window.scrollTo(0, 0)
    }
    try {
      const { added, hasMore: more, nextOffset } = await fetchBatch(ing, activeFilters, 0, [])
      if (!mountedRef.current || queryRef.current.gen !== gen) return
      queryRef.current = { ingredients: ing, filters: activeFilters, nextOffset, hasMore: more, gen }
      setRecipes(added)
      setHasMore(more)
      if (added.length === 0 && !more) {
        toast({
          type: 'info',
          message: browseMode
            ? 'No recipes matched your search or filters.'
            : 'No recipes matched. Try adding more ingredients or loosening filters.',
          duration: 5000,
        })
      }
    } catch (err) {
      if (mountedRef.current && queryRef.current.gen === gen) setError(err.message)
    } finally {
      if (mountedRef.current && queryRef.current.gen === gen) {
        setLoading(false)
        setInitialDone(true)
      }
    }
  }, [allIngredients.join(','), fetchBatch]) // eslint-disable-line

  const loadMore = useCallback(async () => {
    const q = queryRef.current
    const browseMode = Boolean(q.filters?.query?.trim() || q.filters?.cuisine)
    if (loadingMoreRef.current || !q.hasMore || (q.ingredients.length < 1 && !browseMode)) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    setLoadMoreError('')
    try {
      const existingIds = recipesRef.current.map(r => r.id)
      const { added, hasMore: more, nextOffset } = await fetchBatch(q.ingredients, q.filters, q.nextOffset, existingIds)
      if (!mountedRef.current || queryRef.current.gen !== q.gen) return
      queryRef.current = { ...q, nextOffset, hasMore: more }
      setRecipes(prev => {
        const seen = new Set(prev.map(r => r.id))
        const fresh = added.filter(r => !seen.has(r.id))
        return fresh.length ? sortRecipes([...prev, ...fresh], q.filters.sort) : prev
      })
      setHasMore(more)
    } catch (err) {
      if (mountedRef.current && queryRef.current.gen === q.gen) setLoadMoreError(err.message)
    } finally {
      if (mountedRef.current && queryRef.current.gen === q.gen) {
        loadingMoreRef.current = false
        setLoadingMore(false)
      }
    }
  }, [fetchBatch])

  // Initial search — waits for BOTH fridge AND pantry to finish loading.
  // Skips re-fetching when returning to /recipes with unchanged ingredients,
  // reuses any in-flight background prefetch, and refreshes cleanly if
  // ingredients changed while on another tab.
  useEffect(() => {
    if (fridgeLoading || pantryLoading) return

    if (allIngredients.length < 1 && !hasBrowseFilter) {
      clearRecipesViewCache(user.id)
      activeIngredientKeyRef.current = ''
      hasSearched.current = false
      listScrollRef.current = 0
      pendingRestoreScrollRef.current = false
      queryRef.current = { ingredients: [], filters, nextOffset: 0, hasMore: false, gen: queryRef.current.gen + 1 }
      return
    }

    if (!hasSearched.current) {
      hasSearched.current = true
      activeIngredientKeyRef.current = currentIngredientKey
      const gen = queryRef.current.gen + 1
      const ing = [...allIngredients]
      const activeFilters = { ...filters }
      const fKey = filtersCacheKey(activeFilters)
      queryRef.current = { ingredients: ing, filters: activeFilters, nextOffset: 0, hasMore: false, gen }

      runDedupedInitialSearch(
        user.id,
        currentIngredientKey,
        fKey,
        () => fetchBatch(ing, activeFilters, 0, []),
      )
        .then(({ added, hasMore: more, nextOffset }) => {
          if (!mountedRef.current || queryRef.current.gen !== gen) return
          queryRef.current = { ingredients: ing, filters: activeFilters, nextOffset, hasMore: more, gen }
          setRecipes(added)
          setHasMore(more)
          if (added.length === 0 && !more) {
            toast({
              type: 'info',
              message: 'No recipes matched. Try adding more ingredients or loosening filters.',
              duration: 5000,
            })
          }
        })
        .catch(err => {
          if (mountedRef.current && queryRef.current.gen === gen) setError(err.message)
        })
        .finally(() => {
          if (mountedRef.current && queryRef.current.gen === gen) setInitialDone(true)
        })
      return
    }

    if (activeIngredientKeyRef.current !== currentIngredientKey) {
      clearRecipesViewCache(user.id)
      search(filters, allIngredients, { keepSelected: Boolean(selectedRef.current) })
    }
  }, [fridgeLoading, pantryLoading, currentIngredientKey, hasBrowseFilter]) // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce title search input so typing fires one RPC after a brief pause.
  const searchMountedRef = useRef(false)
  useEffect(() => {
    if (!searchMountedRef.current) {
      searchMountedRef.current = true
      return undefined
    }
    const trimmed = searchInput.trim()
    if (trimmed === (filters.query ?? '').trim()) return undefined
    const id = setTimeout(() => {
      const next = { ...filters, query: trimmed }
      setFilters(next)
      if (trimmed || next.cuisine || allIngredients.length >= 1) {
        search(next)
      } else {
        setRecipes([])
        setHasMore(false)
      }
    }, 280)
    return () => clearTimeout(id)
  }, [searchInput]) // eslint-disable-line react-hooks/exhaustive-deps

  // Preload the next 24 recipes well before the user reaches the bottom so
  // scrolling feels continuous with no stall.
  useEffect(() => {
    if (!hasMore || loadingMore || loadMoreError || showLoading || selected) return undefined
    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(e => e.isIntersecting)) loadMore()
      },
      { rootMargin: '1600px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loadMoreError, showLoading, selected, loadMore])

  // Cook Again — clear navigation state after initialising `selected`
  useEffect(() => {
    if (location.state?.cookAgain) {
      window.history.replaceState({}, '')
    }
  }, [location.state])

  const handleFiltersChange = (newFilters) => {
    const prev = filters
    setFilters(newFilters)
    if (newFilters.query !== searchInput && newFilters.query === '') {
      setSearchInput('')
    }
    // Toggling client-side useSoon does not require a new server search.
    const onlyUseSoonChanged =
      prev.useSoon !== newFilters.useSoon &&
      prev.diet === newFilters.diet &&
      prev.maxTime === newFilters.maxTime &&
      prev.sort === newFilters.sort &&
      prev.query === newFilters.query &&
      prev.cuisine === newFilters.cuisine
    if (!onlyUseSoonChanged) {
      if (allIngredients.length >= 1 || newFilters.query?.trim() || newFilters.cuisine) {
        search(newFilters)
      } else {
        setRecipes([])
        setHasMore(false)
      }
    }
  }

  const handleSave = useCallback(async (recipe) => {
    const wasSaved = isSaved(recipe.id)
    await toggleSave(recipe)
    toast({
      type:    wasSaved ? 'info' : 'success',
      message: wasSaved
        ? `Removed "${recipe.title}" from saved.`
        : 'Saved! Missing ingredients added to shopping list.',
      duration: 4000,
    })
  }, [isSaved, toggleSave, toast])

  const handleCook = useCallback(async (plan) => {
    for (const item of plan) {
      try {
        if (item.willDelete) await fridgeHook.remove(item.fridgeItem.id)
        else if (item.canCompute) await fridgeHook.update(item.fridgeItem.id, {
          quantity: Math.round(item.remaining * 100) / 100,
        })
      } catch (err) { console.error('Cook deduction:', err) }
    }
    try { await logCook(selected) } catch { /* non-fatal */ }
    toast({ type: 'success', message: 'Fridge updated. Enjoy your meal.', duration: 4000 })
  }, [fridgeHook, logCook, selected, toast])

  const handleSchedule = async (dayIdx, slotType, recipe, weekOffset = 0) => {
    await addSlot(dayIdx, slotType, recipe, weekOffset)
    toast({ type: 'success', message: `${recipe.title} added to ${slotType} on ${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][dayIdx]}${weekOffset ? ` ${weekPhrase(weekOffset)}` : ''}.`, duration: 4000 })
  }

  const tooFewIngredients = !fridgeLoading && !pantryLoading && allIngredients.length < 1 && !hasBrowseFilter

  return (
    <div className="max-w-5xl mx-auto px-5 py-8">

      {/* Header */}
      {!selected && (
        <div className="mb-8">
          <PageHeader
            title="Recipes"
            art="Tomatoes"
            subtitle={allIngredients.length > 0
              ? `${fridgeNames.length} fridge item${fridgeNames.length !== 1 ? 's' : ''}${staples.length > 0 ? ` and ${staples.length} pantry staple${staples.length !== 1 ? 's' : ''}` : ''}`
              : 'Search recipes or browse by cuisine'}
            actions={<>
              <Button variant="secondary" onClick={() => navigate('/fridge')}>
                <ChevronLeft size={15} /> Fridge
              </Button>
              <Button variant="secondary" loading={loading} onClick={() => search(filters)}>
                <RefreshCw size={14} /> Refresh
              </Button>
            </>}
          />

          {/* Ingredient chips — capped so a full fridge doesn't push recipes off screen */}
          {allIngredients.length > 0 && (
            <div className="mb-4">
              <div className="flex flex-wrap items-center gap-2">
                {visibleChips.map(({ name, kind }) => (
                  <span key={`${kind}-${name}`} className="text-[13px] px-3 py-1 rounded-full border-[1.5px]"
                        style={kind === 'staple'
                          ? { background: 'var(--fresh-tint)', borderColor: 'var(--ink)', color: 'var(--fresh)' }
                          : { background: 'var(--surface)',    borderColor: 'var(--ink)',     color: 'var(--ink)' }}>
                    {name}
                  </span>
                ))}
                {hiddenChipCount > 0 && (
                  <button
                    onClick={() => setShowAllChips(true)}
                    className="text-[13px] font-semibold px-2.5 py-1 rounded-[6px]"
                    style={{ color: 'var(--brand)' }}
                  >
                    +{hiddenChipCount} more
                  </button>
                )}
                {showAllChips && chips.length > CHIP_LIMIT + 2 && (
                  <button
                    onClick={() => setShowAllChips(false)}
                    className="text-[13px] font-semibold px-2.5 py-1 rounded-[6px]"
                    style={{ color: 'var(--brand)' }}
                  >
                    Show fewer
                  </button>
                )}
              </div>
            </div>
          )}

          {/* BUG 2: Quick serving selector */}
          {!tooFewIngredients && displayedRecipes.length > 0 && (
            <div className="mb-4">
              <QuickServingSelector value={globalServings} onChange={setGlobalServings} />
            </div>
          )}

          <FilterBar
            filters={filters}
            onChange={handleFiltersChange}
            resultCount={showLoading ? null : displayedRecipes.length}
            loading={showLoading}
            searchInput={searchInput}
            onSearchInputChange={setSearchInput}
            expiringCount={expiringItems.length}
          />
        </div>
      )}

      {/* Error */}
      {error && !showLoading && (
        <div className="rounded-xl p-4 mb-6 text-sm fade-in"
             style={{ background: 'var(--danger-tint)', color: 'var(--danger)' }}>
          <strong>Search failed:</strong> {error}
        </div>
      )}

      {/* Too few ingredients */}
      {tooFewIngredients && (
        <div className="text-center py-24 fade-in">
          <IconTile art="Eggs" />
          <h2 className="text-2xl mb-2">Add an ingredient first</h2>
          <p className="text-[15px] mb-6" style={{ color: 'var(--ink-muted)' }}>
            Log what you have in your fridge to rank matches, or search by name or cuisine above.
          </p>
          <Button onClick={() => navigate('/fridge')}>
            <ChevronLeft size={15} /> Go to my fridge
          </Button>
        </div>
      )}

      {/* Branded loading banner + skeletons */}
      {showLoading && (
        <div className="fade-in">
          <LoadingScreen
            variant="inline"
            title={hasBrowseFilter ? 'Searching recipes…' : 'Matching recipes to your fridge…'}
            subtitle={hasBrowseFilter
              ? `Looking through our recipe collection${filters.cuisine ? ` for ${filters.cuisine} dishes` : ''}`
              : allIngredients.length > 0
                ? `Checking ${allIngredients.length} ingredient${allIngredients.length !== 1 ? 's' : ''} across our recipes`
                : 'Loading your ingredients…'}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
            {[...Array(9)].map((_, i) => (
              <div key={i} style={{ animationDelay: `${i * 60}ms` }}>
                <RecipeCardSkeleton />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recipe detail */}
      {selected && !showLoading && (
        <RecipeDetail
          recipe={selected}
          fridgeIngredients={allIngredients}
          fridgeItems={items}
          pantryStaples={staples}
          globalServings={globalServings}
          onBack={closeRecipe}
          isSaved={isSaved(selected.id)}
          onSave={() => handleSave(selected)}
          onCook={handleCook}
          onSchedule={handleSchedule}
        />
      )}

      {/* Recipe grid */}
      {!showLoading && !selected && !tooFewIngredients && displayedRecipes.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10 fade-in">
            {displayedRecipes.map((recipe, idx) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                priority={idx < 6}
                expiringMatch={matchExpiringName(recipe)}
                onClick={openRecipe}
                isSaved={isSaved(recipe.id)}
                onSave={() => handleSave(recipe)}
              />
            ))}
            {loadingMore && [0, 1, 2].map(i => (
              <div key={`more-skeleton-${i}`}>
                <RecipeCardSkeleton />
              </div>
            ))}
          </div>

          <div ref={sentinelRef} aria-hidden="true" className="h-px" />

          <div className="pt-10 pb-4 flex flex-col items-center gap-3 text-center">
            {loadMoreError ? (
              <>
                <p className="text-sm" style={{ color: 'var(--danger)' }}>
                  Could not load more recipes: {loadMoreError}
                </p>
                <Button variant="secondary" onClick={loadMore}>Try again</Button>
              </>
            ) : hasMore ? (
              <>
                {loadingMore ? (
                  <LoadingMoreIndicator label="Preparing the next 24 recipes…" />
                ) : (
                  <>
                    <p className="text-sm tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                      Showing {displayedRecipes.length} recipe{displayedRecipes.length !== 1 ? 's' : ''}
                    </p>
                    <Button variant="secondary" onClick={loadMore}>
                      Show more recipes
                    </Button>
                  </>
                )}
              </>
            ) : displayedRecipes.length > RECIPE_PAGE_SIZE ? (
              <>
                <p className="text-sm tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                  That’s all {displayedRecipes.length} matching recipes.
                </p>
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="text-sm font-semibold underline underline-offset-4"
                  style={{ color: 'var(--brand)' }}
                >
                  Back to top
                </button>
              </>
            ) : null}
          </div>
        </>
      )}

      {/* No results (or filtered out by maxTime / useSoon while more pages exist) */}
      {!showLoading && !selected && displayedRecipes.length === 0 && !tooFewIngredients && !error && (
        <div className="text-center py-24 fade-in">
          <IconTile art="Lemon" />
          <h2 className="text-2xl mb-2">{hasMore ? 'None found in this batch' : 'No recipes match'}</h2>
          <p className="text-[15px] mb-6" style={{ color: 'var(--ink-muted)' }}>
            {hasMore
              ? 'Keep searching deeper, or loosen your filters.'
              : 'Clear a filter or add more ingredients to your fridge.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {hasMore && (
              <Button loading={loadingMore} onClick={loadMore}>
                Search more recipes
              </Button>
            )}
            <Button variant="secondary" onClick={() => handleFiltersChange(DEFAULT_FILTERS)}>
              Clear all filters
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
