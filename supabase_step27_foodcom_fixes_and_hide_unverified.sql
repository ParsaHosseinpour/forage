-- ============================================================
--  Forage – Step 27 Migration: Food.com Ingredient Fixes,
--  Hide Unverified Recipes, & Enforce quality_score > 0
-- ============================================================
--
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25.
-- Fixes upstream AkashPS11/recipes_data_food.com dataset bugs
-- (missing units, dropped items causing off-by-one array shifts)
-- and scripts/import-foodcom.py _GUESSED_UNIT substring collisions
-- ("cream" matching "cream cheese", "pepper" matching "bell pepper",
-- "flour" matching "flour tortillas").
--
-- Every updated row in UP below was verified against its original
-- Food.com recipe page. Unverified/corrupted rows are hidden via
-- quality_score = 0 rather than guessed.
--
-- Contents:
--   1. Enforce coalesce(r.quality_score, 1) > 0 in search_by_ingredients()
--   2. Update 29 Food.com rows (all 8 Food.com tomato paste rows,
--      saved recipe 734, and 20 other shifted/huge-quantity rows)
--   3. Update 20 Food.com cream cheese / bell pepper / ice cream rows
--      (plus broken title '"Chicken' -> 'Chicken and Black Bean Enchiladas' on 1353)
--   4. Hide 8 unverified/corrupted Food.com rows (quality_score = 0):
--      586, 856, 1011, 1088 (Dinner Rolls - 18 tsp salt), 1096,
--      1114 (Crisp Lemon Chicken - 350 spring onion), 1363, 1369
--   5. Recompute unsafe diet/allergen tags (14 edited rows + 25 GF audit rows)
--      and sync saved_recipes.recipe_json.diets for id IN (734, 1039, 1077)
--      (full ingredient snapshots were refreshed separately via dbRowToRecipe)
--   6. Exact ROLLBACK (DOWN) values captured prior to editing at the bottom
--      (incl. original tags; 4 Batch-1 rows have partial suspect_lines only).
--
-- Note: public.recipes trigger trg_recipes_sync_norm_ingredients
-- automatically recalculates norm_ingredients on INSERT/UPDATE.

BEGIN;

-- ── 1. Enforce quality_score > 0 in search_by_ingredients() ──────────────────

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
        and coalesce(r.quality_score, 1) > 0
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

-- ── 2. Batch 1: 29 verified tomato paste / shifted / huge-quantity rows ──────

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 kg steak','2 veal kidneys','1/4 cup flour','4 tbsp oil','1 medium onion','125 g mushrooms','1 cup beef broth','1 cup dry red wine','1 tbsp tomato paste','1 tsp Worcestershire sauce','1/2 tsp salt','1/4 tsp pepper','1/4 tsp tarragon','1/4 tsp rosemary','2 carrots','2 eggs','1 cup milk','1 cup flour','1/2 tsp salt','2 tbsp oil'],
  ingredients = ARRAY['steak','veal kidneys','flour','oil','onion','mushrooms','beef broth','dry red wine','tomato paste','worcestershire sauce','salt','pepper','tarragon','rosemary','carrots','eggs','milk','flour','salt','oil']
WHERE id = 1039 AND source_id = 'foodcom-605';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1/2 lb sausage','1/2 lb ground beef','3/4 cup onion','1 (6 oz) can tomato paste','1/2 tsp garlic','1 tbsp parsley flakes','1/2 tsp basil','1/2 tsp oregano','1/2 tsp salt','1 dash pepper','1 cup cream-style cottage cheese','1 egg','1/4 cup parmesan cheese','2 (8 oz) cans crescent dinner rolls','1 cup mozzarella cheese','1 tbsp milk','1 tbsp sesame seeds'],
  ingredients = ARRAY['sausage','ground beef','onion','tomato paste','garlic','parsley flakes','basil','oregano','salt','pepper','cream-style cottage cheese','egg','parmesan cheese','crescent dinner rolls','mozzarella cheese','milk','sesame seeds']
WHERE id = 1077 AND source_id = 'foodcom-645';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1/4 cup olive oil','1 garlic clove','1 loaf French bread','3 plum tomatoes','1/4 red onion','1 avocado','pepper','cheddar cheese'],
  ingredients = ARRAY['olive oil','garlic clove','french bread','plum tomatoes','red onion','avocado','pepper','cheddar cheese']
WHERE id = 734 AND source_id = 'foodcom-247';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 cup rolled oats','1 cup plain flour','1/2 cup sugar','3/4 cup desiccated coconut','1 tbsp golden syrup','125 g butter','1/2 tsp bicarbonate of soda','1 tbsp water'],
  ingredients = ARRAY['rolled oats','plain flour','sugar','desiccated coconut','golden syrup','butter','bicarbonate of soda','water']
WHERE id = 666 AND source_id = 'foodcom-168';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['46 oz plain tomato juice','4 cups cabbage','1 medium onion','2 large carrots','1 cup celery'],
  ingredients = ARRAY['plain tomato juice','cabbage','onion','carrots','celery']
WHERE id = 557 AND source_id = 'foodcom-42';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['12 oz chicken','2 oz butter','3 tbsp flour','450 ml milk','1 stalk celery','2 oz button mushrooms','1/4 cup green pepper','1 cup canned pimiento','black pepper','2 egg yolks','2 tbsp double cream','1 tbsp Worcestershire sauce','to taste parsley'],
  ingredients = ARRAY['chicken','butter','flour','milk','celery','button mushrooms','green pepper','canned pimiento','black pepper','egg yolks','double cream','worcestershire sauce','parsley']
WHERE id = 559 AND source_id = 'foodcom-44';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['225 g flour','2 tsp baking powder','175 g caster sugar','175 g butter','3 large eggs','1 tbsp milk','1 tsp vanilla essence'],
  ingredients = ARRAY['flour','baking powder','caster sugar','butter','eggs','milk','vanilla essence']
WHERE id = 596 AND source_id = 'foodcom-85';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 kg lamb','1/4 cup parsley','1 tbsp fresh thyme','1 tbsp grated lemon rind','4 cloves garlic','1 tsp cracked black pepper','90 g butter','1/4 cup lemon juice','1 kg small potato','250 g shallots','2 tbsp olive oil'],
  ingredients = ARRAY['lamb','parsley','fresh thyme','lemon rind','garlic','cracked black pepper','butter','lemon juice','small potato','shallots','olive oil']
WHERE id = 617 AND source_id = 'foodcom-109';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 kg chicken giblets','20 ml olive oil','2 ml cumin','1 ml clove','5 ml paprika','1 bay leaf','to taste salt','to taste pepper','piri-piri','2 onions','2 cloves garlic','100 ml white wine'],
  ingredients = ARRAY['chicken giblets','olive oil','cumin','clove','paprika','bay leaf','salt','pepper','piri-piri','onions','garlic','white wine']
