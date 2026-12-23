-- ============================================================
--  Forage – Step 22 Migration: Endless recipe pagination
--  Run in Supabase SQL Editor:
--  https://supabase.com/dashboard/project/_/sql
-- ============================================================
--
-- Adds p_offset to search_by_ingredients() and adds a deterministic id
-- tie-breaker in both candidate selection and final ordering, so the app
-- can load page after page without repeating or skipping recipes.
--
-- Until this migration is run, the frontend automatically falls back to
-- calling the older 4-argument function with an increasing p_limit.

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
    -- Scale the candidate window with offset + limit so deeper pages keep
    -- working while staying fast on page 1 (same 200-row floor as step 19).
    candidates as (
      select r.*
      from public.recipes r, norm_input
      where
        r.ingredients && norm_input.items
        and (p_diet     is null or r.tags @> array[lower(p_diet)])
        and (p_max_time is null or r.cook_time is null or r.cook_time <= p_max_time)
      order by cardinality(
        array(select unnest(r.ingredients) intersect select unnest(norm_input.items))
      ) desc,
      r.id asc
      limit greatest((v_offset + v_limit) * 2, 200)
    ),
    candidates_normalized as (
      select
        c.*,
        (select array_agg(public.normalize_ingredient(ri)) from unnest(c.ingredients) ri)
          as norm_ingredients
      from candidates c
    )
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

    c.calories, c.protein_g, c.carbs_g, c.fat_g

  from candidates_normalized c, norm_input
  order by used_count desc, miss_count asc, c.id asc
  limit v_limit offset v_offset;
end;
$$;
