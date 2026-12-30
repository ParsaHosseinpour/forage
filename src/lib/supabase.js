import { createClient } from '@supabase/supabase-js'

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseConfig'

/**
 * While the browser knows it is offline, data requests fail immediately.
 * Without this, the client retries each failed request three times with
 * growing delays (about seven seconds) before reporting an error, so pages
 * would sit on a loading skeleton. An AbortError is the one failure the client
 * does not retry. Auth requests are left alone on purpose: a refused token
 * refresh must never be mistaken for a sign-out.
 */
function offlineAwareFetch(input, init) {
  const url = typeof input === 'string' ? input : input.url
  if (typeof navigator !== 'undefined' && navigator.onLine === false && url.includes('/rest/v1/')) {
    return Promise.reject(new DOMException('You are offline.', 'AbortError'))
  }
  return fetch(input, init)
}

// When the project is not configured, main.jsx shows a setup screen instead of
// the app, so this placeholder client is never used. It only keeps the import
// from throwing before that screen can render.
export const supabase = createClient(
  SUPABASE_URL      || 'http://localhost',
  SUPABASE_ANON_KEY || 'not-configured',
  { global: { fetch: offlineAwareFetch } },
)

// ─── Auth helpers ────────────────────────────────────────────────────────────

export const signUp = (email, password, captchaToken) =>
  supabase.auth.signUp({
    email,
    password,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  })

export const signIn = (email, password, captchaToken) =>
  supabase.auth.signInWithPassword({
    email,
    password,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  })

export const signInWithGoogle = (redirectTo) =>
  supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectTo || `${window.location.origin}/fridge`,
    },
  })

export const getOAuthAuthorizationDetails = (authorizationId) =>
  supabase.auth.oauth.getAuthorizationDetails(authorizationId)

export const approveOAuthAuthorization = (authorizationId) =>
  supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })

export const denyOAuthAuthorization = (authorizationId) =>
  supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })

// Sign out this browser session only. The default "global" scope revokes all
// sessions for the user — including Forage Check and OAuth 2.1 MCP grants (Claude, ChatGPT).
export const signOut = () =>
  supabase.auth.signOut({ scope: 'local' })

export const getSession = () =>
  supabase.auth.getSession()

/** Send a password-reset email. Supabase redirects the user to redirectTo
 *  with a recovery token in the URL hash once they click the email link. */
