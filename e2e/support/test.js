import { test as base, expect } from '@playwright/test'
import { createBackend, installBackend } from './backend'

/**
 * `backend` is the in-memory Supabase (change its data before the first
 * navigation, flip `backend.offline`, inspect `backend.calls`). The page is
 * signed in as a test user unless the test opts out with `test.use({ signedIn: false })`.
 */
export const test = base.extend({
  signedIn: [true, { option: true }],
  // auto: installed for every test, even ones that never mention `backend`.
  backend: [async ({ context, signedIn }, use) => {
    const backend = createBackend()
    await installBackend(context, backend, { signedIn })
    await use(backend)
  }, { auto: true }],
})

/** Take the app offline the way a real device does: the browser and the server both go dark. */
export async function goOffline(context, backend) {
  backend.offline = true
  await context.setOffline(true)
}
export async function goOnline(context, backend) {
  backend.offline = false
  await context.setOffline(false)
}

export { expect }
