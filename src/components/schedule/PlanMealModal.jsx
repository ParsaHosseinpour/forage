import { useState, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Search, X, Plus, Clock } from 'lucide-react'
import { useDialog } from '../../hooks/useDialog'
import { DAY_NAMES } from '../../hooks/useMealPlan'
import { findRecipes } from '../../lib/recipeEngine'
import { getRecipesViewCache } from '../../lib/recipesViewCache'
import Produce from '../ui/Produce'
import { produceKey } from '../../lib/produceMap'

function RecipePickRow({ recipe, adding, onAdd }) {
  const used = recipe.usedIngredientCount ?? recipe.usedIngredients?.length ?? 0
  const missed = recipe.missedIngredientCount ?? recipe.missedIngredients?.length ?? 0
  const total = used + missed
  const matchLabel = total === 0
    ? ''
    : missed === 0
      ? 'Have all'
      : `${missed} to buy`

  return (
    <li
      className="flex items-center gap-3 p-2.5 rounded-[12px] border"
      style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      <div
        className="w-12 h-12 rounded-[8px] overflow-hidden flex-shrink-0 grid place-items-center"
        style={{ background: 'var(--bg-sunk)', border: '1.5px solid var(--ink)' }}
      >
        {recipe.image
          ? <img src={recipe.image} alt="" className="w-full h-full object-cover" />
          : <Produce name={produceKey(recipe.title) ?? 'Tomatoes'} size={28} />}
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold leading-snug line-clamp-1" style={{ color: 'var(--ink)' }}>
          {recipe.title}
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
          {recipe.readyInMinutes && (
            <span className="inline-flex items-center gap-1">
              <Clock size={11} /> {recipe.readyInMinutes} min
            </span>
          )}
          {recipe.cuisine && <span>{recipe.cuisine}</span>}
          {matchLabel && (
            <span style={{ color: missed === 0 ? 'var(--fresh)' : 'var(--carrot)', fontWeight: 600 }}>
              {matchLabel}
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        disabled={adding}
        onClick={() => onAdd(recipe)}
        className="flex-shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold border-[1.5px] transition-colors disabled:opacity-60"
        style={{
          background: 'var(--butter)',
          borderColor: 'var(--ink)',
          color: 'var(--ink)',
        }}
      >
        <Plus size={13} strokeWidth={2.5} />
        Add
      </button>
    </li>
  )
}

/**
 * In-planner recipe picker sheet. Lets users add meals directly from any day/slot
 * using their saved recipes, cached fridge matches, or live search across all recipes.
 */
export default function PlanMealModal({
  userId,
  dayIdx,
  dateLabel,
  slotType,
  slotLabel,
  fridgeIngredients = [],
  savedRecipes = [],
  onSelect,
  onClose,
}) {
  const dialogRef = useDialog(onClose)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState(() => (savedRecipes.length > 0 ? 'saved' : 'fridge'))
  const [addingId, setAddingId] = useState(null)
  const [error, setError] = useState('')

  const cachedMatches = useMemo(() => getRecipesViewCache(userId)?.recipes ?? [], [userId])
  const [fridgeMatches, setFridgeMatches] = useState(cachedMatches)
  const [fridgeLoading, setFridgeLoading] = useState(false)

  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)

  // Warm fridge matches if user jumped straight to Planner before cache populated.
  useEffect(() => {
    if (tab !== 'fridge' || query.trim() || fridgeMatches.length > 0 || fridgeIngredients.length < 1) return undefined
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) setFridgeLoading(true)
    })
    findRecipes(fridgeIngredients, { sort: 'popularity' }, { limit: 16, offset: 0 })
      .then(({ recipes }) => {
        if (!cancelled) setFridgeMatches(recipes ?? [])
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setFridgeLoading(false)
      })
    return () => { cancelled = true }
  }, [tab, query, fridgeMatches.length, fridgeIngredients])

  // Debounced live search across all recipes.
  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) return undefined
    let cancelled = false
    const id = setTimeout(async () => {
      setSearchLoading(true)
      setError('')
      try {
        const { recipes } = await findRecipes(
          fridgeIngredients,
          { query: trimmed, sort: 'popularity' },
          { limit: 20, offset: 0 },
        )
        if (!cancelled) setSearchResults(recipes ?? [])
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not search recipes.')
      } finally {
        if (!cancelled) setSearchLoading(false)
      }
    }, 240)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [query, fridgeIngredients])

  const savedList = useMemo(
    () => savedRecipes.map(row => row.recipe_json ?? row).filter(r => r?.title),
    [savedRecipes],
  )

  const isSearching = Boolean(query.trim())
  const visibleList = isSearching
    ? searchResults
    : tab === 'saved'
      ? savedList
      : fridgeMatches
  const listLoading = isSearching ? searchLoading : (tab === 'fridge' && fridgeLoading)

  const handleAdd = async (recipe) => {
    setAddingId(recipe.id)
    setError('')
    try {
      await onSelect(dayIdx, slotType, recipe)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not add meal. Please try again.')
      setAddingId(null)
    }
  }

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Add ${slotLabel} for ${DAY_NAMES[dayIdx]}`}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4"
      style={{ background: 'rgba(43,33,24,0.5)' }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="w-full sm:max-w-lg max-h-[86vh] flex flex-col rounded-t-[18px] sm:rounded-[16px] overflow-hidden fade-in"
        style={{
          background: 'var(--bg)',
          border: '2.5px solid var(--ink)',
          boxShadow: '0 8px 0 var(--ink)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-4 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <div>
            <h2 className="text-[24px] leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
              Add {slotLabel.toLowerCase()}
            </h2>
            <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
              {DAY_NAMES[dayIdx]}, {dateLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close meal picker"
            className="p-2 -mr-2 -mt-1 rounded-full hover:bg-[var(--bg-sunk)]"
          >
            <X size={20} />
          </button>
        </div>

        {/* Search + tabs */}
        <div className="px-5 pt-4 pb-3 space-y-3 border-b" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <div className="relative">
            <Search
              size={16}
              strokeWidth={2}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--ink-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search recipes to add…"
              aria-label="Search recipes to add"
              autoFocus
              className="w-full h-10 pl-10 pr-9 rounded-full text-sm border-[1.5px] focus:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--saffron)]"
              style={{
                background: 'var(--bg)',
                borderColor: 'var(--ink)',
                color: 'var(--ink)',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-[var(--bg-sunk)]"
                style={{ color: 'var(--ink-muted)' }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {!isSearching && (
            <div className="flex gap-2" role="tablist">
              {[
                { key: 'fridge', label: 'From fridge' },
                { key: 'saved', label: `Saved (${savedList.length})` },
              ].map(({ key, label }) => {
                const active = tab === key
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(key)}
                    className="px-3 py-1 rounded-full text-xs font-bold border-[1.5px] transition-colors"
                    style={{
                      background: active ? 'var(--saffron)' : 'var(--surface)',
                      borderColor: 'var(--ink)',
                      color: 'var(--ink)',
                    }}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Results */}
        <div className="px-5 py-4 overflow-y-auto flex-1">
          {error && (
            <p role="alert" className="text-sm mb-3" style={{ color: 'var(--danger)' }}>
              {error}
            </p>
          )}

          {listLoading ? (
            <div className="space-y-2.5">
              {[0, 1, 2, 3].map(i => (
                <div key={i} className="h-16 rounded-[12px] skeleton-shimmer" />
              ))}
            </div>
          ) : visibleList.length > 0 ? (
            <ul className="space-y-2">
              {visibleList.map(recipe => (
                <RecipePickRow
                  key={recipe.id}
                  recipe={recipe}
                  adding={addingId === recipe.id}
                  onAdd={handleAdd}
                />
              ))}
            </ul>
          ) : (
            <div className="text-center py-10">
              <p className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                {isSearching
                  ? 'No recipes matched that search'
                  : tab === 'saved'
                    ? 'No saved recipes yet'
                    : 'Search above to find a recipe'}
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--ink-muted)' }}>
                {isSearching
                  ? 'Try a shorter name or a different dish.'
                  : tab === 'saved'
                    ? 'Switch to From fridge or search above to pick any dish.'
                    : 'Type any recipe name like “pasta” or “Ghormeh”.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
