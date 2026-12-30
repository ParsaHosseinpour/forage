import { z } from 'zod'
import { planAdd } from '../../src/lib/fridgePlan.js'
import { parseBulkIngredients, detectCategory } from '../../src/lib/ingredientParser.js'
import { buildDeductionPlan, formatQty, mergeShoppingEntry } from '../../src/lib/cookUtils.js'
import { expiryInfo, getExpiringItems } from '../../src/lib/expiry.js'
import { normalizeIngredient } from '../../src/lib/ingredientNormalize.js'
import { ingredientMatches, canonicalIngredientKey, findBestFridgeMatch } from '../../src/lib/ingredientMatch.js'
import { cleanRecipeTitle, parseIngredientLine, NON_NUMERIC_UNITS } from '../../src/lib/recipeParsing.js'
import { weightedMatchPct } from '../../src/lib/recipeUtils.js'
import {
  PUBLIC_RECIPE_BASE_URL,
  dbRowToRecipe,
  hasValidImage,
  sortRecipes,
  scaleIngredient,
  toRecipeSummary,
  getMondayIso,
  shiftIsoDate,
} from './recipeHelpers.js'

const CATEGORY_VALUES = ['produce', 'protein', 'dairy', 'grains', 'pantry', 'frozen', 'other']
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const MAX_INCOMING_ITEMS = 100
const PAGE_SIZE = 500
const MAX_TABLE_ROWS = 500

function isValidIsoCalendarDate(value) {
  if (!ISO_DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

const isoDateSchema = z
  .string()
  .regex(ISO_DATE_RE, 'Use ISO date format YYYY-MM-DD (for example 2026-12-30).')
  .refine(isValidIsoCalendarDate, 'Date must be a valid calendar date (YYYY-MM-DD).')

const recipeIdSchema = z.union([
  z.number().int().positive(),
  z.string().regex(/^\d+$/, 'Recipe ID must be a positive integer.').transform(Number),
])

const structuredItemSchema = z.object({
  name: z.string().trim().min(1, 'Ingredient name is required.').max(120),
  quantity: z.number().positive().max(100_000).nullable().optional(),
  unit: z.string().trim().max(30).optional(),
  category: z.enum(CATEGORY_VALUES).optional(),
  expires_at: isoDateSchema.nullable().optional(),
  expires_on: isoDateSchema.nullable().optional(),
})

function okResult(payload) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  }
}

function errorResult(message, details) {
  const payload = details ? { error: message, details } : { error: message }
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  }
}

function sanitizeDbError(error, fallback) {
  if (error?.code === 'P0001' && /account limit reached/i.test(String(error?.message || ''))) {
    return 'Account item limit reached. Remove old entries and try again.'
  }
  return fallback
}

async function fetchAllRows(makeQuery, { pageSize = PAGE_SIZE, maxRows = MAX_TABLE_ROWS } = {}) {
  const all = []
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const q = makeQuery()
    const end = Math.min(offset + pageSize - 1, maxRows - 1)
    const { data, error } = await (typeof q?.range === 'function' ? q.range(offset, end) : q)
    if (error) return { data: null, error }
    const chunk = Array.isArray(data) ? data : []
    all.push(...chunk)
    if (typeof q?.range !== 'function' || chunk.length < end - offset + 1) break
  }
  return { data: all, error: null }
}

async function fetchUserKitchen(supabase, userId) {
  const [fridgeRes, profileRes] = await Promise.all([
    fetchAllRows(
      () => supabase
        .from('fridge_items')
        .select('id, name, quantity, unit, category, expires_on, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      { maxRows: 500 },
    ),
    supabase
      .from('profiles')
      .select('pantry_staples')
      .eq('id', userId)
      .maybeSingle(),
  ])

  if (fridgeRes.error) {
    throw new Error(sanitizeDbError(fridgeRes.error, 'Could not load fridge.'))
  }
  if (profileRes.error) {
    throw new Error(sanitizeDbError(profileRes.error, 'Could not load pantry staples.'))
  }

  const fridgeItems = fridgeRes.data ?? []
  const rawStaples = profileRes.data?.pantry_staples
  const pantryStaples = Array.isArray(rawStaples) ? rawStaples.filter(Boolean).map(String) : []
  return { fridgeItems, pantryStaples }
}

function formatFridgeRow(row) {
  const info = row.expires_on ? expiryInfo(row.expires_on) : null
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity != null ? Number(row.quantity) : null,
    unit: row.unit || '',
    category: row.category || 'other',
    expires_on: row.expires_on || null,
    expiry_status: info ? info.status : null,
    expiry_label: info ? info.label : null,
  }
}

