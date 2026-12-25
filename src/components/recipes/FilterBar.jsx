import { Search, X } from 'lucide-react'
import { DIETS } from '../../lib/preferences'
import { CUISINE_OPTIONS } from '../../lib/recipeDb'

const TIME_OPTIONS = [
  { value: '',   label: 'Any time' },
  { value: '15', label: '≤ 15 min' },
  { value: '30', label: '≤ 30 min' },
  { value: '60', label: '≤ 1 hour' },
]

const SORTS = [
  { value: 'min-missing-ingredients', label: 'Fewest missing' },
  { value: 'max-used-ingredients',    label: 'Most matching'  },
  { value: 'popularity',              label: 'Best match'     },
  { value: 'time',                    label: 'Quickest'       },
]

export default function FilterBar({
  filters,
  onChange,
  resultCount,
  loading,
  searchInput = '',
  onSearchInputChange,
  expiringCount = 0,
}) {
  const set = (key) => (value) => onChange({ ...filters, [key]: value })

  return (
    <div className="space-y-4 mb-8">

      {/* Title search input + optional Use-soon quick filter */}
      {(onSearchInputChange || expiringCount > 0) && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          {onSearchInputChange && (
            <div className="relative flex-1 max-w-md">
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
                placeholder="Search recipes by name (e.g. Ghormeh, pasta)…"
                aria-label="Search recipes by name"
                className="w-full h-10 pl-10 pr-9 rounded-full text-sm border-[1.5px] focus:outline-none focus-visible:ring-2"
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

          {expiringCount > 0 && (
            <button
              type="button"
              onClick={() => set('useSoon')(!filters.useSoon)}
              aria-pressed={Boolean(filters.useSoon)}
              className="px-3.5 py-2 rounded-full text-sm border-[1.5px] transition-colors duration-100 whitespace-nowrap self-start sm:self-auto"
              style={{
                background:  filters.useSoon ? 'var(--carrot-tint)' : 'var(--surface)',
                color:       filters.useSoon ? 'var(--carrot)'      : 'var(--ink)',
                borderColor: filters.useSoon ? 'var(--carrot)'      : 'var(--ink)',
                fontWeight:  filters.useSoon ? 700 : 600,
              }}
            >
              Use soon ({expiringCount})
            </button>
          )}
        </div>
      )}

      {/* Cuisine pills */}
      <div>
        <p className="text-sm font-semibold mb-2.5">Cuisine</p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 sm:flex-wrap">
          {CUISINE_OPTIONS.map(({ value, label }) => {
            const active = (filters.cuisine || '') === value
            return (
              <button
                key={value || 'all'}
                type="button"
                onClick={() => set('cuisine')(value)}
                className="px-3.5 py-1.5 rounded-full text-sm border-[1.5px] transition-colors duration-100 whitespace-nowrap flex-shrink-0"
                aria-pressed={active}
                style={{
                  background:  active ? 'var(--saffron)' : 'var(--surface)',
                  color:       'var(--ink)',
                  borderColor: 'var(--ink)',
                  fontWeight:  active ? 600 : 500,
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Diet pills */}
      <div>
        <p className="text-sm font-semibold mb-2.5">Diet</p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 sm:flex-wrap">
          {DIETS.map(({ value, label }) => {
            const active = filters.diet === value
            return (
              <button
                key={value}
                type="button"
                onClick={() => set('diet')(value)}
                className="px-3.5 py-1.5 rounded-full text-sm border-[1.5px] transition-colors duration-100 whitespace-nowrap flex-shrink-0"
                aria-pressed={active}
                style={{
                  background:   active ? 'var(--saffron)' : 'var(--surface)',
                  color:        'var(--ink)',
                  borderColor:  'var(--ink)',
                  fontWeight:   active ? 600            : 500,
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Time + Sort row */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">

        {/* Max cook time */}
        <div className="flex items-center gap-2 min-w-0 max-w-full">
          <span className="text-sm font-semibold">
            Time
          </span>
          <div className="flex gap-1 overflow-x-auto no-scrollbar">
            {TIME_OPTIONS.map(({ value, label }) => {
              const active = filters.maxTime === value
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => set('maxTime')(value)}
                  className="px-3 py-1 rounded-full text-[13px] border-[1.5px] transition-colors duration-100 whitespace-nowrap flex-shrink-0"
                  style={{
                    background:  active ? 'var(--saffron)' : 'var(--surface)',
                    color:       active ? 'var(--ink)'        : 'var(--ink-muted)',
                    borderColor: 'var(--ink)',
                    fontWeight:  active ? 600 : 500,
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="hidden sm:block w-px h-4" style={{ background: 'var(--border)' }} />

        {/* Sort */}
        <div className="flex items-center gap-2 min-w-0 max-w-full">
          <span className="text-sm font-semibold">
            Sort
          </span>
          <div className="flex gap-1 overflow-x-auto no-scrollbar">
            {SORTS.map(({ value, label }) => {
              const active = (filters.sort || 'min-missing-ingredients') === value
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => set('sort')(value)}
                  className="px-3 py-1 rounded-full text-[13px] border-[1.5px] transition-colors duration-100 whitespace-nowrap flex-shrink-0"
                  style={{
                    background:  active ? 'var(--saffron)' : 'var(--surface)',
                    color:       active ? 'var(--ink)'        : 'var(--ink-muted)',
                    borderColor: 'var(--ink)',
                    fontWeight:  active ? 600 : 500,
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Result count */}
        {!loading && resultCount !== null && (
          <span className="ml-auto text-sm tabular-nums" style={{ color: 'var(--ink-muted)' }}>
            {resultCount} recipe{resultCount !== 1 ? 's' : ''} found
          </span>
        )}
      </div>
    </div>
  )
}
