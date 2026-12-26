import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

function inlineMainCss() {
  return {
    name: 'inline-main-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html']
      if (!htmlAsset || htmlAsset.type !== 'asset') return
      let html = String(htmlAsset.source)
      const cssRe = /<link\s+rel="stylesheet"[^>]*href="\/(assets\/[^"]+\.css)"[^>]*\/?>/gi
      html = html.replace(cssRe, (match, fileName) => {
        const cssAsset = bundle[fileName]
        if (!cssAsset || cssAsset.type !== 'asset') return match
        const css = String(cssAsset.source)
        // Keep bundle[fileName] emitted so Vite's __vitePreload CSS dependency
        // map for lazy chunks never 404s or throws offline (and Workbox precaches it).
        return `<style>${css}</style>`
      })
      htmlAsset.source = html
    },
  }
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    inlineMainCss(),
    VitePWA({
      // A new version is announced with an "Update ready" toast instead of
      // silently swapping code under someone who is mid-task.
      registerType: 'prompt',
      injectRegister: false,            // registered from React (PwaUpdater)
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Forage',
        short_name: 'Forage',
        description: 'Log what is in your fridge and find recipes you can cook with it.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#FFD23F',
        background_color: '#FAFAF7',
        lang: 'en',
        categories: ['food', 'lifestyle', 'utilities'],
        icons: [
          { src: '/icon-192.png',          sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png',          sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Fridge',  url: '/fridge',   icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Recipes', url: '/recipes',  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Saved',   url: '/saved',    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Planner', url: '/schedule', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
        screenshots: [
          {
            src: '/screenshots/mobile-home.png',
            sizes: '824x1648',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Tap what is in your fridge to see recipes you can cook tonight',
          },
          {
            src: '/screenshots/mobile-fridge.png',
            sizes: '824x1648',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Track fridge ingredients, quantities, and pantry staples offline',
          },
          {
            src: '/screenshots/desktop-home.png',
            sizes: '1280x720',
            type: 'image/png',
            form_factor: 'wide',
            label: 'Interactive fridge demo ranking matching recipes live',
          },
          {
            src: '/screenshots/desktop-fridge.png',
            sizes: '1280x720',
            type: 'image/png',
            form_factor: 'wide',
            label: 'Organized fridge inventory grouped by produce, dairy, protein, and grains',
          },
        ],
      },
      workbox: {
        // The app shell (HTML, JS, CSS, icons) is precached so the site opens offline.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        globIgnores: ['google266b18e530018546.html', 'screenshots/**', 'wasm/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/llms\.txt$/,
          /^\/sitemap\.xml$/,
          /^\/robots\.txt$/,
          /^\/google266b18e530018546\.html$/,
          /^\/wasm\//,
          /^\/assets\//,
          /^\/_vercel\//,
          /^\/api\//,
          /^\/\.well-known\//,
        ],
        cleanupOutdatedCaches: true,
        // Deliberately NOT cached: Supabase API and auth responses (stale or
        // per-user data is worse than none) and recipe photos from other
        // hosts (opaque responses are costly to store).
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css' },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-files',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
  },
})
