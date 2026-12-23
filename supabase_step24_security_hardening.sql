-- ============================================================
--  Forage – Step 24 Migration: Security & RLS hardening
--  Run in Supabase SQL Editor:
--  https://supabase.com/dashboard/project/_/sql
-- ============================================================
--
-- Addresses Supabase security & performance advisor findings and
-- tightens RLS policies and function privileges across public schema:
--   1. Revokes direct EXECUTE from PUBLIC, anon, and authenticated on
--      SECURITY DEFINER trigger/event-trigger functions
--      (handle_new_user, rls_auto_enable).
--   2. Pins search_path = '' on handle_new_user, normalize_ingredient,
--      ingredient_matches, and search_by_ingredients.
--   3. Drops the open authenticated INSERT policy on public.recipes
--      (browser app is read-only; seeding scripts use service_role) and
--      revokes direct write/DDL table privileges from anon/authenticated.
--   4. Drops the overly permissive legacy policies on public.recipe_cache
--      (table and historical rows are preserved for service_role; the app
--      no longer calls getCachedRecipes/setCachedRecipes).
--   5. Updates all user-owned RLS policies to target TO authenticated,
--      wrap auth.uid() as (select auth.uid()) (fixes auth_rls_initplan),
--      and add an explicit WITH CHECK clause on profiles UPDATE.
--
-- Idempotent and safe to re-run.

-- 1. Lock down SECURITY DEFINER trigger functions from direct RPC execution
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- 2. Pin search_path on functions flagged by function_search_path_mutable
alter function public.handle_new_user() set search_path = '';
alter function public.normalize_ingredient(text) set search_path = '';
alter function public.ingredient_matches(text, text) set search_path = '';
alter function public.search_by_ingredients(text[], integer, text, integer, integer) set search_path = '';

-- 3. Make public.recipes strictly read-only for browser roles
drop policy if exists "Authenticated users can insert recipes" on public.recipes;
drop policy if exists "Anyone can read recipes" on public.recipes;
create policy "Anyone can read recipes"
  on public.recipes
  for select
  to anon, authenticated
  using (true);

revoke insert, update, delete, truncate, references, trigger, maintain
  on table public.recipes from anon, authenticated;

-- 4. Lock down unused legacy public.recipe_cache (rows kept for service_role)
drop policy if exists "Authenticated users can read cache" on public.recipe_cache;
drop policy if exists "Authenticated users can write cache" on public.recipe_cache;
drop policy if exists "Authenticated users can update cache" on public.recipe_cache;

-- 5. Tighten & optimize user-owned RLS policies (TO authenticated + initPlan)
drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Users manage their own fridge" on public.fridge_items;
create policy "Users manage their own fridge"
  on public.fridge_items
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their own saved recipes" on public.saved_recipes;
create policy "Users manage their own saved recipes"
  on public.saved_recipes
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their own shopping checks" on public.shopping_checks;
create policy "Users manage their own shopping checks"
  on public.shopping_checks
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their own history" on public.cook_history;
create policy "Users manage their own history"
  on public.cook_history
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their own plan" on public.meal_plan;
create policy "Users manage their own plan"
  on public.meal_plan
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
