import { test, expect } from './support/test'

function makeManyRecipes(count) {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1
    return {
      id: `r-${n}`,
      title: `Test Dish #${n}`,
      image: `https://images.example.test/dish-${n}.svg`,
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

test('puts full matches first (even from later pages) and hides recipes without images', async ({ page, backend }) => {
  const partial = Array.from({ length: 24 }, (_, i) => ({
    id: `p-${i + 1}`,
    title: `Partial Dish #${i + 1}`,
    image: `https://images.example.test/partial-${i + 1}.svg`,
    readyInMinutes: 25,
    servings: 2,
    diets: [],
    ingredient_lines: ['2 eggs', '1 chicken', '1 carrot', '1 celery'],
  }))
  const noImage = {
    id: 'no-img',
    title: 'Invisible Imageless Match',
    image: null,
    readyInMinutes: 15,
    servings: 2,
    diets: [],
    ingredient_lines: ['2 eggs', '2 tomatoes'],
  }
  const fullMatchOnPage2 = {
    id: 'full-1',
    title: 'Perfect Eggs and Tomatoes',
    image: 'https://images.example.test/full-1.svg',
    readyInMinutes: 15,
    servings: 2,
    diets: [],
    ingredient_lines: ['2 eggs, lightly beaten', '2 tomatoes, chopped'],
  }

  backend.recipes = [noImage, ...partial, fullMatchOnPage2]
  await page.goto('/recipes')

  const cards = page.locator('article')
  await expect(cards.first()).toBeVisible()

  // Imageless recipe must never appear even though it is a full match.
  await expect(page.getByText('Invisible Imageless Match')).toHaveCount(0)

  // Loading page 2 pulls in the full match, which must jump ahead of all partial dishes.
  await expect(page.getByText('Perfect Eggs and Tomatoes')).toBeVisible()
  await expect(cards.first()).toContainText('Perfect Eggs and Tomatoes')
  await expect(cards.first()).toContainText('Everything is in your fridge')
})
