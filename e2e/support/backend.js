import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * An in-memory stand-in for the Supabase REST API, good enough to drive the
 * whole app. It behaves like the real service where it matters: duplicate keys
 * are refused, "single row" requests for a missing row fail with PGRST116, and
 * `offline = true` makes every request fail like a dead connection.
 */

// ── Project address, read from the repo's .env ──────────────────────────────
function envValue(name) {
  const text = readFileSync(fileURLToPath(new URL('../../.env', import.meta.url)), 'utf8')
  return text.match(new RegExp(`^${name}=(.+)$`, 'm'))[1].trim()
}
export const SUPABASE_URL = envValue('VITE_SUPABASE_URL')
const PROJECT_REF = new URL(SUPABASE_URL).hostname.split('.')[0]

// ── Dates ───────────────────────────────────────────────────────────────────
export function mondayISO(offsetWeeks = 0) {
  const d = new Date()
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offsetWeeks * 7)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

// ── Fixtures ────────────────────────────────────────────────────────────────
export const USER = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'parsa@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const TOKEN = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, exp: 4102444800, role: 'authenticated' })}.sig`
const SESSION = { access_token: TOKEN, refresh_token: 'r', expires_at: 4102444800, expires_in: 99999999, token_type: 'bearer', user: USER }

const fridgeRow = (id, name, quantity, unit, category, n) => ({ id, user_id: USER.id, name, quantity, unit, category, created_at: new Date(2026, 0, 1, 0, 0, n).toISOString() })
export const defaultFridge = () => [
  fridgeRow('f-eggs',     'Eggs',         6,   null, 'protein', 1),
  fridgeRow('f-tomatoes', 'Tomatoes',     4,   null, 'produce', 2),
  fridgeRow('f-spinach',  'Spinach',      200, 'g',  'produce', 3),
  fridgeRow('f-onion',    'Red onion',    2,   null, 'produce', 4),
  fridgeRow('f-feta',     'Feta',         150, 'g',  'dairy',   5),
  fridgeRow('f-yogurt',   'Greek yogurt', 500, 'g',  'dairy',   6),
  fridgeRow('f-rice',     'Basmati rice', 1,   'kg', 'grains',  7),
]

const MOCK_IMG = (id) => `https://images.example.test/${id}.svg`
const MOCK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#e8e2d5"/></svg>'

const recipeJson = (id, title, mins, diets = []) => ({
  id, title, image: MOCK_IMG(id), readyInMinutes: mins, servings: 2, diets,
  usedIngredients: [{ name: 'eggs' }], missedIngredients: [], usedIngredientCount: 3, missedIngredientCount: 1,
  extendedIngredients: [
    { name: 'eggs', original: '4 eggs', amount: 4, unit: '' },
    { name: 'tomatoes', original: '4 tomatoes', amount: 4, unit: '' },
    { name: 'feta', original: '100 g feta', amount: 100, unit: 'g' },
    { name: 'saffron', original: '1 pinch saffron', amount: 1, unit: 'pinch' },
  ],
  analyzedInstructions: [{ steps: [{ number: 1, step: 'Cook it.', equipment: [] }] }],
})
export const RECIPES = {
  shakshuka: recipeJson('r1', 'Shakshuka with feta', 25, ['vegetarian']),
  bowl:      recipeJson('r2', 'Spinach and feta rice bowl', 20, ['vegetarian']),
  chicken:   recipeJson('r3', 'Saffron chicken with yogurt rice', 55),
}
const searchRow = (r) => ({
  id: r.id,
  title: r.title,
  image_url: r.image ?? null,
  ingredient_lines: r.ingredient_lines ?? r.extendedIngredients?.map(i => i.original) ?? ['4 eggs', '4 tomatoes', '100 g feta', '1 pinch saffron'],
  instructions: 'Cook it.',
  tags: r.diets,
  servings: 2,
  cook_time: r.readyInMinutes,
  quality_score: 2,
})

const slot = (id, week, day, type, r) => ({ id, user_id: USER.id, week_start: mondayISO(week), slot_day: day, slot_type: type, recipe_json: r, recipe_id: r.id })

export function createBackend(overrides = {}) {
  const backend = {
    user: USER,
    fridge: defaultFridge(),
    pantry: [],
    saved: [
      { recipe_id: 'r1', recipe_json: RECIPES.shakshuka, saved_at: '2026-10-10T10:00:00Z' },
      { recipe_id: 'r3', recipe_json: RECIPES.chicken,   saved_at: '2026-10-09T10:00:00Z' },
    ],
    plan: [
      slot(1, 0, 0, 'breakfast', RECIPES.bowl), slot(2, 0, 2, 'lunch', RECIPES.chicken), slot(3, 0, 3, 'snack', RECIPES.bowl),
      slot(4, 1, 0, 'dinner', RECIPES.shakshuka), slot(5, 3, 2, 'lunch', RECIPES.chicken),
    ],
    history: [],
    recipes: Object.values(RECIPES),
    offline: false,
    calls: [],
    nextId: 1000,
    ...overrides,
  }
  /** Requests made so far, filtered, e.g. backend.requests('POST', 'fridge_items'). */
  backend.requests = (method, table) => backend.calls.filter(c => c.method === method && c.table === table)
  return backend
}