WHERE id = 728 AND source_id = 'foodcom-238';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['4 boneless skinless chicken breast halves','2 tbsp white wine','oil','8 garlic cloves','6 shallots','3/4 lb rice vermicelli','4 dried red chilies','6 dried Chinese mushrooms','1 (6 oz) can shrimp','3 tbsp tomato paste','2 tbsp sugar','1 tbsp nam pla','1/2 cup bean sprouts','2 tbsp basil','2 tbsp peanuts'],
  ingredients = ARRAY['boneless skinless chicken breast halves','white wine','oil','garlic cloves','shallots','rice vermicelli','dried red chilies','dried chinese mushrooms','shrimp','tomato paste','sugar','nam pla','bean sprouts','basil','peanuts']
WHERE id = 738 AND source_id = 'foodcom-251';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['20 oz frozen spinach','2 eggs','1 onion','8 oz cream cheese','1/4 tsp pepper','1/2 lb feta cheese','1 cup butter','1 (16 oz) package phyllo pastry'],
  ingredients = ARRAY['frozen spinach','eggs','onion','cream cheese','pepper','feta cheese','butter','phyllo pastry']
WHERE id = 762 AND source_id = 'foodcom-278';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 tbsp minced ginger','1 garlic clove','2 tsp light soy sauce','1/4 cup rice wine vinegar','2 oranges','1 lime','1 tsp brown sugar','2 cups Chinese cabbage','100 g bean sprouts','1 red onion','1 orange','2 grilled chicken breasts','to taste salt','to taste pepper','1/4 cup fresh cilantro'],
  ingredients = ARRAY['ginger','garlic clove','light soy sauce','rice wine vinegar','oranges','lime','brown sugar','chinese cabbage','bean sprouts','red onion','orange','chicken breasts','salt','pepper','fresh cilantro']
WHERE id = 790 AND source_id = 'foodcom-314';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['750 g flour','3 eggs','1/2 L water'],
  ingredients = ARRAY['flour','eggs','water']
WHERE id = 866 AND source_id = 'foodcom-399';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 large onions','2 tbsp olive oil','2 tbsp butter','2 cups mushrooms','3 tomatoes','3 tbsp tomato paste','3/4 cup dry red wine','1/2 cup parsley','1 tsp cinnamon','1 tbsp garlic','1 tbsp oregano','1 tsp sugar','4 cups milk','1/2 cup butter','6 tbsp flour','1/8 tsp nutmeg','1/4 tsp white pepper','olive oil','3 lb eggplants','4 eggs','2 cups ricotta cheese','1 cup dry breadcrumbs','2 cups parmesan cheese'],
  ingredients = ARRAY['onions','olive oil','butter','mushrooms','tomatoes','tomato paste','dry red wine','parsley','cinnamon','garlic','oregano','sugar','milk','butter','flour','nutmeg','white pepper','olive oil','eggplants','eggs','ricotta cheese','dry breadcrumbs','parmesan cheese']
WHERE id = 877 AND source_id = 'foodcom-414';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['3 tsp oil','2 lb ground beef','14 oz carrots','12 oz onions','14 oz celery','48 oz diced canned tomatoes','2 cups red kidney beans','2 cups white kidney beans','88 oz beef stock','3 tsp oregano','2 1/2 tsp pepper','5 tbsp fresh parsley','1 1/2 tsp Tabasco sauce','48 oz spaghetti sauce','8 oz dry pasta shell macaroni'],
  ingredients = ARRAY['oil','ground beef','carrots','onions','celery','diced canned tomatoes','red kidney beans','white kidney beans','beef stock','oregano','pepper','fresh parsley','tabasco sauce','spaghetti sauce','dry pasta shell macaroni']
WHERE id = 933 AND source_id = 'foodcom-481';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['4 cups water','20 oz chicken broth','4 tbsp chicken soup base','1/2 tsp pepper','3 large carrots','4 medium potatoes','1 large onion','2 stalks celery','1 medium sweet red pepper','1 cup mayonnaise','1/2 lb processed cheese','1/2 lb cheddar cheese','1/4 lb swiss cheese','4 tbsp instant potato flakes'],
  ingredients = ARRAY['water','chicken broth','chicken soup base','pepper','carrots','potatoes','onion','celery','sweet red pepper','mayonnaise','processed cheese','cheddar cheese','swiss cheese','instant potato flakes']
WHERE id = 994 AND source_id = 'foodcom-558';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['4 slices top round veal','4 tbsp butter','2 small onions','1 clove garlic','1 bottle dry red wine','250 g creme fraiche','1 tsp instant clear broth','to taste salt','to taste pepper','500 g fresh mushrooms'],
  ingredients = ARRAY['top round veal','butter','onions','garlic','dry red wine','creme fraiche','clear broth','salt','pepper','fresh mushrooms']
WHERE id = 1047 AND source_id = 'foodcom-613';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['400 g carrots','1 tsp mild curry powder','1 tsp brown sugar','to taste salt','to taste pepper','3 tbsp butter'],
  ingredients = ARRAY['carrots','mild curry powder','brown sugar','salt','pepper','butter']
WHERE id = 1116 AND source_id = 'foodcom-685';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 1/2 cups zucchini','1/2 lb lean ground beef','1/4 cup onion','2 small tomatoes','1 (6 oz) can tomato paste','1 garlic clove','1/2 tsp dried oregano','1/2 tsp dried basil','1/4 tsp dried thyme','1/4 cup water','1/8 tsp pepper','1 egg','3/4 cup low fat cottage cheese','1/2 cup mozzarella cheese','1 tsp flour'],
  ingredients = ARRAY['zucchini','lean ground beef','onion','tomatoes','tomato paste','garlic clove','dried oregano','dried basil','dried thyme','water','pepper','egg','low fat cottage cheese','mozzarella cheese','flour']
WHERE id = 1142 AND source_id = 'foodcom-749';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 tbsp olive oil','2 cloves garlic','1 medium onion','1/2 head of cabbage','2 small zucchini','2 medium carrots','2 stalks celery','1 (28 oz) can whole tomatoes','1 can garbanzo beans','1 can kidney bean','1 (10 oz) package spinach','4 cups chicken broth','46 oz tomato juice','1 cup dry white wine','1 tbsp dried basil leaves','1/2 tsp oregano','1/4 tsp pepper','2 cups pasta','to taste parmesan cheese'],
  ingredients = ARRAY['olive oil','garlic','onion','head of cabbage','zucchini','carrots','celery','whole tomatoes','garbanzo beans','kidney bean','spinach','chicken broth','tomato juice','dry white wine','dried basil leaves','oregano','pepper','pasta','parmesan cheese']
