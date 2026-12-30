import { useState, useEffect } from 'react'
import { Clock, ChevronLeft, ExternalLink, ShoppingCart, CheckCircle2, Loader2, UtensilsCrossed, CalendarPlus, ChefHat, Share2, Check, Play, Lock, Trash2 } from 'lucide-react'
import { getRecipeDetails } from '../../lib/recipeEngine'
import { ingredientMatches } from '../../lib/recipeDb'
import { getMissingTier } from '../../lib/recipeUtils'
import { displayQty, formatFraction } from '../../lib/unitNorm'
import { copyToClipboard } from '../../lib/shoppingLinks'
import { extractDomain, sanitizeHttpsUrl, sanitizeSourceUrl } from '../../lib/userRecipes'
import Button from '../ui/Button'
import SaveButton from './SaveButton'
import CookItModal from './CookItModal'
import CookMode from './CookMode'
import ServingsScaler from './ServingsScaler'
import BuyIngredientsButton from '../ui/BuyIngredientsButton'
import AddToScheduleModal from './AddToScheduleModal'
import { AllergenNote, ReportProblemLink } from './RecipeDisclaimerAndReport'

function NutrientPill({ label, value }) {
  return (
    <div className="text-center px-4 py-2 rounded-[10px] border-[1.5px]" style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}>
      <p className="text-[20px] leading-tight" style={{ fontFamily: 'var(--font-display)' }}>{value}</p>
      <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>{label}</p>
    </div>
  )
}

// Discrete count units — always round UP to 1 minimum (never "0.3 eggs")
const DISCRETE_UNITS = new Set(['piece', 'pieces', '', 'egg', 'eggs', 'slice', 'slices',
  'clove', 'cloves', 'bunch', 'bunches', 'can', 'cans', 'rasher', 'rashers'])

function toFraction(n) {
  if (n === 0) return '0'
  return formatFraction(n)
}

/** Scale an ingredient's display quantity by `multiplier`, return formatted string */
function scaledQty(ing, multiplier) {
  if (ing.amount == null) return ''
  const unit   = (ing.unit || '').toLowerCase()
  const scaled = ing.amount * multiplier

  // Discrete units: never go below 1
  const isDiscrete = DISCRETE_UNITS.has(unit)
  const display    = isDiscrete ? Math.max(1, scaled) : scaled

  if (unit && !isDiscrete) return displayQty(display, unit)
  return toFraction(display)
}

