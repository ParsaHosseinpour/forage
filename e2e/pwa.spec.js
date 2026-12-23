import { test, expect, goOffline, goOnline } from './support/test'
import { SUPABASE_URL } from './support/backend'

test.use({ serviceWorkers: 'allow' })

test('manifest, icons, active worker, precached shell, no Supabase cached, and installable', async ({ page, context, backend }) => {
  await page.goto('/fridge')
  await expect(page.getByRole('button', { name: /^Eggs,/ })).toBeVisible()
  await expect.poll(() => backend.requests('GET', 'profiles').length).toBeGreaterThanOrEqual(1)

  // Wait for service worker to finish installing and activating.
  await expect.poll(() => page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    return { state: reg.active?.state, scriptURL: reg.active?.scriptURL }
  })).toEqual({ state: 'activated', scriptURL: expect.stringMatching(/\/sw\.js$/) })

  // Manifest and every listed icon must load cleanly.
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(manifestHref).toBeTruthy()
  const manifestRes = await page.request.get(new URL(manifestHref, page.url()).href)
  expect(manifestRes.status()).toBe(200)
  const manifest = await manifestRes.json()
  expect(manifest.name).toBe('Forage')
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.length).toBeGreaterThanOrEqual(3)

  for (const icon of manifest.icons) {
    const iconRes = await page.request.get(new URL(icon.src, page.url()).href)
    expect(iconRes.status(), `icon ${icon.src}`).toBe(200)
    expect(iconRes.headers()['content-type']).toContain('image/png')
  }

  // App shell must be precached and no Supabase URL may appear in any cache.
  const cachedUrls = await page.evaluate(async () => {
    const urls = []
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      const keys = await cache.keys()
      urls.push(...keys.map(r => r.url))
    }
    return urls
  })
  const pathnames = cachedUrls.map(u => new URL(u).pathname)
  expect(pathnames.some(p => p === '/index.html')).toBe(true)
  expect(pathnames.some(p => p.endsWith('.js'))).toBe(true)
  expect(pathnames.some(p => p.endsWith('.css'))).toBe(true)
  expect(pathnames.some(p => p === '/manifest.webmanifest')).toBe(true)

  const supabaseHost = new URL(SUPABASE_URL).hostname
  expect(cachedUrls.filter(u => u.includes(SUPABASE_URL) || u.includes(supabaseHost))).toEqual([])

  // Installability check via CDP (headless/incognito may only report in-incognito).
  const cdp = await context.newCDPSession(page)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  expect(installabilityErrors.every(e => e.errorId === 'in-incognito')).toBe(true)
})

test('offline reload shows saved fridge copy, keeps queued changes, and syncs on reconnect', async ({ page, context, backend }) => {
  await page.goto('/fridge')
  await expect(page.getByRole('button', { name: /^Eggs,/ })).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)

  // registerType: 'prompt' does not claim existing clients until the next load.
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload()
  }
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await expect(page.getByRole('button', { name: /^Eggs,/ })).toBeVisible()
  await expect.poll(() => backend.requests('GET', 'profiles').length).toBeGreaterThanOrEqual(1)
  await expect.poll(() => page.evaluate(() => Boolean(
    localStorage.getItem('forage:v1:u1:cache:fridge') && localStorage.getItem('forage:v1:u1:cache:pantry'),
  ))).toBe(true)

  await goOffline(context, backend)

  await page.getByRole('button', { name: 'Add ingredient' }).first().click()
  const form = page.locator('form')
  await form.locator('#ing-name').fill('Basil')
  await form.locator('#ing-qty').fill('1')
  await form.locator('#ing-unit').selectOption('bunch')
  await form.getByRole('button', { name: 'Add ingredient' }).click()
  await expect(form.getByRole('status')).toContainText('Added Basil.')
  await form.getByRole('button', { name: 'Done' }).click()

  await expect(page.getByRole('button', { name: /^Basil,/ })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '1 change will sync' })).toBeVisible()

  await page.reload()

  await expect(page.getByRole('heading', { level: 1, name: 'Fridge' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Eggs,/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Tomatoes,/ })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Showing the copy saved' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Basil,/ })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '1 change will sync' })).toBeVisible()

  await goOnline(context, backend)

  await expect(page.getByRole('alert').filter({ hasText: '1 offline change synced.' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Showing the copy saved' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Basil,/ })).toBeVisible()

  const posts = backend.requests('POST', 'fridge_items')
  expect(posts).toHaveLength(1)
  const row = Array.isArray(posts[0].body) ? posts[0].body[0] : posts[0].body
  expect(row.name).toBe('Basil')
})