WHERE id = 1187 AND source_id = 'foodcom-903';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['700-800 g cannellini beans','200 g rigatoni pasta','2 cloves garlic','1 slice unsmoked bacon','1 sprig sage','1 sprig rosemary','1 hot red pepper','to taste olive oil'],
  ingredients = ARRAY['cannellini beans','rigatoni pasta','garlic','unsmoked bacon','sage','rosemary','hot red pepper','olive oil']
WHERE id = 1212 AND source_id = 'foodcom-974';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['3/4 tbsp yeast','1 1/2 cups warm water','1 1/2 tsp salt','3 tbsp oil','4 cups flour','1 (6 oz) can tomato paste','1/2 cup red wine','1 tsp oregano','1 tsp salt','1 tbsp sugar','1 tbsp olive oil','1-2 tbsp parmesan cheese'],
  ingredients = ARRAY['yeast','warm water','salt','oil','flour','tomato paste','red wine','oregano','salt','sugar','olive oil','parmesan cheese']
WHERE id = 1222 AND source_id = 'foodcom-1005';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 tbsp oil','1 tbsp garlic','2 1/2 cups water','1 (8 oz) can tomato sauce','1-2 tbsp chili powder','1/4 tsp salt','1 tsp cumin','1 (4 oz) can green chili peppers','1 tsp oregano','1 large onion','1 lb ground beef','to taste chili powder','10 8-inch flour tortillas','4 oz cheddar cheese','4 oz monterey jack cheese'],
  ingredients = ARRAY['oil','garlic','water','tomato sauce','chili powder','salt','cumin','green chili peppers','oregano','onion','ground beef','chili powder','8-inch flour tortillas','cheddar cheese','monterey jack cheese']
WHERE id = 1246 AND source_id = 'foodcom-1086';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 1/2 cups graham cracker crumbs','2 tbsp sugar','3 tbsp butter','19 oz cream cheese','1 cup sugar','2 tsp grated lemon rind','1/4 tsp vanilla','3 eggs','1 cup strawberry','1 cup sugar','3 tbsp cornstarch','1/3 cup water'],
  ingredients = ARRAY['graham cracker crumbs','sugar','butter','cream cheese','sugar','lemon rind','vanilla','eggs','strawberry','sugar','cornstarch','water']
WHERE id = 1262 AND source_id = 'foodcom-1149';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['4-8 fresh jalapeno peppers','4 garlic cloves','1 (6 oz) can tomato paste','1/2 tsp pepper','1 tbsp salt','4 cups fresh tomatoes','1/4 tsp alum','1/2 tsp cumin','1/2 cup sugar','1 cup vinegar','1 green pepper','1 cup onion'],
  ingredients = ARRAY['fresh jalapeno peppers','garlic cloves','tomato paste','pepper','salt','fresh tomatoes','alum','cumin','sugar','vinegar','green pepper','onion']
WHERE id = 1275 AND source_id = 'foodcom-1183';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['20 oz pineapple chunks in juice','2 cloves garlic','1 tbsp cornstarch','1 tsp Worcestershire sauce','2 tsp Dijon mustard','1 tsp dried rosemary','1 tsp salt','1 lemon','6 chicken breast halves'],
  ingredients = ARRAY['pineapple chunks in juice','garlic','cornstarch','worcestershire sauce','dijon mustard','dried rosemary','salt','lemon','chicken breast halves']
WHERE id = 1391 AND source_id = 'foodcom-1595';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 1/4 cups all-purpose flour','2/3 cup granulated sugar','1/3 cup cocoa','1/4 cup light brown sugar','1 tsp baking powder','1/4 tsp salt','1/2 cup butter','2 large eggs','10 oz peanut butter chips','1 (14 oz) can sweetened condensed milk','1 cup coconut flakes'],
  ingredients = ARRAY['all-purpose flour','granulated sugar','cocoa','light brown sugar','baking powder','salt','butter','eggs','peanut butter chips','sweetened condensed milk','coconut flakes']
WHERE id = 1396 AND source_id = 'foodcom-1612';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 lb boneless beef top sirloin steak','1 large red bell pepper','12 large mushrooms','1 (6 oz) package long grain and wild rice blend','1/4 tsp salt','1 tbsp fresh lemon juice','1 tbsp olive oil','1 tbsp water','2 tsp dijon-style mustard','1 tsp honey','1/2 tsp dried oregano leaves','1/4 tsp pepper'],
  ingredients = ARRAY['boneless beef top sirloin steak','red bell pepper','mushrooms','long grain and wild rice blend','salt','fresh lemon juice','olive oil','water','dijon-style mustard','honey','dried oregano leaves','pepper']
WHERE id = 1688 AND source_id = 'foodcom-2633';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 cup lentils','5 cups nonfat beef broth','1 tsp salt','1/4 cup olive oil','2 cups onions','1/4 tsp cayenne','2 bay leaves','1/2 cup bulgur','1/4 cup fresh parsley','2 cups tomatoes','1/4 cup tomato paste','1 pinch dried rosemary','to taste salt','to taste pepper','2 cups spinach','to taste parsley'],
  ingredients = ARRAY['lentils','nonfat beef broth','salt','olive oil','onions','cayenne','bay leaves','bulgur','fresh parsley','tomatoes','tomato paste','dried rosemary','salt','pepper','spinach','parsley']
WHERE id = 1716 AND source_id = 'foodcom-2663';

-- ── 3. Batch 2: 20 verified cream cheese / bell pepper / ice cream rows ──────

UPDATE public.recipes SET
  ingredient_lines = ARRAY['3 cups carrots','4 eggs','1 1/4 cups vegetable oil','2 cups white sugar','2 cups all-purpose flour','2 tsp baking powder','2 tsp baking soda','1 tsp cinnamon','1 tsp salt','1/2 tsp nutmeg','1 cup golden raisin','1 1/4 cups confectioners'' sugar','1 (3 oz) package cream cheese','1 tbsp light corn syrup','1/2 tsp vanilla extract'],
  ingredients = ARRAY['carrots','eggs','vegetable oil','white sugar','all-purpose flour','baking powder','baking soda','cinnamon','salt','nutmeg','golden raisin','confectioners'' sugar','cream cheese','light corn syrup','vanilla extract']
WHERE id = 568 AND source_id = 'foodcom-54';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1/2 lb crabmeat','1 (8 oz) package cream cheese','1/2 cup sour cream','2 tbsp mayonnaise','1 tbsp lemon juice','1 1/4 tsp Worcestershire sauce','1/2 tsp dry mustard','1 pinch garlic salt','1 tbsp milk','1/4 cup cheddar cheese'],
  ingredients = ARRAY['crabmeat','cream cheese','sour cream','mayonnaise','lemon juice','worcestershire sauce','dry mustard','garlic salt','milk','cheddar cheese']
