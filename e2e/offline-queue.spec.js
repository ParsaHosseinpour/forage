import { test, expect, goOffline, goOnline } from './support/test'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function loadFridgeOnline(page, backend) {
  await page.goto('/fridge')
  await expect(page.getByRole('button', { name: /^Eggs,/ })).toBeVisible()
  await expect.poll(() => backend.requests('GET', 'fridge_items').length).toBeGreaterThanOrEqual(1)
  await expect.poll(() => backend.requests('GET', 'profiles').length).toBeGreaterThanOrEqual(1)
  await expect.poll(() => page.evaluate(() => Boolean(
    localStorage.getItem('forage:v1:u1:cache:fridge') && localStorage.getItem('forage:v1:u1:cache:pantry'),
  ))).toBe(true)
}

async function addIngredient(page, { name, quantity, unit, category }) {
  await page.getByRole('button', { name: 'Add ingredient' }).first().click()
  const form = page.locator('form')
  await form.locator('#ing-name').fill(name)
  if (quantity != null) await form.locator('#ing-qty').fill(String(quantity))
  if (unit != null) await form.locator('#ing-unit').selectOption(unit)
  if (category != null) await form.locator('#ing-cat').selectOption(category)
  await form.getByRole('button', { name: 'Add ingredient' }).click()
  await expect(form.getByRole('status')).toContainText(`Added ${name}.`)
  await form.getByRole('button', { name: 'Done' }).click()
}

test('queues add, edit and staple offline and replays them with the browser-made UUID', async ({ page, context, backend }) => {
  await loadFridgeOnline(page, backend)
  await goOffline(context, backend)

  await addIngredient(page, { name: 'Coriander', quantity: 1, unit: 'bunch', category: 'produce' })

  const outbox = await page.evaluate(() => JSON.parse(localStorage.getItem('forage:v1:u1:outbox') || '[]'))
  const insertOp = outbox.find(op => op.type === 'fridge/insert' && op.row?.name === 'Coriander')
  expect(insertOp).toBeTruthy()
  expect(insertOp.id).toMatch(UUID_RE)

  await page.getByRole('button', { name: /^Eggs, 6\./ }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit Eggs' })
  await dialog.locator('#sheet-qty').fill('12')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  await page.locator('section[aria-labelledby="fridge-staples"]').getByRole('button', { name: /^olive oil\./i }).click()

  await expect(page.getByRole('status').filter({ hasText: '3 changes will sync' })).toBeVisible()

  await goOnline(context, backend)

  await expect(page.getByRole('alert').filter({ hasText: '3 offline changes synced.' })).toBeVisible()

  const posts = backend.requests('POST', 'fridge_items')
  expect(posts).toHaveLength(1)
  const postedRow = Array.isArray(posts[0].body) ? posts[0].body[0] : posts[0].body
  expect(postedRow.id).toBe(insertOp.id)
  expect(postedRow.name).toBe('Coriander')

  const patches = backend.requests('PATCH', 'fridge_items')
  expect(patches).toHaveLength(1)
  expect(patches[0].query).toContain('id=eq.f-eggs')
  expect(patches[0].body.quantity).toBe('12')

  const pantryPatches = backend.requests('PATCH', 'profiles')
  expect(pantryPatches).toHaveLength(1)
  expect(pantryPatches[0].body).toEqual({ pantry_staples: ['olive oil'] })
})

test('adding then removing an item offline sends nothing on reconnect', async ({ page, context, backend }) => {
  await loadFridgeOnline(page, backend)
  await goOffline(context, backend)
  const callsBefore = backend.calls.length

  await addIngredient(page, { name: 'Mint', quantity: 1, unit: 'bunch', category: 'produce' })
  await expect(page.getByRole('status').filter({ hasText: '1 change will sync' })).toBeVisible()

  await page.getByRole('button', { name: /^Mint,/ }).click()
  await page.getByRole('dialog', { name: 'Edit Mint' }).getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('button', { name: /^Mint,/ })).toBeHidden()

  await expect.poll(
    () => page.evaluate(() => localStorage.getItem('forage:v1:u1:outbox')),
    { timeout: 9000 },
  ).toBeNull()
  await expect(page.getByRole('status').filter({ hasText: 'will sync' })).toHaveCount(0)

  const getsBefore = backend.requests('GET', 'fridge_items').length
  await goOnline(context, backend)
  await expect.poll(() => backend.requests('GET', 'fridge_items').length).toBeGreaterThan(getsBefore)

  const writes = backend.calls
    .slice(callsBefore)
    .filter(c => c.table === 'fridge_items' && ['POST', 'PATCH', 'DELETE'].includes(c.method))
  expect(writes).toHaveLength(0)
  await expect(page.getByRole('button', { name: /^Mint,/ })).toHaveCount(0)
})

test('merging an existing item offline creates no duplicate row', async ({ page, context, backend }) => {
  await loadFridgeOnline(page, backend)
  await goOffline(context, backend)

  await addIngredient(page, { name: 'Spinach', quantity: 100, unit: 'g', category: 'produce' })

  const spinachBtns = page.getByRole('button', { name: /^Spinach,/ })
  await expect(spinachBtns).toHaveCount(1)
  await expect(spinachBtns).toHaveAccessibleName(/300 g/)

  await goOnline(context, backend)
  await expect(page.getByRole('alert').filter({ hasText: '1 offline change synced.' })).toBeVisible()

  expect(backend.requests('POST', 'fridge_items')).toHaveLength(0)
  const patches = backend.requests('PATCH', 'fridge_items')
  expect(patches).toHaveLength(1)
  expect(patches[0].query).toContain('id=eq.f-spinach')
  expect(patches[0].body).toMatchObject({ quantity: 300, unit: 'g' })
  expect(backend.fridge.filter(r => r.name.toLowerCase() === 'spinach')).toHaveLength(1)
})

test('History shows "You’re offline" when opened without a connection', async ({ page, context, backend }) => {
  await loadFridgeOnline(page, backend)
  await goOffline(context, backend)

  await page.getByRole('link', { name: 'History' }).first().click()
  await expect(page).toHaveURL(/\/history$/)
  await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible()
  await expect(page.getByText('Your cooking history can’t load until you’re back online.')).toBeVisible()
})
