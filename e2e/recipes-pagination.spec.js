import { test, expect } from './support/test'

function makeManyRecipes(count) {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1
    return {
      id: `r-${n}`,
      title: `Test Dish #${n}`,
      image: null,
      readyInMinutes: 25,
      servings: 2,
      diets: [],
      usedIngredients: [{ name: 'eggs' }],
      missedIngredients: [],
      usedIngredientCount: 1,
      missedIngredientCount: 0,
      extendedIngredients: [
        { name: 'eggs', original: '2 eggs', amount: 2, unit: '' },
        { name: 'tomatoes', original: '2 tomatoes', amount: 2, unit: '' },
      ],
      analyzedInstructions: [{ steps: [{ number: 1, step: 'Cook it.', equipment: [] }] }],
    }
  })
}

test('loads past 20 recipes across pages with no duplicates', async ({ page, backend }) => {
  backend.recipes = makeManyRecipes(55)
  await page.goto('/recipes')

  const cards = page.locator('article')
  await expect(cards.first()).toBeVisible()

  // Initial load shows 24 recipes (balanced 3-column grid), not capped at 20.
  await expect(page.getByText('Showing 24 recipes')).toBeVisible()
  await expect(cards).toHaveCount(24)

  // Scroll down to trigger auto-loading (or click Show more if visible) for page 2 (48) and page 3 (55).
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(cards).toHaveCount(48, { timeout: 10_000 })

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(cards).toHaveCount(55, { timeout: 10_000 })

  await expect(page.getByText('That’s all 55 matching recipes.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Back to top' })).toBeVisible()

  // Ensure every rendered recipe card is unique (zero duplicates across pages).
  const labels = await page.locator('article button[aria-label^="View recipe:"]').evaluateAll(
    els => els.map(el => el.getAttribute('aria-label')),
  )
  expect(new Set(labels).size).toBe(55)
})