WHERE id = 733 AND source_id = 'foodcom-246';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 (16 oz) package frozen corn','2 (2 1/4 oz) cans black ripe olives','1 red bell pepper','1 cup onion','5-6 cloves garlic','1/3 cup green olives','1/4 cup lemon juice','3 tbsp white vinegar','1 tsp dried oregano','1/2 tsp salt','1/4 tsp pepper','4 ripe avocados'],
  ingredients = ARRAY['frozen corn','black ripe olives','red bell pepper','onion','garlic','green olives','lemon juice','white vinegar','dried oregano','salt','pepper','avocados']
WHERE id = 853 AND source_id = 'foodcom-382';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 cup strong coffee','1 cup heavy cream','1 tbsp sugar','1 pint chocolate ice cream','powdered instant coffee','cinnamon'],
  ingredients = ARRAY['strong coffee','heavy cream','sugar','chocolate ice cream','powdered instant coffee','cinnamon']
WHERE id = 872 AND source_id = 'foodcom-407';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 1/2 cups margarine','2 cups flour','2 cups nuts','1 lb confectioners'' sugar','1 (12 oz) container Cool Whip','12 oz cream cheese','1 (6 oz) box instant chocolate pudding mix','1 (3 1/2 oz) box instant vanilla pudding','5 1/2 cups milk','chocolate'],
  ingredients = ARRAY['margarine','flour','nuts','confectioners'' sugar','cool whip','cream cheese','instant chocolate pudding mix','instant vanilla pudding','milk','chocolate']
WHERE id = 915 AND source_id = 'foodcom-460';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 slices bacon','1 onion','1 potato','1/2 red bell pepper','2 cups milk','15 oz creamed corn','1 cup corn','1 tbsp fresh thyme'],
  ingredients = ARRAY['bacon','onion','potato','red bell pepper','milk','creamed corn','corn','fresh thyme']
WHERE id = 971 AND source_id = 'foodcom-528';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 tsp olive oil','1 1/4 lb cauliflower florets','1 medium red bell pepper','3 garlic cloves','1/4 tsp crushed red pepper','1/4 cup water'],
  ingredients = ARRAY['olive oil','cauliflower florets','red bell pepper','garlic cloves','crushed red pepper','water']
WHERE id = 990 AND source_id = 'foodcom-552';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['4 large tomatoes','6 large jalapeno peppers','2 large onions','1 green bell pepper','5 garlic cloves','2 tsp cilantro','1 tbsp salt','2 tbsp sugar'],
  ingredients = ARRAY['tomatoes','jalapeno peppers','onions','green bell pepper','garlic cloves','cilantro','salt','sugar']
WHERE id = 1026 AND source_id = 'foodcom-592';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 cup sugar','1/3 cup butter','1 1/2 cups graham cracker crumbs','3 (8 oz) packages cream cheese','4 eggs','1 tsp vanilla','1 (21 oz) can blueberry filling'],
  ingredients = ARRAY['sugar','butter','graham cracker crumbs','cream cheese','eggs','vanilla','blueberry filling']
WHERE id = 1049 AND source_id = 'foodcom-616';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1/4 cup olive oil','1 medium eggplant','2 yellow squash','2 zucchini','1 red bell pepper','1 yellow bell pepper','1 green bell pepper','3 large tomatoes','1/4 cup Italian parsley','1 red onion','4 cloves garlic','1 tbsp kosher salt','1 tsp black pepper','2 tbsp olive oil','1/2 cup fresh basil leaf','1 cup parmesan cheese'],
  ingredients = ARRAY['olive oil','eggplant','yellow squash','zucchini','red bell pepper','yellow bell pepper','green bell pepper','tomatoes','italian parsley','red onion','garlic','kosher salt','black pepper','olive oil','fresh basil leaf','parmesan cheese']
WHERE id = 1056 AND source_id = 'foodcom-623';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['4 1/2 cups cucumbers','3 1/2 cups celery','3 cups onions','2 cups red bell peppers','1/4 cup canning salt','4 cups water','4 cups vinegar','3 cups sugar','2 tsp mustard seeds','2 tsp celery seeds'],
  ingredients = ARRAY['cucumbers','celery','onions','red bell peppers','canning salt','water','vinegar','sugar','mustard seeds','celery seeds']
WHERE id = 1102 AND source_id = 'foodcom-671';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['6 boneless skinless chicken breast halves','1/2 cup barbecue sauce','1 (10 oz) package mixed salad greens','2 medium tomatoes','1 1/2 cups jalapeno pepper cheese','1 small red bell pepper','1 (11 oz) can whole kernel corn','1/2 cup canned black beans','1 (2 1/2 oz) can ripe olives','2 green onions','1 cup fat free ranch dressing','1 tsp chili powder','3/4 tsp cumin'],
  ingredients = ARRAY['boneless skinless chicken breast halves','barbecue sauce','mixed salad greens','tomatoes','jalapeno pepper cheese','red bell pepper','whole kernel corn','canned black beans','ripe olives','green onions','fat free ranch dressing','chili powder','cumin']
WHERE id = 1152 AND source_id = 'foodcom-773';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['8 oz cream cheese','4 oz sharp cheddar cheese','4 oz monterey jack cheese','6 slices bacon','1/4 tsp salt','1/4 tsp chili powder','1/4 tsp garlic powder','1 lb fresh jalapeno','1/2 cup dry breadcrumbs'],
  ingredients = ARRAY['cream cheese','sharp cheddar cheese','monterey jack cheese','bacon','salt','chili powder','garlic powder','fresh jalapeno','dry breadcrumbs']
WHERE id = 1216 AND source_id = 'foodcom-992';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 cups parmesan cheese','1 (10 oz) box frozen chopped spinach','1 (14 oz) can artichoke hearts','2/3 cup sour cream','1 cup cream cheese','1/3 cup mayonnaise','2 tsp garlic'],
  ingredients = ARRAY['parmesan cheese','frozen chopped spinach','artichoke hearts','sour cream','cream cheese','mayonnaise','garlic']
WHERE id = 1282 AND source_id = 'foodcom-1209';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['4 large tomatoes','2 stalks celery','1/4 bell pepper','1 tsp Accent seasoning','4 tbsp sugar','to taste salt','to taste pepper','2 cups water'],
  ingredients = ARRAY['tomatoes','celery','bell pepper','accent seasoning','sugar','salt','pepper','water']
WHERE id = 1289 AND source_id = 'foodcom-1242';

