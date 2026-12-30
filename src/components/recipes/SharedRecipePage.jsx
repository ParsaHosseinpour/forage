import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { Clock, ExternalLink, Share2, Check, ChevronLeft, ChefHat, Play } from 'lucide-react'
import { getRecipeDetails } from '../../lib/recipeEngine'
import { copyToClipboard } from '../../lib/shoppingLinks'
import { applyRouteSeo } from '../../lib/seo'
import { sanitizeHttpsUrl, sanitizeSourceUrl } from '../../lib/userRecipes'
import { useFridge } from '../../hooks/useFridge'
import { usePantry } from '../../hooks/usePantry'
import { useSavedRecipes } from '../../hooks/useSavedRecipes'
import { useCookHistory } from '../../hooks/useCookHistory'
import { useMealPlan, weekPhrase } from '../../hooks/useMealPlan'
import { useToast } from '../ui/toastContext'
import RecipeDetail from './RecipeDetail'
import CookMode from './CookMode'
import ServingsScaler from './ServingsScaler'
import LoadingScreen from '../ui/LoadingScreen'
import Button from '../ui/Button'
import { IconTile } from '../ui/glyphs'
import { AllergenNote, ReportProblemLink } from './RecipeDisclaimerAndReport'

function SignedInSharedRecipe({ recipe, user }) {
  const navigate = useNavigate()
  const toast = useToast()
  const fridgeHook = useFridge(user.id)
  const { staples } = usePantry(user.id)
  const { isSaved, toggle: toggleSave } = useSavedRecipes(user.id)
  const { logCook } = useCookHistory(user.id)
  const { addSlot } = useMealPlan(user.id)

  const fridgeNames = fridgeHook.items.map(i => i.name)
  const allIngredients = [...new Set([...fridgeNames, ...staples])]

  const handleSave = useCallback(async () => {
    const wasSaved = isSaved(recipe.id)
    await toggleSave(recipe)
    toast({
      type: wasSaved ? 'info' : 'success',
      message: wasSaved
        ? `Removed "${recipe.title}" from saved.`
        : 'Saved! Missing ingredients added to shopping list.',
      duration: 4000,
    })
  }, [isSaved, toggleSave, recipe, toast])

  const handleCook = useCallback(async (plan) => {
    let failedCount = 0
    for (const item of plan) {
      try {
        if (item.willDelete) await fridgeHook.remove(item.fridgeItem.id)
        else if (item.canCompute) {
          await fridgeHook.update(item.fridgeItem.id, {
            quantity: Math.round(item.remaining * 100) / 100,
          })
        }
      } catch (err) {
        failedCount += 1
        console.error('Cook deduction:', err)
      }
    }
    try { await logCook(recipe) } catch { /* non-fatal */ }
    if (failedCount > 0) {
      toast({
        type: 'warning',
        message: `Meal logged, but ${failedCount} fridge item${failedCount !== 1 ? 's' : ''} couldn’t be updated.`,
        duration: 5000,
      })
    } else {
      toast({ type: 'success', message: 'Fridge updated. Enjoy your meal.', duration: 4000 })
    }
  }, [fridgeHook, logCook, recipe, toast])

  const handleSchedule = async (dayIdx, slotType, r, weekOffset = 0) => {
    await addSlot(dayIdx, slotType, r, weekOffset)
    toast({
      type: 'success',
      message: `${r.title} added to ${slotType} on ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dayIdx]}${weekOffset ? ` ${weekPhrase(weekOffset)}` : ''}.`,
      duration: 4000,
    })
  }

  return (
    <div className="max-w-5xl mx-auto px-5 py-8">
      <RecipeDetail
        recipe={recipe}
        fridgeIngredients={allIngredients}
        fridgeItems={fridgeHook.items}
        pantryStaples={staples}
        onBack={() => navigate('/recipes')}
        isSaved={isSaved(recipe.id)}
        onSave={handleSave}
        onCook={handleCook}
        onSchedule={handleSchedule}
      />
    </div>
  )
}

