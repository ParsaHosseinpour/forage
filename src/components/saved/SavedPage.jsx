import { Suspense, lazy, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Bookmark, ShoppingCart, ChevronLeft, ChefHat, Link2, Lock } from 'lucide-react'
import { useSavedRecipes } from '../../hooks/useSavedRecipes'
import { useUserRecipes } from '../../hooks/useUserRecipes'
import { useShoppingList } from '../../hooks/useShoppingList'
import { useFridge } from '../../hooks/useFridge'
import { usePantry } from '../../hooks/usePantry'
import { useCookHistory } from '../../hooks/useCookHistory'
import { useToast } from '../ui/toastContext'
import { refreshRecipeMatch } from '../../lib/recipeDb'
import { userRecipeRowToRecipe } from '../../lib/userRecipes'
import { detectCategory } from '../../lib/ingredientParser'
import { useMealPlan, usePlannedMeals, weekPhrase } from '../../hooks/useMealPlan'
import RecipeCard, { RecipeCardSkeleton } from '../recipes/RecipeCard'
import RecipeDetail from '../recipes/RecipeDetail'
import CookItModal from '../recipes/CookItModal'
import ShoppingList from './ShoppingList'
import Button from '../ui/Button'
import { IconTile } from '../ui/glyphs'
import { useBackToClose } from '../../hooks/useBackToClose'
import PageHeader from '../layout/PageHeader'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import OfflineNotice from '../ui/OfflineNotice'

const ImportRecipeModal = lazy(() => import('./ImportRecipeModal'))

const TABS = [
  { key: 'recipes',  label: 'Saved recipes',  Icon: Bookmark     },
  { key: 'shopping', label: 'Shopping list',   Icon: ShoppingCart },
]