UPDATE public.recipes SET
  title = 'Chicken and Black Bean Enchiladas',
  ingredient_lines = ARRAY['3/4 lb boneless skinless chicken breast half','3 slices bacon','2 garlic cloves','1 1/2 cups picante sauce','1 red bell pepper','1 tsp cumin','1/4 tsp salt','1/2 cup green onion','1 1/2 cups monterey jack cheese','1 (16 oz) can black beans','6 large flour tortillas'],
  ingredients = ARRAY['boneless skinless chicken breast half','bacon','garlic cloves','picante sauce','red bell pepper','cumin','salt','green onion','monterey jack cheese','black beans','flour tortillas']
WHERE id = 1353 AND source_id = 'foodcom-1522';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['2 cups flour','1/2 tsp baking soda','1/4 tsp salt','1 cup light brown sugar','1/2 cup sugar','1/2 cup butter','4 oz cream cheese','1 large egg','1 tsp lemon extract','1 1/2 cups macadamia nuts'],
  ingredients = ARRAY['flour','baking soda','salt','light brown sugar','sugar','butter','cream cheese','egg','lemon extract','macadamia nuts']
WHERE id = 1499 AND source_id = 'foodcom-2092';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['3 eggs','1 cup sugar','2/3 cup pumpkin','3/4 cup flour','1 tsp baking soda','1 tsp salt','1/2 tsp cinnamon','dusting confectioners'' sugar','8 oz cream cheese','2 tbsp margarine','1 tsp vanilla','1 cup powdered sugar','1/3 cup nuts'],
  ingredients = ARRAY['eggs','sugar','pumpkin','flour','baking soda','salt','cinnamon','confectioners'' sugar','cream cheese','margarine','vanilla','powdered sugar','nuts']
WHERE id = 1590 AND source_id = 'foodcom-2505';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['1 1/4 cups chocolate cookie crumbs','1/4 cup sugar','1/4 cup butter','1 (8 oz) package cream cheese','1 cup creamy peanut butter','1 cup sugar','1 tbsp butter','1 tsp vanilla extract','1 cup heavy cream','to taste chocolate'],
  ingredients = ARRAY['chocolate cookie crumbs','sugar','butter','cream cheese','creamy peanut butter','sugar','butter','vanilla extract','heavy cream','chocolate']
WHERE id = 1606 AND source_id = 'foodcom-2532';

UPDATE public.recipes SET
  ingredient_lines = ARRAY['7 fresh zucchini','1/2 cup onion','1/4 cup olive oil','1/2 cup fresh mushrooms','1 garlic clove','1 (3 oz) package cream cheese','1 egg','1/2 cup parmesan cheese','3/4 cup fresh parsley','1/8 tsp pepper','parmesan cheese'],
  ingredients = ARRAY['fresh zucchini','onion','olive oil','fresh mushrooms','garlic clove','cream cheese','egg','parmesan cheese','fresh parsley','pepper','parmesan cheese']
WHERE id = 1618 AND source_id = 'foodcom-2545';

-- ── 4. Hide 8 unverified/corrupted Food.com rows until verified ──────────────

UPDATE public.recipes
SET quality_score = 0
WHERE id IN (586, 856, 1011, 1088, 1096, 1114, 1363, 1369)
  AND source = 'foodcom';

-- ── 5. Recompute unsafe diet/allergen tags (edited rows + gluten-free audit) ─

UPDATE public.recipes SET tags = ARRAY['ketogenic'] WHERE id = 733 AND source_id = 'foodcom-246';
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 734 AND source_id = 'foodcom-247';
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 762 AND source_id = 'foodcom-278';
UPDATE public.recipes SET tags = ARRAY['dairy free'] WHERE id = 790 AND source_id = 'foodcom-314';
UPDATE public.recipes SET tags = ARRAY['gluten free','ketogenic'] WHERE id = 1047 AND source_id = 'foodcom-613';
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1049 AND source_id = 'foodcom-616';
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1077 AND source_id = 'foodcom-645';
UPDATE public.recipes SET tags = ARRAY['gluten free'] WHERE id = 1152 AND source_id = 'foodcom-773';
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1216 AND source_id = 'foodcom-992';
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1262 AND source_id = 'foodcom-1149';
UPDATE public.recipes SET tags = ARRAY['dairy free'] WHERE id = 1391 AND source_id = 'foodcom-1595';
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1606 AND source_id = 'foodcom-2532';
UPDATE public.recipes SET tags = ARRAY['dairy free'] WHERE id = 1688 AND source_id = 'foodcom-2633';
UPDATE public.recipes SET tags = ARRAY['dairy free'] WHERE id = 1716 AND source_id = 'foodcom-2663';

UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id IN (573, 811) AND source = 'foodcom';
UPDATE public.recipes SET tags = array_remove(tags, 'gluten free') WHERE id IN (
  556, 579, 665, 694, 695, 729, 800, 922, 987, 1090, 1117, 1170,
  1239, 1261, 1296, 1310, 1321, 1426, 1442, 1447, 1481, 1483, 1550
) AND source = 'foodcom';
UPDATE public.recipes SET tags = array_remove(array_remove(tags, 'vegetarian'), 'vegan')
WHERE id IN (579, 665, 695, 1170) AND source = 'foodcom';

