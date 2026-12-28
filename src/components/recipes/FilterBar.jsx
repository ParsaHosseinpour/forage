import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, SlidersHorizontal, X, Users, ChevronDown, ChevronUp } from 'lucide-react'
import { DIETS } from '../../lib/preferences'
import { CUISINE_OPTIONS } from '../../lib/recipeDb'
import { useDialog } from '../../hooks/useDialog'
import Button from '../ui/Button'

const TIME_OPTIONS = [
  { value: '',   label: 'Any time' },
  { value: '15', label: '≤ 15 min' },
  { value: '30', label: '≤ 30 min' },
  { value: '60', label: '≤ 1 hour' },
]

const SORTS = [
  { value: 'popularity',              label: 'Best match'     },
  { value: 'min-missing-ingredients', label: 'Fewest missing' },
  { value: 'max-used-ingredients',    label: 'Most matching'  },
  { value: 'time',                    label: 'Quickest'       },
]

const SERVING_OPTIONS = [
  { value: null, label: 'Default' },
  { value: 1,    label: '1'       },
  { value: 2,    label: '2'       },
  { value: 4,    label: '4'       },
  { value: 6,    label: '6+'      },
]

function PillButton({ active, onClick, children, tone = 'butter' }) {
  const bg = active
    ? (tone === 'carrot' ? 'var(--carrot-tint)' : 'var(--saffron)')
    : 'var(--surface)'
  const color = active && tone === 'carrot' ? 'var(--carrot)' : 'var(--ink)'
  const borderColor = active && tone === 'carrot' ? 'var(--carrot)' : 'var(--ink)'

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="px-3 py-1.5 rounded-full text-[13px] border-[1.5px] transition-colors duration-100 whitespace-nowrap flex-shrink-0"
      style={{
        background: bg,
        color,
        borderColor,
        fontWeight: active ? 700 : 500,
      }}
    >
      {children}
    </button>
  )
}

