import { test, expect } from './support/test'

test.beforeEach(async ({ page, backend }) => {
  await page.goto('/fridge')
  await expect(page.getByRole('button', { name: /^Eggs,/ })).toBeVisible()
  await expect.poll(() => backend.requests('GET', 'profiles').length).toBeGreaterThanOrEqual(1)
})

test('groups categories in order and sorts items alphabetically', async ({ page }) => {
  const headings = await page.locator('section[aria-labelledby^="fridge-"] h2').allTextContents()
  expect(headings).toEqual(['Produce', 'Dairy', 'Protein', 'Grains', 'Staples'])

  const produce = await page.locator('section[aria-labelledby="fridge-produce"] li button > span:first-child').allTextContents()
  expect(produce).toEqual(['Red onion', 'Spinach', 'Tomatoes'])

  const dairy = await page.locator('section[aria-labelledby="fridge-dairy"] li button > span:first-child').allTextContents()
  expect(dairy).toEqual(['Feta', 'Greek yogurt'])
})

test('search filters items and offers Add for missing search term', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Find in the fridge' })
  await search.fill('cardamom')

  await expect(page.getByText('Nothing matches “cardamom”.')).toBeVisible()
  await page.getByRole('button', { name: 'Add “cardamom”' }).click()

  const nameInput = page.locator('#ing-name')
  await expect(nameInput).toHaveValue('cardamom')
  await page.locator('form').getByRole('button', { name: 'Add ingredient' }).click()
  await page.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(page.getByRole('button', { name: /^cardamom\./i })).toBeVisible()
})

test('edit updates item quantity and persists to backend', async ({ page, backend }) => {
  await page.getByRole('button', { name: /^Eggs, 6\./ }).click()

  const dialog = page.getByRole('dialog', { name: 'Edit Eggs' })
  await expect(dialog).toBeVisible()
  await dialog.locator('#sheet-qty').fill('12')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: /^Eggs, 12\./ })).toBeVisible()
  expect(backend.requests('PATCH', 'fridge_items')).toHaveLength(1)
  expect(backend.requests('PATCH', 'fridge_items')[0].query).toContain('id=eq.f-eggs')
})

test('Escape closes edit sheet and returns focus to the item row', async ({ page }) => {
  const fetaBtn = page.getByRole('button', { name: /^Feta,/ })
  await fetaBtn.click()

  const dialog = page.getByRole('dialog', { name: 'Edit Feta' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')

  await expect(dialog).toBeHidden()
  await expect(fetaBtn).toBeFocused()
})

test('remove with Undo restores the item and sends no DELETE', async ({ page, backend }) => {
  await page.getByRole('button', { name: /^Feta,/ }).click()
  await page.getByRole('dialog', { name: 'Edit Feta' }).getByRole('button', { name: 'Remove' }).click()

  await expect(page.getByRole('button', { name: /^Feta,/ })).toBeHidden()
  await expect(page.getByText('Feta removed')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()

  await expect(page.getByRole('button', { name: /^Feta,/ })).toBeVisible()
  await page.waitForTimeout(6500)
  expect(backend.requests('DELETE', 'fridge_items')).toHaveLength(0)
})

test('remove sends DELETE after 6 seconds when not undone', async ({ page, backend }) => {
  await page.getByRole('button', { name: /^Spinach,/ }).click()
  await page.getByRole('dialog', { name: 'Edit Spinach' }).getByRole('button', { name: 'Remove' }).click()

  await expect(page.getByRole('button', { name: /^Spinach,/ })).toBeHidden()
  expect(backend.requests('DELETE', 'fridge_items')).toHaveLength(0)

  await expect.poll(() => backend.requests('DELETE', 'fridge_items').length, { timeout: 9000 }).toBe(1)
  expect(backend.requests('DELETE', 'fridge_items')[0].query).toContain('id=eq.f-spinach')
})

test('add form stays open and ready for the next ingredient', async ({ page }) => {
  await page.locator('button', { hasText: 'Add ingredient' }).first().click()

  const form = page.locator('form')
  const nameInput = form.locator('#ing-name')
  await nameInput.fill('Carrots')
  await form.locator('#ing-qty').fill('3')
  await form.getByRole('button', { name: 'Add ingredient' }).click()

  await expect(form.getByRole('status')).toHaveText('Added Carrots. Add another, or press Done.')
  await expect(nameInput).toHaveValue('')
  await expect(nameInput).toBeFocused()
  await expect(form.getByRole('button', { name: 'Done' })).toBeVisible()

  await nameInput.fill('Celery')
  await form.getByRole('button', { name: 'Add ingredient' }).click()
  await expect(form.getByRole('status')).toHaveText('Added Celery. Add another, or press Done.')

  await form.getByRole('button', { name: 'Done' }).click()
  await expect(form).toBeHidden()
  await expect(page.getByRole('button', { name: /^Carrots,/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Celery\./ })).toBeVisible()
})

test('toggles pantry staples on and off', async ({ page, backend }) => {
  const staples = page.locator('section[aria-labelledby="fridge-staples"]')
  const salt = staples.getByRole('button', { name: /^salt\./i })

  await expect(salt).toHaveAttribute('aria-pressed', 'false')
  await salt.click()

  await expect(salt).toHaveAttribute('aria-pressed', 'true')
  await expect(staples).toContainText('1 of 16 on')
  await expect.poll(() => backend.requests('PATCH', 'profiles').length).toBe(1)
  expect(backend.requests('PATCH', 'profiles')[0].body).toEqual({ pantry_staples: ['salt'] })

  await salt.click()
  await expect(salt).toHaveAttribute('aria-pressed', 'false')
  await expect(staples).toContainText('0 of 16 on')
})

test('Find recipes navigates to /recipes', async ({ page }) => {
  await page.getByRole('button', { name: 'Find recipes' }).click()

  await expect(page).toHaveURL(/\/recipes$/)
  await expect(page.getByText('Shakshuka with feta')).toBeVisible()
})