function PublicSharedRecipe({ recipe }) {
  const [servings, setServings] = useState(recipe.servings || 4)
  const [copied, setCopied] = useState(false)
  const [showCookMode, setShowCookMode] = useState(false)

  const steps = recipe.analyzedInstructions?.[0]?.steps ?? []
  const ingredients = recipe.extendedIngredients ?? []
  const nutrition = recipe.nutrition?.nutrients ?? []
  const calories = nutrition.find(n => n.name === 'Calories')
  const protein = nutrition.find(n => n.name === 'Protein')
  const carbs = nutrition.find(n => n.name === 'Carbohydrates')
  const fat = nutrition.find(n => n.name === 'Fat')
  const defaultServings = recipe.servings || 4
  const multiplier = defaultServings > 0 ? servings / defaultServings : 1
  const safeImage = sanitizeHttpsUrl(recipe.image)
  const safeSourceUrl = sanitizeSourceUrl(recipe.sourceUrl)

  const handleShare = async () => {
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
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)' }}>
      {/* Public top bar */}
      <header className="border-b-2 sticky top-0 z-20" style={{ background: 'var(--bg)', borderColor: 'var(--ink)' }}>
        <div className="max-w-5xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="w-8 h-8 rounded-[8px] border-[1.5px]" style={{ borderColor: 'var(--ink)' }} />
            <span className="text-2xl leading-none" style={{ fontFamily: 'var(--font-display)', color: 'var(--ink)' }}>
              Forage
            </span>
          </Link>
          <div className="flex items-center gap-2.5">
            <Link to="/login" className="text-sm font-semibold px-3.5 py-2 rounded-full border-[1.5px]"
                  style={{ borderColor: 'var(--ink)', background: 'var(--butter)', color: 'var(--ink)' }}>
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-5 py-8 fade-in">
        {safeImage && (
          <div className="rounded-[12px] overflow-hidden mb-5 sm:mb-8"
               style={{ height: 'clamp(200px, 32vw, 380px)', background: 'var(--bg-sunk)', border: '2.5px solid var(--ink)' }}>
            <img src={safeImage} alt={recipe.title} className="w-full h-full object-cover" />
          </div>
        )}

        <div className="mb-7 sm:mb-8">
          <div className="flex items-start justify-between gap-3 mb-3">
            <h1 className="flex-1 min-w-0 break-words text-[32px] sm:text-5xl leading-[1.08]">{recipe.title}</h1>
            <button
              type="button"
              onClick={handleShare}
              title={copied ? 'Link copied' : 'Share recipe'}
              aria-label={copied ? 'Link copied' : 'Share recipe link'}
              className="flex items-center justify-center rounded-full border-2 flex-shrink-0 mt-0.5 transition-colors duration-100"
              style={{
                width: 44,
                height: 44,
                background: copied ? 'var(--fresh-tint)' : '#fff',
                borderColor: 'var(--ink)',
                color: copied ? 'var(--fresh)' : 'var(--ink)',
              }}
            >
              {copied ? <Check size={20} strokeWidth={2.25} /> : <Share2 size={19} strokeWidth={2} />}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm mb-4" style={{ color: 'var(--ink-muted)' }}>
            {recipe.readyInMinutes && (
              <span className="flex items-center gap-1.5">
                <Clock size={15} /> {recipe.readyInMinutes} min
              </span>
            )}
            {recipe.cuisine && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold"
                    style={{ background: 'var(--bg-sunk)', color: 'var(--ink)' }}>
                {recipe.cuisine}
              </span>
            )}
            {safeSourceUrl && (
              <a href={safeSourceUrl} target="_blank" rel="noopener noreferrer"
                 className="flex items-center gap-1.5 ml-auto hover:text-[var(--brand)] transition-colors">
                Source <ExternalLink size={13} />
              </a>
            )}
          </div>

          <ServingsScaler
            servings={servings}
            defaultServings={defaultServings}
            onChange={setServings}
          />

          {(recipe.diets ?? []).length > 0 && (
            <div className="flex flex-wrap gap-2 mt-4">
              {recipe.diets.map(d => (
                <span key={d} className="text-xs px-3 py-1 rounded-full font-bold capitalize"
                      style={{ background: 'var(--saffron)', color: 'var(--ink)', border: '1.5px solid var(--ink)' }}>
                  {d}
                </span>
              ))}
            </div>
          )}
          <AllergenNote className="mt-3" />
        </div>

        {/* Fridge-match CTA */}
        <div
          className="rounded-[12px] p-5 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{
            background: 'var(--butter)',
            border: '2px solid var(--ink)',
            boxShadow: '4px 4px 0 var(--ink)',
          }}
        >
          <div>
            <p className="text-xl leading-tight mb-1" style={{ fontFamily: 'var(--font-display)', color: 'var(--ink)' }}>
              See what you already have
            </p>
            <p className="text-sm" style={{ color: 'var(--ink)' }}>
              Log your fridge in Forage to check matching ingredients, save this recipe, and build your shopping list.
            </p>
          </div>
          <Link to="/login" className="shrink-0">
            <Button variant="primary">Open in Forage</Button>
          </Link>
        </div>

        {calories && (
          <div className="flex gap-3 mb-8 overflow-x-auto pb-1">
            <div className="text-center px-4 py-2 rounded-[10px] border-[1.5px]" style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}>
              <p className="text-[20px] leading-tight" style={{ fontFamily: 'var(--font-display)' }}>{Math.round(calories.amount * multiplier)}</p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>Calories</p>
            </div>
            {protein && (
              <div className="text-center px-4 py-2 rounded-[10px] border-[1.5px]" style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}>
                <p className="text-[20px] leading-tight" style={{ fontFamily: 'var(--font-display)' }}>{Math.round(protein.amount * multiplier)}g</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>Protein</p>
              </div>
            )}
            {carbs && (
              <div className="text-center px-4 py-2 rounded-[10px] border-[1.5px]" style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}>
                <p className="text-[20px] leading-tight" style={{ fontFamily: 'var(--font-display)' }}>{Math.round(carbs.amount * multiplier)}g</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>Carbs</p>
              </div>
            )}
            {fat && (
              <div className="text-center px-4 py-2 rounded-[10px] border-[1.5px]" style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}>
                <p className="text-[20px] leading-tight" style={{ fontFamily: 'var(--font-display)' }}>{Math.round(fat.amount * multiplier)}g</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>Fat</p>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-10">
          <aside className="lg:col-span-2">
            <h2 className="text-xl mb-3" style={{ fontFamily: 'var(--font-display)' }}>Ingredients</h2>
            <ul className="space-y-2 text-sm">
              {ingredients.map((ing, i) => (
                <li key={i} className="pb-2 border-b" style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}>
                  {ing.original || ing.name}
                </li>
              ))}
            </ul>
          </aside>

          <section className="lg:col-span-3">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-xl" style={{ fontFamily: 'var(--font-display)' }}>Instructions</h2>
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
              <p className="text-sm" style={{ color: 'var(--ink-muted)' }}>
                Full instructions available at the source.
              </p>
            )}
          </section>
        </div>

        <div className="mt-10 pt-5 border-t flex items-center justify-between gap-3 flex-wrap" style={{ borderColor: 'var(--border)' }}>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            Spot a wrong quantity, missing step, or incorrect tag?
          </p>
          <ReportProblemLink recipe={recipe} />
        </div>
      </main>

      {showCookMode && steps.length > 0 && (
        <CookMode
          title={recipe.title}
          steps={steps}
          ingredients={ingredients}
          onClose={() => setShowCookMode(false)}
        />
      )}
    </div>
  )
}

