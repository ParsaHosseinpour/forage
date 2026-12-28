# Forage: Fridge-to-Table Recipe App

Log what's in your fridge, find recipes you can actually cook with it, close the loop by deducting what you used, and keep a running history of every meal. Zero-cost and self-hosted: no external recipe API, no daily rate limits.

**Live:** https://forages.cv

[![Forage Status](https://pingjar.vercel.app/api/badge/forage)](https://pingjar.vercel.app/status/forage)

![Forage launch preview — smart paste with expiry dates, global recipe search, hands-free Cook mode, shopping to fridge, and meal planning](docs/forage-launch.gif)

---

## What it does

- **Landing page.** Signed-out visitors land on a public front page at `/` with a live demo: tap ingredients on and off and watch recipes re-rank. Sign in and sign up live at `/login`.
- **Fridge.** An organised text index: categories (produce, dairy, protein, grains, pantry, frozen) down the left, ingredients in columns with quantities on the right, alphabetical within each category. Optional expiry dates highlight items in a **Use soon** section and on matching recipe cards. Search filters the list; tap any ingredient to edit or remove it. Add ingredients one at a time (autocomplete fills unit and category) or paste a whole list at once ("500g chicken, 2 eggs, handful basil") and let it parse itself. Adding more of something you already have merges quantities instead of duplicating rows (keeping the earlier expiry date). The add form stays open so you can enter several in a row.
- **Pantry staples.** Switch on the always-on-hand basics (salt, oil, garlic, eggs...) once; they are silently included in every recipe match, shopping list and cook deduction without tracking quantities. They live as a checklist at the bottom of the Fridge page.
- **Recipe search.** Matches your fridge and pantry against our own 850+ recipe database (~60 ms with pre-normalized ingredients), weighted so recipes using more of what you have rank higher, and so a missing protein counts very differently from a missing pinch of spice. Includes title search, cuisine chips, a compact mobile **Filters** sheet (sort, cuisine, diet, cook time, servings, matching ingredients), prefetching and scroll-ahead pagination, and persistent scroll position across tab switches. Every recipe shows an ingredient bar, one segment per ingredient (filled = in your fridge, outlined = still to buy).
- **Recipe detail and sharing.** Ingredients split into "have" and "need to buy", a servings scaler that live-recalculates every quantity (proper fractions, not decimals), step-by-step instructions, automatic diet-tag allergen disclaimer, an in-app **Report a problem** form (no GitHub account required), and public shareable links at `/r/:id` (indexed via `sitemap.xml` and `robots.txt`).
- **Hands-free Cook mode.** Full-screen step-by-step cooking view with Screen Wake Lock, auto-detected countdown timers that keep running across steps (with chime + vibration alerts), a slide-over ingredient checklist, **Read aloud** with an **Auto-read** toggle (browser `speechSynthesis`), and opt-in **Voice commands** (`SpeechRecognition`: "next", "back", "repeat", "pause", "read") that automatically pause while reading aloud.
- **"I cooked this".** Deducts exactly what you used from your fridge. Handles unit mismatches (recipe says "2 chicken breasts", your fridge has "500g chicken breast": it estimates the conversion and lets you adjust it), then logs the meal to history.
- **Saved recipes and shopping list.** Heart a recipe to save it. The shopping list is built live from your saved recipes plus your planned meals, grouped by recipe, with anything you already have hidden by default. Tick off items you bought and send them straight back into your fridge in one tap (**Add checked to fridge**). Choose how far ahead it looks (this week, the next 2 weeks or the next 4); each planned meal says when it is planned, so the same recipe on two days stays two entries.
- **Buy missing ingredients.** Calm top action bar with an Instacart list preview modal (ready for the future `/api/instacart` hook), one-tap plain-text copy, a CA / US region toggle, and expandable single-item Instacart and Amazon links configured from one file (`src/lib/shoppingLinks.js`, plain non-affiliate links until tags are set).
- **Cooking history.** A timeline of everything you've cooked, taggable by meal type, rateable on a five-point scale, with a weekly summary and a "cook again" shortcut.
- **Weekly meal planner.** A 7-day grid with 4 slots per day and an in-page meal picker modal (`Saved`, `From fridge`, and live search across all 850+ visible recipes). Browse any week, schedule a recipe into any week up to 12 weeks ahead from the recipe page or planner, copy a week into the next one (meals already there are skipped), and cook straight from the plan (same deduction flow as the recipe page).
- **Profile and settings.** Display name, default servings and default diet (used as the starting filters on Recipes), store region (CA / US), password change, sign out, a 1-tap **Send feedback** button (GitHub Issues), and delete account (behind a type-your-email confirmation).
- **Barcode scanning.** Snap a barcode photo on the Fridge page (decoded locally with `zxing-wasm` — photos never leave your device) and look up product info through the authenticated `/api/barcode` proxy to [Open Food Facts](https://world.openfoodfacts.org/) (ODbL), backed by the shared `public.product_nutrition_cache` table.
- **AI agent access (MCP).** Stateless Streamable HTTP Model Context Protocol endpoint at `https://forages.cv/api/mcp` authenticated via Supabase Auth / OAuth 2.1 and enforced by Row Level Security.
- **Install and offline.** Forage is an installable web app: add it to your phone's home screen or your desktop and it opens in its own window. The app itself (pages, styles, fonts after the first visit) is cached, so it opens with no connection. Offline viewing and editing covers **fridge and pantry staples only**: your last saved copy stays visible with its timestamp, and changes are queued and synced when you reconnect (sign-out warns before discarding unsynced changes). Other pages still need a connection and show a clear offline message instead of an empty screen. When a new version is deployed, an "update ready" toast lets you reload at a good moment.
- **Everyday UX.** Removing a fridge item, history entry or planned meal shows an Undo toast before anything is deleted. Dialogs close on Escape and trap focus. The browser Back button closes an open recipe instead of leaving the page. Error boundaries wrap the app and each page so one broken screen cannot take the whole app down, and navigating away resets the error. Each page sets its own tab title.
- **Auth.** Google sign-in plus email sign-up, sign-in, forgot-password, and resend-confirmation flows, sent via Forage-branded HTML templates (`supabase/templates/`) over Resend custom SMTP (3,000 emails/month on the live project instead of Supabase's default 2/hour limit).
- **Privacy and cookie settings.** A public Privacy policy at `/privacy` explains what Forage stores, Cook Mode microphone and speech handling, third-party services (including Resend and cookieless Vercel Web Analytics & Speed Insights), immediate account deletion with temporary provider backup retention, and privacy rights. A cookie & storage banner and settings dialog let visitors control optional offline fridge storage and Google Fonts (no ad or tracking cookies).

---

## Companion app — Forage Check

**[Forage Check](https://check.forages.cv)** ([source on GitHub](https://github.com/ParsaHosseinpour/forage-check)) is our companion label-checking app for instant barcode scanning in the grocery aisle:

- **Instant label checks:** shows Nutri-Score, NOVA group, allergens, additives, and nutrition summaries from [Open Food Facts](https://world.openfoodfacts.org/) (ODbL).
- **One-tap Add to Forage:** shares the same Forage Supabase account and `public.fridge_items` table when you choose to add a scanned item to your fridge.
- **Shared nutrition cache:** both apps read and populate the same non-personal `public.product_nutrition_cache` table (30-day TTL for hits, 7-day TTL for misses, stale fallback on upstream errors) to cut duplicate API calls.
- **Private by default:** scan history and stats stay strictly in your browser (`localStorage`), with no ads, no trackers, and no third-party analytics. Informational only — always check the physical package for allergies and dietary needs.

---

## More open-source apps by Parsa Hosseinpour

- **[Forage](https://forages.cv)** ([GitHub](https://github.com/ParsaHosseinpour/forage)) — fridge-to-table recipe PWA (850+ verified recipes)
- **[Forage Check](https://check.forages.cv)** ([GitHub](https://github.com/ParsaHosseinpour/forage-check)) — label-checking companion PWA sharing Forage's Supabase project and fridge list
- **[PingJar](https://pingjar.vercel.app)** ([GitHub](https://github.com/ParsaHosseinpour/PingJar)) — standalone open-source uptime monitoring & public status pages (AGPL-3.0)

---

## Stack

| Layer | Tech |
|---|---|
| Frontend | React 19 + Vite 8 + Tailwind CSS v4 + React Router 7 + lucide-react |
| Backend | Supabase (Postgres + Auth + Row Level Security + RPC functions) |
| Recipe data | Self-hosted in our own `recipes` table, seeded from [TheMealDB](https://www.themealdb.com/) (free, ~320 recipes), [Food.com via Hugging Face](https://huggingface.co/datasets/AkashPS11/recipes_data_food.com) (MIT licensed, 522k+ recipes with real nutrition data), and 50 hand-validated Iranian recipes |
| Barcode data | [Open Food Facts](https://world.openfoodfacts.org/) API v3 ([ODbL](https://opendatacommons.org/licenses/odbl/)), proxied via `/api/barcode` and cached in the shared `public.product_nutrition_cache` table |
| AI / MCP | Remote stateless Streamable HTTP MCP server at `https://forages.cv/api/mcp` (`@modelcontextprotocol/sdk`, OAuth 2.1 + RLS) |
| PWA | `vite-plugin-pwa` (Workbox): web manifest, service worker, precached app shell |
| Testing | Vitest + Testing Library (unit & component tests), Playwright (end-to-end against the built app with a mock backend) |
| Hosting | Vercel, auto-deploys from `main` (cookieless Web Analytics & Speed Insights) |
| Type | Young Serif (headings) and Albert Sans (text), loaded from Google Fonts |
| Affiliate links | Instacart + Amazon search links, per ingredient, configurable |

No external recipe API is called at runtime. Recipe search runs entirely against our own Postgres table via a GIN-indexed RPC function.

---

## Design system

Warm produce colours on a neutral paper, and illustration instead of stock imagery.

- **Hues.** Tomato `#D8321F`, butter `#FFD23F`, spinach `#1E6B3E`, carrot `#F28A1E` and radish `#EA6A8E`, with a warm brown-black ink `#2B2118` on paper `#FAFAF7`. Each section owns one hue (`src/lib/hues.js`): Fridge butter, Recipes tomato, Saved carrot, Planner spinach, History radish. Colour also carries meaning: spinach green means "in your fridge" or "selected", carrot means "need to buy", red is destructive.
- **Tokens.** All colours, fonts and shadows are CSS variables in `src/index.css`. Change them there.
- **Page headers.** `PageHeader` renders a full-width colour band through a portal into a slot owned by the layout, so each page declares its header where its own logic lives.
- **Illustrations.** `src/components/ui/Produce.jsx` holds the hand-drawn flat produce set (one ink-outline weight). `src/lib/produceMap.js` maps ingredient names to illustrations; anything without one gets a lettered sticker rather than a wrong picture. They appear on the landing page, recipe cards without photos, empty states and page headers.
- **Controls.** Buttons look printed and pressable (ink outline, hard 3px shadow); chips are pills; recipe cards are borderless tiles with a framed photo.

---

## Install and offline (PWA)

Configured in `vite.config.js`; the service worker is generated at build time and only runs in production builds (`npm run build`), not in `npm run dev`.

- **Cached:** the app shell (HTML, JavaScript, CSS, icons), plus the Google Fonts files after the first visit, so the app opens offline.
- **Deliberately not cached:** Supabase responses (stale or per-user data is worse than none) and recipe photos hosted elsewhere. Offline, photos show the illustrated placeholder.
- **Offline behaviour:** offline viewing and editing covers **fridge and pantry staples only**. Your last saved fridge and staples are cached per user in `localStorage`; changes made offline are queued and replayed in order when you reconnect, using browser-generated UUIDs so retries cannot create duplicates. Signing out clears cached offline data and asks before discarding unsynced changes. Other pages (recipes, saved recipes, planner, history, profile) still need a connection and show "You’re offline" instead of an empty screen. Data requests fail immediately while the browser is offline rather than retrying for several seconds (see `offlineAwareFetch` in `src/lib/supabase.js`); sign-in and session refresh are left alone so being offline never signs anyone out.
- **Updates:** a new deploy installs in the background and shows an "update ready" toast; reloading applies it.
- **Installing:** Chrome, Edge and Android offer an Install button on the Profile page; on iPhone and iPad the Profile page explains Share, then Add to Home Screen.
- **On Vercel:** `vercel.json` serves `sw.js` and the manifest uncached so updates are picked up promptly.

---

## Getting started

### 1. Run the database migrations

In the [Supabase SQL editor](https://supabase.com/dashboard/project/_/sql), run every `supabase_*` SQL file in this repo, in this order:

```
supabase_migration.sql              # profiles, fridge_items, recipe_cache
supabase_step5_migration.sql        # saved_recipes, shopping_checks
supabase_step7_migration.sql        # pantry_staples on profiles
supabase_step8_migration.sql        # recipes table + search_by_ingredients RPC
supabase_step10_migration.sql       # cook_history, unit normalization
supabase_step12_migration.sql       # rating / meal_type / calories on cook_history
supabase_step13_14_migration.sql    # meal_plan table
supabase_matching_migration.sql     # ingredient normalization (draft)
supabase_quality_migration.sql      # ingredient normalization (draft)
supabase_step15_migration.sql       # ingredient normalization (final) + recipe quality_score
supabase_step16_migration.sql       # normalize_ingredient() fix: '-us' words (octopus, asparagus)
supabase_step17_migration.sql       # derive real diet tags from ingredients + backfill
supabase_step18_migration.sql       # nutrition columns (required before scripts/import-foodcom.py)
supabase_step19_migration.sql       # fix search_by_ingredients statement timeout on large recipe tables
supabase_step20_migration.sql       # OPTIONAL one-off cleanup, see note below
supabase_step21_delete_account.sql  # delete_my_account() RPC, required for "Delete account"
supabase_step22_recipe_pagination.sql # adds p_offset pagination to search_by_ingredients()
supabase_step23_recipe_ranking_and_images.sql # ranks by match ratio, excludes imageless recipes, re-grants execute (supersedes step 22)
supabase_step24_security_hardening.sql # pins function search_path, revokes trigger RPC execute, hardens RLS & initPlan
supabase_step25_search_performance.sql # pre-normalizes recipes.norm_ingredients & materializes search CTEs (~40x faster)
supabase_step26_expiry_and_search.sql # optional fridge_items.expires_on + p_query / p_cuisine search args
```

> The three ingredient-normalization files all define the same `normalize_ingredient()` function. They were iterated on in the same pass and are all safe to run (`create or replace`), but `supabase_step15_migration.sql` is the authoritative final version.

> `supabase_step20_migration.sql` **deletes** recipes already in your table that fail the importer's current quality bar (real image, enough ingredients, enough instructions). It is irreversible, though re-running the Food.com import brings back anything that qualifies. You only need it if you imported recipes before those stricter filters existed. Skip it on a fresh database.

> Without `supabase_step21_delete_account.sql`, the app still works. The "Delete account" button just reports that deletion is not set up and deletes nothing.

### 2. Point the app at your Supabase project

The app reads its Supabase project from two environment variables, with no values hardcoded in source:

```
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

The committed `.env` holds public defaults that point at the original project, so a fresh clone runs out of the box. To use your own project, put your values in `.env.local` (git-ignored; copy `.env.example`) or set them as environment variables on your host (on Vercel: Project Settings → Environment Variables). Variables set in the environment always win over `.env`. Get both values from **Project Settings → API**.

The anon key is designed to ship in browser code and is protected by Row Level Security. Never put the service-role key in any file; the seed scripts take it from your shell only. If neither variable is found, the app shows a setup screen explaining what to set instead of a blank page.

### 3. Seed the recipe database

**Option A: TheMealDB (quick start, ~320 recipes, no nutrition data)**

```bash
SUPABASE_SERVICE_KEY=your_service_role_key node scripts/seed-mealdb.js
```

Pulls from TheMealDB's free public API. No account or key needed on their end. Good for getting the app running in a few minutes; not enough recipes for daily real-world use.

**Option B: Food.com via Hugging Face (recommended, real nutrition data, strict quality filtering)**

First run `supabase_step18_migration.sql` (adds the nutrition columns this import populates), then:

```bash
pip install pandas pyarrow supabase requests
SUPABASE_SERVICE_KEY=your_service_role_key python3 scripts/import-foodcom.py
```

Streams the [Food.com recipes dataset](https://huggingface.co/datasets/AkashPS11/recipes_data_food.com) (MIT licensed, 522k+ raw recipes) directly from Hugging Face, no manual download. By default the importer prioritises **clean data over raw count** and rejects any recipe that doesn't have all of: a real image, at least 3 ingredients, and at least 150 characters of real instructions. Since only about half of Food.com's community-submitted recipes have any image at all, expect the final imported count to be well under the 522k raw total. Run with `--dry-run` first to see the real numbers before committing to a full import. Expect 20 to 40 minutes for the full dataset scan either way.

Useful flags:

```bash
python3 scripts/import-foodcom.py --dry-run --limit 500     # test without writing anything
python3 scripts/import-foodcom.py --limit 20000              # import a smaller slice
python3 scripts/import-foodcom.py --allow-no-image           # prioritise dataset size over image coverage
```

The final summary printout breaks down exactly why recipes were rejected (no image / short instructions / too few ingredients / etc.) so you can see the quality/quantity trade-off directly.

**Option C: AI-generated Iranian recipes (50 recipes, hand-validated)**

```bash
python3 scripts/validate-ai-recipes.py                                   # checks schema, duplicates, units, nutrition
pip install supabase
SUPABASE_SERVICE_KEY=your_service_role_key python3 scripts/import-ai-iranian.py   # add --dry-run to preview
SUPABASE_SERVICE_KEY=your_service_role_key python3 scripts/upload-iranian-images.py --dir /path/to/persian-recipe-images   # uploads ai-iranian-NNN.webp and sets image_url
```

The recipes live in `scripts/data/iranian-recipes-batch1.json` and `batch2.json`, generated with structured `{quantity, unit, name}` ingredients so no free-text parsing is needed. They are tagged `source='ai-generated'`; rows without `image_url` are hidden from search results (step 23) until photos are uploaded.

The scripts take the project URL from `SUPABASE_URL`, `VITE_SUPABASE_URL` or the repo's `.env` (so they work with no extra setup), and the service-role key from `SUPABASE_SERVICE_KEY` in your shell.

All seed scripts are safe to run together or independently; they upsert by `source_id`, so re-running never creates duplicates.

### 4. Configure Supabase Auth redirect URLs

**Authentication → URL Configuration → Redirect URLs**, add (replace `https://forages.cv` with your own domain if self-hosting):

```
https://forages.cv/reset-password
https://forages.cv/fridge
http://localhost:5173/reset-password
http://localhost:5173/fridge
```

`/reset-password` is required for the forgot-password flow, and `/fridge` is where email confirmation and Google OAuth send people back.

### 5. Run locally

```bash
npm install
npm run dev
```

### 6. Run tests

```bash
npm test                                               # 432 Vitest unit & component tests
npm run test:e2e                                       # Playwright e2e against the built app
PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome npm run test:e2e   # if using a preinstalled Chromium
```

All automated tests use an in-memory mock backend (`e2e/support/backend.js` and Vitest mocks), not live Supabase data.

### 7. Other environment variables (optional)

These optional variables configure grocery store links and the future Instacart Developer Platform API hook in `src/lib/shoppingLinks.js` (set them in `.env.local` or on your host; leave blank for plain non-affiliate links):

```
VITE_INSTACART_API_ENABLED=false
VITE_INSTACART_IMPACT_ID=
VITE_AMAZON_CA_TAG=
VITE_AMAZON_US_TAG=
```

For the authenticated barcode proxy (`api/barcode.js`) to read and populate the shared `public.product_nutrition_cache` table (created by [Forage Check](https://github.com/ParsaHosseinpour/forage-check)), set **`SUPABASE_SERVICE_ROLE_KEY`** as a **server-only** environment variable on Vercel (never prefix it with `VITE_` or commit it to `.env`). If unset locally, `/api/barcode` falls back cleanly to live Open Food Facts lookups.

### 8. Deploy to Vercel

Import this repo and deploy. To use your own Supabase project or affiliate tracking, set the variables above in **Project Settings → Environment Variables**. `vercel.json` already handles SPA routing (rewrites all paths to `index.html`).

> **Note on commit authorship:** Vercel can silently block deployments if the pushing commit's author email isn't linked to a verified GitHub account. Make sure `git config user.email` matches an email on your GitHub account before pushing.

---

## Project structure

```
src/
├── components/
│   ├── landing/     # Public front page with the live ingredient demo
│   ├── auth/        # Sign in / sign up / forgot password / reset password
│   ├── fridge/      # FridgePage + FridgeIndex (text index), IngredientSheet (edit/remove),
│   │                #   AddIngredientForm (single + smart paste), RecipesPage (search results)
│   ├── recipes/     # RecipeCard, detail view, SharedRecipePage (/r/:id), CookMode, FilterBar + Filters sheet,
│   │                #   servings scaler, Cook It + schedule modals
│   ├── saved/       # Saved recipes + shopping list (smart-hide, per-recipe grouping, Add checked to fridge)
│   ├── schedule/    # Weekly meal planner + PlanMealModal (Saved / From fridge / live search picker)
│   ├── history/     # Cooking history timeline + recipe preview modal
│   ├── profile/     # Profile and settings, feedback link, account deletion
│   ├── layout/      # Navbar (masthead + mobile tab bar), PageHeader (portal colour band)
│   └── ui/          # Button, Input, Toast, Produce (illustrations), glyphs, autocomplete, buy button,
│                    #   LoadingScreen, ErrorBoundary, OfflineBanner, OfflineNotice, SyncNotifier, PwaUpdater, ConfigMissing
├── hooks/           # One hook per data domain (useFridge, usePantry, useMealPlan, ...) plus
│                    #   useReadAloud, useVoiceCommands, useRecipesPrefetch, useDialog, useDeferredDelete (undo),
│                    #   useBackToClose, usePageTitle, useOnlineStatus, useSyncManager, useSyncStatus, useInstallPrompt
├── lib/
│   ├── supabaseConfig.js    # Reads the Supabase URL and anon key from env vars
│   ├── installPrompt.js     # Captures the browser's install event at startup
│   ├── supabase.js          # All Supabase queries in one place
│   ├── fridgePlan.js        # Shared add/merge logic used online and offline
│   ├── expiry.js            # Optional expiry date parsing and "Use soon" urgency helpers
│   ├── outbox.js            # Per-user localStorage cache and offline operation queue
│   ├── syncEngine.js        # Ordered queue replay engine with retry/conflict rules
│   ├── syncApi.js           # Supabase adapter used by syncEngine
│   ├── signOut.js           # Clears offline data on sign-out and warns if unsynced changes exist
│   ├── recipeDb.js          # Recipe search/match/sort logic + cuisine options + ingredient normalization
│   ├── recipesViewCache.js  # Preserves loaded recipe pages, scroll position, and deduped prefetch
│   ├── recipeEngine.js      # Thin public API over recipeDb
│   ├── cookTimers.js        # Auto-detects countdown timers inside instruction text for Cook Mode
│   ├── cookUtils.js         # Unit conversion + deduction planning for "Cook It"
│   ├── unitNorm.js          # Quantity merge/conversion helpers
│   ├── ingredientParser.js  # Natural-language ingredient parsing (smart paste)
│   ├── ingredientSuggestions.js  # Autocomplete list with default unit/category
│   ├── ingredientNormalize.js    # Name normalization helpers
│   ├── recipeUtils.js       # Weighted match % / ingredient importance tiers
│   ├── shoppingLinks.js     # Centralized grocery links, CA/US regions, and Instacart API hook
│   ├── preferences.js       # Profile preferences stored in the auth user's metadata
│   ├── hues.js              # Per-section colour map
│   ├── fridgeConstants.js   # Categories and units
│   └── produceMap.js        # Ingredient name -> illustration
├── test/            # Vitest setup
├── App.jsx
├── index.css                # Design tokens
└── main.jsx
e2e/                 # Playwright end-to-end specs + in-memory Supabase mock backend
public/                      # favicon.svg, app icons, og-image.jpg, robots.txt, sitemap.xml, and brands/ SVGs
supabase/templates/          # Forage-branded HTML email templates for Supabase Auth
vite.config.js               # Vite + Tailwind + PWA (manifest, service worker rules)
vitest.config.js             # Vitest unit/component test config
playwright.config.js         # Playwright e2e test config
scripts/
├── seed-mealdb.js           # TheMealDB seed (quick start, ~320 recipes)
├── import-foodcom.py        # Food.com import (recommended, 522k+ recipes + nutrition)
├── validate-ai-recipes.py   # Checks the AI-generated recipe batches before import
├── import-ai-iranian.py     # Imports the 50 validated Iranian recipes
├── upload-iranian-images.py # Uploads ai-iranian-NNN.webp to Supabase Storage and updates image_url
└── data/                    # iranian-recipes-batch1.json, batch2.json
supabase_*.sql               # Migrations, run in the order listed above
```

---

## Known limitations

- Recipe count and nutrition data depend on which seed you run. TheMealDB alone (~320 recipes, no nutrition) is enough to demo but not for daily use; `scripts/import-foodcom.py` (522k+ recipes, real nutrition on the majority) is the recommended source for a real deployment. See "Seed the recipe database" above.
- Offline viewing and editing covers **fridge and pantry staples only**: you can open Forage with no connection and edit your fridge and staples (changes queue and sync on reconnect), but recipes, saved recipes, planner, history and profile still load only when you are online.
- Automated tests (Vitest + Playwright) run against an in-memory mock backend, not real Supabase data, and have not been run on a real phone or iOS.
- `npm run lint` passes with 0 errors and 0 warnings.
- Fonts load from Google Fonts at runtime (when enabled in Cookie settings), so the app needs internet access to render them before they are cached.
- When self-hosting, any AI-generated Iranian recipe without an uploaded `image_url` is hidden from search results (step 23) until its photo is uploaded with `scripts/upload-iranian-images.py` (all 850+ visible live recipes on `forages.cv` have images; older Food.com/MealDB rows with broken source data are currently hidden).
- Affiliate links open a single-item search per ingredient (platforms don't allow multi-item cart deep-linking without an approved Shoppable/Partner API).
- Food.com's `CookTime` field sometimes bundles passive time (freezing, marinating) with active cooking, with no way to separate them at the data level. `scripts/import-foodcom.py` clamps anything over 4 hours to null rather than show a misleading "1440 min" badge, so a small number of recipes show no time estimate.

---

## Roadmap

- [x] Auth (sign up / sign in / forgot password / resend confirmation)
- [x] Fridge CRUD with smart quantity merging + unit sanitization
- [x] Pantry staples
- [x] Self-hosted recipe search (no external API, no rate limits)
- [x] Weighted match % + recipe prioritization by fridge coverage
- [x] Servings scaler with fraction display
- [x] "I Cooked This" with cross-unit deduction estimation
- [x] Saved recipes + smart-hide shopping list
- [x] Cooking history with ratings, meal-type tags, weekly summary
- [x] Weekly meal planner
- [x] Affiliate grocery ordering (Instacart + Amazon)
- [x] Larger recipe dataset (Food.com, 522k+ recipes, MIT licensed)
- [x] Nutrition data (real macros on the majority of Food.com recipes)
- [x] Profile and settings, with account deletion
- [x] Public landing page and redesigned interface (produce hues, illustration, text-first fridge)
- [x] Undo for removals, keyboard-friendly dialogs, Back button closes recipes
- [x] Multi-week meal planning: browse any week, schedule up to 12 weeks ahead, copy a week, shopping list covers upcoming weeks
- [x] PWA / offline support: installable, app shell works offline, clear offline states, update prompt
- [x] Supabase configuration moved to environment variables
- [x] Offline viewing, editing and reconnect sync queue for fridge and pantry staples
- [x] Error boundaries around the app and each page (resetting on navigation)
- [x] Automated unit, component and end-to-end tests (`npm test`, `npm run test:e2e`)
- [x] Dependency updates from `npm audit`
- [x] GitHub Actions CI workflow (lint, unit tests, Playwright e2e)
- [x] Vendor bundle splitting (keeps every page ready offline)
- [x] Privacy policy page (`/privacy`) and cookie/storage consent settings
- [x] Custom domain (`forages.cv`), Google sign-in, branded Auth email templates, and Resend SMTP (3,000 emails/month)
- [x] 50 original Iranian recipes + recipe photos in Supabase Storage (850+ visible recipes after quality filtering)
- [x] Redesigned shopping list buying flow (centralized store links, CA/US region, official brand logos)
- [x] Open Graph / Twitter social preview card and HTTP security headers
- [x] Fast pre-normalized search (`~60 ms`), prefetching, scroll-ahead pagination, and custom loading screen
- [x] Optional fridge expiry dates ("Use soon"), Shopping → Fridge, title search, cuisine chips, and compact mobile Filters sheet
- [x] Redesigned weekly meal planner with in-page `PlanMealModal` picker
- [x] Hands-free Cook Mode (Screen Wake Lock, auto-detected timers, ingredient checklist, Read Aloud + Auto-read, opt-in Voice commands)
- [x] Public shareable recipe pages (`/r/:id`), `sitemap.xml`, `robots.txt`, allergen note, and in-app rate-limited **Report a problem** form

---

## License

Forage is licensed under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0`). Third-party datasets and assets remain under their respective licenses (Open Food Facts: [ODbL](https://opendatacommons.org/licenses/odbl/), Food.com dataset: MIT, OpenMoji meal icons: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)).
