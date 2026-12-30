import { useState, useEffect, useMemo, useCallback } from 'react'
import { plannedDate } from './useMealPlan'
import {
  getShoppingChecks,
  checkShoppingItem,
  uncheckShoppingItem,
  clearShoppingChecks,
} from '../lib/supabase'
import { ingredientMatches, canonicalIngredientKey } from '../lib/ingredientMatch'
import { cleanRecipeTitle, parseIngredientLine, NON_NUMERIC_UNITS } from '../lib/recipeParsing'
import { formatQty, mergeShoppingEntry } from '../lib/cookUtils'

/**
 * Shopping list derived from ALL saved recipe + scheduled recipe ingredients.
 * No pre-filtering at insertion — smart hiding is purely client-side.
 *
 * BUG 3 FIX: pantryStaples (user's active staples) are treated identically to
 * fridge items — they're marked _inFridge:true and hidden by default in the view.
 */
export function useShoppingList(userId, savedRecipes, fridgeItems = [], pantryStaples = [], scheduledRecipes = []) {
  const [checked, setChecked] = useState(new Set())
  const [loading, setLoading] = useState(Boolean(userId))

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    getShoppingChecks(userId).then(set => {
      if (cancelled) return
      setChecked(set)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [userId])

  const knownNames = useMemo(
    () => [...fridgeItems.map(i => i.name), ...pantryStaples].filter(Boolean),
    [fridgeItems, pantryStaples],
  )

  const inFridge = useCallback((ingName) => {
    if (!ingName) return false
    return knownNames.some(owned => ingredientMatches(owned, ingName))
  }, [knownNames])

  /**
   * byRecipe: all ingredients grouped by unique recipe/slot ID.
   * Each ingredient entry retains `_recipeLabel` for display so duplicate
   * recipe titles never overwrite one another.
   */
  const byRecipe = useMemo(() => {
    const map = new Map()

    const processRecipes = (recipes, planned = false) => {
      for (let idx = 0; idx < recipes.length; idx++) {
        const row = recipes[idx]
        const recipe = row.recipe_json ?? row
        const base   = cleanRecipeTitle(recipe.title) || 'Unknown recipe'
        // A planned meal says when it is planned, so the same recipe on two
        // days (or two weeks) stays two entries instead of collapsing into one.
        const label  = planned && row.week_start != null
          ? `${base}, planned${row.slot_type ? ` for ${row.slot_type}` : ''} on ${plannedDate(row.week_start, row.slot_day)}`
          : planned ? `${base}, planned` : base
        const baseKey = planned
          ? `plan:${row.id ?? `${row.week_start ?? ''}:${row.slot_day ?? ''}:${row.slot_type ?? ''}:${row.recipe_id ?? recipe.id ?? idx}`}`
          : `saved:${row.recipe_id ?? recipe.id ?? idx}`
        const key = map.has(baseKey) ? `${baseKey}#${idx}` : baseKey
        const allIngs = recipe.extendedIngredients?.length
          ? recipe.extendedIngredients
          : recipe.missedIngredients ?? []

        const entries = allIngs
          .map(ing => {
            const parsed = parseIngredientLine(ing.original || ing.name || '')
            const cleanName = (parsed.name || ing.name || '').trim()
            const rawUnit = ing.unit || parsed.unit || ''
            const amount = ing.amount ?? parsed.amount ?? null
            return {
              name:         cleanName,
              original:     ing.original || cleanName || '',
              amount,
              unit:         rawUnit,
              _inFridge:    inFridge(cleanName),
              _recipeId:    recipe.id,
              _recipeLabel: label,
            }
          })
          .filter(e => e.name)

        if (entries.length > 0) map.set(key, entries)
      }
    }

    processRecipes(savedRecipes)
    processRecipes(scheduledRecipes, true)
    return map
  }, [savedRecipes, scheduledRecipes, inFridge])

  /** Deduplicated need / have across all recipes — preserving and summing quantities */
  const { need, have } = useMemo(() => {
    const needMap = new Map()
    const haveMap = new Map()
    for (const [recipeKey, ings] of byRecipe) {
      const recipeName = ings[0]?._recipeLabel || recipeKey
      for (const ing of ings) {
        const key    = canonicalIngredientKey(ing.name) || ing.name.toLowerCase()
        const target = ing._inFridge ? haveMap : needMap
        if (target.has(key)) {
          mergeShoppingEntry(target.get(key), ing, recipeName)
        } else {
          const isNumeric = ing.amount != null && !NON_NUMERIC_UNITS.has((ing.unit || '').toLowerCase())
          const display = isNumeric ? formatQty(Number(ing.amount), ing.unit || '') : ''
          target.set(key, {
            ...ing,
            display,
            quantities: isNumeric ? [{ amount: Number(ing.amount), unit: ing.unit || '', display }] : [],
            recipes: [recipeName],
          })
        }
      }
    }
    return {
      need: [...needMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
      have: [...haveMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    }
  }, [byRecipe])

  const toggle = useCallback(async (ingredientName) => {
    const key = ingredientName.toLowerCase().trim()
    const isTicked = checked.has(key)
    setChecked(prev => {
      const next = new Set(prev)
      isTicked ? next.delete(key) : next.add(key)
      return next
    })
    if (isTicked) await uncheckShoppingItem(userId, key)
    else          await checkShoppingItem(userId, key)
  }, [checked, userId])

  const uncheckMany = useCallback(async (names = []) => {
    const keys = [...new Set(names.map(n => (n || '').toLowerCase().trim()).filter(Boolean))]
    if (keys.length === 0) return
    setChecked(prev => {
      const next = new Set(prev)
      for (const k of keys) next.delete(k)
      return next
    })
    await Promise.all(keys.map(k => uncheckShoppingItem(userId, k)))
  }, [userId])

  const clearAll = useCallback(async () => {
    setChecked(new Set())
    await clearShoppingChecks(userId)
  }, [userId])

  const isChecked    = (name) => checked.has((name || '').toLowerCase().trim())
  const checkedCount = need.filter(i => isChecked(i.name)).length

  return { byRecipe, need, have, loading, toggle, uncheckMany, clearAll, isChecked, checkedCount }
}
