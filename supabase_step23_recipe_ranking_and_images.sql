-- ============================================================
--  Forage – Step 23 Migration: Match-ratio ranking & image filter
--  Run in Supabase SQL Editor:
--  https://supabase.com/dashboard/project/_/sql
-- ============================================================
--
-- Fixes two issues in search_by_ingredients():
--   1. Ranking: orders by exact recipe match ratio
--      ((total_count - miss_count) / total_count) DESC, then fewest
--      missing, then most recipe ingredients matched, then id ASC —
--      both in the candidate pre-filter and in the final ORDER BY.
--      Previously, step 15–22 sorted by raw used_count DESC, which
--      buried 100% full matches (e.g. 2/2 or 3/3) behind large partial
--      matches (e.g. 5/15).
--   2. Images: excludes recipes with null, blank, or non-http(s)
--      image_url values across all sources (not only foodcom).
--
-- Also re-grants EXECUTE to authenticated and anon (dropped by DROP
-- FUNCTION in step 22). Safe to run directly on top of step 19 or 22.

drop function if exists public.search_by_ingredients(text[], integer, text, integer);
drop function if exists public.search_by_ingredients(text[], integer, text, integer, integer);

create or replace function public.search_by_ingredients(
  p_ingredients text[],
  p_limit       integer default 24,
  p_diet        text    default null,
  p_max_time    integer default null,
  p_offset      integer default 0
)
returns table (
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
language plpgsql stable
as $$
declare
  v_limit  integer := greatest(coalesce(p_limit, 24), 1);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  return query
  with
    norm_input as (
      select array_agg(distinct public.normalize_ingredient(i)) as items
      from unnest(p_ingredients) i
      where trim(i) != ''
    ),
    -- Pre-filter to recipes with real http(s) images and at least one
    -- overlapping ingredient, then score rough overlap RATIO so short
    -- 100% matches never get pushed out of the candidate window by
    -- larger partial matches.
    raw_candidates as (
      select
        r.*,
        cardinality(
          array(select unnest(r.ingredients) intersect select unnest(norm_input.items))
        ) as raw_overlap,
        greatest(coalesce(cardinality(r.ingredients), 0), 1) as raw_total
      from public.recipes r, norm_input
      where
        r.ingredients && norm_input.items
        and r.image_url is not null
        and trim(r.image_url) != ''
        and r.image_url ilike 'http%'
        and coalesce(cardinality(r.ingredients), 0) > 0
        and (p_diet     is null or r.tags @> array[lower(p_diet)])
        and (p_max_time is null or r.cook_time is null or r.cook_time <= p_max_time)
    ),
    candidates as (
      select rc.*
      from raw_candidates rc
      order by
        (rc.raw_overlap::float / rc.raw_total) desc,
        rc.raw_overlap desc,
        rc.raw_total asc,
        rc.id asc
      limit greatest((v_offset + v_limit) * 4, 400)
    ),
    candidates_normalized as (
      select
        c.*,
        (select array_agg(public.normalize_ingredient(ri)) from unnest(c.ingredients) ri)
          as norm_ingredients
      from candidates c
    ),
    scored as (
      select
        c.id, c.source_id, c.title, c.ingredients, c.ingredient_lines,
        c.instructions, c.image_url, c.source_url, c.cook_time, c.servings,
        c.tags, c.cuisine,

        (select count(*)::integer
         from unnest((select items from norm_input)) inp
         where exists (
           select 1 from unnest(c.norm_ingredients) ri
           where inp = ri
              or (' ' || ri || ' ') like ('% ' || inp || ' %')
              or (' ' || inp || ' ') like ('% ' || ri || ' %')
         )
        ) as used_count,

        (select count(*)::integer
         from unnest(c.norm_ingredients) ri
         where not exists (
           select 1 from unnest((select items from norm_input)) inp
           where inp = ri
              or (' ' || ri || ' ') like ('% ' || inp || ' %')
              or (' ' || inp || ' ') like ('% ' || ri || ' %')
         )
        ) as miss_count,

        coalesce(cardinality(c.norm_ingredients), 0) as total_count,

        c.calories, c.protein_g, c.carbs_g, c.fat_g
      from candidates_normalized c
    )
  select
    s.id, s.source_id, s.title, s.ingredients, s.ingredient_lines,
    s.instructions, s.image_url, s.source_url, s.cook_time, s.servings,
    s.tags, s.cuisine,
    s.used_count, s.miss_count,
    s.calories, s.protein_g, s.carbs_g, s.fat_g
  from scored s
  where s.total_count > 0
    and (s.total_count - s.miss_count) >= 1
  order by
    -- Primary: exact fraction of recipe ingredients you already have.
    -- 100% full matches (miss_count = 0) always come first.
    ((s.total_count - s.miss_count)::float / s.total_count) desc,
    -- Secondary: fewest missing ingredients to buy.
    s.miss_count asc,
    -- Tertiary: uses more recipe ingredients (so 5/5 beats 2/2).
    (s.total_count - s.miss_count) desc,
    s.id asc
  limit v_limit offset v_offset;
end;
$$;

grant execute on function public.search_by_ingredients(text[], integer, text, integer, integer) to authenticated, anon;
