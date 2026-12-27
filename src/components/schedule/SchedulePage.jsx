import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Trash2,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
  ChefHat,
  Plus,
  Copy,
  CalendarDays,
  Calendar,
  ArrowRight,
  Clock,
} from 'lucide-react'
import { useMealPlan, clearPlannerWeekCache, DAY_NAMES, SLOT_TYPES, parseLocalDate, shiftWeek, dayMonth } from '../../hooks/useMealPlan'
import { getMealPlan, addMealPlanSlots } from '../../lib/supabase'
import { useFridge } from '../../hooks/useFridge'
import { usePantry } from '../../hooks/usePantry'
import { useSavedRecipes } from '../../hooks/useSavedRecipes'
import { useCookHistory } from '../../hooks/useCookHistory'
import { useToast } from '../ui/toastContext'
import { buildDeductionPlan } from '../../lib/cookUtils'
import Button from '../ui/Button'
import { SlotIcon } from '../ui/glyphs'
import { useDeferredDelete } from '../../hooks/useDeferredDelete'
import PageHeader from '../layout/PageHeader'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import OfflineNotice from '../ui/OfflineNotice'
import PlanMealModal from './PlanMealModal'

// ── Design tokens (strict Forage palette) ─────────────────────────────────────

const SLOT_CONFIG = {
  breakfast: { label: 'Breakfast', bg: 'var(--saffron-tint)', dot: '#D4A017',            ring: 'var(--saffron)',     text: 'var(--saffron-ink)' },
  lunch:     { label: 'Lunch',     bg: 'var(--fresh-tint)',   dot: 'var(--fresh)',       ring: 'var(--fresh-soft)',  text: 'var(--fresh)'       },
  dinner:    { label: 'Dinner',    bg: '#FBE3DE',             dot: 'var(--tomato)',      ring: '#E8A598',            text: '#A8281A'            },
  snack:     { label: 'Snack',     bg: 'var(--carrot-tint)',  dot: 'var(--carrot-hue)',  ring: 'var(--carrot-soft)', text: 'var(--carrot)'      },
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getDayDate(weekStart, dayIdx) {
  const d = parseLocalDate(weekStart)
  d.setDate(d.getDate() + dayIdx)
  return d
}

function getDayNumber(weekStart, dayIdx) {
  return getDayDate(weekStart, dayIdx).getDate()
}

function formatDayLabel(weekStart, dayIdx) {
  return getDayDate(weekStart, dayIdx).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function formatCompactWeekRange(weekStart) {
  const mon = parseLocalDate(weekStart)
  const sun = new Date(mon)
  sun.setDate(sun.getDate() + 6)
  const monMonth = mon.toLocaleDateString(undefined, { month: 'short' })
  const sunMonth = sun.toLocaleDateString(undefined, { month: 'short' })
  if (monMonth === sunMonth) {
    return `${monMonth} ${mon.getDate()} – ${sun.getDate()}`
  }
  return `${monMonth} ${mon.getDate()} – ${sunMonth} ${sun.getDate()}`
}

function getTodayIdx(weekStart) {
  const today = new Date().toDateString()
  for (let i = 0; i < 7; i++) {
    if (getDayDate(weekStart, i).toDateString() === today) return i
  }
  return -1
}

function countDayMeals(daySlots = {}) {
  return SLOT_TYPES.reduce((sum, type) => sum + (daySlots[type]?.length ?? 0), 0)
}

function getActiveSlotTypes(daySlots = {}) {
  return SLOT_TYPES.filter(type => (daySlots[type]?.length ?? 0) > 0)
}

function totalSlots(grid) {
  return Object.values(grid).reduce((sum, day) => sum + countDayMeals(day), 0)
}

function findNextPlannedDay(grid, fromDay) {
  // Prefer upcoming days in the same week first, then wrap around earlier days.
  for (let step = 1; step <= 6; step++) {
    const idx = (fromDay + step) % 7
    const count = countDayMeals(grid[idx])
    if (count > 0) return { dayIdx: idx, count }
  }
  return null
}

// ── Shared meal item row (mobile day & week overview) ─────────────────────────

function MealRow({ slot, showSlotLabel = false, onOpenRecipe, onCookNow, onRemove, cooking, readOnly, onOfflineAttempt }) {
  const recipe = slot.recipe_json ?? {}
  const cfg = SLOT_CONFIG[slot.slot_type] ?? SLOT_CONFIG.dinner
  const busy = cooking === slot.id
  const mutedCls = readOnly ? 'opacity-50 cursor-not-allowed' : ''

  return (
    <div
      className="flex items-center gap-3 rounded-[12px] p-2.5 border"
      style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}
    >
      <button
        type="button"
        onClick={() => onOpenRecipe(recipe)}
        disabled={!recipe.id}
        className="flex items-center gap-3 flex-1 min-w-0 text-left disabled:cursor-default cursor-pointer"
      >
        {recipe.image ? (
          <img
            src={recipe.image}
            alt=""
            className="w-12 h-12 rounded-[9px] object-cover flex-shrink-0 border"
            style={{ borderColor: 'var(--border)' }}
          />
        ) : (
          <div
            className="w-12 h-12 rounded-[9px] grid place-items-center flex-shrink-0"
            style={{ background: cfg.bg, color: cfg.text }}
            aria-hidden="true"
          >
            <SlotIcon slot={slot.slot_type} size={30} />
          </div>
        )}
        <div className="flex-1 min-w-0">
          {showSlotLabel && (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-bold mb-0.5"
              style={{ color: cfg.text }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: cfg.dot }} aria-hidden="true" />
              {cfg.label}
            </span>
          )}
          <p className="text-[14px] font-semibold leading-snug line-clamp-2" style={{ color: 'var(--ink)' }}>
            {recipe.title ?? 'Recipe'}
          </p>
          {recipe.readyInMinutes && (
            <p className="inline-flex items-center gap-1 text-xs mt-0.5 tabular-nums" style={{ color: 'var(--ink-muted)' }}>
              <Clock size={11} aria-hidden="true" />
              {recipe.readyInMinutes} min
            </p>
          )}
        </div>
      </button>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        <button
          type="button"
          onClick={() => (readOnly ? onOfflineAttempt() : onCookNow(slot))}
          disabled={busy}
          aria-disabled={readOnly || undefined}
          className={`inline-flex items-center gap-1 px-3 py-2 rounded-[9px] text-xs font-bold border cursor-pointer transition-colors ${mutedCls}`}
          style={{
            background: 'var(--brand-tint)',
            borderColor: 'var(--fresh-soft)',
            color: 'var(--brand)',
          }}
        >
          {busy
            ? <span className="spinner" style={{ width: 12, height: 12 }} />
            : <><ChefHat size={13} strokeWidth={2.2} /> Cook</>}
        </button>
        <button
          type="button"
          onClick={() => (readOnly ? onOfflineAttempt() : onRemove(slot.id))}
          aria-disabled={readOnly || undefined}
          aria-label={`Remove ${recipe.title ?? 'meal'}`}
          className={`p-2 rounded-[9px] cursor-pointer transition-colors ${mutedCls}`}
          style={{ background: 'var(--danger-tint)', color: 'var(--danger)' }}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  )
}

