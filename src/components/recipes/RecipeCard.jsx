import { Clock, Lock, Users } from 'lucide-react'
import SaveButton from './SaveButton'
import Produce from '../ui/Produce'
import { produceKey } from '../../lib/produceMap'

const MAX_SEGMENTS = 12

/**
 * IngredientMeter — one segment per ingredient. Green = in your fridge,
 * carrot outline = still to buy. Replaces the old "72% match" pill with the
 * actual shape of the shopping gap.
 */
function IngredientMeter({ used, missed }) {
  const total = used + missed
  if (total === 0) return null

  // Long ingredient lists are scaled down so segments stay legible.
  const segs   = Math.min(total, MAX_SEGMENTS)
  const filled = total <= MAX_SEGMENTS ? used : Math.round((used / total) * MAX_SEGMENTS)

  const label = missed === 0
    ? 'Everything is in your fridge'
    : `${used} of ${total} in your fridge`

  return (
    <div className="min-w-0 flex-1">
      <div
        className="flex gap-[3px]"
        role="img"
        aria-label={label}
      >
        {Array.from({ length: segs }, (_, i) => (
          <span
            key={i}
            className="meter-seg h-2.5 flex-1 rounded-[3px]"
            style={{
              '--i': i,
              background:  i < filled ? 'var(--fresh)' : 'transparent',
              boxShadow:   i < filled ? 'inset 0 0 0 1.5px var(--ink)' : 'inset 0 0 0 1.5px var(--carrot-soft)',
            }}
          />
        ))}
      </div>
      <p className="text-sm mt-1.5 tabular-nums" style={{ color: missed === 0 ? 'var(--fresh)' : 'var(--ink-muted)', fontWeight: missed === 0 ? 600 : 500 }}>
        {label}
      </p>
    </div>
  )
}

export function RecipeCardSkeleton() {
  return (
    <div aria-hidden="true" data-testid="skeleton">
      <div
        className="aspect-[4/3] rounded-[10px] skeleton-shimmer"
        style={{ border: '2px solid var(--border)' }}
      />
      <div className="pt-3.5 space-y-2.5">
        <div className="h-5 rounded-[5px] skeleton-shimmer" style={{ width: '82%' }} />
        <div className="flex gap-3">
          <div className="h-3.5 rounded-[4px] skeleton-shimmer" style={{ width: '24%' }} />
          <div className="h-3.5 rounded-[4px] skeleton-shimmer" style={{ width: '16%' }} />
        </div>
        <div className="flex gap-[3px] pt-2">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="h-2.5 flex-1 rounded-[3px] skeleton-shimmer" />
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * RecipeCard — an editorial tile, not a box: framed photo, serif title,
 * the ingredient meter underneath. The photo and the title are separate
 * buttons so the save button is never nested inside another button.
 */
export default function RecipeCard({ recipe, onClick, isSaved = false, onSave, priority = false, expiringMatch = '' }) {
  const used   = recipe.usedIngredientCount   ?? recipe.usedIngredients?.length   ?? 0
  const missed = recipe.missedIngredientCount ?? recipe.missedIngredients?.length ?? 0
  const open   = () => onClick(recipe)

  return (
    <article className="group">
      <div className="relative">
        <button onClick={open} className="block w-full text-left" aria-label={`View recipe: ${recipe.title}`} tabIndex={-1}>
          <div
            className="aspect-[4/3] overflow-hidden rounded-[10px] grid place-items-center"
            style={{ background: 'var(--bg-sunk)', border: '2px solid var(--ink)' }}
          >
            {recipe.image
              ? (
                <img
                  src={recipe.image}
                  alt=""
                  loading={priority ? 'eager' : 'lazy'}
                  decoding="async"
                  fetchPriority={priority ? 'high' : undefined}
                  className="w-full h-full object-cover"
                />
              )
              : <Produce name={produceKey(recipe.title) ?? 'Tomatoes'} size={84} />}
          </div>
        </button>

        {recipe._private && (
          <div className="absolute top-2.5 left-2.5 pointer-events-none">
            <span
              className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full font-bold"
              style={{ background: 'var(--surface)', color: 'var(--ink)', border: '1.5px solid var(--ink)' }}
            >
              <Lock size={11} strokeWidth={2.2} aria-hidden="true" /> Private
            </span>
          </div>
        )}

        {(recipe.diets?.length > 0 || expiringMatch) && (
          <div className="absolute bottom-2 left-2 flex flex-wrap gap-1 pointer-events-none">
            {expiringMatch && (
              <span className="text-xs px-2.5 py-0.5 rounded-full font-bold"
                    style={{ background: 'var(--carrot-tint)', color: 'var(--carrot)', border: '1.5px solid var(--ink)' }}>
                Use {expiringMatch}
              </span>
            )}
            {recipe.diets?.slice(0, expiringMatch ? 1 : 2).map(d => (
              <span key={d} className="text-xs px-2.5 py-0.5 rounded-full font-bold capitalize"
                    style={{ background: 'var(--saffron)', color: 'var(--ink)', border: '1.5px solid var(--ink)' }}>
                {d}
              </span>
            ))}
          </div>
        )}

        {onSave && (
          <div className="absolute top-2.5 right-2.5">
            <SaveButton saved={isSaved} onClick={onSave} size="sm" />
          </div>
        )}
      </div>

      <button onClick={open} className="block w-full text-left mt-3.5">
        <h3 className="text-[22px] leading-[1.15] mb-1.5 line-clamp-2 group-hover:underline decoration-2 underline-offset-4">
          {recipe.title}
        </h3>
        <div className="flex items-center gap-4 text-sm" style={{ color: 'var(--ink-muted)' }}>
          {recipe.readyInMinutes && (
            <span className="flex items-center gap-1.5"><Clock size={14} strokeWidth={1.75} /> {recipe.readyInMinutes} min</span>
          )}
          {recipe.servings && (
            <span className="flex items-center gap-1.5"><Users size={14} strokeWidth={1.75} /> {recipe.servings}</span>
          )}
        </div>
      </button>

      <div className="mt-3">
        <IngredientMeter used={used} missed={missed} />
      </div>
    </article>
  )
}