UPDATE public.saved_recipes sr
SET recipe_json = jsonb_set(sr.recipe_json, '{diets}', to_jsonb(r.tags), true)
FROM public.recipes r
WHERE sr.recipe_id = r.id
  AND sr.recipe_id IN (734, 1039, 1077);

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK (exact pre-edit values captured from live DB)
-- ============================================================
-- Note: For 4 Batch-1 rows (559, 596, 866, 994) only suspect_lines
-- were logged before Batch-1 ran, so their partial pre-edit lines are
-- noted in comments rather than invented. All other rows have exact
-- pre-edit ingredient_lines captured directly from Postgres.
--
-- BEGIN;
--
-- -- Restore hidden quality scores:
-- UPDATE public.recipes SET quality_score = 2 WHERE id IN (586, 1011, 1088, 1096, 1114, 1363, 1369) AND source = 'foodcom';
-- UPDATE public.recipes SET quality_score = 1 WHERE id = 856 AND source = 'foodcom';
--
-- -- Restore original tags (14 edited Food.com rows):
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 733 AND source_id = 'foodcom-246';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 734 AND source_id = 'foodcom-247';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 762 AND source_id = 'foodcom-278';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 790 AND source_id = 'foodcom-314';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1047 AND source_id = 'foodcom-613';
-- UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1049 AND source_id = 'foodcom-616';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','ketogenic'] WHERE id = 1077 AND source_id = 'foodcom-645';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1152 AND source_id = 'foodcom-773';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','ketogenic'] WHERE id = 1216 AND source_id = 'foodcom-992';
-- UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1262 AND source_id = 'foodcom-1149';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1391 AND source_id = 'foodcom-1595';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 1606 AND source_id = 'foodcom-2532';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1688 AND source_id = 'foodcom-2633';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1716 AND source_id = 'foodcom-2663';
--
-- -- Restore original tags (25 extra gluten-free audit rows):
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 573 AND source_id = 'foodcom-59';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 811 AND source_id = 'foodcom-337';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','dairy free'] WHERE id = 556 AND source_id = 'foodcom-41';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 579 AND source_id = 'foodcom-66';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 665 AND source_id = 'foodcom-167';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','dairy free'] WHERE id = 694 AND source_id = 'foodcom-198';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','ketogenic','paleo'] WHERE id = 695 AND source_id = 'foodcom-199';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 729 AND source_id = 'foodcom-240';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 800 AND source_id = 'foodcom-324';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 922 AND source_id = 'foodcom-468';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 987 AND source_id = 'foodcom-548';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 1090 AND source_id = 'foodcom-659';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1117 AND source_id = 'foodcom-686';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1170 AND source_id = 'foodcom-834';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 1239 AND source_id = 'foodcom-1073';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 1261 AND source_id = 'foodcom-1145';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 1296 AND source_id = 'foodcom-1267';
-- UPDATE public.recipes SET tags = ARRAY['gluten free'] WHERE id = 1310 AND source_id = 'foodcom-1356';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 1321 AND source_id = 'foodcom-1409';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1426 AND source_id = 'foodcom-1753';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1442 AND source_id = 'foodcom-1832';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1447 AND source_id = 'foodcom-1861';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1481 AND source_id = 'foodcom-2032';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1483 AND source_id = 'foodcom-2047';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free'] WHERE id = 1550 AND source_id = 'foodcom-2306';
--
-- -- Undo saved_recipes.recipe_json.diets sync by re-running the jsonb_set
-- -- query from Section 5 after restoring public.recipes.tags above:
-- -- UPDATE public.saved_recipes sr
-- -- SET recipe_json = jsonb_set(sr.recipe_json, '{diets}', to_jsonb(r.tags), true)
-- -- FROM public.recipes r
-- -- WHERE sr.recipe_id = r.id AND sr.recipe_id IN (734, 1039, 1077);
--
-- -- Batch 1 original values:
-- UPDATE public.recipes SET ingredient_lines = ARRAY['46 plain tomato juice','4 cabbage','1 onion','2 carrots','1 celery'], ingredients = ARRAY['plain tomato juice','cabbage','onion','carrots','celery'] WHERE id = 557;
-- -- id = 559 (foodcom-44): suspect_lines before edit were ['12 chicken','450 cup milk']
-- -- id = 596 (foodcom-85): suspect_lines before edit were ['225 cup flour','175 cup caster sugar','175 tbsp butter']
-- UPDATE public.recipes SET ingredient_lines = ARRAY['2 lamb','parsley','1 fresh thyme','1 lemon rind','4 garlic','1 tsp cracked black pepper','90 tbsp butter','1/4 tbsp lemon juice','1 small potato','250 shallots','2 tbsp olive oil'], ingredients = ARRAY['lamb','parsley','fresh thyme','lemon rind','garlic','cracked black pepper','butter','lemon juice','small potato','shallots','olive oil'] WHERE id = 617;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['rolled oats','1 cup plain flour','1/2 cup sugar','golden syrup','1 tbsp butter','125 bicarbonate of soda','1/2 cup water'], ingredients = ARRAY['rolled oats','plain flour','sugar','golden syrup','butter','bicarbonate of soda','water'] WHERE id = 666;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['chicken giblets','20 tbsp olive oil','2 tsp cumin','1 clove','5 tsp paprika','1 bay leaf','2 piri-piri','2 onions','100 garlic','white wine'], ingredients = ARRAY['chicken giblets','olive oil','cumin','clove','paprika','bay leaf','piri-piri','onions','garlic','white wine'] WHERE id = 728;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1/4 tbsp olive oil','1 garlic clove','plum tomatoes','3 red onion','avocado','1 tsp pepper','cheddar cheese'] WHERE id = 734;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['4 boneless skinless chicken breast halves','2 cup white wine','8 garlic cloves','6 shallots','shrimp','4 tomato paste','6 cup sugar','1 nam pla','3 bean sprouts','2 tsp basil','peanuts'] WHERE id = 738;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['20 frozen spinach','2 eggs','1 onion','8 cup cream cheese','1/4 tsp pepper','feta cheese','1 tbsp butter','1 margarine','phyllo pastry'], ingredients = ARRAY['frozen spinach','eggs','onion','cream cheese','pepper','feta cheese','butter','margarine','phyllo pastry'] WHERE id = 762;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 garlic clove','1 tbsp light soy sauce','2 oranges','lime','2 cup brown sugar','1 Chinese cabbage','bean sprouts','2 red onion','100 orange','1 fresh cilantro','1 fresh cilantro'], ingredients = ARRAY['garlic clove','light soy sauce','oranges','lime','brown sugar','chinese cabbage','bean sprouts','red onion','orange','fresh cilantro','fresh cilantro'] WHERE id = 790;
-- -- id = 866 (foodcom-399): suspect_lines before edit were ['750 cup flour']
-- UPDATE public.recipes SET ingredient_lines = ARRAY['2 onions','2 tbsp olive oil','2 tbsp butter','2 mushrooms','3 tomatoes','3 tomato paste','3/4 cup dry red wine','parsley','1 tsp cinnamon','1 garlic','1 tsp oregano','1 cup sugar','4 cup milk','1/2 tbsp butter','6 cup flour','1/8 tsp nutmeg','1/4 tsp white pepper','3 tbsp olive oil','4 eggplants','2 eggs','1 ricotta cheese','2 parmesan cheese'] WHERE id = 877;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['3 ground beef','2 carrots','14 onions','12 celery','14 canned tomatoes','48 red kidney beans','2 white kidney beans','2 tsp oregano','88 tsp pepper','3 fresh parsley','Tabasco sauce','5 dry pasta shell macaroni'], ingredients = ARRAY['ground beef','carrots','onions','celery','canned tomatoes','red kidney beans','white kidney beans','oregano','pepper','fresh parsley','tabasco sauce','dry pasta shell macaroni'] WHERE id = 933;
-- -- id = 994 (foodcom-558): suspect_lines before edit were ['20 cup chicken broth']
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 cup flour','2 onion','mushrooms','4 cup beef broth','1 cup dry red wine','125 tomato paste','1 Worcestershire sauce','1 tsp salt','1 tsp pepper','1 tarragon','rosemary','carrots','eggs','1/4 cup milk','2 cup flour','2 tsp salt'], ingredients = ARRAY['flour','onion','mushrooms','beef broth','dry red wine','tomato paste','worcestershire sauce','salt','pepper','tarragon','rosemary','carrots','eggs','milk','flour','salt'] WHERE id = 1039;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['4 tbsp butter','4 onions','2 onion','1 garlic','1 cup dry red wine','250 creme fraiche','1 cup heavy whipping cream','500 cup clear broth','fresh mushrooms'], ingredients = ARRAY['butter','onions','onion','garlic','dry red wine','creme fraiche','heavy whipping cream','clear broth','fresh mushrooms'] WHERE id = 1047;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['sausage','beef','onion','1 tomato paste','garlic','parsley flakes','1/2 tsp basil','1/2 tsp oregano','1/2 tsp salt','1 tsp pepper','1 cup cream-style cottage cheese','1 egg','parmesan cheese','2 mozzarella cheese','1 cup milk','sesame seeds'] WHERE id = 1077;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['400 carrots','1 mild curry powder','1 cup brown sugar','3 tbsp butter'], ingredients = ARRAY['carrots','mild curry powder','brown sugar','butter'] WHERE id = 1116;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['zucchini','lean ground beef','onion','2 tomatoes','1 tomato paste','1 garlic clove','1/2 tsp dried oregano','1/2 tsp dried basil','dried thyme','1/4 cup water','1/8 tsp pepper','1 egg','low fat cottage cheese','mozzarella cheese','1 cup flour'] WHERE id = 1142;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 tbsp olive oil','2 garlic','1 onion','1/2 head of cabbage','2 zucchini','2 carrots','2 celery','whole tomatoes','garbanzo beans','1 kidney bean','1 spinach','4 cup chicken broth','46 tomato juice','1 cup dry white wine','dried basil leaves','1/2 tsp oregano','1/4 tsp pepper','2 pasta','parmesan cheese'], ingredients = ARRAY['olive oil','garlic','onion','head of cabbage','zucchini','carrots','celery','whole tomatoes','garbanzo beans','kidney bean','spinach','chicken broth','tomato juice','dry white wine','dried basil leaves','oregano','pepper','pasta','parmesan cheese'] WHERE id = 1187;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['700 -800 cannellini beans','200 rigatoni pasta','2 garlic','1 unsmoked bacon','1 sage','1 rosemary','1 tbsp olive oil'], ingredients = ARRAY['cannellini beans','rigatoni pasta','garlic','unsmoked bacon','sage','rosemary','olive oil'] WHERE id = 1212;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['3/4 cup warm water','1 1/2 tsp salt','1 1/2 cup flour','3 tomato paste','4 cup red wine','1 cup water','1/2 tsp oregano','1 tsp salt','1 cup sugar','1 tbsp olive oil','1 parmesan cheese'] WHERE id = 1222;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['2 garlic','1 cup water','tomato sauce','1 chili powder','1 -2 tsp salt','1/4 tsp cumin','green chili peppers','1 tsp oregano','1 onion','1 ground beef','1 chili powder','10 cup 8-inch flour tortillas','4 cup 10-inch flour tortillas','4 cheddar cheese','monterey jack cheese'] WHERE id = 1246;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['graham cracker crumbs','2 cup sugar','3 margarine','19 tbsp butter','1 cup cream cheese','2 cup sugar','lemons','3 tsp vanilla','eggs','1 strawberry','3 cup sugar','cornstarch','water'] WHERE id = 1262;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['garlic cloves','4 tomato paste','1 tsp pepper','1/2 tsp salt','fresh tomatoes','4 alum','1/4 tsp cumin','1/2 cup sugar','vinegar','1 tsp green pepper','1 onion'] WHERE id = 1275;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['20 pineapple chunks in juice','2 garlic','1 cornstarch','1 Worcestershire sauce','2 Dijon mustard','1 dried rosemary','1 tsp salt','1 lemon','6 chicken breast halves'], ingredients = ARRAY['pineapple chunks in juice','garlic','cornstarch','worcestershire sauce','dijon mustard','dried rosemary','salt','lemon','chicken breast halves'] WHERE id = 1391;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 1/4 cup all-purpose flour','2/3 cup granulated sugar','1/3 cup light brown sugar','1/4 tsp baking powder','1 tsp salt','1/4 tbsp butter','margarine','2 eggs','10 cup sweetened condensed milk','coconut flakes'] WHERE id = 1396;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 boneless beef top sirloin steak','red bell peppers','12 tsp yellow bell pepper','mushrooms','1/4 tsp salt','1 tbsp fresh lemon juice','1 tbsp olive oil','1 cup water','2 dijon-style mustard','1 honey','1/2 tsp dried oregano leaves','1/4 tsp pepper'] WHERE id = 1688;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['lentils','5 cup nonfat beef broth','1 tsp salt','1/4 tbsp olive oil','2 onions','cayenne','2 bay leaves','bulgur','fresh parsley','2 tomatoes','tomato paste','1 dried rosemary','2 spinach','parsley'] WHERE id = 1716;
--
-- -- Batch 2 original values:
-- UPDATE public.recipes SET ingredient_lines = ARRAY['3 carrots','4 eggs','1 1/4 cup white sugar','2 cup all-purpose flour','2 tsp baking powder','2 tsp baking soda','2 tsp cinnamon','1 tsp salt','1 tsp nutmeg','golden raisin','1 cup confectioners'' sugar','1 1/4 cup cream cheese','1 light corn syrup','1 tsp vanilla extract'], ingredients = ARRAY['carrots','eggs','white sugar','all-purpose flour','baking powder','baking soda','cinnamon','salt','nutmeg','golden raisin','confectioners'' sugar','cream cheese','light corn syrup','vanilla extract'] WHERE id = 568;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1/2 cup cream cheese','1 cup sour cream','mayonnaise','2 tbsp lemon juice','1 Worcestershire sauce','dry mustard','1/2 cup milk','1 cheddar cheese'], ingredients = ARRAY['cream cheese','sour cream','mayonnaise','lemon juice','worcestershire sauce','dry mustard','milk','cheddar cheese'] WHERE id = 733;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 frozen corn','2 ripe olives','1 tsp red bell pepper','1 onion','garlic','green olives','1/4 tbsp lemon juice','3 white vinegar','1 cider vinegar','1/2 tsp dried oregano','1/4 tsp salt','4 tsp pepper','avocados'], ingredients = ARRAY['frozen corn','ripe olives','red bell pepper','onion','garlic','green olives','lemon juice','white vinegar','cider vinegar','dried oregano','salt','pepper','avocados'] WHERE id = 853;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 cup heavy cream','1 cup sugar','1 cup chocolate ice cream','1 cup coffee ice cream','powdered instant coffee','cinnamon'], ingredients = ARRAY['heavy cream','sugar','chocolate ice cream','coffee ice cream','powdered instant coffee','cinnamon'] WHERE id = 872;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['margarine','2 cup flour','2 cup confectioners'' sugar','1 Cool Whip','1 cup cream cheese','12 instant chocolate pudding mix','1 tsp instant vanilla pudding','1 cup milk','chocolate'], ingredients = ARRAY['margarine','flour','confectioners'' sugar','cool whip','cream cheese','instant chocolate pudding mix','instant vanilla pudding','milk','chocolate'] WHERE id = 915;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['2 bacon','1 onion','1 potato','1/2 tsp red bell pepper','2 cup milk','15 corn','1 corn','1 fresh thyme'], ingredients = ARRAY['bacon','onion','potato','red bell pepper','milk','corn','corn','fresh thyme'] WHERE id = 971;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['2 tbsp olive oil','cauliflower florets','1 tsp red bell pepper','3 garlic cloves','1/4 cup water'], ingredients = ARRAY['olive oil','cauliflower florets','red bell pepper','garlic cloves','water'] WHERE id = 990;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['4 tomatoes','6 onions','2 tsp green bell pepper','garlic cloves','5 cilantro','2 tsp salt','1 cup sugar'], ingredients = ARRAY['tomatoes','onions','green bell pepper','garlic cloves','cilantro','salt','sugar'] WHERE id = 1026;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 cup sugar','1/3 tbsp butter','graham cracker crumbs','3 cup cream cheese','4 eggs','1 tsp vanilla'], ingredients = ARRAY['sugar','butter','graham cracker crumbs','cream cheese','eggs','vanilla'] WHERE id = 1049;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1/4 tbsp olive oil','1 eggplant','2 zucchini','2 tsp red bell pepper','1 tsp yellow bell pepper','1 tsp green bell pepper','tomatoes','3 Italian parsley','red onion','1 garlic','4 tsp kosher salt','1 tsp fresh ground black pepper','1 tbsp olive oil','2 tsp fresh basil leaf','parmesan cheese'], ingredients = ARRAY['olive oil','eggplant','zucchini','red bell pepper','yellow bell pepper','green bell pepper','tomatoes','italian parsley','red onion','garlic','kosher salt','fresh ground black pepper','olive oil','fresh basil leaf','parmesan cheese'] WHERE id = 1056;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['cucumbers','celery','3 onions','2 tsp red bell peppers','1/4 tsp canning salt','4 cup water','4 vinegar','3 cup sugar','2 mustard seeds','2 celery seeds'], ingredients = ARRAY['cucumbers','celery','onions','red bell peppers','canning salt','water','vinegar','sugar','mustard seeds','celery seeds'] WHERE id = 1102;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['6 boneless skinless chicken breast halves','barbecue sauce','tomatoes','2 tsp red bell pepper','whole kernel corn','canned black beans','ripe olives','green onions','1 chili powder','2 tsp cumin'], ingredients = ARRAY['boneless skinless chicken breast halves','barbecue sauce','tomatoes','red bell pepper','whole kernel corn','canned black beans','ripe olives','green onions','chili powder','cumin'] WHERE id = 1152;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['8 cup cream cheese','4 sharp cheddar cheese','4 monterey jack cheese','6 bacon','1/4 tsp salt','chili powder','1/4 tsp garlic powder'], ingredients = ARRAY['cream cheese','sharp cheddar cheese','monterey jack cheese','bacon','salt','chili powder','garlic powder'] WHERE id = 1216;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['2 parmesan cheese','1 frozen chopped spinach','artichoke hearts','2/3 cup sour cream','1 cup cream cheese','mayonnaise','2 garlic'], ingredients = ARRAY['parmesan cheese','frozen chopped spinach','artichoke hearts','sour cream','cream cheese','mayonnaise','garlic'] WHERE id = 1282;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['4 tomatoes','2 celery','1/4 tsp bell pepper','1 Accent seasoning','4 cup sugar','2 cup water'], ingredients = ARRAY['tomatoes','celery','bell pepper','accent seasoning','sugar','water'] WHERE id = 1289;
-- UPDATE public.recipes SET title = '"Chicken', ingredient_lines = ARRAY['boneless skinless chicken breast half','3 bacon','2 garlic cloves','1 1/2 tsp red bell pepper','1 tsp cumin','1 tsp salt','green onion','monterey jack cheese','black beans','flour tortillas'], ingredients = ARRAY['boneless skinless chicken breast half','bacon','garlic cloves','red bell pepper','cumin','salt','green onion','monterey jack cheese','black beans','flour tortillas'] WHERE id = 1353;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['2 cup flour','1/2 tsp baking soda','1/4 tsp salt','1 cup light brown sugar','1/2 cup sugar','1/2 tbsp butter','4 cup cream cheese','1 egg'], ingredients = ARRAY['flour','baking soda','salt','light brown sugar','sugar','butter','cream cheese','egg'] WHERE id = 1499;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['3 eggs','1 cup sugar','pumpkin','3/4 cup flour','1 tsp baking soda','1 tsp salt','1/2 tsp cinnamon','8 cup confectioners'' sugar','2 cup cream cheese','1 margarine','1 tsp vanilla','1/3 cup powdered sugar'], ingredients = ARRAY['eggs','sugar','pumpkin','flour','baking soda','salt','cinnamon','confectioners'' sugar','cream cheese','margarine','vanilla','powdered sugar'] WHERE id = 1590;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['1 1/4 cup sugar','1/4 tbsp butter','margarine','1 cup cream cheese','1 tbsp creamy peanut butter','1 cup sugar','1 tbsp butter','1 margarine','1 tsp vanilla extract','heavy cream','chocolate'], ingredients = ARRAY['sugar','butter','margarine','cream cheese','creamy peanut butter','sugar','butter','margarine','vanilla extract','heavy cream','chocolate'] WHERE id = 1606;
-- UPDATE public.recipes SET ingredient_lines = ARRAY['7 fresh zucchini','onion','1/4 tbsp olive oil','fresh mushrooms','1 garlic clove','1 cup cream cheese','1 egg','parmesan cheese','fresh parsley','1/8 tsp pepper','parmesan cheese'], ingredients = ARRAY['fresh zucchini','onion','olive oil','fresh mushrooms','garlic clove','cream cheese','egg','parmesan cheese','fresh parsley','pepper','parmesan cheese'] WHERE id = 1618;
--
-- COMMIT;