// ── Desktop slot chip ─────────────────────────────────────────────────────────

function SlotChip({ slot, onOpenRecipe, onRemove, onCookNow, cooking, slotCfg, readOnly, onOfflineAttempt }) {
  const recipe = slot.recipe_json ?? {}
  const busy   = cooking === slot.id
  const mutedCls = readOnly ? 'opacity-50 cursor-not-allowed' : ''

  return (
    <div
      className="group rounded-[10px] overflow-hidden border"
      style={{
        background: 'var(--surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="h-1 w-full" style={{ background: slotCfg.ring }} />

      <div className="p-2">
        <button
          type="button"
          onClick={() => onOpenRecipe(recipe)}
          disabled={!recipe.id}
          className="w-full flex items-start gap-2 text-left disabled:cursor-default cursor-pointer"
        >
          {recipe.image && (
            <img
              src={recipe.image}
              alt=""
              className="flex-shrink-0 w-9 h-9 rounded-[7px] object-cover border"
              style={{ borderColor: 'var(--border)' }}
            />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold leading-snug line-clamp-2" style={{ color: 'var(--ink)' }}>
              {recipe.title ?? 'Recipe'}
            </p>
            {recipe.readyInMinutes && (
              <p className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                {recipe.readyInMinutes} min
              </p>
            )}
          </div>
        </button>

        <div className="flex gap-1 mt-2">
          <button
            type="button"
            onClick={() => (readOnly ? onOfflineAttempt() : onCookNow(slot))}
            disabled={busy}
            aria-disabled={readOnly || undefined}
            className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[7px] text-[11px] font-bold transition-colors border cursor-pointer ${mutedCls}`}
            style={{ background: 'var(--brand-tint)', color: 'var(--brand)', borderColor: 'var(--fresh-soft)' }}
            title={readOnly ? 'Reconnect to cook and update your fridge' : 'Cook now — deducts fridge'}
          >
            {busy
              ? <span className="spinner" style={{ width: 10, height: 10 }} />
              : <><ChefHat size={11} strokeWidth={2.2} /> Cook</>}
          </button>
          <button
            type="button"
            onClick={() => (readOnly ? onOfflineAttempt() : onRemove(slot.id))}
            aria-disabled={readOnly || undefined}
            aria-label={`Remove ${recipe.title ?? 'meal'}`}
            className={`px-1.5 py-1 rounded-[7px] transition-colors cursor-pointer ${mutedCls}`}
            style={{ background: 'var(--danger-tint)', color: 'var(--danger)' }}
            title={readOnly ? 'Reconnect to remove meals' : 'Remove'}
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Desktop day column ────────────────────────────────────────────────────────

function DayColumn({ dayIdx, weekStart, todayIdx, grid, onOpenRecipe, onAddSlot, onCookNow, onRemove, cooking, readOnly, onOfflineAttempt }) {
  const isNow     = dayIdx === todayIdx
  const dateLabel = formatDayLabel(weekStart, dayIdx)
  const daySlots  = grid[dayIdx] ?? {}
  const dayCount  = countDayMeals(daySlots)
  const mutedCls  = readOnly ? 'opacity-50 cursor-not-allowed' : ''

  return (
    <div
      className="rounded-[15px] overflow-hidden flex flex-col border"
      style={{
        background: isNow ? 'var(--surface)' : 'var(--bg)',
        borderColor: isNow ? 'var(--ink)' : 'var(--border)',
        borderWidth: isNow ? 2 : 1,
      }}
    >
      {/* Day header */}
      <div
        className="flex items-center justify-between gap-1.5 py-2.5 px-2.5 border-b"
        style={{
          background: isNow ? 'var(--brand)' : 'var(--surface)',
          borderColor: isNow ? 'var(--ink)' : 'var(--border)',
        }}
      >
        <div className="min-w-0">
          <p
            className="text-[11px] font-bold uppercase tracking-wide leading-none"
            style={{ color: isNow ? 'rgba(255,255,255,0.88)' : 'var(--ink-muted)' }}
          >
            {DAY_NAMES[dayIdx].slice(0, 3)}
          </p>
          <p
            className="text-sm font-bold mt-1 leading-none tabular-nums"
            style={{ color: isNow ? '#fff' : 'var(--ink)' }}
          >
            {dateLabel}
          </p>
        </div>
        {dayCount > 0 && (
          <span
            className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full grid place-items-center text-[11px] font-bold tabular-nums"
            style={{
              background: isNow ? 'var(--saffron)' : 'var(--brand-tint)',
              color: isNow ? 'var(--ink)' : 'var(--brand)',
            }}
            aria-label={`${dayCount} meal${dayCount !== 1 ? 's' : ''}`}
          >
            {dayCount}
          </span>
        )}
      </div>

      {/* Slots */}
      <div className="flex-1 p-1.5 space-y-1.5">
        {SLOT_TYPES.map(slotType => {
          const cfg   = SLOT_CONFIG[slotType]
          const items = daySlots[slotType] ?? []
          return (
            <div
              key={slotType}
              className="rounded-[10px] p-1.5 space-y-1.5"
              style={items.length
                ? { background: cfg.bg }
                : { border: '1px dashed var(--border)', background: 'transparent' }}
            >
              <div className="flex items-center justify-between px-1">
                <p
                  className="flex items-center gap-1 text-[11px] font-bold"
                  style={{ color: items.length ? cfg.text : 'var(--ink-muted)' }}
                >
                  <SlotIcon slot={slotType} size={16} /> {cfg.label}
                </p>
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => (readOnly ? onOfflineAttempt() : onAddSlot(dayIdx, slotType))}
                    aria-disabled={readOnly || undefined}
                    aria-label={`Add another ${cfg.label} on ${DAY_NAMES[dayIdx]}`}
                    className={`w-5 h-5 rounded-full grid place-items-center hover:bg-white/70 cursor-pointer ${mutedCls}`}
                    style={{ color: cfg.text }}
                  >
                    <Plus size={12} strokeWidth={2.5} />
                  </button>
                )}
              </div>

              {items.map(slot => (
                <SlotChip
                  key={slot.id}
                  slot={slot}
                  slotCfg={cfg}
                  onOpenRecipe={onOpenRecipe}
                  onRemove={onRemove}
                  onCookNow={onCookNow}
                  cooking={cooking}
                  readOnly={readOnly}
                  onOfflineAttempt={onOfflineAttempt}
                />
              ))}

              {items.length === 0 && (
                <button
                  type="button"
                  onClick={() => (readOnly ? onOfflineAttempt() : onAddSlot(dayIdx, slotType))}
                  aria-disabled={readOnly || undefined}
                  aria-label={`Add ${cfg.label} on ${DAY_NAMES[dayIdx]}`}
                  className={`w-full py-2 rounded-[8px] flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${readOnly ? mutedCls : 'hover:bg-[var(--saffron-tint)]'}`}
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <Plus size={12} strokeWidth={2.2} /> Add
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Mobile day view — calm single-action empty rows, rich filled cards ────────

function MobileDayView({ selectedDay, grid, onOpenRecipe, onAddSlot, onCookNow, onRemove, cooking, readOnly, onOfflineAttempt }) {
  const daySlots = grid[selectedDay] ?? {}
  const mutedCls = readOnly ? 'opacity-50 cursor-not-allowed' : ''

  return (
    <div className="space-y-2.5">
      {SLOT_TYPES.map(slotType => {
        const cfg   = SLOT_CONFIG[slotType]
        const items = daySlots[slotType] ?? []

        // Empty slot: ONE calm, compact 60px tappable row (zero duplicate buttons!)
        if (items.length === 0) {
          return (
            <button
              key={slotType}
              type="button"
              onClick={() => (readOnly ? onOfflineAttempt() : onAddSlot(selectedDay, slotType))}
              aria-disabled={readOnly || undefined}
              aria-label={`Plan ${cfg.label.toLowerCase()}`}
              className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-[15px] border text-left transition-colors cursor-pointer ${readOnly ? mutedCls : 'hover:bg-[var(--bg-sunk)]/50 active:scale-[0.99]'}`}
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <span
                className="shrink-0 w-9 h-9 rounded-[10px] grid place-items-center"
                style={{ background: cfg.bg, color: cfg.text }}
                aria-hidden="true"
              >
                <SlotIcon slot={slotType} size={26} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-bold leading-snug" style={{ color: 'var(--ink)' }}>
                  {cfg.label}
                </span>
                <span className="block text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  Tap to plan
                </span>
              </span>
              <span
                className="shrink-0 w-8 h-8 rounded-full border grid place-items-center"
                style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--ink)' }}
                aria-hidden="true"
              >
                <Plus size={16} strokeWidth={2.25} />
              </span>
            </button>
          )
        }

        // Filled slot: prominent card with tinted header + Add another button
        return (
          <section
            key={slotType}
            className="rounded-[15px] overflow-hidden border-[1.5px]"
            style={{ background: 'var(--surface)', borderColor: 'var(--ink)' }}
          >
            <div
              className="flex items-center gap-2 px-4 py-2.5 border-b"
              style={{ background: cfg.bg, borderColor: 'var(--border)' }}
            >
              <SlotIcon slot={slotType} size={22} />
              <p className="text-sm font-bold" style={{ color: cfg.text }}>{cfg.label}</p>
              <span
                className="text-[11px] font-bold px-1.5 py-0.5 rounded-full tabular-nums"
                style={{ background: 'rgba(255,255,255,0.65)', color: cfg.text }}
              >
                {items.length}
              </span>
              <button
                type="button"
                onClick={() => (readOnly ? onOfflineAttempt() : onAddSlot(selectedDay, slotType))}
                aria-disabled={readOnly || undefined}
                aria-label={`Add another ${cfg.label} on ${DAY_NAMES[selectedDay]}`}
                className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${mutedCls}`}
                style={{
                  background: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
              >
                <Plus size={12} strokeWidth={2.5} /> Add
              </button>
            </div>

            <div className="p-2.5 space-y-2">
              {items.map(slot => (
                <MealRow
                  key={slot.id}
                  slot={slot}
                  onOpenRecipe={onOpenRecipe}
                  onCookNow={onCookNow}
                  onRemove={onRemove}
                  cooking={cooking}
                  readOnly={readOnly}
                  onOfflineAttempt={onOfflineAttempt}
                />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

// ── Mobile week overview — see all planned meals across the week at once ─────

function MobileWeekOverview({
  weekStart,
  todayIdx,
  grid,
  onSelectDay,
  onOpenRecipe,
  onCookNow,
  onRemove,
  cooking,
  readOnly,
  onOfflineAttempt,
}) {
  return (
    <div className="space-y-2.5">
      {[...Array(7)].map((_, dayIdx) => {
        const isNow = dayIdx === todayIdx
        const daySlots = grid[dayIdx] ?? {}
        const items = SLOT_TYPES.flatMap(type => daySlots[type] ?? [])
        const dateNum = getDayNumber(weekStart, dayIdx)

        return (
          <section
            key={dayIdx}
            className="rounded-[15px] overflow-hidden border"
            style={{
              background: 'var(--surface)',
              borderColor: isNow ? 'var(--ink)' : 'var(--border)',
              borderWidth: isNow ? 1.5 : 1,
            }}
          >
            <button
              type="button"
              onClick={() => onSelectDay(dayIdx)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer hover:bg-[var(--bg)] transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="shrink-0 w-9 h-9 rounded-[10px] grid place-items-center text-sm font-bold tabular-nums"
                  style={{
                    background: isNow ? 'var(--brand)' : 'var(--bg-sunk)',
                    color: isNow ? '#fff' : 'var(--ink)',
                  }}
                >
                  {dateNum}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-bold" style={{ color: 'var(--ink)' }}>
                      {DAY_NAMES[dayIdx]}
                    </span>
                    {isNow && (
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full border"
                        style={{ background: 'var(--saffron)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
                      >
                        Today
                      </span>
                    )}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                    {items.length > 0
                      ? `${items.length} meal${items.length !== 1 ? 's' : ''} planned`
                      : 'Open · tap to plan'}
                  </p>
                </div>
              </div>
              <ChevronRight size={17} style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
            </button>

            {items.length > 0 && (
              <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t" style={{ borderColor: 'var(--border)' }}>
                {items.map(slot => (
                  <MealRow
                    key={slot.id}
                    slot={slot}
                    showSlotLabel
                    onOpenRecipe={onOpenRecipe}
                    onCookNow={onCookNow}
                    onRemove={onRemove}
                    cooking={cooking}
                    readOnly={readOnly}
                    onOfflineAttempt={onOfflineAttempt}
                  />
                ))}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function SchedulePage({ user }) {
  const online   = useOnlineStatus()
  const navigate = useNavigate()
  const toast    = useToast()
  const [weekOffset, setWeekOffset] = useState(0)
  const [mobileView, setMobileView] = useState('day') // 'day' | 'week'
  const {
    slots: allSlots,
    grid: rawGrid,
    weekStart,
    addSlot,
    removeSlot,
    loading,
    fromCache,
    savedAt,
    error: planError,
  } = useMealPlan(user.id, weekOffset)
  const { pending, request: requestRemove } = useDeferredDelete(removeSlot)
  const { saved } = useSavedRecipes(user.id)

  const readOnly = !online || Boolean(fromCache)
  const notifyOffline = () => {
    toast({
      type: 'info',
      message: 'You’re offline — reconnect to edit your meal plan.',
      duration: 3000,
    })
  }
  const savedTimeLabel = savedAt
    ? new Date(savedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null

  // Hide meals waiting out their Undo window.
  const grid = useMemo(() => {
    const g = {}
    for (const d of Object.keys(rawGrid)) {
      g[d] = {}
      for (const t of Object.keys(rawGrid[d])) g[d][t] = rawGrid[d][t].filter(x => !pending.has(x.id))
    }
    return g
  }, [rawGrid, pending])

  const [copying, setCopying] = useState(false)
  const copyForward = async () => {
    if (readOnly) { notifyOffline(); return }
    setCopying(true)
    try {
      const target = shiftWeek(weekStart, 7)
      const { data: existing } = await getMealPlan(user.id, target)
      const has = new Set((existing ?? []).map(x => `${x.slot_day}|${x.slot_type}|${x.recipe_id}`))
      const rows = allSlots
        .filter(x => !pending.has(x.id) && !has.has(`${x.slot_day}|${x.slot_type}|${x.recipe_id}`))
        .map(x => ({
          user_id: user.id,
          week_start: target,
          slot_day: x.slot_day,
          slot_type: x.slot_type,
          recipe_json: x.recipe_json,
          recipe_id: x.recipe_id,
        }))
      if (rows.length === 0) {
        toast({ type: 'info', message: 'Next week already has these meals.', duration: 3500 })
      } else {
        const { error } = await addMealPlanSlots(rows)
        if (error) throw new Error(error.message)
        clearPlannerWeekCache(user.id, target)
        toast({
          type: 'success',
          message: `Copied ${rows.length} meal${rows.length !== 1 ? 's' : ''} to the week of ${dayMonth(target)}.`,
          duration: 6000,
          action: { label: 'View', onClick: () => setWeekOffset(o => o + 1) },
        })
      }
    } catch {
      toast({ type: 'error', message: 'Could not copy the week. Please try again.' })
    } finally {
      setCopying(false)
    }
  }

  const removeWithUndo = (id) => {
    if (readOnly) { notifyOffline(); return }
    const slot = allSlots.find(x => x.id === id)
    requestRemove(id, slot?.recipe_json?.title ?? 'Meal')
  }

  const { items: fridgeItems, remove: fridgeRemove, update: fridgeUpdate } = useFridge(user.id)
  const { staples } = usePantry(user.id)
  const { logCook } = useCookHistory(user.id)
  const allIngredients = useMemo(
    () => [...new Set([...fridgeItems.map(i => i.name), ...staples])],
    [fridgeItems, staples],
  )

  const [cooking, setCooking]     = useState(null)
  const [picker, setPicker]       = useState(null) // { dayIdx, slotType }
  const [mobileDay, setMobileDay] = useState(() => {
    const today = new Date().getDay()
    return today === 0 ? 6 : today - 1 // 0=Mon…6=Sun
  })

  const todayIdx       = useMemo(() => getTodayIdx(weekStart), [weekStart])
  const slotCount      = useMemo(() => totalSlots(grid), [grid])
  const mobileDayCount = countDayMeals(grid[mobileDay])
  const nextPlanned    = useMemo(
    () => (mobileDayCount === 0 && slotCount > 0 ? findNextPlannedDay(grid, mobileDay) : null),
    [grid, mobileDay, mobileDayCount, slotCount],
  )

  const compactWeekLabel = useMemo(() => formatCompactWeekRange(weekStart), [weekStart])

  const handleOpenRecipe = (recipe) => {
    if (!recipe?.id) return
    if (recipe._private || String(recipe.id).startsWith('private-')) {
      const privateId = recipe._userRecipeId || String(recipe.id).replace(/^private-/, '')
      navigate('/saved', { state: { openPrivateRecipeId: privateId } })
      return
    }
    navigate(`/r/${recipe.id}`)
  }

  const handleOpenPicker = (dayIdx, slotType) => {
    if (readOnly) { notifyOffline(); return }
    setPicker({ dayIdx, slotType })
  }

  const handlePickMeal = async (dayIdx, slotType, recipe) => {
    if (readOnly) { notifyOffline(); return }
    await addSlot(dayIdx, slotType, recipe)
    toast({
      type: 'success',
      message: `${recipe.title} added to ${DAY_NAMES[dayIdx]} ${SLOT_CONFIG[slotType].label.toLowerCase()}.`,
      duration: 3500,
    })
  }

  const handleCookNow = async (slot) => {
    if (readOnly) { notifyOffline(); return }
    const recipe = slot.recipe_json ?? {}
    const ings   = recipe.extendedIngredients ?? []
    const plan   = buildDeductionPlan(ings, fridgeItems, staples)

    setCooking(slot.id)
    try {
      for (const item of plan) {
        if (item.canCompute && item.willDelete) await fridgeRemove(item.fridgeItem.id)
        else if (item.canCompute)               await fridgeUpdate(item.fridgeItem.id, {
          quantity: Math.round(item.remaining * 100) / 100,
        })
      }
      try { await logCook(recipe, { meal_type: slot.slot_type }) } catch { /* non-fatal */ }
      await removeSlot(slot.id)
      toast({ type: 'success', message: `${recipe.title} cooked. Fridge updated.`, duration: 4000 })
    } catch (err) {
      toast({ type: 'error', message: `Cook failed: ${err.message}`, duration: 5000 })
    } finally {
      setCooking(null)
    }
  }

  const showOfflineEmpty = !online && !loading && !fromCache && slotCount === 0
  const showLoadError    = online && !loading && !fromCache && Boolean(planError) && slotCount === 0
  const showSavedBanner  = readOnly && !loading && Boolean(savedTimeLabel) && (fromCache || slotCount > 0)

  return (
    <div className="max-w-6xl mx-auto px-4 pt-4 pb-10 sm:py-6">

      <PageHeader
        width="max-w-6xl"
        title="Meal planner"
        art="Eggs"
        subtitle={
          slotCount > 0
            ? `${slotCount} meal${slotCount !== 1 ? 's' : ''} planned${weekOffset === 0 ? ' this week' : ''}`
            : 'Tap any meal slot to start planning'
        }
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => navigate('/saved')}>
              <ShoppingCart size={14} strokeWidth={2} /> Shopping list
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={copying}
              disabled={slotCount === 0}
              aria-disabled={readOnly || undefined}
              className={readOnly ? 'opacity-50 !cursor-not-allowed' : ''}
              onClick={copyForward}
            >
              <Copy size={13} strokeWidth={2} /> Copy week
            </Button>
          </div>
        }
      />

      {showSavedBanner && (
        <p
          role="status"
          className="mb-4 text-sm px-3.5 py-2 rounded-[10px] border inline-block"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
        >
          Offline · showing saved plan from {savedTimeLabel}
        </p>
      )}

      {(showOfflineEmpty || showLoadError) && (
        <div className="mb-5">
          <OfflineNotice what="meal plan" />
        </div>
      )}

      {/* ── Calm unified week switcher bar (single clean row) ── */}
      {!showOfflineEmpty && !showLoadError && (
        <div className="flex items-center justify-between gap-2 mb-4">
          <div
            className="inline-flex items-center gap-1 rounded-full p-1 border"
            role="group"
            aria-label="Choose week"
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              onClick={() => setWeekOffset(o => o - 1)}
              aria-label="Previous week"
              className="w-8 h-8 rounded-full grid place-items-center hover:bg-[var(--bg-sunk)] transition-colors cursor-pointer"
              style={{ color: 'var(--ink)' }}
            >
              <ChevronLeft size={16} strokeWidth={2.2} />
            </button>
            <span className="px-2 text-sm font-bold tabular-nums whitespace-nowrap" style={{ color: 'var(--ink)' }}>
              {compactWeekLabel}
            </span>
            <button
              type="button"
              onClick={() => setWeekOffset(o => o + 1)}
              aria-label="Next week"
              className="w-8 h-8 rounded-full grid place-items-center hover:bg-[var(--bg-sunk)] transition-colors cursor-pointer"
              style={{ color: 'var(--ink)' }}
            >
              <ChevronRight size={16} strokeWidth={2.2} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {weekOffset !== 0 && (
              <button
                type="button"
                onClick={() => setWeekOffset(0)}
                className="px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer hover:bg-[var(--bg-sunk)] transition-colors whitespace-nowrap"
                style={{ background: 'var(--surface)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
              >
                This week
              </button>
            )}

            {/* Mobile Day / Week segmented toggle */}
            <div
              className="sm:hidden inline-flex items-center rounded-full p-0.5 border"
              role="group"
              aria-label="Planner view"
              style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              {[
                { key: 'day', label: 'Day', Icon: Calendar },
                { key: 'week', label: 'Week', Icon: CalendarDays },
              ].map(({ key, label, Icon }) => {
                const active = mobileView === key
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMobileView(key)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer"
                    style={{
                      background: active ? 'var(--brand)' : 'transparent',
                      color: active ? '#fff' : 'var(--ink-muted)',
                    }}
                  >
                    <Icon size={12} strokeWidth={2.2} aria-hidden="true" />
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── Loading skeletons (both desktop and mobile) ── */}
      {loading && (
        <>
          <div className="hidden sm:grid grid-cols-7 gap-2.5">
            {[...Array(7)].map((_, i) => (
              <div key={i} className="h-80 rounded-[14px] skeleton-shimmer" />
            ))}
          </div>
          <div className="sm:hidden space-y-2.5">
            <div className="grid grid-cols-7 gap-1 mb-4">
              {[...Array(7)].map((_, i) => (
                <div key={i} className="h-14 rounded-[12px] skeleton-shimmer" />
              ))}
            </div>
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="h-16 rounded-[15px] skeleton-shimmer" />
            ))}
          </div>
        </>
      )}

      {!loading && !showOfflineEmpty && !showLoadError && (
        <>
          {/* ── Desktop 7-column planner board ── */}
          <div className="hidden sm:grid grid-cols-7 gap-2.5">
            {[...Array(7)].map((_, dayIdx) => (
              <DayColumn
                key={dayIdx}
                dayIdx={dayIdx}
                weekStart={weekStart}
                todayIdx={todayIdx}
                grid={grid}
                onOpenRecipe={handleOpenRecipe}
                onAddSlot={handleOpenPicker}
                onCookNow={handleCookNow}
                onRemove={removeWithUndo}
                cooking={cooking}
                readOnly={readOnly}
                onOfflineAttempt={notifyOffline}
              />
            ))}
          </div>

          {/* ── Mobile: Day view (with color-coded dots + jump pill) OR Week overview ── */}
          <div className="sm:hidden">
            {mobileView === 'day' ? (
              <>
                <div className="grid grid-cols-7 gap-1 mb-4" role="tablist" aria-label="Days of the week">
                  {[...Array(7)].map((_, dayIdx) => {
                    const isNow      = dayIdx === todayIdx
                    const isSelected = dayIdx === mobileDay
                    const count      = countDayMeals(grid[dayIdx])
                    const activeTypes = getActiveSlotTypes(grid[dayIdx])
                    const dayNum     = getDayNumber(weekStart, dayIdx)

                    return (
                      <button
                        key={dayIdx}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        aria-label={`${DAY_NAMES[dayIdx]} ${dayNum}${count > 0 ? `, ${count} meal${count !== 1 ? 's' : ''} planned` : ''}`}
                        onClick={() => setMobileDay(dayIdx)}
                        className="flex flex-col items-center justify-center py-2 px-0.5 rounded-[12px] border transition-colors cursor-pointer"
                        style={{
                          background: isSelected ? 'var(--brand)'
                                    : isNow      ? 'var(--brand-tint)'
                                    :              'var(--surface)',
                          borderColor: isSelected || isNow ? 'var(--ink)' : 'var(--border)',
                          borderWidth: isSelected || isNow ? 1.5 : 1,
                        }}
                      >
                        <span
                          className="text-[10px] font-bold uppercase leading-none"
                          style={{
                            color: isSelected ? 'rgba(255,255,255,0.88)'
                                 : isNow      ? 'var(--brand)'
                                 :              'var(--ink-muted)',
                          }}
                        >
                          {DAY_NAMES[dayIdx].slice(0, 3)}
                        </span>
                        <span
                          className="text-[15px] font-bold leading-tight mt-1 tabular-nums"
                          style={{
                            color: isSelected ? '#fff'
                                 : isNow      ? 'var(--brand)'
                                 :              'var(--ink)',
                          }}
                        >
                          {dayNum}
                        </span>
                        {/* Color-coded slot dots showing WHICH meals are planned */}
                        <span aria-hidden="true" className="mt-1 h-1.5 flex items-center justify-center gap-0.5">
                          {activeTypes.length > 0 ? (
                            activeTypes.map(type => (
                              <span
                                key={type}
                                className="w-1.5 h-1.5 rounded-full"
                                style={{
                                  background: isSelected ? '#FFD23F' : SLOT_CONFIG[type].dot,
                                }}
                              />
                            ))
                          ) : (
                            <span className="w-1.5 h-1.5 rounded-full bg-transparent" />
                          )}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {/* Selected day heading */}
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-[26px] leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                      {DAY_NAMES[mobileDay]}
                    </h2>
                    {mobileDay === todayIdx && (
                      <span
                        className="text-[11px] font-bold px-2 py-0.5 rounded-full border"
                        style={{ background: 'var(--saffron)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
                      >
                        Today
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-semibold tabular-nums shrink-0" style={{ color: 'var(--ink-muted)' }}>
                    {mobileDayCount > 0
                      ? `${mobileDayCount} meal${mobileDayCount !== 1 ? 's' : ''}`
                      : 'Open'}
                  </span>
                </div>

                {/* Calm jump pill when today is open but meals exist elsewhere this week */}
                {nextPlanned && (
                  <button
                    type="button"
                    onClick={() => setMobileDay(nextPlanned.dayIdx)}
                    className="w-full mb-3 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[12px] border text-sm font-medium cursor-pointer hover:brightness-[0.98] transition-all"
                    style={{
                      background: 'var(--brand-tint)',
                      borderColor: 'var(--fresh-soft)',
                      color: 'var(--brand)',
                    }}
                  >
                    <span>
                      <strong>{nextPlanned.count} meal{nextPlanned.count !== 1 ? 's' : ''}</strong> planned on {DAY_NAMES[nextPlanned.dayIdx].slice(0, 3)} {getDayNumber(weekStart, nextPlanned.dayIdx)}
                    </span>
                    <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                )}

                <MobileDayView
                  selectedDay={mobileDay}
                  grid={grid}
                  onOpenRecipe={handleOpenRecipe}
                  onAddSlot={handleOpenPicker}
                  onCookNow={handleCookNow}
                  onRemove={removeWithUndo}
                  cooking={cooking}
                  readOnly={readOnly}
                  onOfflineAttempt={notifyOffline}
                />
              </>
            ) : (
              <MobileWeekOverview
                weekStart={weekStart}
                todayIdx={todayIdx}
                grid={grid}
                onSelectDay={(idx) => {
                  setMobileDay(idx)
                  setMobileView('day')
                }}
                onOpenRecipe={handleOpenRecipe}
                onCookNow={handleCookNow}
                onRemove={removeWithUndo}
                cooking={cooking}
                readOnly={readOnly}
                onOfflineAttempt={notifyOffline}
              />
            )}
          </div>
        </>
      )}

      {picker && !readOnly && (
        <PlanMealModal
          userId={user.id}
          dayIdx={picker.dayIdx}
          dateLabel={formatDayLabel(weekStart, picker.dayIdx)}
          slotType={picker.slotType}
          slotLabel={SLOT_CONFIG[picker.slotType].label}
          fridgeIngredients={allIngredients}
          savedRecipes={saved}
          onSelect={handlePickMeal}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  )
}
