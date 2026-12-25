-- ============================================================
--  Forage – Step 35 Migration: Split Report Rate Limits &
--  Anonymize Recipe Reports on Account Deletion
-- ============================================================
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25.
--
-- Fixes:
--   1. Split the 100/hr global circuit breaker in submit_recipe_report()
--      into separate 50/hr anonymous and 50/hr authenticated pools so
--      anonymous script bursts cannot lock out signed-in cooks.
--   2. Add ON DELETE SET NULL FK from recipe_reports.reporter_user_id
--      to auth.users(id) and update delete_my_account() to clear both
--      reporter_user_id and reporter_hash for the deleted user so our
--      Privacy Policy deletion guarantee is strictly accurate.

BEGIN;

-- Clear any orphaned reporter_user_id (none expected) before adding FK
UPDATE public.recipe_reports r
   SET reporter_user_id = NULL,
       reporter_hash = NULL
 WHERE reporter_user_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.reporter_user_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'recipe_reports_reporter_user_id_fkey'
       AND conrelid = 'public.recipe_reports'::regclass
  ) THEN
    ALTER TABLE public.recipe_reports
      ADD CONSTRAINT recipe_reports_reporter_user_id_fkey
      FOREIGN KEY (reporter_user_id)
      REFERENCES auth.users(id)
      ON DELETE SET NULL;
  END IF;
END;
$$;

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

  -- Separate global circuit breakers: 50/hr anonymous, 50/hr authenticated (100/hr total max)
  IF v_user_id IS NULL THEN
    IF (SELECT count(*) FROM public.recipe_reports WHERE reporter_user_id IS NULL AND created_at > now() - interval '1 hour') >= 50 THEN
      RAISE EXCEPTION 'Too many reports right now. Please sign in or try again later.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF (SELECT count(*) FROM public.recipe_reports WHERE reporter_user_id IS NOT NULL AND created_at > now() - interval '1 hour') >= 50 THEN
      RAISE EXCEPTION 'Too many reports right now. Please try again later.' USING ERRCODE = 'P0001';
    END IF;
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

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Anonymize any recipe problem reports submitted by this user before deleting the auth record
  UPDATE public.recipe_reports
     SET reporter_user_id = NULL,
         reporter_hash = NULL
   WHERE reporter_user_id = auth.uid();

  DELETE FROM auth.users WHERE id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.submit_recipe_report(integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_recipe_report(integer, text, text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK
-- ============================================================
-- BEGIN;
-- ALTER TABLE public.recipe_reports DROP CONSTRAINT IF EXISTS recipe_reports_reporter_user_id_fkey;
-- -- Restore step 32 submit_recipe_report() and original delete_my_account() without recipe_reports update.
-- COMMIT;
