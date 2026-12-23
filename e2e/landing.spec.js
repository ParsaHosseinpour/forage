import { test, expect } from './support/test'

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('demo stickers re-rank recipes', async ({ page }) => {
    await page.goto('/')

    const recipes = page.locator('ul[aria-live="polite"] li')
    await expect(recipes.first()).toContainText('Shakshuka with feta')

    const stickers = page.getByRole('group', { name: 'Ingredients in the fridge' })
    for (const name of ['Chicken', 'Yogurt', 'Lemon', 'Garlic']) {
      const btn = stickers.getByRole('button', { name, exact: true })
      await btn.click()
      await expect(btn).toHaveAttribute('aria-pressed', 'true')
    }

    await expect(recipes.first()).toContainText('Yogurt chicken with rice')
    await expect(recipes.first()).toContainText('Everything is in your fridge')
  })

  test('"Start your fridge" opens /login?mode=signup', async ({ page }) => {
    await page.goto('/')

    await page.getByRole('link', { name: 'Start your fridge' }).first().click()
    await expect(page).toHaveURL(/\/login\?mode=signup$/)
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  })

  test('signed-out /fridge redirects to /login', async ({ page }) => {
    await page.goto('/fridge')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('password show/hide toggles input type', async ({ page }) => {
    await page.goto('/login')

    const password = page.locator('#password')
    await password.fill('secret123')
    await expect(password).toHaveAttribute('type', 'password')

    const showBtn = page.getByRole('button', { name: 'Show password' })
    await showBtn.click()
    await expect(password).toHaveAttribute('type', 'text')

    const hideBtn = page.getByRole('button', { name: 'Hide password' })
    await expect(hideBtn).toHaveAttribute('aria-pressed', 'true')
    await hideBtn.click()
    await expect(password).toHaveAttribute('type', 'password')
    await expect(page.getByRole('button', { name: 'Show password' })).toHaveAttribute('aria-pressed', 'false')
  })
})

test.describe('signed in', () => {
  test('/ redirects to /fridge', async ({ page }) => {
    await page.goto('/')

    await expect(page).toHaveURL(/\/fridge$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Fridge' })).toBeVisible()
  })
})
