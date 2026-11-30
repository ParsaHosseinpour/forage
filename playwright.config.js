import { defineConfig, devices } from '@playwright/test'

// End-to-end tests run against the production build (npm run build), which is
// what ships. Supabase is replaced by an in-memory mock (e2e/support/backend.js),
// so no network or account is needed.
//
//   npm run test:e2e
//
// If Playwright's own browser is not installed, point at any Chromium:
//   PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome npm run test:e2e
const chromium = process.env.PLAYWRIGHT_CHROMIUM_PATH

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1280, height: 800 },
    // The service worker is switched on only in e2e/pwa.spec.js.
    serviceWorkers: 'block',
    launchOptions: chromium ? { executablePath: chromium, args: ['--no-sandbox'] } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } }],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
