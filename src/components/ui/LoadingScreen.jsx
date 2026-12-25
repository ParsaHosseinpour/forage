import { useEffect, useState } from 'react'
import Produce from './Produce'

const PRODUCE_CYCLE = ['Tomatoes', 'Spinach', 'Lemon', 'Carrot']
const METER_COLORS = [
  'var(--spinach)',
  'var(--butter)',
  'var(--tomato)',
  'var(--carrot-hue)',
  'var(--radish)',
]

/**
 * Custom Forage loading experience. Uses the brand's hand-drawn produce
 * stickers, Young Serif headings, ink outlines, and ingredient-meter rhythm.
 *
 * Variants:
 *  - 'page'   : full-viewport auth/app startup screen
 *  - 'inline' : compact editorial banner rendered above recipe skeletons
 */
export default function LoadingScreen({
  variant = 'page',
  title,
  subtitle,
}) {
  const [idx, setIdx] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      setIdx(prev => (prev + 1) % PRODUCE_CYCLE.length)
    }, 1100)
    return () => clearInterval(id)
  }, [])

  const activeArt = PRODUCE_CYCLE[idx]

  if (variant === 'inline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-[12px] px-5 py-4 mb-7 fade-in"
        style={{
          background: 'var(--surface)',
          border: '2px solid var(--ink)',
          boxShadow: '3px 3px 0 var(--ink)',
        }}
      >
        <div
          className="w-12 h-12 rounded-[10px] grid place-items-center shrink-0"
          style={{
            background: 'var(--butter)',
            border: '2px solid var(--ink)',
          }}
        >
          <span className="produce-hop inline-flex">
            <Produce name={activeArt} size={32} />
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p
            className="text-xl leading-tight"
            style={{ fontFamily: 'var(--font-display)', color: 'var(--ink)' }}
          >
            {title ?? 'Matching recipes to your fridge…'}
          </p>
          {subtitle && (
            <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex gap-1.5 shrink-0" aria-hidden="true">
          {METER_COLORS.map((color, i) => (
            <span
              key={color}
              className="meter-wave w-5 h-2.5 rounded-[3px]"
              style={{
                '--i': i,
                background: color,
                border: '1.5px solid var(--ink)',
              }}
            />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
      style={{ background: 'var(--bg)' }}
    >
      <div
        className="w-24 h-24 rounded-[22px] grid place-items-center mb-6"
        style={{
          background: 'var(--butter)',
          border: '2.5px solid var(--ink)',
          boxShadow: '5px 5px 0 var(--ink)',
        }}
      >
        <span className="produce-hop inline-flex">
          <Produce name={activeArt} size={64} />
        </span>
      </div>

      <h1
        className="text-[36px] leading-none mb-2"
        style={{ fontFamily: 'var(--font-display)', color: 'var(--ink)' }}
      >
        {title ?? 'Forage'}
      </h1>

      <p className="text-[15px] mb-6 max-w-xs" style={{ color: 'var(--ink-muted)' }}>
        {subtitle ?? 'Opening your kitchen…'}
      </p>

      <div className="flex gap-2" aria-hidden="true">
        {METER_COLORS.map((color, i) => (
          <span
            key={color}
            className="meter-wave w-7 h-3 rounded-[4px]"
            style={{
              '--i': i,
              background: color,
              border: '2px solid var(--ink)',
            }}
          />
        ))}
      </div>
    </div>
  )
}

/** Compact inline wave shown while prefetching the next 24 recipes on scroll. */
export function LoadingMoreIndicator({ label = 'Preparing the next batch…' }) {
  return (
    <div role="status" aria-live="polite" className="inline-flex items-center gap-3">
      <div className="flex gap-1" aria-hidden="true">
        {METER_COLORS.slice(0, 3).map((color, i) => (
          <span
            key={color}
            className="meter-wave w-3.5 h-2 rounded-[2px]"
            style={{
              '--i': i,
              background: color,
              border: '1.5px solid var(--ink)',
            }}
          />
        ))}
      </div>
      <span className="text-sm font-medium" style={{ color: 'var(--ink-muted)' }}>
        {label}
      </span>
    </div>
  )
}