// ── The request handler ─────────────────────────────────────────────────────
const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

function matchesFilters(row, params) {
  for (const [key, values] of params.entries()) {
    const [op, ...rest] = values.split('.')
    const want = rest.join('.')
    if (!['eq', 'gte', 'lte'].includes(op) || key === 'select' || key === 'order') continue
    const have = String(row[key])
    if (op === 'eq'  && have !== want) return false
    if (op === 'gte' && have <  want)  return false
    if (op === 'lte' && have >  want)  return false
  }
  return true
}

async function handle(route, backend) {
  const request = route.request()
  if (backend.offline) return route.abort('internetdisconnected')

  const url = new URL(request.url())
  const method = request.method()
  const accept = request.headers().accept ?? ''
  const prefer = request.headers().prefer ?? ''
  const wantsObject = accept.includes('vnd.pgrst.object')
  const wantsRows = prefer.includes('return=representation')
  const table = url.pathname.replace('/rest/v1/', '').replace(/^rpc\//, 'rpc/')
  let body
  try { body = JSON.parse(request.postData() || 'null') } catch { body = null }
  backend.calls.push({ method, table, query: url.search, body })

  if (url.pathname.startsWith('/auth/v1/')) return json(route, backend.user)

  const reply = (rows, status = 200) => {
    if (!wantsRows && method !== 'GET') return route.fulfill({ status: status === 200 ? 204 : status, body: '' })
    return json(route, wantsObject ? (rows[0] ?? {}) : rows, status)
  }
  const idFilter = url.searchParams.get('id')?.replace('eq.', '')

  switch (table) {
    case 'fridge_items': {
      if (method === 'GET') return json(route, [...backend.fridge].sort((a, b) => b.created_at.localeCompare(a.created_at)))
      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body]
        const made = []
        for (const r of rows) {
          if (r.id && backend.fridge.some(x => x.id === r.id)) {
            return json(route, { code: '23505', message: 'duplicate key value violates unique constraint "fridge_items_pkey"' }, 409)
          }
          const row = { created_at: new Date().toISOString(), ...r, id: r.id ?? `f-${backend.nextId++}` }
          backend.fridge.push(row); made.push(row)
        }
        return reply(made, 201)
      }
      if (method === 'PATCH') {
        const row = backend.fridge.find(x => x.id === idFilter)
        if (!row) return wantsObject ? json(route, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, 406) : reply([])
        Object.assign(row, body)
        return reply([row])
      }
      if (method === 'DELETE') { backend.fridge = backend.fridge.filter(x => x.id !== idFilter); return route.fulfill({ status: 204, body: '' }) }
      break
    }
    case 'profiles':
      if (method === 'GET')   return json(route, { id: USER.id, pantry_staples: backend.pantry })
      if (method === 'PATCH') { backend.pantry = body.pantry_staples ?? backend.pantry; return route.fulfill({ status: 204, body: '' }) }
      break
    case 'saved_recipes':
      if (method === 'GET') return json(route, backend.saved)
      break
    case 'cook_history':
      if (method === 'GET') return json(route, backend.history)
      break
    case 'meal_plan': {
      if (method === 'GET') {
        const rows = backend.plan.filter(r => matchesFilters(r, url.searchParams)).sort((a, b) => a.week_start.localeCompare(b.week_start) || a.slot_day - b.slot_day)
        return json(route, wantsObject ? (rows[0] ?? {}) : rows)
      }
      if (method === 'POST') {
        const made = (Array.isArray(body) ? body : [body]).map(r => ({ ...r, id: backend.nextId++ }))
        backend.plan.push(...made)
        return reply(made, 201)
      }
      if (method === 'DELETE') { backend.plan = backend.plan.filter(r => String(r.id) !== idFilter); return route.fulfill({ status: 204, body: '' }) }
      break
    }
    case 'rpc/search_by_ingredients': {
      const diet = body?.p_diet ? String(body.p_diet).toLowerCase() : null
      const offset = Math.max(0, Number(body?.p_offset ?? 0))
      const limit = body?.p_limit != null ? Math.max(1, Number(body.p_limit)) : backend.recipes.length
      const matched = diet
        ? backend.recipes.filter(r => (r.diets ?? []).map(d => d.toLowerCase()).includes(diet))
        : backend.recipes
      return json(route, matched.slice(offset, offset + limit).map(searchRow))
    }
    default:
  }
  return json(route, [])
}

/** Wire the mock into a browser context. `signedIn: false` tests the public pages. */
export async function installBackend(context, backend, { signedIn = true } = {}) {
  if (signedIn) {
    await context.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [`sb-${PROJECT_REF}-auth-token`, JSON.stringify(SESSION)],
    )
  }
  await context.route(/^https:\/\/images\.example\.test\//, (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: MOCK_SVG }),
  )
  await context.route(new RegExp(`^${SUPABASE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`), (route) => handle(route, backend))
}