export default function SavedPage({ user }) {
  const online = useOnlineStatus()
  const navigate = useNavigate()
  const location = useLocation()
  const toast    = useToast()

  const [tab, setTab]                       = useState('recipes')
  const [selected, setSelected]             = useState(null)
  const [openPrivateId, setOpenPrivateId]   = useState(() => location.state?.openPrivateRecipeId || null)
  const [showImport, setShowImport]         = useState(false)
  const [cookModalRecipe, setCookModal]     = useState(null) // recipe being cooked from card

  const { items: fridgeItems, add: fridgeAdd, remove: fridgeRemove, update: fridgeUpdate } = useFridge(user.id)
  const { staples }                                                                        = usePantry(user.id)
  const { saved, loading, toggle, isSaved }                                                = useSavedRecipes(user.id)
  const { rows: userRecipeRows, loading: userRecipesLoading, add: addImported, remove: removeImported } = useUserRecipes(user.id)
  const { logCook }                                                                        = useCookHistory(user.id)
  const [weeks, setWeeks]                                                                  = useState(2)   // planned weeks the shopping list covers
  const { addSlot }                                                                        = useMealPlan(user.id)
  const { slots: plannedSlots, reload: reloadPlanned }                                     = usePlannedMeals(user.id, weeks)

  const fridgeNames = useMemo(() => fridgeItems.map(i => i.name), [fridgeItems])
  const searchIngredients = useMemo(() => [...fridgeNames, ...staples], [fridgeNames, staples])

  const importedRecipes = useMemo(
    () => userRecipeRows.map((row) => userRecipeRowToRecipe(row, searchIngredients, { fridgeItems, pantryStaples: staples })),
    [userRecipeRows, searchIngredients, fridgeItems, staples],
  )

  const combinedForShopping = useMemo(
    () => [...importedRecipes, ...saved],
    [importedRecipes, saved],
  )

  const { byRecipe, need, have, isChecked, toggle: checkToggle,
          uncheckMany, clearAll, checkedCount, loading: listLoading } = useShoppingList(user.id, combinedForShopping, fridgeItems, staples, plannedSlots)

  // If navigated from Meal Planner with openPrivateRecipeId, resolve it once loaded.
  const activeSelected = selected
    ?? (openPrivateId ? importedRecipes.find((r) => r._userRecipeId === openPrivateId) ?? null : null)

  const closeDetail = () => {
    setSelected(null)
    setOpenPrivateId(null)
  }
  useBackToClose(!!activeSelected, closeDetail)

  const totalCount = saved.length + importedRecipes.length
  const anyLoading = loading || userRecipesLoading

  const handleSaveImported = async (payload) => {
    const row = await addImported(payload)
    const recipe = userRecipeRowToRecipe(row, searchIngredients, { fridgeItems, pantryStaples: staples })
    setTab('recipes')
    setSelected(recipe)
    toast({ type: 'success', message: 'Saved privately to your recipes.', duration: 3500 })
  }

  const handleDeleteImported = async (recipe) => {
    if (!recipe?._userRecipeId) return
    await removeImported(recipe._userRecipeId)
    closeDetail()
    toast({ type: 'success', message: 'Imported recipe deleted.', duration: 3000 })
  }

  const handleMoveCheckedToFridge = async (checkedItems) => {
    const movedNames = []
    let failed = 0
    for (const item of checkedItems) {
      try {
        await fridgeAdd({
          name: item.name,
          quantity: item.amount ?? '',
          unit: item.unit ?? '',
          category: detectCategory(item.name),
        })
        movedNames.push(item.name)
      } catch {
        failed += 1
      }
    }
    if (movedNames.length > 0) {
      await uncheckMany(movedNames)
      toast({
        type: 'success',
        message: `Added ${movedNames.length} item${movedNames.length !== 1 ? 's' : ''} to your fridge.`,
        duration: 4000,
      })
    }
    if (failed > 0) {
      toast({
        type: 'error',
        message: `Could not add ${failed} item${failed !== 1 ? 's' : ''} to your fridge.`,
        duration: 4000,
      })
    }
  }

  const handleSchedule = async (dayIdx, slotType, recipe, weekOffset = 0) => {
    await addSlot(dayIdx, slotType, recipe, weekOffset)
    await reloadPlanned()
    toast({ type: 'success', message: weekOffset ? `Added to ${weekPhrase(weekOffset)}.` : 'Added to schedule.', duration: 3000 })
  }

  // ── Cook It — runs from both the modal (card) and the detail page ──────────
  const executeCook = async (recipe, plan) => {
    // 1. Apply fridge deductions
    let failedCount = 0
    for (const item of plan) {
      try {
        if (item.willDelete) await fridgeRemove(item.fridgeItem.id)
        else if (item.canCompute) await fridgeUpdate(item.fridgeItem.id, { quantity: Math.round(item.remaining * 100) / 100 })
      } catch (err) {
        failedCount += 1
        console.error('Cook deduction error:', err)
      }
    }
    // 2. Log to history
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
  }

  const handleCardCook = (recipe) => setCookModal(recipe)

  const handleDetailCook = async (plan) => {
    await executeCook(activeSelected, plan)
  }

  const recipesSubtitle = importedRecipes.length > 0
    ? `${saved.length} saved · ${importedRecipes.length} imported`
    : `${saved.length} recipe${saved.length !== 1 ? 's' : ''} saved`

  return (
    <div className="max-w-5xl mx-auto px-5 py-8">

      {/* Header — hidden in detail view */}
      {!activeSelected && (
        <div className="mb-8">
          <PageHeader
            title={tab === 'recipes' ? 'Saved recipes' : 'Shopping list'}
            art={tab === 'recipes' ? 'Lemon' : 'Lentils'}
            subtitle={tab === 'recipes'
              ? recipesSubtitle
              : `${need.length - checkedCount} item${need.length - checkedCount !== 1 ? 's' : ''} to pick up`}
            actions={
              <div className="flex items-center gap-2 flex-wrap justify-end">
                <Button variant="secondary" size="sm" onClick={() => setShowImport(true)}>
                  <Link2 size={14} /> Import URL
                </Button>
                <Button variant="secondary" size="sm" onClick={() => navigate('/recipes')}>
                  <ChevronLeft size={15} /> Recipes
                </Button>
              </div>
            }
          />

          {/* Tabs */}
          <div className="flex flex-wrap gap-2 w-fit" role="tablist">
            {TABS.map(({ key, label, Icon }) => {
              const active = tab === key
              const badge  = key === 'shopping' && need.length > 0 && !listLoading
                ? need.length - checkedCount : null
              return (
                <button
                  key={key}
                  onClick={() => setTab(key)}
                  className="flex items-center gap-2 px-4 py-2 rounded-full border-[1.5px] text-[15px] transition-colors duration-100"
                  role="tab" aria-selected={active}
                  style={{
                    background:  active ? 'var(--saffron)' : 'var(--surface)',
                    borderColor: 'var(--ink)',
                    color:       active ? 'var(--ink)'     : 'var(--ink-muted)',
                    fontWeight:  active ? 700 : 600,
                  }}
                >
                  <Icon size={14} />
                  {label}
                  {badge != null && badge > 0 && (
                    <span className="text-xs px-1.5 py-0.5 rounded-full font-medium"
                          style={{ background: 'var(--ink)', color: 'white', minWidth: 18, textAlign: 'center' }}>
                      {badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── RECIPES TAB ── */}
      {tab === 'recipes' && !activeSelected && (
        <>
          {anyLoading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
              {[...Array(3)].map((_, i) => <RecipeCardSkeleton key={i} />)}
            </div>
          )}

          {!anyLoading && totalCount === 0 && !online && <OfflineNotice what="saved recipes" />}
          {!anyLoading && totalCount === 0 && online && (
            <div className="text-center py-24 fade-in">
              <IconTile art="Lemon" />
              <h2 className="text-2xl mb-2">No saved recipes yet</h2>
              <p className="text-[15px] mb-6" style={{ color: 'var(--ink-muted)' }}>
                Tap the heart on any recipe or paste a link to keep it privately here.
              </p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                <Button onClick={() => navigate('/recipes')}>Browse recipes</Button>
                <Button variant="secondary" onClick={() => setShowImport(true)}>
                  <Link2 size={15} /> Import URL
                </Button>
              </div>
            </div>
          )}

          {!anyLoading && importedRecipes.length > 0 && (
            <section className={saved.length > 0 ? 'mb-12 fade-in' : 'fade-in'} aria-label="My imported recipes">
              <div className="flex items-center gap-2 mb-4">
                <h2 className="text-xl" style={{ fontFamily: 'var(--font-display)' }}>
                  My imported recipes
                </h2>
                <span
                  className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-semibold border"
                  style={{ background: 'var(--bg-sunk)', borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
                >
                  <Lock size={11} aria-hidden="true" /> Private
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
                {importedRecipes.map((recipe) => (
                  <div key={recipe.id} className="flex flex-col gap-2">
                    <RecipeCard
                      recipe={recipe}
                      onClick={setSelected}
                    />
                    <button
                      onClick={() => handleCardCook(recipe)}
                      className="w-full flex items-center justify-center gap-2 py-2 rounded-full border-2 text-sm font-bold transition-[transform,box-shadow] duration-100 shadow-[0_3px_0_var(--ink)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--ink)]"
                      style={{
                        background:  'var(--surface)',
                        borderColor: 'var(--ink)',
                        color:       'var(--ink)',
                      }}
                    >
                      <ChefHat size={15} strokeWidth={2} /> I cooked this
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {!anyLoading && saved.length > 0 && (
            <section className="fade-in" aria-label="Saved from catalog">
              {importedRecipes.length > 0 && (
                <h2 className="text-xl mb-4" style={{ fontFamily: 'var(--font-display)' }}>
                  Saved from Forage
                </h2>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
                {saved.map(row => {
                  const recipe = refreshRecipeMatch(
                    row.recipe_json ?? row,
                    // Include pantry staples so match % is consistent with RecipesPage
                    searchIngredients
                  )
                  return (
                    <div key={row.recipe_id ?? recipe.id} className="flex flex-col gap-2">
                      <RecipeCard
                        recipe={recipe}
                        onClick={setSelected}
                        isSaved={true}
                        onSave={() => toggle(recipe)}
                      />
                      {(recipe._hidden || recipe._qualityScore === 0) && (
                        <p
                          className="text-xs px-3 py-1.5 rounded-lg border"
                          style={{
                            background: 'var(--bg-sunk)',
                            borderColor: 'var(--line)',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          Hidden from search while quantities are being verified.
                        </p>
                      )}
                      {/* Cook It — available directly from the card */}
                      <button
                        onClick={() => handleCardCook(recipe)}
                        className="w-full flex items-center justify-center gap-2 py-2 rounded-full border-2 text-sm font-bold transition-[transform,box-shadow] duration-100 shadow-[0_3px_0_var(--ink)] active:translate-y-[2px] active:shadow-[0_1px_0_var(--ink)]"
                        style={{
                          background:  'var(--surface)',
                          borderColor: 'var(--ink)',
                          color:       'var(--ink)',
                        }}
                      >
                        <ChefHat size={15} strokeWidth={2} /> I cooked this
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* ── SHOPPING LIST TAB ── */}
      {tab === 'shopping' && !activeSelected && (
        <div className="flex flex-wrap items-center gap-2 mb-6" role="group" aria-label="Planned meals to include">
          <span className="text-[15px] font-bold mr-1">Planned meals:</span>
          {[[1, 'This week'], [2, 'Next 2 weeks'], [4, 'Next 4 weeks']].map(([n, label]) => (
            <button
              key={n}
              onClick={() => setWeeks(n)}
              aria-pressed={weeks === n}
              className="px-3.5 py-1.5 rounded-full text-sm border-[1.5px] transition-colors duration-100"
              style={{
                background:  weeks === n ? 'var(--saffron)' : 'var(--surface)',
                borderColor: 'var(--ink)',
                color:       weeks === n ? 'var(--ink)'     : 'var(--ink-muted)',
                fontWeight:  weeks === n ? 700 : 500,
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {tab === 'shopping' && !activeSelected && (
        <ShoppingList
          byRecipe={byRecipe}
          need={need}
          have={have}
          isChecked={isChecked}
          onToggle={checkToggle}
          onClearAll={clearAll}
          onMoveCheckedToFridge={handleMoveCheckedToFridge}
          checkedCount={checkedCount}
          loading={listLoading}
          online={online}
        />
      )}

      {/* ── RECIPE DETAIL ── */}
      {activeSelected && (
        <RecipeDetail
          recipe={activeSelected}
          fridgeIngredients={fridgeNames}
          fridgeItems={fridgeItems}
          pantryStaples={staples}
          onBack={closeDetail}
          isSaved={activeSelected._private ? false : isSaved(activeSelected.id)}
          onSave={activeSelected._private ? undefined : () => toggle(activeSelected)}
          onCook={handleDetailCook}
          onSchedule={handleSchedule}
          onDeleteImported={activeSelected._private ? handleDeleteImported : undefined}
        />
      )}

      {/* Cook It modal — triggered from recipe card */}
      {cookModalRecipe && (
        <CookItModal
          recipe={cookModalRecipe}
          recipeDetail={cookModalRecipe}
          fridgeItems={fridgeItems}
          pantryStaples={staples}
          onClose={() => setCookModal(null)}
          onConfirm={async (plan) => {
            await executeCook(cookModalRecipe, plan)
            setCookModal(null)
          }}
        />
      )}

      {/* Lazy-loaded Import URL modal */}
      {showImport && (
        <Suspense fallback={null}>
          <ImportRecipeModal
            onClose={() => setShowImport(false)}
            onSave={handleSaveImported}
          />
        </Suspense>
      )}
    </div>
  )
}
