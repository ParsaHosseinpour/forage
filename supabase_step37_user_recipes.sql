-- ============================================================
--  Forage – Step 37 Migration: Private User-Imported Recipes
-- ============================================================
-- Design:
--   - Strictly private per-user table for recipes clipped via
--     POST /api/import-recipe ("Paste a recipe link").
--   - NEVER mixed with public.recipes, /r/:id share routes, or sitemap.xml.
--   - Always stores source_url + source_domain to credit the original publisher.
--   - Strict RLS: authenticated users can only SELECT/INSERT/UPDATE/DELETE
--     rows where (select auth.uid()) = user_id. Zero anon/public access.
--   - Cascades automatically on auth.users deletion (account deletion).
--
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-27.

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_recipes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title            text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  source_url       text NOT NULL CHECK (source_url ~* '^https?://' AND char_length(source_url) <= 2048),
  source_domain    text NOT NULL CHECK (char_length(btrim(source_domain)) BETWEEN 1 AND 255),
  image_url        text CHECK (image_url IS NULL OR (image_url ~* '^https://' AND char_length(image_url) <= 2048)),
  servings         integer NOT NULL DEFAULT 4 CHECK (servings BETWEEN 1 AND 100),
  prep_time        integer CHECK (prep_time IS NULL OR prep_time BETWEEN 1 AND 1440),
  cook_time        integer CHECK (cook_time IS NULL OR cook_time BETWEEN 1 AND 1440),
  total_time       integer CHECK (total_time IS NULL OR total_time BETWEEN 1 AND 1440),
  ingredient_lines text[] NOT NULL DEFAULT '{}' CHECK (coalesce(array_length(ingredient_lines, 1), 0) <= 150),
  instructions     text[] NOT NULL DEFAULT '{}' CHECK (coalesce(array_length(instructions, 1), 0) <= 100),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_recipes_user_created
  ON public.user_recipes (user_id, created_at DESC);

ALTER TABLE public.user_recipes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_recipes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_recipes TO authenticated;

DROP POLICY IF EXISTS user_recipes_select_own ON public.user_recipes;
CREATE POLICY user_recipes_select_own
  ON public.user_recipes
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS user_recipes_insert_own ON public.user_recipes;
CREATE POLICY user_recipes_insert_own
  ON public.user_recipes
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS user_recipes_update_own ON public.user_recipes;
CREATE POLICY user_recipes_update_own
  ON public.user_recipes
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS user_recipes_delete_own ON public.user_recipes;
CREATE POLICY user_recipes_delete_own
  ON public.user_recipes
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.touch_user_recipes_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_recipes_updated_at ON public.user_recipes;
CREATE TRIGGER trg_user_recipes_updated_at
  BEFORE UPDATE ON public.user_recipes
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_user_recipes_updated_at();

COMMIT;