/**
 * Pure handler factory scoped to a single authenticated request's RLS client.
 * Exported directly so unit tests can exercise every tool without network overhead.
 */
export function createToolHandlers({ supabase, user }) {
  const userId = user.id

  return {
    async get_fridge() {
      try {
        const { fridgeItems, pantryStaples } = await fetchUserKitchen(supabase, userId)
        const expiring = getExpiringItems(fridgeItems).map(formatFridgeRow)
        return okResult({
          count: fridgeItems.length,
          items: fridgeItems.map(formatFridgeRow),
          expiring_soon: expiring,
          pantry_staples: pantryStaples,
        })
      } catch (err) {
        return errorResult(err.message || 'Could not load fridge.')
      }
    },

    async add_fridge_items({ items = [], text } = {}) {
      const incoming = []

      if (typeof text === 'string' && text.trim().length > 0) {
        for (const parsed of parseBulkIngredients(text).slice(0, MAX_INCOMING_ITEMS)) {
          incoming.push({
            name: parsed.name,
            quantity: parsed.quantity,
            unit: parsed.unit || '',
            category: detectCategory(parsed.name),
            expires_on: null,
          })
        }
      }

      for (const item of items) {
        if (incoming.length >= MAX_INCOMING_ITEMS) break
        const expiry = item.expires_on ?? item.expires_at ?? null
        incoming.push({
          name: item.name,
          quantity: item.quantity ?? null,
          unit: item.unit ?? '',
          category: item.category || detectCategory(item.name),
          expires_on: expiry,
        })
      }

      if (incoming.length === 0) {
        return errorResult('Provide at least one structured item in `items` or messy text in `text`.')
      }

      try {
        const { fridgeItems } = await fetchUserKitchen(supabase, userId)
        const working = fridgeItems.map((r) => ({ ...r }))
        const added = []
        const merged = []

        for (const candidate of incoming) {
          const plan = planAdd(candidate, working)

          if (plan.kind === 'merge') {
            const { data, error } = await supabase
              .from('fridge_items')
              .update(plan.patch)
              .eq('id', plan.id)
              .eq('user_id', userId)
              .select('id, name, quantity, unit, category, expires_on, created_at')
              .single()
            if (error) {
              return errorResult(sanitizeDbError(error, `Could not update "${candidate.name}".`))
            }
            const idx = working.findIndex((w) => w.id === plan.id)
            if (idx >= 0) working[idx] = data
            merged.push(formatFridgeRow(data))
          } else {
            const insertPayload = {
              user_id: userId,
              name: plan.row.name,
              quantity: plan.row.quantity,
              unit: plan.row.unit,
              category: plan.row.category,
              ...(plan.row.expires_on ? { expires_on: plan.row.expires_on } : {}),
            }
            const { data, error } = await supabase
              .from('fridge_items')
              .insert([insertPayload])
              .select('id, name, quantity, unit, category, expires_on, created_at')
              .single()
            if (error) {
              return errorResult(sanitizeDbError(error, `Could not add "${candidate.name}".`))
            }
            working.unshift(data)
            added.push(formatFridgeRow(data))
          }
        }

        return okResult({
          total_processed: incoming.length,
          added_count: added.length,
          merged_count: merged.length,
          added,
          merged,
        })
      } catch (err) {
        return errorResult(err.message || 'Could not update fridge items.')
      }
    },

    async find_recipes({ query, cuisine, diet, max_time, sort = 'best_match', servings, limit = 12, offset = 0 } = {}) {
      try {
        const { fridgeItems, pantryStaples } = await fetchUserKitchen(supabase, userId)
        const searchNames = [...fridgeItems.map((i) => i.name), ...pantryStaples]
        const pIngredients = [...new Set(searchNames.map((n) => normalizeIngredient(String(n).trim())).filter(Boolean))]

        const pQuery = query ? String(query).trim() : null
        const pCuisine = cuisine ? String(cuisine).trim() : null
        const pDiet = diet ? String(diet).trim().toLowerCase() : null

        // Over-fetch slightly when filtering max_time client-side (TheMealDB often has null cook_time).
        const rpcLimit = max_time ? Math.min(limit * 3, 60) : limit
        const { data, error } = await supabase.rpc('search_by_ingredients', {
          p_ingredients: pIngredients,
          p_limit: rpcLimit,
          p_diet: pDiet,
          p_offset: offset,
          p_query: pQuery,
          p_cuisine: pCuisine,
        })

        if (error) {
          return errorResult(sanitizeDbError(error, 'Recipe search failed. Please try again.'))
        }

        let recipes = (data ?? [])
          .filter((row) => hasValidImage(row.image_url))
          .map((row) => dbRowToRecipe(row, searchNames, { fridgeItems, pantryStaples }))

        if (max_time) {
          recipes = recipes.filter((r) => (r.readyInMinutes ?? 999) <= max_time)
        }

        const sorted = sortRecipes(recipes, sort).slice(0, limit)

        return okResult({
          count: sorted.length,
          offset,
          has_more: (data ?? []).length >= rpcLimit,
          fridge_count: fridgeItems.length,
          pantry_staple_count: pantryStaples.length,
          recipes: sorted.map((r) => toRecipeSummary(r, servings)),
        })
      } catch (err) {
        return errorResult(err.message || 'Recipe search failed. Please try again.')
      }
    },

    async get_recipe({ recipe_id, servings } = {}) {
      try {
        const id = Number(recipe_id)
        const [{ data: row, error }, kitchen] = await Promise.all([
          supabase.from('recipes').select('*').eq('id', id).maybeSingle(),
          fetchUserKitchen(supabase, userId),
        ])

        if (error) {
          return errorResult(sanitizeDbError(error, 'Could not load recipe.'))
        }
        if (!row) {
          return errorResult(`Recipe ${id} was not found.`)
        }
        if ((row.quality_score ?? 1) <= 0) {
          return errorResult(
            `Recipe ${id} is temporarily hidden while its ingredient quantities are being verified.`,
          )
        }

        const searchNames = [...kitchen.fridgeItems.map((i) => i.name), ...kitchen.pantryStaples]
        const recipe = dbRowToRecipe(row, searchNames, {
          fridgeItems: kitchen.fridgeItems,
          pantryStaples: kitchen.pantryStaples,
        })
        const baseServings = recipe.servings || 4
        const targetServings = servings || baseServings
        const multiplier = targetServings / baseServings

        const have = recipe.usedIngredients.map((i) => scaleIngredient(i, multiplier))
        const missing = recipe.missedIngredients.map((i) => scaleIngredient(i, multiplier))
        const shortIngredients = have.filter((i) => i.coverage_pct != null && i.coverage_pct < 100)
        const steps = recipe.analyzedInstructions?.[0]?.steps ?? []

        return okResult({
          id: recipe.id,
          title: recipe.title,
          url: `${PUBLIC_RECIPE_BASE_URL}/${recipe.id}`,
          cuisine: recipe.cuisine,
          diets: recipe.diets,
          ready_in_minutes: recipe.readyInMinutes,
          servings: targetServings,
          base_servings: baseServings,
          allergen_note: 'Diet tags are automatic. Check ingredient labels if you have an allergy.',
          match_pct: weightedMatchPct(recipe.usedIngredients, recipe.missedIngredients),
          have,
          short_ingredients: shortIngredients,
          missing,
          instructions: steps,
          nutrition: recipe.nutrition,
          image_url: recipe.image,
          source_url: recipe.sourceUrl,
        })
      } catch (err) {
        return errorResult(err.message || 'Could not load recipe.')
      }
    },

    async mark_cooked({ recipe_id, servings, meal_type, dry_run = false } = {}) {
      try {
        const id = Number(recipe_id)
        const [{ data: row, error }, kitchen] = await Promise.all([
          supabase.from('recipes').select('*').eq('id', id).maybeSingle(),
          fetchUserKitchen(supabase, userId),
        ])

        if (error) {
          return errorResult(sanitizeDbError(error, 'Could not load recipe.'))
        }
        if (!row) {
          return errorResult(`Recipe ${id} was not found.`)
        }
        if ((row.quality_score ?? 1) <= 0) {
          return errorResult(
            `Recipe ${id} is temporarily hidden while its ingredient quantities are being verified.`,
          )
        }

        const searchNames = [...kitchen.fridgeItems.map((i) => i.name), ...kitchen.pantryStaples]
        const recipe = dbRowToRecipe(row, searchNames, {
          fridgeItems: kitchen.fridgeItems,
          pantryStaples: kitchen.pantryStaples,
        })
        const baseServings = recipe.servings || 4
        const targetServings = servings || baseServings
        const multiplier = targetServings / baseServings

        const scaledIngredients = (recipe.extendedIngredients ?? []).map((ing) =>
          ing.amount == null ? ing : { ...ing, amount: ing.amount * multiplier },
        )

        const plan = buildDeductionPlan(scaledIngredients, kitchen.fridgeItems, kitchen.pantryStaples)
        const deductions = []
        const skipped = []
        const skippedKeys = new Set()
        const isStaple = (name) => kitchen.pantryStaples.some((s) => ingredientMatches(s, name))

        for (const ing of scaledIngredients) {
          if (!ing.name) continue
          const matchedFridge = findBestFridgeMatch(ing.name, kitchen.fridgeItems)
          const key = canonicalIngredientKey(ing.name) || ing.name.toLowerCase()
          if (!matchedFridge) {
            if (skippedKeys.has(key)) continue
            skippedKeys.add(key)
            skipped.push({
              ingredient: ing.name,
              reason: isStaple(ing.name) ? 'pantry_staple' : 'not_in_fridge',
            })
          } else if (
            matchedFridge.quantity == null &&
            (isStaple(ing.name) || isStaple(matchedFridge.name))
          ) {
            if (skippedKeys.has(key)) continue
            skippedKeys.add(key)
            skipped.push({
              ingredient: matchedFridge.name,
              reason: 'pantry_staple',
            })
          }
        }

        for (const item of plan) {
          if (item.canCompute && item.willDelete) {
            const prevQty = item.fridgeItem.quantity != null ? Number(item.fridgeItem.quantity) : null
            const unitLabel = item.fridgeItem.unit || ''
            const hasShortfall = item.remaining < 0
            const shortBy = hasShortfall ? Math.round(Math.abs(item.remaining) * 100) / 100 : 0
            const shortfallNote = hasShortfall
              ? `Shortfall: only ${formatQty(prevQty, unitLabel)} in fridge, recipe needs ${formatQty(item.deductedQty, unitLabel)} (short by ${formatQty(shortBy, unitLabel)}); removes all remaining.`
              : null
            const combinedNote = [item.typicalNote, shortfallNote].filter(Boolean).join(' ')

            if (!dry_run) {
              const { error: delErr } = await supabase
                .from('fridge_items')
                .delete()
                .eq('id', item.fridgeItem.id)
                .eq('user_id', userId)
              if (delErr) {
                return errorResult(sanitizeDbError(delErr, `Failed to remove "${item.fridgeItem.name}".`))
              }
            }
            deductions.push({
              ingredient: item.fridgeItem.name,
              action: 'deleted',
              previous_quantity: prevQty,
              deducted_quantity: item.deductedQty,
              remaining_quantity: 0,
              unit: unitLabel,
              estimated: item.isEstimated,
              ...(hasShortfall ? { shortfall: true, short_by: shortBy } : {}),
              ...(combinedNote ? { note: combinedNote } : {}),
            })
          } else if (item.canCompute) {
            const nextQty = Math.round(item.remaining * 100) / 100
            if (!dry_run) {
              const { error: updErr } = await supabase
                .from('fridge_items')
                .update({ quantity: nextQty })
                .eq('id', item.fridgeItem.id)
                .eq('user_id', userId)
              if (updErr) {
                return errorResult(sanitizeDbError(updErr, `Failed to update "${item.fridgeItem.name}".`))
              }
            }
            deductions.push({
              ingredient: item.fridgeItem.name,
              action: 'updated',
              previous_quantity: item.fridgeItem.quantity != null ? Number(item.fridgeItem.quantity) : null,
              deducted_quantity: item.deductedQty,
              remaining_quantity: nextQty,
              unit: item.fridgeItem.unit || '',
              estimated: item.isEstimated,
              ...(item.typicalNote ? { note: item.typicalNote } : {}),
            })
          } else {
            skipped.push({
              ingredient: item.fridgeItem.name,
              reason: item.recipeQty?.amount == null ? 'non_numeric_quantity' : 'incompatible_or_missing_units',
              fridge_quantity: item.fridgeItem.quantity != null ? Number(item.fridgeItem.quantity) : null,
              fridge_unit: item.fridgeItem.unit || '',
              recipe_quantity: item.recipeQty,
            })
          }
        }

        let historyId = null
        if (!dry_run) {
          const { data: historyRow, error: histErr } = await supabase
            .from('cook_history')
            .insert([
              {
                user_id: userId,
                recipe_id: String(recipe.id),
                recipe_json: {
                  ...recipe,
                  servings: targetServings,
                  nutrition: recipe.nutrition
                    ? {
                        nutrients: [
                          { name: 'Calories', amount: recipe.nutrition.calories },
                          { name: 'Protein', amount: recipe.nutrition.protein_g },
                          { name: 'Carbohydrates', amount: recipe.nutrition.carbs_g },
                          { name: 'Fat', amount: recipe.nutrition.fat_g },
                        ],
                      }
                    : null,
                },
                meal_type: meal_type ?? null,
                calories_per_serving: recipe.nutrition?.calories ?? null,
              },
            ])
            .select('id')
            .single()

          if (histErr) {
            return errorResult(sanitizeDbError(histErr, 'Fridge updated, but could not log cooking history.'))
          }
          historyId = historyRow?.id ?? null
        }

        return okResult({
          cooked: !dry_run,
          dry_run,
          recipe_id: recipe.id,
          title: recipe.title,
          servings: targetServings,
          meal_type: meal_type ?? null,
          history_id: historyId,
          deductions,
          skipped,
        })
      } catch (err) {
        return errorResult(err.message || 'Could not log cooked meal.')
      }
    },

    async get_shopping_list({ weeks = 2, include_checked = true } = {}) {
      try {
        const fromWeek = getMondayIso()
        const toWeek = shiftIsoDate(fromWeek, (weeks - 1) * 7)

        const [kitchen, savedRes, planRes, checksRes] = await Promise.all([
          fetchUserKitchen(supabase, userId),
          fetchAllRows(
            () => supabase
              .from('saved_recipes')
              .select('recipe_id, recipe_json, saved_at')
              .eq('user_id', userId)
              .order('saved_at', { ascending: false }),
            { maxRows: 500 },
          ),
          fetchAllRows(
            () => supabase
              .from('meal_plan')
              .select('id, week_start, slot_day, slot_type, recipe_id, recipe_json')
              .eq('user_id', userId)
              .gte('week_start', fromWeek)
              .lte('week_start', toWeek)
              .order('week_start')
              .order('slot_day'),
            { maxRows: 500 },
          ),
          fetchAllRows(
            () => supabase
              .from('shopping_checks')
              .select('ingredient_name')
              .eq('user_id', userId),
            { maxRows: 500 },
          ),
        ])

        if (savedRes.error) return errorResult(sanitizeDbError(savedRes.error, 'Could not load saved recipes.'))
        if (planRes.error) return errorResult(sanitizeDbError(planRes.error, 'Could not load meal plan.'))
        if (checksRes.error) return errorResult(sanitizeDbError(checksRes.error, 'Could not load shopping checks.'))

        const allIds = [...new Set(
          [...(savedRes.data ?? []), ...(planRes.data ?? [])]
            .map((r) => Number(r.recipe_json?.id ?? r.recipe_id))
            .filter((n) => Number.isFinite(n) && n > 0),
        )]
        const hiddenIds = new Set()
        if (allIds.length > 0) {
          const statusRes = await supabase
            .from('recipes')
            .select('id, quality_score')
            .in('id', allIds)
          if (!statusRes.error && Array.isArray(statusRes.data)) {
            for (const row of statusRes.data) {
              if ((row.quality_score ?? 1) <= 0) hiddenIds.add(Number(row.id))
            }
          }
        }

        const ownedNames = [...kitchen.fridgeItems.map((i) => i.name), ...kitchen.pantryStaples].filter(Boolean)
        const checkedSet = new Set(
          (checksRes.data ?? [])
            .map((c) => canonicalIngredientKey(c.ingredient_name) || c.ingredient_name.toLowerCase().trim())
            .filter(Boolean),
        )

        const isCovered = (name) => Boolean(name) && ownedNames.some((owned) => ingredientMatches(owned, name))

        const needMap = new Map()
        const byRecipe = []
        const warnings = []
        const warnedHiddenIds = new Set()

        const addGroup = (rows, isPlanned) => {
          for (const row of rows ?? []) {
            const recipe = row.recipe_json ?? row
            const recId = Number(recipe.id ?? row.recipe_id)
            const baseTitle = cleanRecipeTitle(recipe.title) || 'Unknown recipe'
            const isHidden =
              recipe._hidden === true ||
              recipe._qualityScore === 0 ||
              (Number.isFinite(recId) && hiddenIds.has(recId))
            const hiddenWarning = isHidden
              ? 'Temporarily hidden from search while its ingredient quantities are being verified.'
              : null
            if (isHidden && !warnedHiddenIds.has(recId || baseTitle)) {
              warnedHiddenIds.add(recId || baseTitle)
              warnings.push(`${baseTitle}: ${hiddenWarning}`)
            }
            const label =
              isPlanned && row.week_start
                ? `${baseTitle} (planned ${row.slot_type || 'meal'}, week of ${row.week_start})`
                : baseTitle

            const rawIngs = recipe.extendedIngredients?.length
              ? recipe.extendedIngredients
              : recipe.missedIngredients ?? []

            const missingForRecipe = []
            for (const ing of rawIngs) {
              const parsed = parseIngredientLine(ing.original || ing.name || '')
              const name = (parsed.name || ing.name || '').trim()
              if (!name || isCovered(name)) continue
              const key = canonicalIngredientKey(name) || name.toLowerCase()
              const checked = checkedSet.has(key)
              if (!include_checked && checked) continue

              const amount = ing.amount ?? parsed.amount ?? null
              const unit = ing.unit || parsed.unit || ''
              const entry = {
                name,
                original: ing.original || name,
                amount,
                unit,
                checked,
              }
              missingForRecipe.push(entry)

              if (needMap.has(key)) {
                mergeShoppingEntry(needMap.get(key), entry, label)
              } else {
                const isNumeric = amount != null && !NON_NUMERIC_UNITS.has(unit.toLowerCase())
                const display = isNumeric ? formatQty(Number(amount), unit) : ''
                needMap.set(key, {
                  ...entry,
                  display,
                  quantities: isNumeric ? [{ amount: Number(amount), unit, display }] : [],
                  recipes: [label],
                })
              }
            }

            if (missingForRecipe.length > 0 || isHidden) {
              byRecipe.push({
                recipe_id: recipe.id ?? row.recipe_id,
                label,
                items: missingForRecipe,
                ...(hiddenWarning ? { hidden_warning: hiddenWarning } : {}),
              })
            }
          }
        }

        addGroup(savedRes.data, false)
        addGroup(planRes.data, true)

        const missing = [...needMap.values()].sort((a, b) => a.name.localeCompare(b.name))
        return okResult({
          weeks_covered: weeks,
          from_week: fromWeek,
          to_week: toWeek,
          total_missing: missing.length,
          checked_count: missing.filter((i) => i.checked).length,
          ...(warnings.length > 0 ? { warnings } : {}),
          items: missing,
          by_recipe: byRecipe,
        })
      } catch (err) {
        return errorResult(err.message || 'Could not build shopping list.')
      }
    },
  }
}

