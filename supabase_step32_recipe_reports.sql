-- ============================================================
--  Forage – Step 32 Migration: In-App Recipe Reports Table
--  with Strict RLS & Rate-Limited RPC (No GitHub Required)
-- ============================================================
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25.
--
-- Design:
--   - Home cooks (signed in OR signed out on /r/:id) submit reports
--     through submit_recipe_report() without needing a GitHub account.
--   - Direct table access is locked down (RLS enabled, no policies,
--     all privileges revoked from anon/authenticated).
--   - Rate limits enforced server-side inside Postgres:
--       * 100 reports / hour globally (circuit breaker)
--       * 5 reports / 10 minutes per user or hashed IP
--       * 2 reports / hour per recipe per user or hashed IP
--   - Raw IP addresses are NEVER stored (SHA-256 hash only).

BEGIN;

CREATE TABLE IF NOT EXISTS public.recipe_reports (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipe_id        integer NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  recipe_title     text NOT NULL CHECK (char_length(recipe_title) BETWEEN 1 AND 200),
  category         text NOT NULL CHECK (category IN (
    'wrong_quantity',
    'missing_ingredient',
    'wrong_tag',
    'safety_temp',
    'other'
  )),
  details          text NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  reporter_user_id uuid NULL DEFAULT auth.uid(),
  reporter_hash    text NULL,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN (
    'open',
    'reviewed',
    'resolved',
    'dismissed'
  )),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recipe_reports_hash_created
  ON public.recipe_reports (reporter_hash, created_at DESC)
  WHERE reporter_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_recipe_reports_user_created
  ON public.recipe_reports (reporter_user_id, created_at DESC)
  WHERE reporter_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_recipe_reports_recipe_created
  ON public.recipe_reports (recipe_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_recipe_reports_created
  ON public.recipe_reports (created_at DESC);

ALTER TABLE public.recipe_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.recipe_reports FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_recipe_report(
  p_recipe_id integer,
  p_category  text,
  p_details   text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_title    text;
  v_cat      text := lower(btrim(coalesce(p_category, '')));
  v_details  text := btrim(coalesce(p_details, ''));
  v_user_id  uuid := auth.uid();
  v_headers  json;
  v_ip       text;
  v_hash     text;
  v_id       bigint;
BEGIN
  IF p_recipe_id IS NULL OR p_recipe_id <= 0 THEN
    RAISE EXCEPTION 'Invalid recipe ID.' USING ERRCODE = '22023';
  END IF;

  IF v_cat NOT IN ('wrong_quantity', 'missing_ingredient', 'wrong_tag', 'safety_temp', 'other') THEN
    RAISE EXCEPTION 'Please choose a valid issue category.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_details) > 1000 THEN
    RAISE EXCEPTION 'Please keep details under 1,000 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT left(title, 200)
    INTO v_title
    FROM public.recipes
   WHERE id = p_recipe_id;

  IF v_title IS NULL THEN
    RAISE EXCEPTION 'Recipe not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Extract client IP from PostgREST request headers (hashed, never stored raw)
  BEGIN
    v_headers := NULLIF(current_setting('request.headers', true), '')::json;
    v_ip := COALESCE(
      NULLIF(btrim(v_headers->>'cf-connecting-ip'), ''),
      NULLIF(btrim(v_headers->>'x-real-ip'), ''),
      NULLIF(btrim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), '')
    );
  EXCEPTION WHEN OTHERS THEN
    v_ip := NULL;
  END;

  IF v_ip IS NOT NULL THEN
    v_hash := encode(sha256(convert_to(v_ip || ':forage-recipe-report-v1', 'UTF8')), 'hex');
  ELSIF v_user_id IS NULL THEN
    v_hash := 'unknown-anon';
  END IF;

  -- Global circuit breaker: max 100 reports / hour
  IF (SELECT count(*) FROM public.recipe_reports WHERE created_at > now() - interval '1 hour') >= 100 THEN
    RAISE EXCEPTION 'Too many reports right now. Please try again later.' USING ERRCODE = 'P0001';
  END IF;

  -- Per-user or per-IP-hash: max 5 reports / 10 minutes
  IF (
    SELECT count(*)
      FROM public.recipe_reports
     WHERE created_at > now() - interval '10 minutes'
       AND (
         (v_user_id IS NOT NULL AND reporter_user_id = v_user_id)
         OR (v_hash IS NOT NULL AND reporter_hash = v_hash)
       )
  ) >= 5 THEN
    RAISE EXCEPTION 'Please wait a few minutes before sending another report.' USING ERRCODE = 'P0001';
  END IF;

  -- Per-recipe cooldown: max 2 reports / hour per user or hashed IP
  IF (
    SELECT count(*)
      FROM public.recipe_reports
     WHERE recipe_id = p_recipe_id
       AND created_at > now() - interval '1 hour'
       AND (
         (v_user_id IS NOT NULL AND reporter_user_id = v_user_id)
         OR (v_hash IS NOT NULL AND reporter_hash = v_hash)
       )
  ) >= 2 THEN
    RAISE EXCEPTION 'You already reported this recipe recently. Thank you!' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.recipe_reports (recipe_id, recipe_title, category, details, reporter_user_id, reporter_hash)
  VALUES (p_recipe_id, v_title, v_cat, v_details, v_user_id, v_hash)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_recipe_report(integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_recipe_report(integer, text, text) TO anon, authenticated;

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK
-- ============================================================
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.submit_recipe_report(integer, text, text);
-- DROP TABLE IF EXISTS public.recipe_reports;
-- COMMIT;
