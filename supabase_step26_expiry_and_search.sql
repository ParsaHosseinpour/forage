-- ============================================================
--  Forage – Step 26 Migration: Fridge expiry & recipe search/cuisine
--  Run in Supabase SQL Editor:
--  https://supabase.com/dashboard/project/_/sql
-- ============================================================
--
-- Adds two capabilities while keeping existing behavior and speed intact:
--   1. public.fridge_items.expires_on (optional DATE) for "Use soon" badges
--      and recipe boosting/filtering. Existing RLS policies already cover it.
--   2. Optional p_query and p_cuisine parameters on public.search_by_ingredients()
--      so users can search recipes by name (FTS + substring match) and filter
--      by cuisine (e.g. Iranian, Italian, France) — including browsing with an
--      empty fridge when searching or filtering by cuisine.
--
-- Drops the previous 5-arg signature so PostgREST never hits ambiguous
-- overload errors (PGRST203). Safe to re-run (idempotent).

-- 1. Optional expiry date on fridge items
alter table public.fridge_items
  add column if not exists expires_on date;

-- 2. Replace 5-arg search_by_ingredients with single 7-arg signature
drop function if exists public.search_by_ingredients(text[], integer, text, integer, integer);
drop function if exists public.search_by_ingredients(text[], integer, text, integer, integer, text, text);

create or replace function public.search_by_ingredients(
  p_ingredients text[],
  p_limit       integer default 24,
  p_diet        text    default null,
  p_max_time    integer default null,
  p_offset      integer default 0,
  p_query       text    default null,
  p_cuisine     text    default null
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
set search_path = ''
as $$
declare
  v_limit       integer := greatest(coalesce(p_limit, 24), 1);
  v_offset      integer := greatest(coalesce(p_offset, 0), 0);
  v_query       text    := nullif(trim(coalesce(p_query, '')), '');
  v_cuisine     text    := nullif(trim(coalesce(p_cuisine, '')), '');
  v_browse_mode boolean := (nullif(trim(coalesce(p_query, '')), '') is not null
                         or nullif(trim(coalesce(p_cuisine, '')), '') is not null);
begin
  return query
  with
    norm_input as materialized (
      select coalesce(array_agg(distinct public.normalize_ingredient(i)), '{}'::text[]) as items
      from unnest(coalesce(p_ingredients, '{}'::text[])) i
      where trim(i) != ''
    ),
    raw_candidates as (
      select
        r.id, r.source_id, r.title, r.ingredients, r.ingredient_lines,
        r.instructions, r.image_url, r.source_url, r.cook_time, r.servings,
        r.tags, r.cuisine, r.norm_ingredients,
        r.calories, r.protein_g, r.carbs_g, r.fat_g,
        case
          when cardinality(norm_input.items) = 0 then 0
          else cardinality(
            array(select unnest(r.ingredients) intersect select unnest(norm_input.items))
          )
        end as raw_overlap,
        greatest(coalesce(cardinality(r.ingredients), 0), 1) as raw_total
      from public.recipes r, norm_input
      where
        r.image_url is not null
        and trim(r.image_url) != ''
        and r.image_url ilike 'http%'
        and coalesce(cardinality(r.ingredients), 0) > 0
        and (p_diet     is null or r.tags @> array[lower(p_diet)])
        and (p_max_time is null or r.cook_time is null or r.cook_time <= p_max_time)
        and (v_cuisine  is null or lower(coalesce(r.cuisine, '')) = lower(v_cuisine))
        and (v_query    is null
             or r.title ilike '%' || v_query || '%'
             or to_tsvector('english', r.title) @@ plainto_tsquery('english', v_query))
        and (v_browse_mode or (cardinality(norm_input.items) > 0 and r.ingredients && norm_input.items))
    ),
    candidates as materialized (
      select rc.*
      from raw_candidates rc
      order by
        (rc.raw_overlap::float / rc.raw_total) desc,
        rc.raw_overlap desc,
        rc.raw_total asc,
        rc.id asc
      limit greatest((v_offset + v_limit) * 4, 400)
    ),
    candidates_normalized as materialized (
      select
        c.*,
        coalesce(
          c.norm_ingredients,
          (select array_agg(public.normalize_ingredient(ri)) from unnest(c.ingredients) ri)
        ) as eff_norm_ingredients
      from candidates c
    ),
    scored as materialized (
      select
        c.id, c.source_id, c.title, c.ingredients, c.ingredient_lines,
        c.instructions, c.image_url, c.source_url, c.cook_time, c.servings,
        c.tags, c.cuisine,

        (select count(*)::integer
         from unnest((select items from norm_input)) inp
         where exists (
           select 1 from unnest(c.eff_norm_ingredients) ri
           where inp = ri
              or (' ' || ri || ' ') like ('% ' || inp || ' %')
              or (' ' || inp || ' ') like ('% ' || ri || ' %')
         )
        ) as used_count,

        (select count(*)::integer
         from unnest(c.eff_norm_ingredients) ri
         where not exists (
           select 1 from unnest((select items from norm_input)) inp
           where inp = ri
              or (' ' || ri || ' ') like ('% ' || inp || ' %')
              or (' ' || inp || ' ') like ('% ' || ri || ' %')
         )
        ) as miss_count,

        coalesce(cardinality(c.eff_norm_ingredients), 0) as total_count,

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
    and (v_browse_mode or (s.total_count - s.miss_count) >= 1)
  order by
    ((s.total_count - s.miss_count)::float / s.total_count) desc,
    s.miss_count asc,
    (s.total_count - s.miss_count) desc,
    s.id asc
  limit v_limit offset v_offset;
end;
$$;

grant execute on function public.search_by_ingredients(text[], integer, text, integer, integer, text, text) to authenticated, anon;