export const TOOL_METADATA = {
  get_fridge: {
    title: 'Get fridge & pantry',
    description:
      "Return the signed-in user's current Forage fridge inventory (quantities, units, categories, optional expiry dates, and items expiring soon) plus active pantry staples.",
    inputSchema: {},
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },

  add_fridge_items: {
    title: 'Add fridge items',
    description:
      'Add ingredients to the user\'s Forage fridge, automatically merging duplicates and keeping earlier expiry dates. Pass structured `items` and/or raw messy `text` (Smart Paste, e.g. "500g chicken, 2 eggs, handful basil"). When the user uploads a grocery receipt or fridge photo, decode the ingredients yourself into clean structured `items` (with optional YYYY-MM-DD `expires_at` dates) and pass them here.',
    inputSchema: {
      items: z.array(structuredItemSchema).max(100).optional(),
      text: z.string().max(4000).optional(),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },

  find_recipes: {
    title: 'Find recipes',
    description:
      "Search Forage's 850+ verified recipes matched and weighted against the user's current fridge and pantry staples, with optional title query, cuisine, diet, max cook time, sort order, and servings scaling.",
    inputSchema: {
      query: z.string().trim().max(120).optional(),
      cuisine: z.string().trim().max(60).optional(),
      diet: z.string().trim().max(40).optional(),
      max_time: z.number().int().positive().max(600).optional(),
      sort: z.enum(['best_match', 'fewest_missing', 'most_matching', 'quickest']).optional(),
      servings: z.number().positive().max(100).optional(),
      limit: z.number().int().min(1).max(50).optional(),
      offset: z.number().int().min(0).max(1000).optional(),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },

  get_recipe: {
    title: 'Get recipe details',
    description:
      "Fetch full details for a Forage recipe by ID: ingredients split into `have` vs. `missing` against the user's fridge and pantry staples (with importance tiers), scaled quantities, nutrition, and step-by-step instructions.",
    inputSchema: {
      recipe_id: recipeIdSchema,
      servings: z.number().positive().max(100).optional(),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },

  mark_cooked: {
    title: 'Mark recipe cooked',
    description:
      "Run Forage's 'I cooked this' flow: deducts used ingredients from the user's fridge (deleting items reduced to 0 or below, with cross-unit weight/volume estimates) and logs the meal to cooking history. Pass `dry_run: true` first to preview deductions before mutating the fridge.",
    inputSchema: {
      recipe_id: recipeIdSchema,
      servings: z.number().positive().max(100).optional(),
      meal_type: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).optional(),
      dry_run: z.boolean().optional(),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },

  get_shopping_list: {
    title: 'Get shopping list',
    description:
      "Return missing ingredients aggregated across the user's saved recipes and upcoming planned meals (hiding items already in the fridge or active pantry staples), including checked status.",
    inputSchema: {
      weeks: z.number().int().min(1).max(12).optional(),
      include_checked: z.boolean().optional(),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
}

export function registerForageTools(server, context) {
  const handlers = createToolHandlers(context)
  for (const [name, meta] of Object.entries(TOOL_METADATA)) {
    server.registerTool(name, meta, handlers[name])
  }
  return handlers
}