export default function RecipeDetail({
  recipe,
  fridgeIngredients,
  fridgeItems = [],
  pantryStaples = [],
  globalServings = null,
  onBack,
  isSaved = false,
  onSave,
  onCook,
  onSchedule,
  onDeleteImported,
}) {
  const [result, setResult]                 = useState({ id: null, detail: null, error: '', servings: null })
  const [showCookModal, setShowCookModal]   = useState(false)
  const [showCookMode, setShowCookMode]     = useState(false)
  const [showScheduleModal, setShowScheduleModal] = useState(false)
  const [servingsOverride, setServingsOverride]   = useState({ id: null, value: null })
  const [shareCopied, setShareCopied]       = useState(false)
  const [deleteConfirmId, setDeleteConfirmId] = useState(null)
  const [deleting, setDeleting]             = useState(false)
  const [deleteError, setDeleteError]       = useState('')

  const isPrivate = Boolean(recipe._private || recipe._source === 'user')
  const confirmingDelete = deleteConfirmId === recipe.id

  const handleShare = async () => {
    if (isPrivate) return
    const url = `${window.location.origin}/r/${recipe.id}`
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: recipe.title, text: `Check out ${recipe.title} on Forage`, url })
        return
      } catch (err) {
        if (err?.name === 'AbortError') return
      }
    }
    const ok = await copyToClipboard(url)
    if (ok) {
      setShareCopied(true)
      setTimeout(() => setShareCopied(false), 2000)
    }
  }

  const handleConfirmDelete = async () => {
    if (!onDeleteImported || deleting) return
    setDeleteError('')
    setDeleting(true)
    try {
      await onDeleteImported(recipe)
    } catch (err) {
      setDeleteError(err?.message || 'Could not delete this recipe. Please try again.')
      setDeleting(false)
    }
  }

  const loading  = result.id !== recipe.id
  const detail   = loading ? null : result.detail
  const error    = loading ? '' : result.error
  const servings = servingsOverride.id === recipe.id ? servingsOverride.value : (loading ? null : result.servings)
  const setServings = (val) => setServingsOverride({ id: recipe.id, value: val })

  useEffect(() => {
    let cancelled = false
    // If recipe already has full detail (DB or private user import with extendedIngredients), skip round-trip
    const hasDetail = (recipe._source === 'db' || recipe._source === 'user') && recipe.extendedIngredients?.length > 0
    const fetch = hasDetail
      ? Promise.resolve({ detail: recipe, fromDb: true })
      : recipe._private
        ? Promise.resolve({ detail: recipe, fromDb: true })
        : getRecipeDetails(recipe.id)

    fetch
      .then(({ detail: d }) => {
        if (!cancelled) {
          setResult({ id: recipe.id, detail: d, error: '', servings: d?.servings || recipe.servings || 4 })
        }
      })
      .catch(e => {
        if (!cancelled) setResult({ id: recipe.id, detail: null, error: e.message, servings: null })
      })

    window.scrollTo({ top: 0, behavior: 'smooth' })
    return () => { cancelled = true }
  }, [recipe])

  const defaultServings  = detail?.servings || recipe.servings || 4
  const currentServings  = globalServings ?? servings ?? defaultServings
  const multiplier       = defaultServings > 0 ? currentServings / defaultServings : 1

  const fridgeNames = fridgeIngredients.map(n => n.toLowerCase())
  const inFridge = (ingName = '') =>
    fridgeNames.some(f => ingredientMatches(f, ingName))

  const steps     = detail?.analyzedInstructions?.[0]?.steps ?? []
  const nutrition = detail?.nutrition?.nutrients ?? []
  const calories  = nutrition.find(n => n.name === 'Calories')
  const protein   = nutrition.find(n => n.name === 'Protein')
  const carbs     = nutrition.find(n => n.name === 'Carbohydrates')
  const fat       = nutrition.find(n => n.name === 'Fat')
  const safeImage = sanitizeHttpsUrl(detail?.image || recipe.image)
  const safePrivateSourceUrl = sanitizeSourceUrl(detail?.sourceUrl || recipe.sourceUrl)
  const safeDetailSourceUrl = sanitizeSourceUrl(detail?.sourceUrl)

  return (
    <div className="fade-in">

      {/* Back */}
      <button onClick={onBack}
              className="flex items-center gap-1.5 text-sm mb-6 transition-colors"
              style={{ color: 'var(--ink-muted)' }}>
        <ChevronLeft size={16} /> Back to results
      </button>

      {/* Hero image */}
      {safeImage && (
        <div className="rounded-[10px] overflow-hidden mb-5 sm:mb-8"
             style={{ height: 'clamp(190px, 26vw, 320px)', background: 'var(--bg-sunk)', border: '2.5px solid var(--ink)' }}>
          <img src={safeImage} alt={recipe.title}
               className="w-full h-full object-cover" />
        </div>
      )}

      {/* Title + actions */}
      <div className="mb-7 sm:mb-8">
        {isPrivate && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3">
            <span
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full font-bold border-[1.5px]"
              style={{ background: 'var(--bg-sunk)', borderColor: 'var(--ink)', color: 'var(--ink)' }}
            >
              <Lock size={12} strokeWidth={2.2} aria-hidden="true" /> Private
            </span>
            {safePrivateSourceUrl && (
              <a
                href={safePrivateSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-semibold hover:underline"
                style={{ color: 'var(--brand)' }}
              >
                Original recipe on {recipe.sourceDomain || detail?.sourceDomain || extractDomain(safePrivateSourceUrl) || 'source'} <span aria-hidden="true">→</span>
              </a>
            )}
          </div>
        )}

        <div className="flex items-start justify-between gap-3 mb-3">
          <h1 className="flex-1 min-w-0 break-words text-[32px] sm:text-5xl leading-[1.08]">
            {recipe.title}
          </h1>
          {(onSave || !isPrivate) && (
            <div className="flex items-center gap-2 flex-shrink-0 pt-0.5">
              {onSave && <SaveButton saved={isSaved} onClick={onSave} size="lg" />}
              {!isPrivate && (
                <button
                  type="button"
                  onClick={handleShare}
                  title={shareCopied ? 'Link copied' : 'Share recipe'}
                  aria-label={shareCopied ? 'Link copied' : 'Share recipe link'}
                  className="flex items-center justify-center rounded-full border-2 transition-colors duration-100"
                  style={{
                    width: 44,
                    height: 44,
                    background: shareCopied ? 'var(--fresh-tint)' : '#fff',
                    borderColor: 'var(--ink)',
                    color: shareCopied ? 'var(--fresh)' : 'var(--ink)',
                  }}
                >
                  {shareCopied ? <Check size={20} strokeWidth={2.25} /> : <Share2 size={19} strokeWidth={2} />}
                </button>
              )}
            </div>
          )}
        </div>

        {((onCook && detail) || onSchedule) && (
          <div className="flex flex-wrap items-center gap-2.5 mb-4">
            {onCook && detail && (
              <Button variant="primary" size="sm" className="flex-1 sm:flex-none whitespace-nowrap" onClick={() => setShowCookModal(true)}>
                <UtensilsCrossed size={15} /> I cooked this
              </Button>
            )}
            {onSchedule && (
              <Button variant="secondary" size="sm" className="flex-1 sm:flex-none whitespace-nowrap" onClick={() => setShowScheduleModal(true)}>
                <CalendarPlus size={15} /> Add to schedule
              </Button>
            )}
          </div>
        )}

        {(recipe._hidden || recipe._qualityScore === 0 || detail?._hidden || detail?._qualityScore === 0) && (
          <div
            className="text-sm px-4 py-2.5 rounded-xl border mb-4"
            role="status"
            style={{
              background: 'var(--bg-sunk)',
              borderColor: 'var(--line)',
              color: 'var(--ink)',
            }}
          >
            This recipe is temporarily hidden from search while its ingredient quantities are being verified. Double-check amounts before cooking.
          </div>
        )}

        {/* Meta row */}
        <div className="flex flex-wrap items-center gap-4 text-sm mb-4" style={{ color: 'var(--ink-muted)' }}>
          {(recipe.readyInMinutes || detail?.readyInMinutes) && (
            <span className="flex items-center gap-1.5">
              <Clock size={15} /> {recipe.readyInMinutes || detail.readyInMinutes} min
            </span>
          )}
          {(recipe.cuisine || detail?.cuisine) && (
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold"
                  style={{ background: 'var(--bg-sunk)', color: 'var(--ink)' }}>
              {recipe.cuisine || detail.cuisine}
            </span>
          )}
          {!isPrivate && safeDetailSourceUrl && (
            <a href={safeDetailSourceUrl} target="_blank" rel="noopener noreferrer"
               className="flex items-center gap-1.5 ml-auto hover:text-[var(--brand)] transition-colors">
              Source <ExternalLink size={13} />
            </a>
          )}
        </div>

        {/* Servings scaler — shown once detail loads */}
        {detail && (
          <ServingsScaler
            servings={currentServings}
            defaultServings={defaultServings}
            onChange={setServings}
          />
        )}

        {/* Diet tags */}
        {(recipe.diets ?? detail?.diets ?? []).length > 0 && (
          <div className="flex flex-wrap gap-2 mt-4">
            {(recipe.diets ?? detail.diets).map(d => (
              <span key={d} className="text-xs px-3 py-1 rounded-full font-bold capitalize"
                    style={{ background: 'var(--saffron)', color: 'var(--ink)', border: '1.5px solid var(--ink)' }}>
                {d}
              </span>
            ))}
          </div>
        )}
        <AllergenNote className="mt-3" />
      </div>

      {/* Nutrition strip */}
      {calories && (
        <div className="flex gap-3 mb-8 overflow-x-auto pb-1">
          <NutrientPill label="Calories" value={Math.round(calories.amount * multiplier)} />
          {protein && <NutrientPill label="Protein" value={`${Math.round(protein.amount * multiplier)}g`} />}
          {carbs   && <NutrientPill label="Carbs"   value={`${Math.round(carbs.amount * multiplier)}g`} />}
          {fat     && <NutrientPill label="Fat"     value={`${Math.round(fat.amount * multiplier)}g`} />}
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="flex items-center gap-3 py-12 justify-center" style={{ color: 'var(--ink-muted)' }}>
          <Loader2 size={20} className="animate-spin" />
          <span className="text-sm">Loading recipe…</span>
        </div>
      )}

      {error && (
        <p className="text-sm py-4" style={{ color: 'var(--danger)' }}>
          Couldn't load details — {error}
        </p>
      )}

      {/* Two-column body */}
      {!loading && detail && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-10">

          {/* Ingredients */}
          <aside className="lg:col-span-2">
            <h2 className="text-xl mb-1" style={{ fontFamily: 'var(--font-display)' }}>
              Ingredients
            </h2>
            {multiplier !== 1 && (
              <p className="text-xs mb-4" style={{ color: 'var(--brand)' }}>
                Scaled for {currentServings} servings
              </p>
            )}
            {(() => {
              const all  = detail.extendedIngredients ?? []
              const have = all.filter(i => inFridge(i.name))
              const need = all.filter(i => !inFridge(i.name))
              return (
                <div className="space-y-5">
                  {have.length > 0 && (
                    <div>
                      <p className="text-[13px] font-medium mb-2"
                         style={{ color: 'var(--fresh)' }}>
                        In your fridge ({have.length})
                      </p>
                      <ul className="space-y-2">
                        {have.map((ing, i) => (
                          <li key={i} className="flex items-start gap-2 text-sm">
                            <CheckCircle2 size={14} className="mt-0.5 flex-shrink-0"
                                          style={{ color: 'var(--fresh)' }} />
                            <span style={{ color: 'var(--ink)' }}>
                              {scaledQty(ing, multiplier)
                                ? <><strong>{scaledQty(ing, multiplier)}</strong>{' '}</>
                                : ''}
                              {ing.name}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {need.length > 0 && (
                    <div>
                      <p className="text-[13px] font-medium mb-2"
                         style={{ color: 'var(--carrot)' }}>
                        Need to buy ({need.length})
                      </p>
                      <ul className="space-y-2">
                        {need
                          .map(ing => ({ ...ing, _tier: getMissingTier(ing.name || ing.original) }))
                          .sort((a, b) => ({ core: 0, supporting: 1, minor: 2 }[a._tier] - { core: 0, supporting: 1, minor: 2 }[b._tier]))
                          .map((ing, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm">
                              <ShoppingCart size={14} className="mt-0.5 flex-shrink-0"
                                            style={{ color: ing._tier === 'core' ? 'var(--danger)' : 'var(--carrot)' }} />
                              <span style={{ color: 'var(--ink-muted)' }}>
                                {scaledQty(ing, multiplier)
                                  ? <><strong style={{ color: 'var(--ink)' }}>{scaledQty(ing, multiplier)}</strong>{' '}</>
                                  : ''}
                                {ing.name}
                                {ing._tier === 'core' && (
                                  <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded"
                                        style={{ background: 'var(--danger-tint)', color: 'var(--danger)' }}>
                                    essential
                                  </span>
                                )}
                              </span>
                            </li>
                          ))}
                      </ul>
                      {/* Affiliate buy button for missing items */}
                      <div className="mt-4">
                        <BuyIngredientsButton
                          ingredients={need.map(i => i.name)}
                          variant="inline"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )
            })()}
          </aside>

          {/* Instructions */}
          <section className="lg:col-span-3">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-xl" style={{ fontFamily: 'var(--font-display)' }}>
                Instructions
              </h2>
              {steps.length > 0 && (
                <Button variant="secondary" size="sm" onClick={() => setShowCookMode(true)}>
                  <Play size={14} fill="currentColor" /> Cook mode
                </Button>
              )}
            </div>
            {steps.length > 0 ? (
              <ol className="space-y-5">
                {steps.map(step => (
                  <li key={step.number} className="flex gap-4">
                    <span className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium text-white"
                          style={{ background: 'var(--brand)', marginTop: 2 }}>
                      {step.number}
                    </span>
                    <div>
                      <p className="text-sm leading-relaxed" style={{ color: 'var(--ink)' }}>
                        {step.step}
                      </p>
                      {step.equipment?.length > 0 && (
                        <p className="text-xs mt-1.5 flex items-center gap-1.5" style={{ color: 'var(--ink-muted)' }}>
                          <ChefHat size={12} strokeWidth={1.75} /> {step.equipment.map(e => e.name).join(', ')}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="text-sm" style={{ color: 'var(--ink-muted)' }}>
                <p className="mb-3">Full instructions available at the source.</p>
                {safeDetailSourceUrl && (
                  <Button variant="secondary" onClick={() => window.open(safeDetailSourceUrl, '_blank', 'noopener,noreferrer')}>
                    <ExternalLink size={14} /> View source
                  </Button>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Bottom action: Delete for private imports, Report a problem for public catalog */}
      {isPrivate ? (
        onDeleteImported && (
          <div className="mt-10 pt-5 border-t space-y-2.5" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                {confirmingDelete
                  ? 'Remove this imported recipe from your private collection?'
                  : 'Imported privately to your account. You can remove it anytime.'}
              </p>
              {confirmingDelete ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={deleting}
                    onClick={() => {
                      setDeleteConfirmId(null)
                      setDeleteError('')
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    loading={deleting}
                    onClick={handleConfirmDelete}
                  >
                    {deleting ? 'Deleting…' : 'Confirm delete'}
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError('')
                    setDeleteConfirmId(recipe.id)
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border cursor-pointer hover:brightness-[0.97] transition-all"
                  style={{ background: 'var(--danger-tint)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                >
                  <Trash2 size={13} strokeWidth={2} /> Delete imported recipe
                </button>
              )}
            </div>
            {deleteError && (
              <p role="alert" className="text-xs" style={{ color: 'var(--danger)' }}>
                {deleteError}
              </p>
            )}
          </div>
        )
      ) : (
        <div className="mt-10 pt-5 border-t flex items-center justify-between gap-3 flex-wrap" style={{ borderColor: 'var(--border)' }}>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            Spot a wrong quantity, missing step, or incorrect tag?
          </p>
          <ReportProblemLink recipe={detail ?? recipe} />
        </div>
      )}

      {/* Add to Schedule modal */}
      {showScheduleModal && (
        <AddToScheduleModal
          recipe={detail ?? recipe}
          onClose={() => setShowScheduleModal(false)}
          onAdd={async (dayIdx, slotType, weekOffset) => {
            await onSchedule?.(dayIdx, slotType, detail ?? recipe, weekOffset)
            setShowScheduleModal(false)
          }}
        />
      )}

      {/* Cook It modal */}
      {showCookModal && detail && (
        <CookItModal
          recipe={recipe}
          recipeDetail={detail}
          fridgeItems={fridgeItems}
          pantryStaples={pantryStaples}
          servingsMultiplier={multiplier}
          onClose={() => setShowCookModal(false)}
          onConfirm={async (plan) => {
            await onCook?.(plan)
            setShowCookModal(false)
          }}
        />
      )}

      {/* Hands-free Cook Mode */}
      {showCookMode && detail && steps.length > 0 && (
        <CookMode
          title={recipe.title}
          steps={steps}
          ingredients={(detail.extendedIngredients ?? []).map(ing => {
            const qty = scaledQty(ing, multiplier)
            return { ...ing, display: qty ? `${qty} ${ing.name}` : ing.name }
          })}
          onClose={() => setShowCookMode(false)}
          onFinishCook={onCook ? () => {
            setShowCookMode(false)
            setShowCookModal(true)
          } : undefined}
        />
      )}
    </div>
  )
}
