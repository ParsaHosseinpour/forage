-- ============================================================
--  Forage – Step 29 Migration: Full Audit Safety, Allergen,
--  Hide Corrupted Rows & Instruction Cleanups
-- ============================================================
--
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25
-- per approved recipe_audit_report.md. Zero quantities or steps
-- invented; exact pre-edit ROLLBACK (DOWN) statements below.

BEGIN;

-- ── 1. Strip wrong diet / allergen tags ─────────────────────────────────────
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 485 AND source_id = '53336';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 502 AND source_id = '53374';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 524 AND source_id = '53203';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 530 AND source_id = '53241';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY['lowcalorie'] WHERE id = 532 AND source_id = '52871';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','paleo'] WHERE id = 557 AND source_id = 'foodcom-42';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 643 AND source_id = 'foodcom-142';  -- removed ['dairy free']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 683 AND source_id = 'foodcom-186';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY['dairy free','ketogenic'] WHERE id = 695 AND source_id = 'foodcom-199';  -- removed ['paleo']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 819 AND source_id = 'foodcom-345';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','dairy free'] WHERE id = 820 AND source_id = 'foodcom-346';  -- removed ['vegan']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 849 AND source_id = 'foodcom-378';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 852 AND source_id = 'foodcom-381';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 855 AND source_id = 'foodcom-385';  -- removed ['dairy free', 'vegan']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 893 AND source_id = 'foodcom-432';  -- removed ['dairy free', 'vegan']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 947 AND source_id = 'foodcom-496';  -- removed ['dairy free']
UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free','ketogenic'] WHERE id = 997 AND source_id = 'foodcom-561';  -- removed ['paleo', 'vegan', 'vegetarian']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 999 AND source_id = 'foodcom-563';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian','dairy free'] WHERE id = 1058 AND source_id = 'foodcom-626';  -- removed ['vegan']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1066 AND source_id = 'foodcom-634';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free','ketogenic'] WHERE id = 1084 AND source_id = 'foodcom-652';  -- removed ['paleo', 'vegan', 'vegetarian']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1154 AND source_id = 'foodcom-777';  -- removed ['gluten free', 'ketogenic']
UPDATE public.recipes SET tags = ARRAY['gluten free'] WHERE id = 1182 AND source_id = 'foodcom-886';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY['gluten free'] WHERE id = 1197 AND source_id = 'foodcom-931';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1252 AND source_id = 'foodcom-1119';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1283 AND source_id = 'foodcom-1217';  -- removed ['gluten free', 'ketogenic']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1298 AND source_id = 'foodcom-1293';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian','dairy free'] WHERE id = 1321 AND source_id = 'foodcom-1409';  -- removed ['vegan']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1335 AND source_id = 'foodcom-1438';  -- removed ['dairy free']
UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1346 AND source_id = 'foodcom-1481';  -- removed ['dairy free', 'paleo', 'vegan']
UPDATE public.recipes SET tags = ARRAY['vegetarian','dairy free'] WHERE id = 1363 AND source_id = 'foodcom-1540';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['dairy free','ketogenic'] WHERE id = 1369 AND source_id = 'foodcom-1551';  -- removed ['gluten free', 'paleo']
UPDATE public.recipes SET tags = ARRAY['dairy free'] WHERE id = 1383 AND source_id = 'foodcom-1578';  -- removed ['gluten free', 'ketogenic', 'paleo']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1385 AND source_id = 'foodcom-1581';  -- removed ['gluten free', 'ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1401 AND source_id = 'foodcom-1633';  -- removed ['dairy free', 'gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 1408 AND source_id = 'foodcom-1662';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 1420 AND source_id = 'foodcom-1721';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1451 AND source_id = 'foodcom-1881';  -- removed ['dairy free', 'vegan']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1460 AND source_id = 'foodcom-1940';  -- removed ['gluten free', 'ketogenic']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1481 AND source_id = 'foodcom-2032';  -- removed ['dairy free']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1486 AND source_id = 'foodcom-2066';  -- removed ['gluten free', 'ketogenic', 'vegetarian']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1488 AND source_id = 'foodcom-2072';  -- removed ['dairy free', 'vegan']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1538 AND source_id = 'foodcom-2238';  -- removed ['vegetarian']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1553 AND source_id = 'foodcom-2328';  -- removed ['gluten free', 'ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1567 AND source_id = 'foodcom-2387';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','paleo'] WHERE id = 1595 AND source_id = 'foodcom-2518';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 1596 AND source_id = 'foodcom-2519';  -- removed ['dairy free', 'vegan']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1616 AND source_id = 'foodcom-2543';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1663 AND source_id = 'foodcom-2608';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY[]::text[] WHERE id = 1672 AND source_id = 'foodcom-2617';  -- removed ['ketogenic']
UPDATE public.recipes SET tags = ARRAY['vegetarian','dairy free'] WHERE id = 1705 AND source_id = 'foodcom-2652';  -- removed ['vegan']
UPDATE public.recipes SET tags = ARRAY['vegan','vegetarian','dairy free','dessert'] WHERE id = 5225 AND source_id = 'ai-iranian-013';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['vegetarian','appetizer'] WHERE id = 5229 AND source_id = 'ai-iranian-017';  -- removed ['gluten free']
UPDATE public.recipes SET tags = ARRAY['gluten free','dinner'] WHERE id = 5239 AND source_id = 'ai-iranian-027';  -- removed ['dairy free']

-- ── 2. Hide broken / missing-hero / unsafe-until-verified recipes ───────────
UPDATE public.recipes SET quality_score = 0 WHERE id = 534 AND source_id = '53076';  -- Bread omelette
UPDATE public.recipes SET quality_score = 0 WHERE id = 601 AND source_id = 'foodcom-90';  -- Almond Paste
UPDATE public.recipes SET quality_score = 0 WHERE id = 688 AND source_id = 'foodcom-192';  -- Classic Cream Scones
UPDATE public.recipes SET quality_score = 0 WHERE id = 694 AND source_id = 'foodcom-198';  -- Chinese Hot and Sour Pork Soup
UPDATE public.recipes SET quality_score = 0 WHERE id = 695 AND source_id = 'foodcom-199';  -- Citrus Glazed Barbecued Pork Loin
UPDATE public.recipes SET quality_score = 0 WHERE id = 978 AND source_id = 'foodcom-536';  -- Corn Dog Casserole
UPDATE public.recipes SET quality_score = 0 WHERE id = 997 AND source_id = 'foodcom-561';  -- Golden Baked Fish
UPDATE public.recipes SET quality_score = 0 WHERE id = 999 AND source_id = 'foodcom-563';  -- Grape-Nuts Pie
UPDATE public.recipes SET quality_score = 0 WHERE id = 1084 AND source_id = 'foodcom-652';  -- Curried Crab in Endive Spears
UPDATE public.recipes SET quality_score = 0 WHERE id = 1168 AND source_id = 'foodcom-825';  -- Baked Fish with Lemon & Black Pepper
UPDATE public.recipes SET quality_score = 0 WHERE id = 1283 AND source_id = 'foodcom-1217';  -- Breakfast Pizza II
UPDATE public.recipes SET quality_score = 0 WHERE id = 1296 AND source_id = 'foodcom-1267';  -- Chinese Beef and Broccoli
UPDATE public.recipes SET quality_score = 0 WHERE id = 1346 AND source_id = 'foodcom-1481';  -- Fiesta Yellow Squash
UPDATE public.recipes SET quality_score = 0 WHERE id = 1383 AND source_id = 'foodcom-1578';  -- Slavinken
UPDATE public.recipes SET quality_score = 0 WHERE id = 1460 AND source_id = 'foodcom-1940';  -- Fantastic Focaccia Bread
UPDATE public.recipes SET quality_score = 0 WHERE id = 1486 AND source_id = 'foodcom-2066';  -- Ramen Foo Yung
UPDATE public.recipes SET quality_score = 0 WHERE id = 1616 AND source_id = 'foodcom-2543';  -- Tuna Noodle Casserole Delight
UPDATE public.recipes SET quality_score = 0 WHERE id = 1663 AND source_id = 'foodcom-2608';  -- Sock It to Me Cake

-- ── 3. Food-safety temperature/marinade fixes & trailing artifact cleanup ───
UPDATE public.recipes SET instructions = '
1
Prepare the Dough
In a large mixing bowl add all the ingredients and mix together until a dough is formed. The dough should be stick - add extra flour if you find the mixture too sticky to work with.
2
Using the extra melted butter, rub some over your hands before breaking the dough into 20 equal sized pieces and roll each piece into a ball. Before rolling each ball rub melted butter over your hands each time.
3
Place the balls of dough onto a greased / lined baking tray 5cm apart - you will need to split the balls into two batches cooking one batch at a time.
4
Cooking
Brush eat ball with beaten egg and place in the oven at 180°C (350°F) for 20 minutes. The Kurabie will be a light golden colour and slightly squishy in the middle. Place on a cooling rack to cool.' WHERE id = 201 AND source_id = '53414';
UPDATE public.recipes SET instructions = '1
Mix butter with sugar until creamy.
2
Add oil flour and semolina and mix.
3
Add warm milk and don''t knead too much
4
Cover and leave aside for an hour or less until you prepare the filling
5
For the dates filling, fry some sesame in a pan then add butter. Add the dates paste and mixed well with sesame and butter. Then add a little bit of water until it''s mushy. Be careful don''t make it too mushy.
6
Take it of the pan, put in a plate until it''s cool. Then start to shape balls that weigh 15 gm.
7
Refrigerate for 1/2 an hour.
8
Get back to the dough and shape it as balls that weigh 30 gm.
9
Take the date filling out of the fridge and start to stuff each dough ball with dates ball.
Then use the mamoul mould to give it this shape.
10
In a preheated oven 180°C (350°F), put it for 20 minutes until golden from below and little bit golden from above.' WHERE id = 206 AND source_id = '53221';
UPDATE public.recipes SET instructions = '
1
Cooking
Fry the leeks in a small dash of olive oil for a few minutes until they start to brown.
2
Add the onions and mince and fry until everything is browned. Ensure you keep stirring to prevent the leeks catching and burning.
3
Add the rice and stir together for a few minutes ensuring the rice is well blended and coated in any juices.
4
Add the lamb stock, salt and pepper. Give it a good stir and leave it to come to the boil. Leave to boil for 2 minutes.
5
Baking
Pour the mixture into a large baking tray, place on the bottom self of a preheated oven at 180°C (350°F). Leave to bake for up to 1 hour. The dish is ready when all the liquid is evaporated and the rice is soft.
6
Serving
Once cooked turn off the oven and keeping the door open leave the leek and rice bake to cool for 10 minutes before serving.' WHERE id = 258 AND source_id = '53410';
UPDATE public.recipes SET instructions = '1
Baking the Lamb
In a large pan (with a lid) melt the butter and olive oil together then add the diced lamb. Brown the lamb on a medium heat, this will take around 5 minutes.
2
Add the garlic, oregano, 300ml of water and season with salt and pepper. Mix well before covering with the lid. Leave to simmer for 50 minutes mixing a couple of times ensuring the lamb doesn’t start to burn.
3
The juices should have nearly all boiled away so another 150ml of water should be added along with the rice. Mix altogether, bring to the boil, place the lid on and leave for just 10 minutes. It’s advised to check at around 8 minutes – you want the liquid to be evaporated with just moist coating of oily water left over the lamb and rice.
4
Place the lamb and rice into a casserole dish, the mixture should fully cover the base and have at least 2 inches spare for the yogurt. Alternatively you can split into four ceramic bowls.
5
Making a Roux
In a small saucepan melt the butter over a medium heat and then add two tablespoons of flour while continuously stirring for two minutes (add a little extra flour if needed). The roux should not be thick but not too runny, the colour will darken slightly. Pour the roux into a bowl and keep to one side.
6
Making the Yogurt Mixture
In a mixing bowl add the yogurt, eggs and season with salt and pepper. Mix together then add the roux continuing to mix fast for a minute to ensure the roux and yogurt are thoroughly combined.
7
Pour the yogurt mixture over the baked lamb and rice and sprinkle on a little oregano.
8
Cooking
Place on the bottom shelf of the oven on 180°C (350°F) for 35 minutes then move it up to the middle for a further 10 minutes. The Tavë kosi is ready when the yogurt has risen up high and a golden crust formed.
9
Leave to cool for 5 – 10 minutes before serving.' WHERE id = 263 AND source_id = '53404';
UPDATE public.recipes SET instructions = 'Simply mix all dry ingredients with wet ingredients and blend altogether. Bake for 45 min on 180°C (350°F). Decorate with some melted vegan chocolate' WHERE id = 469 AND source_id = '52794';
UPDATE public.recipes SET instructions = '1
Prepare the dish
Fry the leeks in a small dash of olive oil for a few minutes until they start to brown.
2
Prepare the Dish
Add the roasted red peppers, garlic, stock, herbs, salt, pepper and paprika. Give it a good stir, add the rice and stir again.
3
Leave it to come to the boil. Leave to simmer for 2 minutes.
4
Pour the mixture into a baking tray with a depth of 2 inches or more. Mix thoroughly and ensure equally levelled out.
5
Cooking
Place on the bottom self of a preheated oven at 180°C (350°F). Leave to bake for 1 hour.
6
Serving
Once cooked turn off the oven and keeping the door open leave the leek bake to cool for 10 minutes before serving.' WHERE id = 521 AND source_id = '53405';
UPDATE public.recipes SET instructions = 'Preheat oven to 350 degrees. In a small saucepot add canola oil and saute onions and garlic until translucent. Add chipotle and arbol chilies and continue to cook until chiles start to toast. Add cracked black pepper and deglaze with Worcestershire sauce and orange juice; reduce until starts to thicken. Then add in your favorite barbecue sauce, reduce to low heat, and simmer for about 15 minutes. Season with hot sauce, lemon juice and to taste with salt.  Strain barbecue sauce and set aside. On a large sheet pan rub the pork loin with olive oil and season with salt and cracked pepper. Roast in a 350 degree oven (basting with the citrus glaze about every 15 minutes) until the internal temperature reaches 145°F (63°C). Remove from oven and let meat rest for at least 3 minutes, slice, and enjoy!' WHERE id = 695 AND source_id = 'foodcom-199';
UPDATE public.recipes SET instructions = 'Marinate the 2 salmon fillets in mixture of 1/3 cup maple syrup and 1/4 cup of soy sauce for at least 2 hours in the refrigerator. Remove from refrigerator,  spoon out marinade into a saucepan and bring to a full boil for at least 1 minute, then reduce over medium-low heat until you''re left with about half the original volume (about 10 minutes). Broil the fillets in a lightly oiled pan for about four minutes, skin side up. Flip the fillets over and brush the flesh side liberally with the reduced marinade. Sprinkle  sesame seeds over top and broil for another 4 minutes or until the surface is  caramelized and the salmon is no longer translucent in the centre.' WHERE id = 922 AND source_id = 'foodcom-468';
UPDATE public.recipes SET instructions = '1. Cut the chicken thighs into large cubes and place them in a mixing bowl. 2. Grate the onions and add them to the bowl along with the lemon juice, oil, salt, and black pepper. 3. Bloom the saffron in 2 tablespoons of hot water and pour it over the chicken. 4. Mix everything thoroughly, cover, and marinate in the refrigerator for at least 4 hours or overnight. 5. Thread the marinated chicken pieces onto skewers. 6. Preheat a grill or grill pan to medium-high heat. 7. Grill the skewers for 15 to 20 minutes, turning frequently, until the chicken is cooked through and lightly charred. 8. Brush only with fresh, set-aside marinade (or oil/butter) during grilling; discard marinade that touched raw chicken (or bring it to a full boil for at least 1 minute first). 9. Serve hot with grilled tomatoes and steamed rice.' WHERE id = 5217 AND source_id = 'ai-iranian-005';
UPDATE public.recipes SET instructions = 'Preheat the broiler or BBQ grill. In a low, flat dish stir together the  lemon juice, oil and Lemon Pepper Seasoning Mix. Add the chicken breasts,  and marinate in the refrigerator for 30 to 45 minutes. Grill over hot  coals or broil for 4 minutes on each side, or until done. Serve hot or at room temperature.' WHERE id = 1387 AND source_id = 'foodcom-1591';
UPDATE public.recipes SET instructions = 'In a heavy saucepan, combine sugar, cornstarch, lemon rind, lemon juice and  egg yolks and milk. Cook  on medium heat until thick, stirring constantly. Add   butter  and let mixture cool to room temperature.  Stir in sour cream and pour  filling  into pie shell. Cover with whipped cream. Store in refrigerator.' WHERE id = 1567 AND source_id = 'foodcom-2387';
UPDATE public.recipes SET instructions = 'Measure carefully, placing all ingredients except cornmeal in bread machine pan in order specified by owner manual. Program dough cycle setting; Press start. When dough is finished, remove dough from bread machine and let it rest 2 - 3 minutes. Pat and gently stretch dough from edges until dough seems to not stretch anymore.  Let rest 2-3 minutes more.  Continue patting and stretching until dough is 12 - 14 inches in diameter. Spray 12-14 inch pizza pan with cooking spray; Sprinkle with cornmeal, if desired. Press dough into pan; Cover with towel and let stand in warm place for about 10 minutes  ***  I have added toppings with the dough from here and baked and it''s great! But the recipe continues on -- *** Position oven rack in lowest position; Preheat oven at 500°F Prick crust with fork at 2 inch intervals, Bake 4 - 5 minutes or until top is dry but not yet golden. Remove from oven. Follow topping and baking directions for individual recipes. Makes 1 thick 12-inch crust or 1 medium-thick 14 inch crust.' WHERE id = 1666 AND source_id = 'foodcom-2611';

-- ── 4. Decode HTML entity in ingredient_lines (643) ─────────────────────────
UPDATE public.recipes SET ingredient_lines = array_replace(ingredient_lines, '3 DOLE&reg; Banana', '3 DOLE Banana') WHERE id = 643 AND source_id = 'foodcom-142';

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK (exact pre-edit values from live DB)
-- ============================================================
-- BEGIN;
-- -- Restore tags:
-- UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 485 AND source_id = '53336';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 502 AND source_id = '53374';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 524 AND source_id = '53203';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 530 AND source_id = '53241';
-- UPDATE public.recipes SET tags = ARRAY['lowcalorie','vegetarian'] WHERE id = 532 AND source_id = '52871';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','ketogenic','paleo'] WHERE id = 557 AND source_id = 'foodcom-42';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','dairy free'] WHERE id = 643 AND source_id = 'foodcom-142';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 683 AND source_id = 'foodcom-186';
-- UPDATE public.recipes SET tags = ARRAY['dairy free','ketogenic','paleo'] WHERE id = 695 AND source_id = 'foodcom-199';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 819 AND source_id = 'foodcom-345';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 820 AND source_id = 'foodcom-346';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 849 AND source_id = 'foodcom-378';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 852 AND source_id = 'foodcom-381';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 855 AND source_id = 'foodcom-385';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','dairy free'] WHERE id = 893 AND source_id = 'foodcom-432';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','dairy free'] WHERE id = 947 AND source_id = 'foodcom-496';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','ketogenic','paleo'] WHERE id = 997 AND source_id = 'foodcom-561';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 999 AND source_id = 'foodcom-563';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','dairy free'] WHERE id = 1058 AND source_id = 'foodcom-626';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1066 AND source_id = 'foodcom-634';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','ketogenic','paleo'] WHERE id = 1084 AND source_id = 'foodcom-652';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1154 AND source_id = 'foodcom-777';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 1182 AND source_id = 'foodcom-886';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','ketogenic'] WHERE id = 1197 AND source_id = 'foodcom-931';
-- UPDATE public.recipes SET tags = ARRAY['ketogenic'] WHERE id = 1252 AND source_id = 'foodcom-1119';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','ketogenic'] WHERE id = 1283 AND source_id = 'foodcom-1217';
-- UPDATE public.recipes SET tags = ARRAY['ketogenic'] WHERE id = 1298 AND source_id = 'foodcom-1293';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','dairy free'] WHERE id = 1321 AND source_id = 'foodcom-1409';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','dairy free'] WHERE id = 1335 AND source_id = 'foodcom-1438';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','ketogenic','paleo'] WHERE id = 1346 AND source_id = 'foodcom-1481';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','dairy free'] WHERE id = 1363 AND source_id = 'foodcom-1540';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free','ketogenic','paleo'] WHERE id = 1369 AND source_id = 'foodcom-1551';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free','ketogenic','paleo'] WHERE id = 1383 AND source_id = 'foodcom-1578';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','ketogenic'] WHERE id = 1385 AND source_id = 'foodcom-1581';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','dairy free'] WHERE id = 1401 AND source_id = 'foodcom-1633';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1408 AND source_id = 'foodcom-1662';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1420 AND source_id = 'foodcom-1721';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','dairy free'] WHERE id = 1451 AND source_id = 'foodcom-1881';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1460 AND source_id = 'foodcom-1940';
-- UPDATE public.recipes SET tags = ARRAY['dairy free'] WHERE id = 1481 AND source_id = 'foodcom-2032';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','ketogenic'] WHERE id = 1486 AND source_id = 'foodcom-2066';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','dairy free'] WHERE id = 1488 AND source_id = 'foodcom-2072';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian'] WHERE id = 1538 AND source_id = 'foodcom-2238';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','ketogenic'] WHERE id = 1553 AND source_id = 'foodcom-2328';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 1567 AND source_id = 'foodcom-2387';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free','ketogenic','paleo'] WHERE id = 1595 AND source_id = 'foodcom-2518';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','gluten free','dairy free'] WHERE id = 1596 AND source_id = 'foodcom-2519';
-- UPDATE public.recipes SET tags = ARRAY['gluten free'] WHERE id = 1616 AND source_id = 'foodcom-2543';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free'] WHERE id = 1663 AND source_id = 'foodcom-2608';
-- UPDATE public.recipes SET tags = ARRAY['ketogenic'] WHERE id = 1672 AND source_id = 'foodcom-2617';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','vegan','dairy free'] WHERE id = 1705 AND source_id = 'foodcom-2652';
-- UPDATE public.recipes SET tags = ARRAY['vegan','vegetarian','gluten free','dairy free','dessert'] WHERE id = 5225 AND source_id = 'ai-iranian-013';
-- UPDATE public.recipes SET tags = ARRAY['vegetarian','gluten free','appetizer'] WHERE id = 5229 AND source_id = 'ai-iranian-017';
-- UPDATE public.recipes SET tags = ARRAY['gluten free','dairy free','dinner'] WHERE id = 5239 AND source_id = 'ai-iranian-027';
--
-- -- Restore quality_score:
-- UPDATE public.recipes SET quality_score = 1 WHERE id = 534 AND source_id = '53076';
-- UPDATE public.recipes SET quality_score = 1 WHERE id = 601 AND source_id = 'foodcom-90';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 688 AND source_id = 'foodcom-192';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 694 AND source_id = 'foodcom-198';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 695 AND source_id = 'foodcom-199';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 978 AND source_id = 'foodcom-536';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 997 AND source_id = 'foodcom-561';
-- UPDATE public.recipes SET quality_score = 1 WHERE id = 999 AND source_id = 'foodcom-563';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 1084 AND source_id = 'foodcom-652';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 1168 AND source_id = 'foodcom-825';
-- UPDATE public.recipes SET quality_score = 1 WHERE id = 1283 AND source_id = 'foodcom-1217';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 1296 AND source_id = 'foodcom-1267';
-- UPDATE public.recipes SET quality_score = 1 WHERE id = 1346 AND source_id = 'foodcom-1481';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 1383 AND source_id = 'foodcom-1578';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 1460 AND source_id = 'foodcom-1940';
-- UPDATE public.recipes SET quality_score = 1 WHERE id = 1486 AND source_id = 'foodcom-2066';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 1616 AND source_id = 'foodcom-2543';
-- UPDATE public.recipes SET quality_score = 2 WHERE id = 1663 AND source_id = 'foodcom-2608';
--
-- -- Restore instructions:
-- UPDATE public.recipes SET instructions = '
1
Prepare the Dough
In a large mixing bowl add all the ingredients and mix together until a dough is formed. The dough should be stick - add extra flour if you find the mixture too sticky to work with.
2
Using the extra melted butter, rub some over your hands before breaking the dough into 20 equal sized pieces and roll each piece into a ball. Before rolling each ball rub melted butter over your hands each time.
3
Place the balls of dough onto a greased / lined baking tray 5cm apart - you will need to split the balls into two batches cooking one batch at a time.
4
Cooking
Brush eat ball with beaten egg and place in the oven at 180 degree for 20 minutes. The Kurabie will be a light golden colour and slightly squishy in the middle. Place on a cooling rack to cool.' WHERE id = 201 AND source_id = '53414';
-- UPDATE public.recipes SET instructions = '1
Mix butter with sugar until creamy.
2
Add oil flour and semolina and mix.
3
Add warm milk and don''t knead too much
4
Cover and leave aside for an hour or less until you prepare the filling
5
For the dates filling, fry some sesame in a pan then add butter. Add the dates paste and mixed well with sesame and butter. Then add a little bit of water until it''s mushy. Be careful don''t make it too mushy.
6
Take it of the pan, put in a plate until it''s cool. Then start to shape balls that weigh 15 gm.
7
Refrigerate for 1/2 an hour.
8
Get back to the dough and shape it as balls that weigh 30 gm.
9
Take the date filling out of the fridge and start to stuff each dough ball with dates ball.
Then use the mamoul mould to give it this shape.
10
In a preheated oven 180 degrees, put it for 20 minutes until golden from below and little bit golden from above.' WHERE id = 206 AND source_id = '53221';
-- UPDATE public.recipes SET instructions = '
1
Cooking
Fry the leeks in a small dash of olive oil for a few minutes until they start to brown.
2
Add the onions and mince and fry until everything is browned. Ensure you keep stirring to prevent the leeks catching and burning.
3
Add the rice and stir together for a few minutes ensuring the rice is well blended and coated in any juices.
4
Add the lamb stock, salt and pepper. Give it a good stir and leave it to come to the boil. Leave to boil for 2 minutes.
5
Baking
Pour the mixture into a large baking tray, place on the bottom self of a preheated oven at 180 degrees. Leave to bake for up to 1 hour. The dish is ready when all the liquid is evaporated and the rice is soft.
6
Serving
Once cooked turn off the oven and keeping the door open leave the leek and rice bake to cool for 10 minutes before serving.' WHERE id = 258 AND source_id = '53410';
-- UPDATE public.recipes SET instructions = '1
Baking the Lamb
In a large pan (with a lid) melt the butter and olive oil together then add the diced lamb. Brown the lamb on a medium heat, this will take around 5 minutes.
2
Add the garlic, oregano, 300ml of water and season with salt and pepper. Mix well before covering with the lid. Leave to simmer for 50 minutes mixing a couple of times ensuring the lamb doesn’t start to burn.
3
The juices should have nearly all boiled away so another 150ml of water should be added along with the rice. Mix altogether, bring to the boil, place the lid on and leave for just 10 minutes. It’s advised to check at around 8 minutes – you want the liquid to be evaporated with just moist coating of oily water left over the lamb and rice.
4
Place the lamb and rice into a casserole dish, the mixture should fully cover the base and have at least 2 inches spare for the yogurt. Alternatively you can split into four ceramic bowls.
5
Making a Roux
In a small saucepan melt the butter over a medium heat and then add two tablespoons of flour while continuously stirring for two minutes (add a little extra flour if needed). The roux should not be thick but not too runny, the colour will darken slightly. Pour the roux into a bowl and keep to one side.
6
Making the Yogurt Mixture
In a mixing bowl add the yogurt, eggs and season with salt and pepper. Mix together then add the roux continuing to mix fast for a minute to ensure the roux and yogurt are thoroughly combined.
7
Pour the yogurt mixture over the baked lamb and rice and sprinkle on a little oregano.
8
Cooking
Place on the bottom shelf of the oven on 180 degrees for 35 minutes then move it up to the middle for a further 10 minutes. The Tavë kosi is ready when the yogurt has risen up high and a golden crust formed.
9
Leave to cool for 5 – 10 minutes before serving.' WHERE id = 263 AND source_id = '53404';
-- UPDATE public.recipes SET instructions = 'Simply mix all dry ingredients with wet ingredients and blend altogether. Bake for 45 min on 180 degrees. Decorate with some melted vegan chocolate ' WHERE id = 469 AND source_id = '52794';
-- UPDATE public.recipes SET instructions = '1
Prepare the dish
Fry the leeks in a small dash of olive oil for a few minutes until they start to brown.
2
Prepare the Dish
Add the roasted red peppers, garlic, stock, herbs, salt, pepper and paprika. Give it a good stir, add the rice and stir again.
3
Leave it to come to the boil. Leave to simmer for 2 minutes.
4
Pour the mixture into a baking tray with a depth of 2 inches or more. Mix thoroughly and ensure equally levelled out.
5
Cooking
Place on the bottom self of a preheated oven at 180 degrees. Leave to bake for 1 hour.
6
Serving
Once cooked turn off the oven and keeping the door open leave the leek bake to cool for 10 minutes before serving.' WHERE id = 521 AND source_id = '53405';
-- UPDATE public.recipes SET instructions = 'Preheat oven to 350 degrees. In a small saucepot add canola oil and saute onions and garlic until translucent. Add chipotle and arbol chilies and continue to cook until chiles start to toast. Add cracked black pepper and deglaze with Worcestershire sauce and orange juice; reduce until starts to thicken. Then add in your favorite barbecue sauce, reduce to low heat, and simmer for about 15 minutes. Season with hot sauce, lemon juice and to taste with salt.  Strain barbecue sauce and set aside. On a large sheet pan rub the pork loin with olive oil and season with salt and cracked pepper. Roast in a 350 degree oven (basting with the citrus glaze about every 15 minutes) until the internal temperature is about 140 degrees. Remove from oven and let meat set for about 5 minutes, slice, and enjoy!' WHERE id = 695 AND source_id = 'foodcom-199';
-- UPDATE public.recipes SET instructions = 'Marinate the 2 salmon fillets in mixture of 1/3 cup maple syrup and 1/4 cup of soy sauce for at least 2 hours in the refrigerator. Remove from refrigerator,  spoon out marinade into a saucepan and reduce over medium-low heat until you''re left with about half the original volume (about 10 minutes). Broil the fillets in a lightly oiled pan for about four minutes, skin side up. Flip the fillets over and brush the flesh side liberally with the reduced marinade. Sprinkle  sesame seeds over top and broil for another 4 minutes or until the surface is  caramelized and the salmon is no longer translucent in the centre.' WHERE id = 922 AND source_id = 'foodcom-468';
-- UPDATE public.recipes SET instructions = '1. Cut the chicken thighs into large cubes and place them in a mixing bowl. 2. Grate the onions and add them to the bowl along with the lemon juice, oil, salt, and black pepper. 3. Bloom the saffron in 2 tablespoons of hot water and pour it over the chicken. 4. Mix everything thoroughly, cover, and marinate in the refrigerator for at least 4 hours or overnight. 5. Thread the marinated chicken pieces onto skewers. 6. Preheat a grill or grill pan to medium-high heat. 7. Grill the skewers for 15 to 20 minutes, turning frequently, until the chicken is cooked through and lightly charred. 8. Baste with any remaining marinade during grilling for extra flavor. 9. Serve hot with grilled tomatoes and steamed rice.' WHERE id = 5217 AND source_id = 'ai-iranian-005';
-- UPDATE public.recipes SET instructions = 'Preheat the broiler or BBQ grill. In a low, flat dish stir together the  lemon juice, oil and Lemon Pepper Seasoning Mix. Add the chicken breasts,  and marinate in the refrigerator for 30 to 45 minutes. Grill over hot  coals or broil for 4 minutes on each side, or until done. Serve hot or at  room temperature.   - - - - - - - - - - - - - - - - - -' WHERE id = 1387 AND source_id = 'foodcom-1591';
-- UPDATE public.recipes SET instructions = 'In a heavy saucepan, combine sugar, cornstarch, lemon rind, lemon juice and  egg yolks and milk. Cook  on medium heat until thick, stirring constantly. Add   butter  and let mixture cool to room temperature.  Stir in sour cream and pour  filling  into pie shell. Cover with whipped cream. Store in refrigerator. "From Simple Meals (Lively50)"                                     - - - - - - - - - - - - - - - - - -' WHERE id = 1567 AND source_id = 'foodcom-2387';
-- UPDATE public.recipes SET instructions = 'Measure carefully, placing all ingredients except cornmeal in bread machine pan in order specified by owner manual. Program dough cycle setting; Press start. When dough is finished, remove dough from bread machine and let it rest 2 - 3 minutes. Pat and gently stretch dough from edges until dough seems to not stretch anymore.  Let rest 2-3 minutes more.  Continue patting and stretching until dough is 12 - 14 inches in diameter. Spray 12-14 inch pizza pan with cooking spray; Sprinkle with cornmeal, if desired. Press dough into pan; Cover with towel and let stand in warm place for about 10 minutes  ***  I have added toppings with the dough from here and baked and it''s great! But the recipe continues on -- *** Position oven rack in lowest position; Preheat oven at 500°F Prick crust with fork at 2 inch intervals, Bake 4 - 5 minutes or until top is dry but not yet golden. Remove from oven. Follow topping and baking directions for individual recipes. Makes 1 thick 12-inch crust or 1 medium-thick 14 inch crust. *** I''ve also been known to add garlic to this recipe.*** Enjoy!' WHERE id = 1666 AND source_id = 'foodcom-2611';
--
-- -- Restore HTML entity on 643:
-- UPDATE public.recipes SET ingredient_lines = array_replace(ingredient_lines, '3 DOLE Banana', '3 DOLE&reg; Banana') WHERE id = 643 AND source_id = 'foodcom-142';
-- COMMIT;
