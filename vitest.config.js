import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Unit and component tests. The PWA plugin is deliberately left out of this
// config; it only matters for production builds.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'virtual:pwa-register/react': new URL('./src/test/pwaRegisterStub.js', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}', 'api/**/*.test.js'],
    css: false,
  },
})
