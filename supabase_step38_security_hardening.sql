-- ============================================================
--  Forage – Step 38 Migration: Security & Abuse Hardening
--  Run in Supabase SQL Editor (project: vgwtbfnccxiaplhhhzqd)
--  BEFORE deploying the updated app code.
-- ============================================================
--
-- Hardens database RPCs, trigger functions, row quotas, and payload sizes:
--   1. Clamps search_by_ingredients() inputs (p_limit 1..100, p_offset 0..2000,
--      p_ingredients max 100 items) and escapes LIKE/ILIKE wildcards (\, %, _)
--      with ESCAPE '\'. Preserves coalesce(r.quality_score, 1) > 0 from Step 27.
--   2. Adds BEFORE INSERT per-user row cap triggers (SECURITY DEFINER,
--      SET search_path = '', pg_advisory_xact_lock, EXECUTE revoked from
--      PUBLIC/anon/authenticated):
--        - fridge_items    <= 500
--        - user_recipes    <= 250
--        - saved_recipes   <= 500
--        - meal_plan       <= 500
--        - cook_history    <= 2000
--        - shopping_checks <= 500
--   3. Adds CHECK constraints on fridge_items (name <= 200 chars,
--      unit <= 50 chars, quantity <= 100000) and recipe_json size caps
--      (pg_column_size(recipe_json) <= 65536) on saved_recipes, meal_plan,
--      and cook_history.
--   4. Adds pg_advisory_xact_lock(hashtext(...)) in submit_recipe_report()
--      before rate-limit counts (preserving Step 35 split 50/hr anon + auth
--      pools) to eliminate concurrent burst races.
--   5. Pins SET search_path = public, auth, pg_temp on delete_my_account()
--      (preserving Step 35 report anonymization) and revokes EXECUTE from
--      PUBLIC and anon; pins SET search_path = '' on derive_diet_tags()
--      when present.
--
-- Idempotent and safe to re-run.

BEGIN;

-- ── 1. Harden search_by_ingredients() ─────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.search_by_ingredients(
  p_ingredients text[],
  p_limit       integer DEFAULT 24,
  p_diet        text    DEFAULT NULL,
  p_max_time    integer DEFAULT NULL,
  p_offset      integer DEFAULT 0,
  p_query       text    DEFAULT NULL,
  p_cuisine     text    DEFAULT NULL
)
RETURNS TABLE (
  id               bigint,
  source_id        text,
  title            text,
  ingredients      text[],
  ingredient_lines text[],
  instructions     text,
  image_url        text,
  source_url       text,
  cook_time        integer,
  servings         integer,
  tags             text[],
  cuisine          text,
  used_count       integer,
  miss_count       integer,
  calories         numeric,
  protein_g        numeric,
  carbs_g          numeric,
  fat_g            numeric
)
LANGUAGE plpgsql STABLE
SET search_path = ''
AS $$
DECLARE
  v_limit       integer := least(greatest(coalesce(p_limit, 24), 1), 100);
  v_offset      integer := least(greatest(coalesce(p_offset, 0), 0), 2000);
  v_query       text    := nullif(trim(coalesce(p_query, '')), '');
  v_query_like  text    := CASE
                             WHEN v_query IS NULL THEN NULL
                             ELSE replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_')
                           END;
  v_cuisine     text    := nullif(trim(coalesce(p_cuisine, '')), '');
  v_browse_mode boolean := (v_query IS NOT NULL OR v_cuisine IS NOT NULL);
