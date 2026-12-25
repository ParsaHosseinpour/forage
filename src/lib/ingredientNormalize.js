/**
 * Forage — Ingredient name normalization
 *
 * Extracted into its own zero-dependency module so both recipeDb.js
 * (search/sort), recipeUtils.js (weighted match %), cookUtils.js, and
 * api/ serverless functions can import it without circular imports.
 *
 * Mirrors the Postgres normalize_ingredient() function so match
 * percentages stay consistent between the DB query and the UI display.
 */

const LEADING_ADJECTIVES = /^\s*(to taste|a pinch of|pinch of|dash of|splash of|drizzle of|freshly|fresh|dried|frozen|organic|raw|cooked|large|small|medium|big|ripe|whole|chopped|sliced|diced|minced|grated|crushed|ground|shredded|peeled|seeded|cored|trimmed|canned|tinned|boneless|skinless|lean|extra virgin|extra|virgin|all purpose|plain|self raising|self rising|unsalted|salted|fine|coarse|flat leaf|roughly|finely|thinly|thickly|coarsely|lightly|smoked|roasted|toasted|softened|melted|beaten|whisked|warm|cold|hot|room temperature|high heat|and)\s+/gi

export function normalizeIngredient(name) {
  if (!name) return ''
  let n = String(name)
    .toLowerCase()
    .replace(/[-‐‑–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  let prev
  do {
    prev = n
    n = n.replace(LEADING_ADJECTIVES, '')
  } while (n !== prev)
  n = n.replace(/tomatoes$/, 'tomato')
  n = n.replace(/potatoes$/, 'potato')
  n = n.replace(/berries$/,  'berry')
  n = n.replace(/chillies$/, 'chilli')
  n = n.replace(/leaves$/,   'leaf')
  // Simple plural: strip trailing s when stem >= 4 chars and not already ending in ss or us
  if (n.length >= 4 && n.endsWith('s') && !n.endsWith('ss') && !n.endsWith('us')) {
    n = n.slice(0, -1)
  }
  return n.trim()
}