function FilterSheet({
  filters,
  onChange,
  globalServings,
  onGlobalServingsChange,
  ingredientChips,
  resultCount,
  loading,
  onReset,
  onClose,
}) {
  const dialogRef = useDialog(onClose)
  const [showIngredients, setShowIngredients] = useState(false)
  const set = (key) => (value) => onChange({ ...filters, [key]: value })

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Filter recipes"
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4"
      style={{ background: 'rgba(43,33,24,0.5)' }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-[18px] sm:rounded-[16px] overflow-hidden fade-in"
        style={{
          background: 'var(--bg)',
          border: '2.5px solid var(--ink)',
          boxShadow: '0 8px 0 var(--ink)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
        >
          <h2 className="text-[26px] leading-none" style={{ fontFamily: 'var(--font-display)' }}>
            Filters
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close filters"
            className="p-2 -mr-2 rounded-full hover:bg-[var(--bg-sunk)]"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable filter sections */}
        <div className="px-5 py-5 space-y-6 overflow-y-auto flex-1">
          {/* Sort */}
          <div>
            <p className="text-sm font-bold mb-2.5">Sort by</p>
            <div className="flex flex-wrap gap-2">
              {SORTS.map(({ value, label }) => (
                <PillButton
                  key={value}
                  active={(filters.sort || 'popularity') === value}
                  onClick={() => set('sort')(value)}
                >
                  {label}
                </PillButton>
              ))}
            </div>
          </div>

          {/* Cuisine */}
          <div>
            <p className="text-sm font-bold mb-2.5">Cuisine</p>
            <div className="flex flex-wrap gap-2">
              {CUISINE_OPTIONS.map(({ value, label }) => (
                <PillButton
                  key={value || 'all'}
                  active={(filters.cuisine || '') === value}
                  onClick={() => set('cuisine')(value)}
                >
                  {label}
                </PillButton>
              ))}
            </div>
          </div>

          {/* Diet */}
          <div>
            <p className="text-sm font-bold mb-2.5">Diet</p>
            <div className="flex flex-wrap gap-2">
              {DIETS.map(({ value, label }) => (
                <PillButton
                  key={value}
                  active={filters.diet === value}
                  onClick={() => set('diet')(value)}
                >
                  {label}
                </PillButton>
              ))}
            </div>
          </div>

          {/* Time */}
          <div>
            <p className="text-sm font-bold mb-2.5">Cook time</p>
            <div className="flex flex-wrap gap-2">
              {TIME_OPTIONS.map(({ value, label }) => (
                <PillButton
                  key={value || 'any'}
                  active={filters.maxTime === value}
                  onClick={() => set('maxTime')(value)}
                >
                  {label}
                </PillButton>
              ))}
            </div>
          </div>

          {/* Servings override */}
          {onGlobalServingsChange && (
            <div>
              <p className="text-sm font-bold mb-2.5 flex items-center gap-1.5">
                <Users size={15} strokeWidth={1.75} style={{ color: 'var(--ink-muted)' }} />
                Servings
              </p>
              <div className="flex flex-wrap gap-2">
                {SERVING_OPTIONS.map(({ value, label }) => (
                  <PillButton
                    key={label}
                    active={globalServings === value}
                    onClick={() => onGlobalServingsChange(value)}
                  >
                    {value ? `${label} ${value === 1 ? 'person' : 'people'}` : label}
                  </PillButton>
                ))}
              </div>
            </div>
          )}

          {/* Optional collapsible view of matched fridge/pantry ingredients */}
          {ingredientChips.length > 0 && (
            <div className="pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={() => setShowIngredients(v => !v)}
                aria-expanded={showIngredients}
                className="w-full flex items-center justify-between text-sm font-bold"
              >
                <span>Matching ingredients ({ingredientChips.length})</span>
                {showIngredients ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {showIngredients && (
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {ingredientChips.map(({ name, kind }) => (
                    <span
                      key={`${kind}-${name}`}
                      className="text-xs px-2.5 py-1 rounded-full border"
                      style={kind === 'staple'
                        ? { background: 'var(--fresh-tint)', borderColor: 'var(--fresh-soft)', color: 'var(--fresh)' }
                        : { background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--ink)' }}
                    >
                      {name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center gap-3"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          <Button type="button" variant="secondary" onClick={onReset}>
            Reset
          </Button>
          <Button type="button" variant="primary" className="flex-1" onClick={onClose}>
            {loading || resultCount === null
              ? 'Show recipes'
              : `Show ${resultCount} recipe${resultCount !== 1 ? 's' : ''}`}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default function FilterBar({
  filters,
  onChange,
  resultCount,
  loading,
  searchInput = '',
  onSearchInputChange,
  expiringCount = 0,
  globalServings = null,
  onGlobalServingsChange,
  ingredientChips = [],
}) {
  const [sheetOpen, setSheetOpen] = useState(false)

  const cuisineLabel = CUISINE_OPTIONS.find(o => o.value === (filters.cuisine || ''))?.label
  const dietLabel = DIETS.find(o => o.value === (filters.diet || ''))?.label
  const timeLabel = TIME_OPTIONS.find(o => o.value === (filters.maxTime || ''))?.label
  const sortLabel = SORTS.find(o => o.value === (filters.sort || 'popularity'))?.label

  const activeChips = []
  if (filters.cuisine) activeChips.push({ key: 'cuisine', label: cuisineLabel || filters.cuisine, clear: () => onChange({ ...filters, cuisine: '' }) })
  if (filters.diet)    activeChips.push({ key: 'diet',    label: dietLabel || filters.diet,       clear: () => onChange({ ...filters, diet: '' }) })
  if (filters.maxTime) activeChips.push({ key: 'maxTime', label: timeLabel || `≤ ${filters.maxTime}m`, clear: () => onChange({ ...filters, maxTime: '' }) })
  if (filters.sort && filters.sort !== 'popularity') {
    activeChips.push({ key: 'sort', label: sortLabel || filters.sort, clear: () => onChange({ ...filters, sort: 'popularity' }) })
  }
  if (globalServings && onGlobalServingsChange) {
    activeChips.push({
      key: 'servings',
      label: `${globalServings === 6 ? '6+' : globalServings} serving${globalServings === 1 ? '' : 's'}`,
      clear: () => onGlobalServingsChange(null),
    })
  }

  const activeCount = activeChips.length

  const handleResetAll = () => {
    onChange({
      ...filters,
      diet: '',
      maxTime: '',
      sort: 'popularity',
      cuisine: '',
      useSoon: false,
    })
    onGlobalServingsChange?.(null)
  }

  return (
    <div className="space-y-2.5 mb-5">
      {/* Row 1: compact Search + Filters trigger */}
      <div className="flex items-center gap-2.5">
        {onSearchInputChange && (
          <div className="relative flex-1 min-w-0">
            <Search
              size={16}
              strokeWidth={2}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--ink-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder="Search recipes…"
              aria-label="Search recipes by name"
              className="w-full h-11 pl-10 pr-9 rounded-full text-sm border-[1.5px] focus:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--saffron)]"
              style={{
                background: 'var(--surface)',
                borderColor: 'var(--ink)',
                color: 'var(--ink)',
              }}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => onSearchInputChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-[var(--bg-sunk)]"
                style={{ color: 'var(--ink-muted)' }}
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          className="h-11 px-4 rounded-full border-[1.5px] inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap flex-shrink-0 transition-colors"
          style={{
            background: activeCount > 0 ? 'var(--saffron)' : 'var(--surface)',
            borderColor: 'var(--ink)',
            color: 'var(--ink)',
          }}
        >
          <SlidersHorizontal size={15} strokeWidth={2} />
          <span>Filters{activeCount > 0 ? ` (${activeCount})` : ''}</span>
        </button>
      </div>

      {/* Row 2: quiet single-line strip for Use soon, active filter chips, and result count */}
      {(expiringCount > 0 || activeChips.length > 0 || (!loading && resultCount !== null)) && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
            {expiringCount > 0 && (
              <PillButton
                active={Boolean(filters.useSoon)}
                tone="carrot"
                onClick={() => onChange({ ...filters, useSoon: !filters.useSoon })}
              >
                Use soon ({expiringCount})
              </PillButton>
            )}

            {activeChips.map(chip => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                aria-label={`Remove filter: ${chip.label}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap flex-shrink-0"
                style={{
                  background: 'var(--saffron-tint)',
                  borderColor: 'var(--ink)',
                  color: 'var(--ink)',
                }}
              >
                <span>{chip.label}</span>
                <X size={12} />
              </button>
            ))}

            {activeChips.length > 1 && (
              <button
                type="button"
                onClick={handleResetAll}
                className="text-xs font-semibold px-1.5 py-1 whitespace-nowrap flex-shrink-0 hover:underline underline-offset-2"
                style={{ color: 'var(--brand)' }}
              >
                Clear
              </button>
            )}
          </div>

          {!loading && resultCount !== null && (
            <span className="text-xs sm:text-sm tabular-nums whitespace-nowrap flex-shrink-0" style={{ color: 'var(--ink-muted)' }}>
              {resultCount} recipe{resultCount !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      )}

      {sheetOpen && (
        <FilterSheet
          filters={filters}
          onChange={onChange}
          globalServings={globalServings}
          onGlobalServingsChange={onGlobalServingsChange}
          ingredientChips={ingredientChips}
          resultCount={resultCount}
          loading={loading}
          onReset={handleResetAll}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  )
}