BEGIN
  RETURN QUERY
  WITH
    norm_input AS MATERIALIZED (
      SELECT coalesce(array_agg(DISTINCT public.normalize_ingredient(u.i)), '{}'::text[]) AS items
      FROM unnest(coalesce(p_ingredients, '{}'::text[])) WITH ORDINALITY AS u(i, ord)
      WHERE u.ord <= 100
        AND trim(u.i) != ''
    ),
    raw_candidates AS (
      SELECT
        r.id, r.source_id, r.title, r.ingredients, r.ingredient_lines,
        r.instructions, r.image_url, r.source_url, r.cook_time, r.servings,
        r.tags, r.cuisine, r.norm_ingredients,
        r.calories, r.protein_g, r.carbs_g, r.fat_g,
        CASE
          WHEN cardinality(norm_input.items) = 0 THEN 0
          ELSE cardinality(
            ARRAY(SELECT unnest(r.ingredients) INTERSECT SELECT unnest(norm_input.items))
          )
        END AS raw_overlap,
        greatest(coalesce(cardinality(r.ingredients), 0), 1) AS raw_total
      FROM public.recipes r, norm_input
      WHERE
        r.image_url IS NOT NULL
        AND trim(r.image_url) != ''
        AND r.image_url ILIKE 'http%'
        AND coalesce(r.quality_score, 1) > 0
        AND coalesce(cardinality(r.ingredients), 0) > 0
        AND (p_diet     IS NULL OR r.tags @> ARRAY[lower(p_diet)])
        AND (p_max_time IS NULL OR r.cook_time IS NULL OR r.cook_time <= p_max_time)
        AND (v_cuisine  IS NULL OR lower(coalesce(r.cuisine, '')) = lower(v_cuisine))
        AND (v_query    IS NULL
             OR r.title ILIKE '%' || v_query_like || '%' ESCAPE '\'
             OR to_tsvector('english', r.title) @@ plainto_tsquery('english', v_query))
        AND (v_browse_mode OR (cardinality(norm_input.items) > 0 AND r.ingredients && norm_input.items))
    ),
    candidates AS MATERIALIZED (
      SELECT rc.*
      FROM raw_candidates rc
      ORDER BY
        (rc.raw_overlap::float / rc.raw_total) DESC,
        rc.raw_overlap DESC,
        rc.raw_total ASC,
        rc.id ASC
      LIMIT greatest((v_offset + v_limit) * 4, 400)
    ),
    candidates_normalized AS MATERIALIZED (
      SELECT
        c.*,
        coalesce(
          c.norm_ingredients,
          (SELECT array_agg(public.normalize_ingredient(ri)) FROM unnest(c.ingredients) ri)
        ) AS eff_norm_ingredients
      FROM candidates c
    ),
    scored AS MATERIALIZED (
      SELECT
        c.id, c.source_id, c.title, c.ingredients, c.ingredient_lines,
        c.instructions, c.image_url, c.source_url, c.cook_time, c.servings,
        c.tags, c.cuisine,

        (SELECT count(*)::integer
         FROM unnest((SELECT items FROM norm_input)) inp
         WHERE EXISTS (
           SELECT 1 FROM unnest(c.eff_norm_ingredients) ri
           WHERE inp = ri
              OR (' ' || ri || ' ') LIKE ('% ' || replace(replace(replace(inp, '\', '\\'), '%', '\%'), '_', '\_') || ' %') ESCAPE '\'
              OR (' ' || inp || ' ') LIKE ('% ' || replace(replace(replace(ri, '\', '\\'), '%', '\%'), '_', '\_') || ' %') ESCAPE '\'
         )
        ) AS used_count,

        (SELECT count(*)::integer
         FROM unnest(c.eff_norm_ingredients) ri
         WHERE NOT EXISTS (
           SELECT 1 FROM unnest((SELECT items FROM norm_input)) inp
           WHERE inp = ri
              OR (' ' || ri || ' ') LIKE ('% ' || replace(replace(replace(inp, '\', '\\'), '%', '\%'), '_', '\_') || ' %') ESCAPE '\'
              OR (' ' || inp || ' ') LIKE ('% ' || replace(replace(replace(ri, '\', '\\'), '%', '\%'), '_', '\_') || ' %') ESCAPE '\'
         )
        ) AS miss_count,

        coalesce(cardinality(c.eff_norm_ingredients), 0) AS total_count,

        c.calories, c.protein_g, c.carbs_g, c.fat_g
      FROM candidates_normalized c
    )
  SELECT
    s.id, s.source_id, s.title, s.ingredients, s.ingredient_lines,
    s.instructions, s.image_url, s.source_url, s.cook_time, s.servings,
    s.tags, s.cuisine,
    s.used_count, s.miss_count,
    s.calories, s.protein_g, s.carbs_g, s.fat_g
  FROM scored s
  WHERE s.total_count > 0
    AND (v_browse_mode OR (s.total_count - s.miss_count) >= 1)
  ORDER BY
    ((s.total_count - s.miss_count)::float / s.total_count) DESC,
    s.miss_count ASC,
    (s.total_count - s.miss_count) DESC,
    s.id ASC
  LIMIT v_limit OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.search_by_ingredients(text[], integer, text, integer, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_by_ingredients(text[], integer, text, integer, integer, text, text) TO authenticated, anon;

-- ── 2. Per-user row cap BEFORE INSERT triggers ───────────────────────────────

CREATE OR REPLACE FUNCTION public.enforce_per_user_row_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cap   integer := TG_ARGV[0]::integer;
  v_count bigint;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_SCHEMA <> 'public' OR TG_TABLE_NAME NOT IN (
    'fridge_items',
    'user_recipes',
    'saved_recipes',
    'meal_plan',
    'cook_history',
    'shopping_checks'
  ) THEN
    RAISE EXCEPTION 'Unsupported table for row cap trigger: %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME;
  END IF;

  -- Serialize concurrent inserts per (table, user) within the transaction.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME || ':' || NEW.user_id::text, 0)
  );

  EXECUTE pg_catalog.format(
    'SELECT count(*) FROM %I.%I WHERE user_id = $1',
    TG_TABLE_SCHEMA,
    TG_TABLE_NAME
  )
    INTO v_count
    USING NEW.user_id;

  IF v_count >= v_cap THEN
    RAISE EXCEPTION 'Account limit reached for % (max % rows).', TG_TABLE_NAME, v_cap
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_per_user_row_cap() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_cap_fridge_items ON public.fridge_items;
CREATE TRIGGER trg_cap_fridge_items
  BEFORE INSERT ON public.fridge_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_per_user_row_cap('500');

DROP TRIGGER IF EXISTS trg_cap_user_recipes ON public.user_recipes;
CREATE TRIGGER trg_cap_user_recipes
  BEFORE INSERT ON public.user_recipes
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_per_user_row_cap('250');

DROP TRIGGER IF EXISTS trg_cap_saved_recipes ON public.saved_recipes;
CREATE TRIGGER trg_cap_saved_recipes
  BEFORE INSERT ON public.saved_recipes
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_per_user_row_cap('500');

DROP TRIGGER IF EXISTS trg_cap_meal_plan ON public.meal_plan;
CREATE TRIGGER trg_cap_meal_plan
  BEFORE INSERT ON public.meal_plan
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_per_user_row_cap('500');

DROP TRIGGER IF EXISTS trg_cap_cook_history ON public.cook_history;
CREATE TRIGGER trg_cap_cook_history
  BEFORE INSERT ON public.cook_history
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_per_user_row_cap('2000');

DROP TRIGGER IF EXISTS trg_cap_shopping_checks ON public.shopping_checks;
CREATE TRIGGER trg_cap_shopping_checks
  BEFORE INSERT ON public.shopping_checks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_per_user_row_cap('500');

-- ── 3. CHECK constraints for field & JSON payload bounds ─────────────────────

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fridge_items_name_len_check'
       AND conrelid = 'public.fridge_items'::regclass
  ) THEN
    ALTER TABLE public.fridge_items
      ADD CONSTRAINT fridge_items_name_len_check
      CHECK (char_length(name) <= 200);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fridge_items_unit_len_check'
       AND conrelid = 'public.fridge_items'::regclass
  ) THEN
    ALTER TABLE public.fridge_items
      ADD CONSTRAINT fridge_items_unit_len_check
      CHECK (unit IS NULL OR char_length(unit) <= 50);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fridge_items_quantity_max_check'
       AND conrelid = 'public.fridge_items'::regclass
  ) THEN
    ALTER TABLE public.fridge_items
      ADD CONSTRAINT fridge_items_quantity_max_check
      CHECK (quantity IS NULL OR quantity <= 100000);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'saved_recipes_json_size_check'
       AND conrelid = 'public.saved_recipes'::regclass
  ) THEN
    ALTER TABLE public.saved_recipes
      ADD CONSTRAINT saved_recipes_json_size_check
      CHECK (pg_column_size(recipe_json) <= 65536);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'meal_plan_json_size_check'
       AND conrelid = 'public.meal_plan'::regclass
  ) THEN
    ALTER TABLE public.meal_plan
      ADD CONSTRAINT meal_plan_json_size_check
      CHECK (pg_column_size(recipe_json) <= 65536);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'cook_history_json_size_check'
       AND conrelid = 'public.cook_history'::regclass
  ) THEN
    ALTER TABLE public.cook_history
      ADD CONSTRAINT cook_history_json_size_check
      CHECK (pg_column_size(recipe_json) <= 65536);
  END IF;
END;
$$;

-- ── 4. Advisory-lock submit_recipe_report() against concurrent races ─────────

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

  -- Acquire advisory transaction locks in a fixed order (pool -> user -> ip)
  -- before counting so concurrent submissions cannot bypass rate limits.
  PERFORM pg_advisory_xact_lock(
    hashtext('forage:recipe_report:pool:' || CASE WHEN v_user_id IS NULL THEN 'anon' ELSE 'auth' END)
  );
  IF v_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('forage:recipe_report:user:' || v_user_id::text));
  END IF;
  IF v_hash IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('forage:recipe_report:ip:' || v_hash));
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

REVOKE ALL ON FUNCTION public.submit_recipe_report(integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_recipe_report(integer, text, text) TO anon, authenticated;

-- ── 5. Pin search_path on delete_my_account() and derive_diet_tags() ─────────

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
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

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

DO $$
BEGIN
  IF to_regprocedure('public.derive_diet_tags(text[])') IS NOT NULL THEN
    ALTER FUNCTION public.derive_diet_tags(text[]) SET search_path = '';
  END IF;
END;
$$;

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK
-- ============================================================
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_cap_fridge_items ON public.fridge_items;
-- DROP TRIGGER IF EXISTS trg_cap_user_recipes ON public.user_recipes;
-- DROP TRIGGER IF EXISTS trg_cap_saved_recipes ON public.saved_recipes;
-- DROP TRIGGER IF EXISTS trg_cap_meal_plan ON public.meal_plan;
-- DROP TRIGGER IF EXISTS trg_cap_cook_history ON public.cook_history;
-- DROP TRIGGER IF EXISTS trg_cap_shopping_checks ON public.shopping_checks;
-- DROP FUNCTION IF EXISTS public.enforce_per_user_row_cap();
-- ALTER TABLE public.fridge_items DROP CONSTRAINT IF EXISTS fridge_items_name_len_check;
-- ALTER TABLE public.fridge_items DROP CONSTRAINT IF EXISTS fridge_items_unit_len_check;
-- ALTER TABLE public.fridge_items DROP CONSTRAINT IF EXISTS fridge_items_quantity_max_check;
-- ALTER TABLE public.saved_recipes DROP CONSTRAINT IF EXISTS saved_recipes_json_size_check;
-- ALTER TABLE public.meal_plan DROP CONSTRAINT IF EXISTS meal_plan_json_size_check;
-- ALTER TABLE public.cook_history DROP CONSTRAINT IF EXISTS cook_history_json_size_check;
-- COMMIT;
