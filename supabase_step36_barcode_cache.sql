-- ============================================================
--  Forage – Step 36 Migration: Shared Open Food Facts Barcode
--  Cache (ODbL-isolated, Zero PII, service_role only)
-- ============================================================
-- Design:
--   - Dedicated table storing pure Open Food Facts v3 product snapshots
--     (never merged with recipes or user fridge_items for clean ODbL separation).
--   - Zero user IDs, IP addresses, or personal data.
--   - Strict RLS: enabled with zero anon/authenticated policies and all
--     privileges revoked from PUBLIC, anon, and authenticated.
--   - Only Vercel's server-side /api/barcode handler reads/writes via
--     SUPABASE_SERVICE_ROLE_KEY (never exposed to browser bundles).
--   - TTL policy enforced by /api/barcode:
--       * 30 days for `found` (served stale on upstream 429/5xx/timeout)
--       * 7 days for `not_found` (negative cache prevents 404 hammering)
--
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25.

BEGIN;

CREATE TABLE IF NOT EXISTS public.barcode_cache (
  code            text PRIMARY KEY CHECK (code ~ '^[0-9]{8,14}$'),
  status          text NOT NULL CHECK (status IN ('found', 'not_found')),
  product_name    text CHECK (product_name IS NULL OR char_length(product_name) <= 300),
  product_name_en text CHECK (product_name_en IS NULL OR char_length(product_name_en) <= 300),
  generic_name    text CHECK (generic_name IS NULL OR char_length(generic_name) <= 300),
  quantity        text NOT NULL DEFAULT '' CHECK (char_length(quantity) <= 100),
  brands          text NOT NULL DEFAULT '' CHECK (char_length(brands) <= 200),
  categories_tags text[] NOT NULL DEFAULT '{}' CHECK (
    array_length(categories_tags, 1) IS NULL OR array_length(categories_tags, 1) <= 25
  ),
  source          text NOT NULL DEFAULT 'open_food_facts' CHECK (source = 'open_food_facts'),
  fetched_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  hit_count       integer NOT NULL DEFAULT 1 CHECK (hit_count >= 1),
  last_hit_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_barcode_cache_status_expires
  ON public.barcode_cache (status, expires_at);

CREATE INDEX IF NOT EXISTS idx_barcode_cache_last_hit
  ON public.barcode_cache (last_hit_at);

ALTER TABLE public.barcode_cache ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.barcode_cache FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.barcode_cache TO service_role;

-- Debounced hit counter: only writes when last_hit_at is >1 hour old to avoid
-- hot-row MVCC bloat on frequently scanned staples.
CREATE OR REPLACE FUNCTION public.record_barcode_cache_hit(p_code text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.barcode_cache
     SET hit_count   = hit_count + 1,
         last_hit_at = now()
   WHERE code = p_code
     AND last_hit_at < now() - interval '1 hour';
$$;

REVOKE ALL ON FUNCTION public.record_barcode_cache_hit(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_barcode_cache_hit(text) TO service_role;

-- Cleanup helper: drops expired negative entries and enforces a hard row cap
-- (oldest not_found first, then least-recently-hit entries) to protect free-tier storage.
CREATE OR REPLACE FUNCTION public.prune_barcode_cache(p_max_rows integer DEFAULT 100000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deleted integer := 0;
  v_excess  integer := 0;
  v_trimmed integer := 0;
BEGIN
  DELETE FROM public.barcode_cache
   WHERE status = 'not_found'
     AND expires_at < now();
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  SELECT GREATEST(0, count(*) - GREATEST(1000, COALESCE(p_max_rows, 100000)))
    INTO v_excess
    FROM public.barcode_cache;

  IF v_excess > 0 THEN
    WITH doomed AS (
      SELECT code
        FROM public.barcode_cache
       ORDER BY (status = 'not_found') DESC, last_hit_at ASC
       LIMIT v_excess
    )
    DELETE FROM public.barcode_cache b
     USING doomed d
     WHERE b.code = d.code;
    GET DIAGNOSTICS v_trimmed = ROW_COUNT;
    v_deleted := v_deleted + v_trimmed;
  END IF;

  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_barcode_cache(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_barcode_cache(integer) TO service_role;

COMMIT;