/**
 * Public shareable recipe page at /r/:id.
 * Works both signed-out (clean recipe view + CTA) and signed-in (full fridge match).
 */
export default function SharedRecipePage({ user }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const numericId = Number(id)
  const isValidId = Number.isFinite(numericId) && numericId > 0
  const [state, setState] = useState({ id: null, recipe: null, loading: true })

  useEffect(() => {
    if (!isValidId) return undefined
    let cancelled = false
    getRecipeDetails(numericId)
      .then(({ detail }) => {
        if (!cancelled) setState({ id, recipe: detail ?? null, loading: false })
      })
      .catch(() => {
        if (!cancelled) setState({ id, recipe: null, loading: false })
      })
    return () => { cancelled = true }
  }, [id, numericId, isValidId])

  const activeRecipe = isValidId && state.id === id ? state.recipe : null
  const isLoading = isValidId && (state.loading || state.id !== id)

  useEffect(() => {
    if (activeRecipe?.title && !activeRecipe._hidden && activeRecipe._qualityScore !== 0) {
      document.title = `${activeRecipe.title} · Forage`
      applyRouteSeo(null, { canonicalPathOverride: `/r/${activeRecipe.id}` })
    } else if (!isLoading) {
      document.title = 'Recipe · Forage'
      applyRouteSeo(null, { canonicalPathOverride: null, robots: 'noindex, nofollow' })
    }
  }, [activeRecipe, isLoading])

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-5 py-12">
        <LoadingScreen variant="inline" title="Loading recipe…" subtitle="Pulling up ingredients and steps" />
      </div>
    )
  }

  if (!activeRecipe) {
    return (
      <div className="max-w-xl mx-auto px-5 py-24 text-center fade-in">
        <IconTile art="Lemon" />
        <h1 className="text-3xl mb-2">Recipe not found</h1>
        <p className="text-[15px] mb-6" style={{ color: 'var(--ink-muted)' }}>
          That link may be outdated or removed.
        </p>
        <Button onClick={() => navigate(user ? '/recipes' : '/')}>
          <ChevronLeft size={15} /> {user ? 'Back to recipes' : 'Go to Forage'}
        </Button>
      </div>
    )
  }

  if (activeRecipe._hidden || activeRecipe._qualityScore === 0) {
    return (
      <div className="max-w-xl mx-auto px-5 py-24 text-center fade-in">
        <IconTile art="Lemon" />
        <h1 className="text-3xl mb-2">Temporarily unavailable</h1>
        <p className="text-[15px] mb-6" style={{ color: 'var(--ink-muted)' }}>
          We’re verifying this recipe’s ingredient quantities before putting it back in Forage. If you saved it earlier, it remains in your Saved list.
        </p>
        <Button onClick={() => navigate(user ? '/recipes' : '/')}>
          <ChevronLeft size={15} /> {user ? 'Back to recipes' : 'Go to Forage'}
        </Button>
      </div>
    )
  }

  return user
    ? <SignedInSharedRecipe recipe={activeRecipe} user={user} />
    : <PublicSharedRecipe recipe={activeRecipe} />
}
