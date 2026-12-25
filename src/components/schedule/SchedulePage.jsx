import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trash2, ShoppingCart, ChevronLeft, ChevronRight, ChefHat, Plus } from 'lucide-react'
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

// ── Design tokens (strict Forage palette — zero purple shadows) ──────────────

const SLOT_CONFIG = {
  breakfast: { label: 'Breakfast', bg: 'var(--saffron-tint)', ring: 'var(--saffron)',     text: 'var(--saffron-ink)' },
  lunch:     { label: 'Lunch',     bg: 'var(--fresh-tint)',   ring: 'var(--fresh-soft)',  text: 'var(--fresh)'       },
  dinner:    { label: 'Dinner',    bg: '#FBE3DE',             ring: '#E8A598',            text: '#A8281A'            },
  snack:     { label: 'Snack',     bg: 'var(--carrot-tint)',  ring: 'var(--carrot-soft)', text: 'var(--carrot)'      },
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

function totalSlots(grid) {
  return Object.values(grid).reduce((sum, day) => sum + countDayMeals(day), 0)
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
          className="w-full flex items-start gap-2 text-left disabled:cursor-default"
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
            className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[7px] text-[11px] font-bold transition-colors border ${mutedCls}`}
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
            className={`px-1.5 py-1 rounded-[7px] transition-colors ${mutedCls}`}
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
  const mutedCls  = readOnly ? 'opacity-50 cursor-not-allowed' : ''

  return (
    <div
      className="rounded-[14px] overflow-hidden flex flex-col border"
      style={{
        background: isNow ? 'var(--surface)' : 'var(--bg)',
        borderColor: isNow ? 'var(--ink)' : 'var(--border)',
        borderWidth: isNow ? 2 : 1,
      }}
    >
      {/* Day header */}
      <div
        className="text-center py-2.5 px-2 border-b"
        style={{
          background: isNow ? 'var(--brand)' : 'var(--surface)',
          borderColor: isNow ? 'var(--ink)' : 'var(--border)',
        }}
      >
        <p
          className="text-[11px] font-bold uppercase tracking-wide"
          style={{ color: isNow ? 'rgba(255,255,255,0.88)' : 'var(--ink-muted)' }}
        >
          {DAY_NAMES[dayIdx].slice(0, 3)}
        </p>
        <p
          className="text-sm font-bold mt-0.5 tabular-nums"
          style={{ color: isNow ? '#fff' : 'var(--ink)' }}
        >
          {dateLabel}
        </p>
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
                  <SlotIcon slot={slotType} size={11} /> {cfg.label}
                </p>
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => (readOnly ? onOfflineAttempt() : onAddSlot(dayIdx, slotType))}
                    aria-disabled={readOnly || undefined}
                    aria-label={`Add another ${cfg.label} on ${DAY_NAMES[dayIdx]}`}
                    className={`w-5 h-5 rounded-full grid place-items-center hover:bg-white/70 ${mutedCls}`}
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
                  className={`w-full py-2 rounded-[8px] flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${readOnly ? mutedCls : 'hover:bg-[var(--saffron-tint)]'}`}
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

// ── Mobile day view — direct planning right inside every slot ────────────────

function MobileDayView({ selectedDay, grid, onOpenRecipe, onAddSlot, onCookNow, onRemove, cooking, readOnly, onOfflineAttempt }) {
  const daySlots = grid[selectedDay] ?? {}
  const mutedCls = readOnly ? 'opacity-50 cursor-not-allowed' : ''

  return (
    <div className="space-y-3">
      {SLOT_TYPES.map(slotType => {
        const cfg   = SLOT_CONFIG[slotType]
        const items = daySlots[slotType] ?? []
        return (
          <section
            key={slotType}
            className="rounded-[14px] overflow-hidden border-[1.5px]"
            style={{ background: 'var(--surface)', borderColor: 'var(--ink)' }}
          >
            {/* Slot header */}
            <div
              className="flex items-center gap-2 px-4 py-2.5 border-b"
              style={{ background: cfg.bg, borderColor: 'var(--border)' }}
            >
              <SlotIcon slot={slotType} size={17} style={{ color: cfg.text }} />
              <p className="text-sm font-bold" style={{ color: cfg.text }}>{cfg.label}</p>
              <button
                type="button"
                onClick={() => (readOnly ? onOfflineAttempt() : onAddSlot(selectedDay, slotType))}
                aria-disabled={readOnly || undefined}
                aria-label={`Add ${cfg.label} on ${DAY_NAMES[selectedDay]}`}
                className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border-[1.5px] ${mutedCls}`}
                style={{
                  background: 'var(--surface)',
                  borderColor: 'var(--ink)',
                  color: 'var(--ink)',
                }}
              >
                <Plus size={13} strokeWidth={2.5} /> Add
              </button>
            </div>

            <div className="p-3 space-y-2">
              {items.map(slot => {
                const recipe = slot.recipe_json ?? {}
                const busy   = cooking === slot.id
                return (
                  <div
                    key={slot.id}
                    className="flex items-center gap-3 rounded-[10px] p-2 border"
                    style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenRecipe(recipe)}
                      disabled={!recipe.id}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left disabled:cursor-default"
                    >
                      {recipe.image && (
                        <img
                          src={recipe.image}
                          alt=""
                          className="w-12 h-12 rounded-[8px] object-cover flex-shrink-0 border"
                          style={{ borderColor: 'var(--ink)' }}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold leading-snug line-clamp-2" style={{ color: 'var(--ink)' }}>
                          {recipe.title}
                        </p>
                        {recipe.readyInMinutes && (
                          <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--ink-muted)' }}>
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
                        className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-[8px] text-xs font-bold border ${mutedCls}`}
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
                        className={`p-2 rounded-[8px] ${mutedCls}`}
                        style={{ background: 'var(--danger-tint)', color: 'var(--danger)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )
              })}

              {items.length === 0 && (
                <button
                  type="button"
                  onClick={() => (readOnly ? onOfflineAttempt() : onAddSlot(selectedDay, slotType))}
                  aria-disabled={readOnly || undefined}
                  className={`w-full py-3.5 px-4 rounded-[10px] border border-dashed flex items-center justify-center gap-1.5 text-sm font-semibold transition-colors ${readOnly ? mutedCls : 'hover:bg-[var(--saffron-tint)]'}`}
                  style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
                >
                  <Plus size={15} strokeWidth={2.2} /> Plan {cfg.label.toLowerCase()}
                </button>
              )}
            </div>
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

  const todayIdx  = useMemo(() => getTodayIdx(weekStart), [weekStart])
  const slotCount = useMemo(() => totalSlots(grid), [grid])
  const mobileDayCount = countDayMeals(grid[mobileDay])

  const weekLabel = useMemo(() => {
    const monday = parseLocalDate(weekStart)
    const sunday = new Date(monday)
    sunday.setDate(sunday.getDate() + 6)
    const opts = { month: 'short', day: 'numeric' }
    return `${monday.toLocaleDateString(undefined, opts)} – ${sunday.toLocaleDateString(undefined, opts)}`
  }, [weekStart])

  const handleOpenRecipe = (recipe) => {
    if (recipe?.id) navigate(`/r/${recipe.id}`)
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
    <div className="max-w-6xl mx-auto px-4 pt-5 pb-8 sm:py-8">

      <PageHeader
        width="max-w-6xl"
        title="Meal planner"
        art="Eggs"
        subtitle={`${weekLabel} · ${slotCount > 0 ? `${slotCount} meal${slotCount !== 1 ? 's' : ''} planned` : 'tap any slot to plan'}`}
        actions={<>
          <div className="flex items-center gap-1" role="group" aria-label="Choose week">
            <Button variant="secondary" size="sm" onClick={() => setWeekOffset(o => o - 1)} aria-label="Previous week">
              <ChevronLeft size={14} />
            </Button>
            <Button variant="secondary" size="sm" disabled={weekOffset === 0} onClick={() => setWeekOffset(0)}>
              {weekOffset === 0 ? 'This week' : dayMonth(weekStart)}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setWeekOffset(o => o + 1)} aria-label="Next week">
              <ChevronRight size={14} />
            </Button>
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={copying}
            disabled={slotCount === 0}
            aria-disabled={readOnly || undefined}
            className={readOnly ? 'opacity-50 !cursor-not-allowed' : ''}
            onClick={copyForward}
          >
            Copy week
          </Button>
          <Button variant="secondary" size="sm" onClick={() => navigate('/saved')}>
            <ShoppingCart size={13} /> Shopping
          </Button>
        </>}
      />

      {showSavedBanner && (
        <p role="status" className="mb-4 text-sm" style={{ color: 'var(--ink-muted)' }}>
          Offline · showing saved plan from {savedTimeLabel}
        </p>
      )}

      {(showOfflineEmpty || showLoadError) && (
        <div className="mb-5">
          <OfflineNotice what="meal plan" />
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
          <div className="sm:hidden space-y-3">
            <div className="grid grid-cols-7 gap-1 mb-4">
              {[...Array(7)].map((_, i) => (
                <div key={i} className="h-14 rounded-[12px] skeleton-shimmer" />
              ))}
            </div>
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="h-24 rounded-[14px] skeleton-shimmer" />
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

          {/* ── Mobile: compact 7-day strip (all days visible) + interactive slots ── */}
          <div className="sm:hidden">
            <div className="grid grid-cols-7 gap-1 mb-5" role="tablist" aria-label="Days of the week">
              {[...Array(7)].map((_, dayIdx) => {
                const isNow      = dayIdx === todayIdx
                const isSelected = dayIdx === mobileDay
                const count      = countDayMeals(grid[dayIdx])
                const dayNum     = getDayNumber(weekStart, dayIdx)

                return (
                  <button
                    key={dayIdx}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-label={`${DAY_NAMES[dayIdx]} ${dayNum}${count > 0 ? `, ${count} meal${count !== 1 ? 's' : ''} planned` : ''}`}
                    onClick={() => setMobileDay(dayIdx)}
                    className="flex flex-col items-center justify-center py-2 px-0.5 rounded-[12px] border-[1.5px] transition-colors"
                    style={{
                      background: isSelected ? 'var(--brand)'
                                : isNow      ? 'var(--brand-tint)'
                                :              'var(--surface)',
                      borderColor: isSelected || isNow ? 'var(--ink)' : 'var(--border)',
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
                    <span
                      aria-hidden="true"
                      className="mt-1 w-1.5 h-1.5 rounded-full"
                      style={{
                        background: count > 0
                          ? (isSelected ? '#FFD23F' : 'var(--brand)')
                          : 'transparent',
                      }}
                    />
                  </button>
                )
              })}
            </div>

            {/* Selected day title */}
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-[26px] leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                  {DAY_NAMES[mobileDay]}
                </h2>
                {mobileDay === todayIdx && (
                  <span
                    className="text-[11px] font-bold px-2 py-0.5 rounded-full border-[1.5px]"
                    style={{ background: 'var(--saffron)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
                  >
                    Today
                  </span>
                )}
              </div>
              <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                {mobileDayCount > 0
                  ? `${mobileDayCount} meal${mobileDayCount !== 1 ? 's' : ''}`
                  : 'Open'}
              </span>
            </div>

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
