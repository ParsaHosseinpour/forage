import { test, expect } from './support/test'

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('landing footer opens /privacy with account deletion retention info', async ({ page }) => {
    await page.goto('/')

    const footer = page.locator('footer')
    await expect(footer.getByRole('button', { name: 'Cookie settings' })).toBeVisible()
    await footer.getByRole('link', { name: 'Privacy' }).click()

    await expect(page).toHaveURL(/\/privacy$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible()
    await expect(page.getByText(/up to 30 days/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Manage cookie settings' })).toBeVisible()
  })

  test('cookie settings dialog toggles preferences, Escape closes it, and Essential only persists', async ({ page }) => {
    await page.goto('/')

    const banner = page.getByRole('region', { name: 'Cookie and storage choices' })
    await expect(banner).toBeVisible()

    const settingsBtn = banner.getByRole('button', { name: 'Cookie settings' })
    await settingsBtn.click()

    const dialog = page.getByRole('dialog', { name: 'Cookie and storage settings' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Always on')).toBeVisible()
    await expect(dialog.getByRole('switch', { name: 'Offline fridge storage' })).toHaveAttribute('aria-checked', 'true')
    await expect(dialog.getByRole('switch', { name: 'Google Fonts' })).toHaveAttribute('aria-checked', 'true')

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await banner.getByRole('button', { name: 'Essential only' }).click()
    await expect(banner).toBeHidden()
    await expect(page.locator('#forage-google-fonts')).toHaveCount(0)

    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('forage:v1:consent')))
    expect(saved).toMatchObject({ necessary: true, offlineStorage: false, externalFonts: false })

    // Reloading respects the choice: banner stays hidden and Google Fonts are not requested.
    await page.reload()
    await expect(banner).toBeHidden()
    await expect(page.locator('#forage-google-fonts')).toHaveCount(0)

    // Re-opening from the footer and clicking Accept all restores Google Fonts.
    await page.locator('footer').getByRole('button', { name: 'Cookie settings' }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Accept all' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('#forage-google-fonts')).toHaveCount(1)
  })
})

test.describe('signed in', () => {
  test('Essential only clears cached fridge data and Profile links to /privacy', async ({ page, backend }) => {
    await page.goto('/fridge')
    await expect(page.getByRole('button', { name: /^Eggs,/ })).toBeVisible()
    await expect.poll(() => backend.requests('GET', 'profiles').length).toBeGreaterThanOrEqual(1)
    await expect.poll(() => page.evaluate(() => Boolean(localStorage.getItem('forage:v1:u1:cache:fridge')))).toBe(true)

    const banner = page.getByRole('region', { name: 'Cookie and storage choices' })
    await banner.getByRole('button', { name: 'Essential only' }).click()
    await expect(banner).toBeHidden()

    expect(await page.evaluate(() => localStorage.getItem('forage:v1:u1:cache:fridge'))).toBeNull()
    expect(await page.evaluate(() => localStorage.getItem('forage:v1:u1:cache:pantry'))).toBeNull()

    await page.goto('/profile')
    await expect(page.getByRole('button', { name: 'Cookie settings' })).toBeVisible()
    await page.getByRole('link', { name: 'Privacy policy' }).first().click()
    await expect(page).toHaveURL(/\/privacy$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible()
  })
})
