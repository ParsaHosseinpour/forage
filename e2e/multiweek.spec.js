import { test, expect } from './support/test'
import { mondayISO } from './support/backend'

test('shopping list switches between 1, 2 and 4 weeks of planned meals', async ({ page }) => {
  await page.goto('/saved')

  const recipesTab = page.getByRole('tab', { name: /Saved recipes/ })
  const shoppingTab = page.getByRole('tab', { name: /Shopping list/ })
  await expect(recipesTab).toHaveAttribute('aria-selected', 'true')
  await shoppingTab.click()
  await expect(shoppingTab).toHaveAttribute('aria-selected', 'true')

  const planned = page.locator('section').filter({ hasText: ', planned for ' })
  await expect(planned).toHaveCount(4)

  await page.getByRole('button', { name: 'This week' }).click()
  await expect(planned).toHaveCount(3)

  await page.getByRole('button', { name: 'Next 4 weeks' }).click()
  await expect(planned).toHaveCount(5)

  await page.getByRole('button', { name: 'Next 2 weeks' }).click()
  await expect(planned).toHaveCount(4)
})

test('schedule dialog adds a meal three weeks ahead', async ({ page, backend }) => {
  await page.goto('/recipes')

  await page.getByRole('button', { name: 'View recipe: Shakshuka with feta' }).click()
  await page.getByRole('button', { name: 'Add to schedule' }).click()

  const dialog = page.getByRole('dialog', { name: 'Add to meal planner' })
  await expect(dialog).toBeVisible()

  const laterWeek = dialog.getByRole('button', { name: 'Later week' })
  await laterWeek.click()
  await laterWeek.click()
  await laterWeek.click()

  await dialog.getByRole('button', { name: 'We', exact: true }).click()
  await dialog.getByRole('button', { name: /dinner/i }).click()
  await dialog.getByRole('button', { name: 'Add to planner' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('alert').filter({ hasText: 'Shakshuka with feta added to dinner on Wed in 3 weeks.' })).toBeVisible()

  const posts = backend.requests('POST', 'meal_plan')
  expect(posts).toHaveLength(1)
  const inserted = Array.isArray(posts[0].body) ? posts[0].body[0] : posts[0].body
  expect(inserted).toMatchObject({
    week_start: mondayISO(3),
    slot_day: 2,
    slot_type: 'dinner',
    recipe_id: 'r1',
  })
})

test('Copy to next week adds 3 rows and a second press adds none', async ({ page, backend }) => {
  await page.goto('/schedule')
  await expect(page.getByText(/3 meals planned/)).toBeVisible()

  const copyBtn = page.getByRole('button', { name: 'Copy to next week' })
  await copyBtn.click()

  await expect(page.getByRole('alert').filter({ hasText: /Copied 3 meals to the week of/ })).toBeVisible()
  const posts = backend.requests('POST', 'meal_plan')
  expect(posts).toHaveLength(1)
  expect(posts[0].body).toHaveLength(3)
  expect(posts[0].body.every(r => r.week_start === mondayISO(1))).toBe(true)

  await copyBtn.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Next week already has these meals.' })).toBeVisible()
  expect(backend.requests('POST', 'meal_plan')).toHaveLength(1)
})
