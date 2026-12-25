-- ============================================================
--  Forage – Step 34 Migration: Final Pre-Launch Recipe Freeze
-- ============================================================
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25.
--
-- 1. Hide 14 rows with severe ingredient/instruction or quantity/time mismatches:
--      19  Beef Mechado (stew ingredients paired with kebob grill steps)
--      70  Soy-Glazed Meatloaves (missing sriracha, 1/4 cup ketchup)
--      79  Vegetable Shepherds Pie (malformed instructions; missing milk/miso)
--     110  General Tsos Chicken (different sauce/coating pasted into steps)
--     300  Spaghetti alla Carbonara (quantities/ingredients contradict steps)
--     326  Lao Naem Khao (missing eggs required for dipping rice balls)
--     482  Lakror me Kungull Summer Squash Pie (missing sugar; baking soda vs powder)
--     729  Chicken Fried Brown Rice (cook_time=6 vs 5+45m; missing oil/veg/vinegar)
--     755  Lemon Curried Lamb Chops (cook_time=20 vs 2h rest; unitless curry powder)
--     891  Tomato Salad (missing entire dressing: balsamic vinegar, honey mustard)
--     956  Chicken Satay With Peanut Sauce (cook_time=5; missing stock/vinegar/oil)
--    1134  Vegetarian Baked Stuffed Red Bell Peppers (cook_time=20 vs 35+20m; bad units)
--    1239  Rum Baked Beans (cook_time=45 vs 45-60m; unitless beans/mustard/rum)
--    1457  Brownies in a Jar (cook_time=10 vs 30m; missing cocoa; 1 tbsp vs 3/4 c butter)
--
-- 2. #933 Olive Garden Pasta E Fagioli (foodcom-481):
--      Upstream food.com/recipe/olive-garden-pasta-e-fagioli-481 also lists
--      "Ready In: 25mins" even though its directions say simmer 10 min + 45 min.
--      Clear cook_time to NULL so Forage's fixed estimateCookTime() derives 65 min
--      directly from the recipe's own timed steps.
--
-- 3. #124 Æbleskiver (verified at scandinaviancookbook.com/aebleskiver-danish-pancake-balls/):
--      TheMealDB swapped baking soda -> baking powder. Restore exact source values:
--      1 tsp baking soda, 1/2 tsp salt, 1 3/4 cups buttermilk, total 70 min.
--
-- 4. #229 Traditional Dutch rice tart (rijstevlaai) (verified at
--      insimoneskitchen.com/traditional-vegan-dutch-rice-tart-rijstevlaai/):
--      TheMealDB swapped baking soda -> baking powder. Restore exact source values:
--      1/2 tsp baking soda, 7g yeast, fix "Millk" typo, total 75 min.
--
-- Note: Zero saved_recipes or meal_plan rows reference any of these 17 recipes.
-- After applying: 855 visible, 94 hidden, 949 total.

BEGIN;

-- 1. Hide 14 broken rows
UPDATE public.recipes
   SET quality_score = 0
 WHERE id IN (19, 70, 79, 110, 300, 326, 482, 729, 755, 891, 956, 1134, 1239, 1457);

-- 2. #933: clear bogus upstream Ready In 25 min so fixed estimateCookTime() computes 65 min
UPDATE public.recipes
   SET cook_time = NULL
 WHERE id = 933
   AND source_id = 'foodcom-481';

-- 3. #124 Æbleskiver: restore verified source leavening, salt, buttermilk, and total time
UPDATE public.recipes
   SET cook_time = 70,
       ingredient_lines = ARRAY[
         '2 cups Flour',
         '1/2 teaspoon Salt',
         '2 tblsp Granulated Sugar',
         '1 teaspoon Baking Soda',
         '1/2 teaspoon Cardamom',
         '3 Egg',
         '1 3/4 cups Buttermilk',
         'For Greasing Butter',
         'Sprinkling Powdered Sugar',
         '1 scoop Raspberry Jam'
       ]
 WHERE id = 124
   AND source_id = '53120';

-- 4. #229 Traditional Dutch rice tart (rijstevlaai): restore verified source leavening, yeast, spelling, and total time
UPDATE public.recipes
   SET cook_time = 75,
       ingredient_lines = ARRAY[
         '200g Flour',
         '75g Coconut Oil',
         '100g Vegetable Milk',
         '7g Yeast',
         '50g Sugar',
         '150g Dessert Rice',
         '100g Sugar',
         '700g Vegetable Milk',
         '1 tsp Vanilla Extract',
         '2 Cardamom',
         '2 Star Anise',
         '1 Cinnamon Stick',
         '1/2 tsp Baking Soda',
         '1/2 tsp Lemon Juice'
       ]
 WHERE id = 229
   AND source_id = '53391';

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK
-- ============================================================
-- BEGIN;
-- UPDATE public.recipes SET quality_score = 2 WHERE id IN (19, 70, 79, 110, 300, 326, 482, 729, 755, 956, 1134, 1457);
-- UPDATE public.recipes SET quality_score = 1 WHERE id IN (891, 1239);
-- UPDATE public.recipes SET cook_time = 25 WHERE id = 933 AND source_id = 'foodcom-481';
-- UPDATE public.recipes SET cook_time = NULL, ingredient_lines = ARRAY['2 cups Flour','1 teaspoon Salt','2 tblsp Granulated Sugar','1 teaspoon Baking Powder','1/2 teaspoon Cardamom','3 Egg','2 cups Buttermilk','For Greasing Butter','Sprinkling Powdered Sugar','1 scoop Raspberry Jam'] WHERE id = 124 AND source_id = '53120';
-- UPDATE public.recipes SET cook_time = NULL, ingredient_lines = ARRAY['200g Flour','75g Coconut Oil','100g Vegetable Millk','10g Yeast','50g Sugar','150g Dessert Rice','100g Sugar','700g Vegetable Millk','1 tsp Vanilla Extract','2 Cardamom','2 Star Anise','1 Cinnamon Stick','1/2 tsp Baking Powder','1/2 tsp Lemon Juice'] WHERE id = 229 AND source_id = '53391';
-- COMMIT;
