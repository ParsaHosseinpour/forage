-- ============================================================
--  Forage – Step 33 Migration: Hide Golabki (#46) & Fix
--  Empanadas (#45) Hard-Boiled Egg Step
-- ============================================================
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25.
--
-- Reasons:
--   - #46 Golabki (cabbage roll) [TheMealDB 53021]:
--       ingredient_lines lists "3 cans Tomato Puree" while the
--       instructions call for tomato soup, tomato juice, and ketchup.
--       The upstream TheMealDB record has the exact same contradiction,
--       so hide it (quality_score = 0) instead of inventing quantities.
--   - #45 Empanadas [TheMealDB 53134]:
--       ingredient_lines lists "4 Chopped Egg" and step 2 said
--       "Once cooled, mix in eggs and olives" without stating to
--       hard-boil and chop them first.
--   (Note: #46's wrong 20-min display time was caused by a 45-char gap
--    cap in src/lib/recipeParsing.js estimateCookTime(), fixed in code
--    for all 603 null-cook_time recipes.)

BEGIN;

-- 1. Hide #46 Golabki (cabbage roll)
UPDATE public.recipes
   SET quality_score = 0
 WHERE id = 46
   AND source_id = '53021';

-- 2. Clarify hard-boiling eggs in #45 Empanadas step 2
UPDATE public.recipes
   SET instructions = E'1. Make the dough: Mix flour and salt in a large bowl. Add butter, using your fingers to blend into a crumbly texture. Gradually add water, mixing until a dough forms. Wrap and chill for 30 minutes.\n2. Prepare the filling: Hard-boil the eggs, let cool, peel, and chop. Cook onions in a pan until translucent. Add ground beef, cooking until browned. Stir in spices, then remove from heat. Once cooled, mix in the chopped eggs and olives.\n3. Assemble: Roll out the dough and cut into circles. Place a spoonful of filling in each, fold over, and seal the edges.\n4. Bake: Bake at 200°C (400°F) for 20-25 minutes, or until golden.\n5. Tip: For a flakier crust, incorporate a tablespoon of vinegar into the dough mixture to help prevent gluten formation. Seal the edges with a fork so they stay closed during baking or frying.'
 WHERE id = 45
   AND source_id = '53134';

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK
-- ============================================================
-- BEGIN;
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 46 AND source_id = '53021';
-- UPDATE public.recipes
--    SET instructions = E'1. Make the dough: Mix flour and salt in a large bowl. Add butter, using your fingers to blend into a crumbly texture. Gradually add water, mixing until a dough forms. Wrap and chill for 30 minutes.\n2. Prepare the filling: Cook onions in a pan until translucent. Add ground beef, cooking until browned. Stir in spices, then remove from heat. Once cooled, mix in eggs and olives.\n3. Assemble: Roll out the dough and cut into circles. Place a spoonful of filling in each, fold over, and seal the edges.\n4. Bake: Bake at 200°C (400°F) for 20-25 minutes, or until golden.\n5. Tip: For a flakier crust, incorporate a tablespoon of vinegar into the dough mixture to help prevent gluten formation. Seal the edges with a fork so they stay closed during baking or frying.'
--  WHERE id = 45 AND source_id = '53134';
-- COMMIT;