export const requestPasswordReset = (email, captchaToken) =>
  supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password`,
    ...(captchaToken ? { captchaToken } : {}),
  })

/** Set a new password — only works while a recovery session is active
 *  (i.e. right after the user clicks the reset-password email link). */
export const updatePassword = (newPassword) =>
  supabase.auth.updateUser({ password: newPassword })

/** Resend the signup confirmation email (e.g. if the first one expired). */
export const resendConfirmationEmail = (email, captchaToken) =>
  supabase.auth.resend({
    type:  'signup',
    email,
    options: {
      emailRedirectTo: `${window.location.origin}/fridge`,
      ...(captchaToken ? { captchaToken } : {}),
    },
  })

// ─── Pagination helper (avoids PostgREST's 1,000-row silent cap) ────────────

async function fetchAllRows(makeQuery, { pageSize = 500, maxRows = 2000 } = {}) {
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

// ─── Fridge helpers ──────────────────────────────────────────────────────────

export const getFridgeItems = (userId) =>
  fetchAllRows(
    () => supabase
      .from('fridge_items')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    { maxRows: 500 },
  )

export const addFridgeItem = (item) =>
  supabase
    .from('fridge_items')
    .insert([item])
    .select()
    .single()

export const deleteFridgeItem = (id) =>
  supabase
    .from('fridge_items')
    .delete()
    .eq('id', id)

export const updateFridgeItem = (id, updates) =>
  supabase
    .from('fridge_items')
    .update(updates)
    .eq('id', id)
    .select()
    .single()

// ─── Recipe cache helpers ────────────────────────────────────────────────────

export const getCachedRecipes = async (ingredientsHash) => {
  const ONE_HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from('recipe_cache')
    .select('recipes_json')
    .eq('ingredients_hash', ingredientsHash)
    .gt('cached_at', ONE_HOUR_AGO)
    .single()
  if (error || !data) return null
  return data.recipes_json
}

export const setCachedRecipes = (ingredientsHash, recipesJson) =>
  supabase
    .from('recipe_cache')
    .upsert(
      { ingredients_hash: ingredientsHash, recipes_json: recipesJson, cached_at: new Date().toISOString() },
      { onConflict: 'ingredients_hash' }
    )

// ─── Saved recipes helpers ───────────────────────────────────────────────────

export const getSavedRecipes = (userId) =>
  fetchAllRows(
    () => supabase
      .from('saved_recipes')
      .select('*')
      .eq('user_id', userId)
      .order('saved_at', { ascending: false }),
    { maxRows: 500 },
  )

export const saveRecipe = (userId, recipeId, recipeJson) =>
  supabase
    .from('saved_recipes')
    .upsert(
      { user_id: userId, recipe_id: recipeId, recipe_json: recipeJson },
      { onConflict: 'user_id,recipe_id' }
    )
    .select()
    .single()

export const unsaveRecipe = (userId, recipeId) =>
  supabase
    .from('saved_recipes')
    .delete()
    .eq('user_id', userId)
    .eq('recipe_id', recipeId)

export const getSavedIds = async (userId) => {
  const { data } = await fetchAllRows(
    () => supabase
      .from('saved_recipes')
      .select('recipe_id')
      .eq('user_id', userId),
    { maxRows: 500 },
  )
  return new Set((data ?? []).map(r => r.recipe_id))
}

// ─── Private imported recipes helpers (Step 37) ──────────────────────────────

export const getUserRecipes = (userId) =>
  fetchAllRows(
    () => supabase
      .from('user_recipes')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    { maxRows: 250 },
  )

export const insertUserRecipe = (userId, recipe) =>
  supabase
    .from('user_recipes')
    .insert([{ ...recipe, user_id: userId }])
    .select()
    .single()

export const updateUserRecipe = (id, updates) =>
  supabase
    .from('user_recipes')
    .update(updates)
    .eq('id', id)
    .select()
    .single()

export const deleteUserRecipe = (id) =>
  supabase
    .from('user_recipes')
    .delete()
    .eq('id', id)

// ─── Shopping checks helpers ─────────────────────────────────────────────────

export const getShoppingChecks = async (userId) => {
  const { data } = await fetchAllRows(
    () => supabase
      .from('shopping_checks')
      .select('ingredient_name')
      .eq('user_id', userId),
    { maxRows: 500 },
  )
  return new Set((data ?? []).map(r => r.ingredient_name))
}

export const checkShoppingItem = (userId, ingredientName) =>
  supabase
    .from('shopping_checks')
    .upsert({ user_id: userId, ingredient_name: ingredientName })

export const uncheckShoppingItem = (userId, ingredientName) =>
  supabase
    .from('shopping_checks')
    .delete()
    .eq('user_id', userId)
    .eq('ingredient_name', ingredientName)

export const clearShoppingChecks = (userId) =>
  supabase
    .from('shopping_checks')
    .delete()
    .eq('user_id', userId)

// ─── Pantry staples helpers ───────────────────────────────────────────────────

/** Resolves to { data: string[] | null, error }. A failed read is an error, not an empty list. */
export const getPantryStaples = async (userId) => {
  const { data, error } = await supabase
    .from('profiles')
    .select('pantry_staples')
    .eq('id', userId)
    .single()
  if (error) return { data: null, error }
  return { data: data?.pantry_staples ?? [], error: null }
}

export const setPantryStaples = (userId, staples) =>
  supabase
    .from('profiles')
    .update({ pantry_staples: staples })
    .eq('id', userId)

// ─── Cook history helpers ─────────────────────────────────────────────────────

export const getCookHistory = (userId) =>
  fetchAllRows(
    () => supabase
      .from('cook_history')
      .select('*')
      .eq('user_id', userId)
      .order('cooked_at', { ascending: false }),
    { pageSize: 500, maxRows: 2000 },
  )

export const addCookHistory = (userId, recipe, extra = {}) =>
  supabase
    .from('cook_history')
    .insert([{
      user_id:              userId,
      recipe_id:            String(recipe.id),
      recipe_json:          recipe,
      meal_type:            extra.meal_type            ?? null,
      calories_per_serving: extra.calories_per_serving ?? null,
    }])
    .select()
    .single()

export const updateCookHistoryEntry = (id, updates) =>
  supabase
    .from('cook_history')
    .update(updates)
    .eq('id', id)
    .select()
    .single()

export const deleteCookHistory = (id) =>
  supabase
    .from('cook_history')
    .delete()
    .eq('id', id)

// ─── Meal plan helpers (Step 14) ─────────────────────────────────────────────

/** Get all slots for the current week (Monday-based) */
export const getMealPlan = (userId, weekStart) =>
  fetchAllRows(
    () => supabase
      .from('meal_plan')
      .select('*')
      .eq('user_id', userId)
      .eq('week_start', weekStart)
      .order('slot_day'),
    { maxRows: 500 },
  )

/** All slots from `fromWeek` to `toWeek` inclusive (both Monday ISO dates). */
export const getMealPlanRange = (userId, fromWeek, toWeek) =>
  fetchAllRows(
    () => supabase
      .from('meal_plan')
      .select('*')
      .eq('user_id', userId)
      .gte('week_start', fromWeek)
      .lte('week_start', toWeek)
      .order('week_start')
      .order('slot_day'),
    { maxRows: 500 },
  )

/** Insert several slots at once (used by "copy week"). */
export const addMealPlanSlots = (rows) =>
  supabase.from('meal_plan').insert(rows).select()

export const addMealPlanSlot = (userId, weekStart, slotDay, slotType, recipe) =>
  supabase
    .from('meal_plan')
    .insert([{
      user_id:     userId,
      week_start:  weekStart,
      slot_day:    slotDay,
      slot_type:   slotType,
      recipe_json: recipe,
      recipe_id:   String(recipe.id),
    }])
    .select()
    .single()

export const deleteMealPlanSlot = (id) =>
  supabase
    .from('meal_plan')
    .delete()
    .eq('id', id)

// ─── Account helpers ──────────────────────────────────────────────────────────

/** Merge fields into the user's metadata (display name, recipe defaults). */
export const updateUserMeta = (data) =>
  supabase.auth.updateUser({ data })

/**
 * Permanently delete the signed-in user's account and all their data.
 * Calls a SECURITY DEFINER SQL function (see supabase_step21_delete_account.sql)
 * because the browser client is not allowed to delete auth users directly.
 * Every user table cascades from auth.users, so this removes everything.
 */
export const deleteMyAccount = async () => {
  const { error } = await supabase.rpc('delete_my_account')
  if (error) return { error }
  // The server-side session is gone with the user; just clear it locally.
  await supabase.auth.signOut({ scope: 'local' })
  return { error: null }
}
