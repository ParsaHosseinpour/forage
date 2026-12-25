-- ============================================================
--  Forage – Step 31 Migration: Hide Known-Broken Audit Backlog
-- ============================================================
-- Applied live to Forage (vgwtbfnccxiaplhhhzqd) on 2026-12-25.
-- Hides 52 Food.com rows (quality_score = 0) with missing hero
-- ingredients, missing eggs/milk, unusable missing bulk units,
-- or severe unverified outliers (incl. 1666 and 1699) so users
-- do not hit broken recipes at launch. Restore individually
-- after verifying against original Food.com source pages.

BEGIN;

UPDATE public.recipes
SET quality_score = 0
WHERE id IN (643, 678, 712, 716, 720, 721, 723, 731, 767, 781, 811, 813, 835, 845, 846, 847, 854, 855, 864, 876, 906, 947, 1017, 1064, 1182, 1232, 1235, 1252, 1266, 1270, 1272, 1321, 1330, 1384, 1394, 1426, 1431, 1437, 1442, 1481, 1514, 1567, 1585, 1586, 1591, 1596, 1601, 1651, 1666, 1670, 1672, 1699)
  AND source = 'foodcom';

COMMIT;

-- ============================================================
--  DOWN / ROLLBACK (exact pre-edit quality_score values)
-- ============================================================
-- BEGIN;
-- UPDATE public.recipes SET quality_score = 1 WHERE id IN (731, 1266, 1321, 1431) AND source = 'foodcom';
-- UPDATE public.recipes SET quality_score = 2 WHERE id IN (643, 678, 712, 716, 720, 721, 723, 767, 781, 811, 813, 835, 845, 846, 847, 854, 855, 864, 876, 906, 947, 1017, 1064, 1182, 1232, 1235, 1252, 1270, 1272, 1330, 1384, 1394, 1426, 1437, 1442, 1481, 1514, 1567, 1585, 1586, 1591, 1596, 1601, 1651, 1666, 1670, 1672, 1699) AND source = 'foodcom';
-- COMMIT;
