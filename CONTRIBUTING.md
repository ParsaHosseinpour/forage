# Contributing to Forage

Thanks for helping improve Forage! Forage is an open-source fridge-to-table recipe PWA licensed under **AGPL-3.0**.

## Local Setup

Requires **Node.js 22+** and **npm**.

```bash
git clone https://github.com/ParsaHosseinpour/forage.git
cd forage
npm install
npm run dev
```

The checked-in `.env` holds public Supabase defaults so a fresh clone runs right away. To point at your own Supabase project, copy `.env.example` to `.env.local` (git-ignored) and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

**Never** commit secrets or prefix `SUPABASE_SERVICE_ROLE_KEY` with `VITE_`.

## Checks Before Opening a Pull Request

Run all checks locally and keep them green (0 lint errors, 0 warnings):

```bash
npm run lint      # ESLint
npm test          # Vitest unit & component tests (mocked backend)
npm run build     # Production Vite build + PWA service worker
```

Optional end-to-end Playwright suite (also runs in CI):

```bash
npx playwright install chromium
npm run test:e2e
```

## Guidelines

- Keep changes focused and minimal; match Forage's existing design tokens (`src/index.css`).
- Write or update unit tests for new logic, parsers, API routes, or UI flows.
- Never mix private user-imported recipes (`user_recipes`) into public `recipes`, `/r/:id`, or `sitemap.xml`.
- For security vulnerabilities, see [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

By submitting a pull request, you agree that your contributions will be licensed under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0`).
