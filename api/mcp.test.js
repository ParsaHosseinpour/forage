// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { Readable } from 'node:stream'
import { authenticateRequest, isAllowedOrigin } from './_lib/auth.js'
import { createToolHandlers, TOOL_METADATA } from './_lib/tools.js'
import { createMcpHandler } from './mcp.js'
import { getMondayIso, parseIngredientLine } from './_lib/recipeHelpers.js'
import oauthMetadataHandler from './oauth-protected-resource.js'

const USER = { id: 'user-123', email: 'cook@forages.cv' }

const SAMPLE_RECIPE = {
  id: 300,
  title: 'Spaghetti alla Carbonara',
  cuisine: 'Italian',
  tags: ['dinner'],
  cook_time: 25,
  servings: 2,
  image_url: 'https://www.themealdb.com/images/media/meals/llcbn01574260722.jpg',
  source_url: 'https://example.com/carbonara',
  ingredient_lines: [
    '200 g spaghetti',
    '2 eggs',
    '100 g pancetta',
  ],
  instructions: '1. Boil the spaghetti in salted water until al dente.\n2. Toss hot pasta with beaten eggs and crisp pancetta.',
  calories: 520,
  protein_g: 22,
  carbs_g: 60,
  fat_g: 20,
  quality_score: 2,
}

function createMockSupabase(seed = {}) {
  const fridge = (seed.fridge ?? []).map((r) => ({ ...r }))
  const staples = [...(seed.staples ?? [])]
  const saved = [...(seed.saved ?? [])]
  const plan = [...(seed.plan ?? [])]
  const checks = [...(seed.checks ?? [])]
  const recipes = [...(seed.recipes ?? [SAMPLE_RECIPE])]
  const history = []
  const calls = { inserts: [], updates: [], deletes: [], rpcs: [] }
  let nextId = 100

  function makeQuery(table) {
    const state = { filters: [], op: 'select', payload: null }
    const rowsForTable = () => {
      if (table === 'fridge_items') return fridge
      if (table === 'profiles') return [{ id: USER.id, pantry_staples: staples }]
      if (table === 'saved_recipes') return saved
      if (table === 'meal_plan') return plan
      if (table === 'shopping_checks') return checks
      if (table === 'recipes') return recipes
      if (table === 'cook_history') return history
      return []
    }
    const applyFilters = (arr) =>
      arr.filter((row) =>
        state.filters.every(([kind, col, val]) => {
          if (kind === 'eq') return String(row[col]) === String(val)
          if (kind === 'gte') return String(row[col]) >= String(val)
          if (kind === 'lte') return String(row[col]) <= String(val)
          if (kind === 'in') return val.map(String).includes(String(row[col]))
          return true
        }),
      )

    const exec = async () => {
      const rows = rowsForTable()
      if (state.op === 'insert') {
        const inserted = state.payload.map((item) => {
          const row = { id: item.id ?? `gen-${nextId++}`, created_at: '2026-12-24T00:00:00Z', ...item }
          rows.push(row)
          calls.inserts.push({ table, row })
          return row
        })
        return { data: inserted, error: null }
      }
      if (state.op === 'update') {
        const matched = applyFilters(rows)
        for (const r of matched) {
          Object.assign(r, state.payload)
          calls.updates.push({ table, id: r.id, patch: state.payload })
        }
        return { data: matched, error: null }
      }
      if (state.op === 'delete') {
        const matched = applyFilters(rows)
        for (const r of matched) {
          const idx = rows.indexOf(r)
          if (idx >= 0) rows.splice(idx, 1)
          calls.deletes.push({ table, id: r.id })
        }
        return { data: matched, error: null }
      }
      return { data: applyFilters(rows), error: null }
    }

    const builder = {
      select() { return builder },
      order() { return builder },
      eq(col, val) { state.filters.push(['eq', col, val]); return builder },
      gte(col, val) { state.filters.push(['gte', col, val]); return builder },
      lte(col, val) { state.filters.push(['lte', col, val]); return builder },
      in(col, vals) { state.filters.push(['in', col, vals]); return builder },
      insert(rows) { state.op = 'insert'; state.payload = Array.isArray(rows) ? rows : [rows]; return builder },
      update(patch) { state.op = 'update'; state.payload = patch; return builder },
      delete() { state.op = 'delete'; return builder },
      async single() {
        const res = await exec()
        return { data: res.data[0] ?? null, error: res.error }
      },
      async maybeSingle() {
        const res = await exec()
        return { data: res.data[0] ?? null, error: res.error }
      },
      then(resolve, reject) {
        return exec().then(resolve, reject)
      },
    }
    return builder
  }

  return {
    calls,
    fridge,
    history,
    from(table) {
      return makeQuery(table)
    },
    async rpc(fn, params) {
      calls.rpcs.push({ fn, params })
      if (fn === 'search_by_ingredients') {
        return {
          data: recipes.map((r) => ({ ...r, used_count: 1, miss_count: 1 })),
          error: null,
        }
      }
      return { data: null, error: { message: `Unknown RPC ${fn}` } }
    },
  }
}

function createMockRes() {
  const headers = new Map()
  const listeners = new Map()
  let statusCode = 200
  let body = ''
  const res = {
    headersSent: false,
    get statusCode() { return statusCode },
    set statusCode(code) { statusCode = code },
    status(code) { statusCode = code; return res },
    setHeader(key, value) { headers.set(key.toLowerCase(), value); return res },
    getHeader(key) { return headers.get(key.toLowerCase()) },
    removeHeader(key) { headers.delete(key.toLowerCase()) },
    writeHead(code, hdrs) {
      statusCode = code
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) headers.set(k.toLowerCase(), v)
      }
      res.headersSent = true
      return res
    },
    write(chunk) {
      if (chunk instanceof Uint8Array || Buffer.isBuffer(chunk)) {
        body += Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('utf8')
      } else {
        body += String(chunk)
      }
      return true
    },
    json(obj) {
      headers.set('content-type', 'application/json')
      body = JSON.stringify(obj)
      res.headersSent = true
      listeners.get('finish')?.forEach((fn) => fn())
      return res
    },
    end(chunk) {
      if (chunk) {
        if (chunk instanceof Uint8Array || Buffer.isBuffer(chunk)) {
          body += Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('utf8')
        } else {
          body += String(chunk)
        }
      }
      res.headersSent = true
      listeners.get('finish')?.forEach((fn) => fn())
      listeners.get('close')?.forEach((fn) => fn())
      return res
    },
    on(evt, fn) {
      const list = listeners.get(evt) ?? []
      list.push(fn)
      listeners.set(evt, list)
      return res
    },
    once(evt, fn) { return res.on(evt, fn) },
    off() { return res },
    emit(evt) {
      listeners.get(evt)?.forEach((fn) => fn())
    },
    flushHeaders() { res.headersSent = true },
    getBody() { return body },
    getJson() { return body ? JSON.parse(body) : null },
  }
  return res
}

function createMockReq({ method = 'POST', headers = {}, body } = {}) {
  const payload = body !== undefined ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0)
  const req = Readable.from(payload.length ? [payload] : [])
  req.method = method
  req.url = '/api/mcp'
  req.headers = {
    host: 'forages.cv',
    'content-type': 'application/json',
    ...headers,
  }
  req.rawHeaders = Object.entries(req.headers).flatMap(([k, v]) => [k, String(v)])
  req.body = body
  return req
}

describe('MCP auth, Origin checks, and OAuth metadata', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('rejects requests without a Bearer token with 401 and WWW-Authenticate metadata', async () => {
    const req = createMockReq({ headers: {} })
    const result = await authenticateRequest(req, {
      config: { url: 'https://proj.supabase.co', anonKey: 'anon-key', configured: true },
    })

    expect(result.ok).toBe(false)
    expect(result.status).toBe(401)
    expect(result.wwwAuthenticate).toContain('resource_metadata="https://forages.cv/.well-known/oauth-protected-resource/api/mcp"')
  })

  it('creates a per-request RLS-scoped Supabase client using the anon key and caller JWT', async () => {
    const getUser = vi.fn().mockResolvedValue({ data: { user: USER }, error: null })
    const createClientImpl = vi.fn().mockReturnValue({ auth: { getUser } })

    const req = createMockReq({ headers: { authorization: 'Bearer user-jwt-abc' } })
    const result = await authenticateRequest(req, {
      createClientImpl,
      config: { url: 'https://proj.supabase.co', anonKey: 'public-anon-key', configured: true },
    })

    expect(result.ok).toBe(true)
    expect(result.user.id).toBe(USER.id)
    expect(createClientImpl).toHaveBeenCalledWith('https://proj.supabase.co', 'public-anon-key', {
      global: { headers: { Authorization: 'Bearer user-jwt-abc' } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    expect(getUser).toHaveBeenCalledWith('user-jwt-abc')
  })

  it('rejects invalid or expired tokens with 401 invalid_token', async () => {
    const getUser = vi.fn().mockResolvedValue({ data: { user: null }, error: { message: 'JWT expired' } })
    const createClientImpl = vi.fn().mockReturnValue({ auth: { getUser } })

    const req = createMockReq({ headers: { authorization: 'Bearer bad-token' } })
    const result = await authenticateRequest(req, {
      createClientImpl,
      config: { url: 'https://proj.supabase.co', anonKey: 'public-anon-key', configured: true },
    })

    expect(result.ok).toBe(false)
    expect(result.status).toBe(401)
    expect(result.wwwAuthenticate).toContain('error="invalid_token"')
  })

  it('validates Origin headers safely', () => {
    const req = createMockReq()
    expect(isAllowedOrigin(undefined, req)).toBe(true)
    expect(isAllowedOrigin('https://forages.cv', req)).toBe(true)
    expect(isAllowedOrigin('https://claude.ai', req)).toBe(true)
    expect(isAllowedOrigin('https://chatgpt.com', req)).toBe(true)
    expect(isAllowedOrigin('http://localhost:6274', req)).toBe(true)
    expect(isAllowedOrigin('https://evil.example.com', req)).toBe(false)
  })

  it('returns 405 on unsupported methods and 403 on untrusted Origin', async () => {
    const handler = createMcpHandler({
      authenticate: vi.fn().mockResolvedValue({ ok: false, status: 401, error: 'missing_token', message: 'No token' }),
    })

    const getRes = createMockRes()
    await handler(createMockReq({ method: 'GET' }), getRes)
    expect(getRes.statusCode).toBe(405)
    expect(getRes.getHeader('allow')).toBe('POST, OPTIONS')

    const badOriginRes = createMockRes()
    await handler(createMockReq({ headers: { origin: 'https://evil.example.com' } }), badOriginRes)
    expect(badOriginRes.statusCode).toBe(403)
  })

  it('serves RFC 9728 OAuth protected resource metadata pointing to Supabase Auth', () => {
    const origUrl = process.env.VITE_SUPABASE_URL
    const origKey = process.env.VITE_SUPABASE_ANON_KEY
    process.env.VITE_SUPABASE_URL = 'https://proj.supabase.co'
    process.env.VITE_SUPABASE_ANON_KEY = 'anon'

    try {
      const res = createMockRes()
      oauthMetadataHandler(createMockReq({ method: 'GET' }), res)
      expect(res.statusCode).toBe(200)
      expect(res.getJson()).toMatchObject({
        resource: 'https://forages.cv/api/mcp',
        authorization_servers: ['https://proj.supabase.co/auth/v1'],
      })
    } finally {
      process.env.VITE_SUPABASE_URL = origUrl
      process.env.VITE_SUPABASE_ANON_KEY = origKey
    }
  })

  it('handles stateless tools/list and tools/call POST requests without a session header', async () => {
    const supabase = createMockSupabase({
      fridge: [{ id: 'f1', user_id: USER.id, name: 'Spaghetti', quantity: 500, unit: 'g', category: 'grains', expires_on: null }],
      staples: ['salt'],
    })
    const handler = createMcpHandler({
      authenticate: vi.fn().mockResolvedValue({ ok: true, user: USER, supabase }),
    })

    const listReq = createMockReq({
      headers: { authorization: 'Bearer valid', accept: 'application/json' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    })
    const listRes = createMockRes()
    await handler(listReq, listRes)
    expect(listRes.statusCode).toBe(200)
    const names = listRes.getJson().result.tools.map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining([
      'get_fridge',
      'add_fridge_items',
      'find_recipes',
      'get_recipe',
      'mark_cooked',
      'get_shopping_list',
    ]))

    const callReq = createMockReq({
      headers: { authorization: 'Bearer valid' }, // intentionally omit Accept header
      body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_fridge', arguments: {} } },
    })
    const callRes = createMockRes()
    await handler(callReq, callRes)
    expect(callRes.statusCode).toBe(200)
    const parsed = JSON.parse(callRes.getJson().result.content[0].text)
    expect(parsed.count).toBe(1)
    expect(parsed.pantry_staples).toEqual(['salt'])
  })

  it('returns 401 with WWW-Authenticate on unauthenticated POST and rejects invalid tool inputs', async () => {
    const unauthHandler = createMcpHandler({
      authenticate: vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        error: 'missing_token',
        message: 'Missing Authorization: Bearer token.',
        wwwAuthenticate: 'Bearer realm="Forage MCP", resource_metadata="https://forages.cv/.well-known/oauth-protected-resource/api/mcp"',
      }),
    })
    const unauthRes = createMockRes()
    await unauthHandler(createMockReq({
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    }), unauthRes)
    expect(unauthRes.statusCode).toBe(401)
    expect(unauthRes.getHeader('www-authenticate')).toContain('resource_metadata=')

    const supabase = createMockSupabase()
    const authedHandler = createMcpHandler({
      authenticate: vi.fn().mockResolvedValue({ ok: true, user: USER, supabase }),
    })
    const badRes = createMockRes()
    await authedHandler(createMockReq({
      headers: { authorization: 'Bearer valid', accept: 'application/json' },
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'add_fridge_items',
          arguments: { items: [{ name: 'Milk', expires_at: 'not-a-date' }] },
        },
      },
    }), badRes)
    expect(badRes.statusCode).toBe(200)
    const rpcBody = badRes.getJson()
    expect(rpcBody.error || rpcBody.result?.isError).toBeTruthy()
  })
})

describe('Forage MCP tool handlers', () => {
  it('get_fridge returns inventory, expiring items, and active pantry staples', async () => {
    const soon = new Date()
    soon.setDate(soon.getDate() + 1)
    const isoSoon = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`

    const supabase = createMockSupabase({
      fridge: [
        { id: 'f1', user_id: USER.id, name: 'Milk', quantity: 500, unit: 'ml', category: 'dairy', expires_on: isoSoon },
      ],
      staples: ['olive oil', 'garlic'],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const res = await tools.get_fridge()
    const payload = JSON.parse(res.content[0].text)

    expect(payload.count).toBe(1)
    expect(payload.expiring_soon).toHaveLength(1)
    expect(payload.expiring_soon[0].name).toBe('Milk')
    expect(payload.pantry_staples).toEqual(['olive oil', 'garlic'])
  })

  it('add_fridge_items parses Smart Paste text, maps expires_at to expires_on, and merges duplicates', async () => {
    const supabase = createMockSupabase({
      fridge: [
        { id: 'f1', user_id: USER.id, name: 'Chicken breast', quantity: 300, unit: 'g', category: 'protein', expires_on: '2026-12-30' },
      ],
    })
    const tools = createToolHandlers({ supabase, user: USER })

    // Reject empty input cleanly
    const emptyRes = await tools.add_fridge_items({})
    expect(emptyRes.isError).toBe(true)

    const res = await tools.add_fridge_items({
      items: [
        { name: 'Chicken breast', quantity: 200, unit: 'g', expires_at: '2026-12-27' },
        { name: 'Spinach', quantity: 1, unit: 'bag', expires_at: '2026-12-29' },
      ],
      text: '2 eggs, 1 bag spinach',
    })
    expect(res.isError).toBeUndefined()
    const payload = JSON.parse(res.content[0].text)

    expect(payload.total_processed).toBe(4)
    expect(payload.merged_count).toBe(2) // chicken breast merged + second spinach merged
    expect(payload.added_count).toBe(2)  // eggs + first spinach

    const chicken = supabase.fridge.find((f) => f.id === 'f1')
    expect(chicken.quantity).toBe(500)
    expect(chicken.expires_on).toBe('2026-12-27') // keeps earlier expiry date
  })

  it('find_recipes calls search_by_ingredients RPC with normalized fridge + staples and scales servings', async () => {
    const supabase = createMockSupabase({
      fridge: [{ id: 'f1', user_id: USER.id, name: 'Spaghetti', quantity: 500, unit: 'g', category: 'grains' }],
      staples: ['eggs'],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const res = await tools.find_recipes({ query: 'carbonara', cuisine: 'Italian', max_time: 30, servings: 4, limit: 5 })
    const payload = JSON.parse(res.content[0].text)

    expect(supabase.calls.rpcs[0]).toMatchObject({
      fn: 'search_by_ingredients',
      params: {
        p_ingredients: ['spaghetti', 'egg'],
        p_query: 'carbonara',
        p_cuisine: 'Italian',
      },
    })
    expect(payload.recipes).toHaveLength(1)
    expect(payload.recipes[0].servings).toBe(4)
    expect(payload.recipes[0].url).toBe('https://forages.cv/r/300')
  })

  it('get_recipe splits ingredients into have vs missing with scaled amounts and instructions', async () => {
    const supabase = createMockSupabase({
      fridge: [{ id: 'f1', user_id: USER.id, name: 'Spaghetti', quantity: 500, unit: 'g', category: 'grains' }],
      staples: ['eggs'],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const res = await tools.get_recipe({ recipe_id: '300', servings: 4 })
    const payload = JSON.parse(res.content[0].text)

    expect(payload.have.map((i) => i.name)).toEqual(['spaghetti', 'eggs'])
    expect(payload.have[0].amount).toBe(400) // doubled from 200g (2 -> 4 servings)
    expect(payload.missing.map((i) => i.name)).toEqual(['pancetta'])
    expect(payload.missing[0].tier).toBe('core')
    expect(payload.instructions).toHaveLength(2)
  })

  it('mark_cooked marks destructiveHint, supports dry_run, deducts/deletes fridge rows, and logs history', async () => {
    expect(TOOL_METADATA.mark_cooked.annotations.destructiveHint).toBe(true)

    const supabase = createMockSupabase({
      fridge: [
        { id: 'f1', user_id: USER.id, name: 'Spaghetti', quantity: 500, unit: 'g', category: 'grains' },
        { id: 'f2', user_id: USER.id, name: 'Pancetta', quantity: 100, unit: 'g', category: 'protein' },
      ],
      staples: ['eggs'],
    })
    const tools = createToolHandlers({ supabase, user: USER })

    // Dry run mutates nothing
    const preview = JSON.parse((await tools.mark_cooked({ recipe_id: 300, dry_run: true })).content[0].text)
    expect(preview.cooked).toBe(false)
    expect(preview.dry_run).toBe(true)
    expect(supabase.calls.updates).toHaveLength(0)
    expect(supabase.calls.deletes).toHaveLength(0)
    expect(supabase.history).toHaveLength(0)

    // Real run deducts spaghetti (500 -> 300), deletes pancetta (100 -> 0), logs cook_history
    const cooked = JSON.parse((await tools.mark_cooked({ recipe_id: 300, meal_type: 'dinner' })).content[0].text)
    expect(cooked.cooked).toBe(true)
    expect(cooked.history_id).toBeTruthy()
    expect(supabase.fridge.find((f) => f.id === 'f1').quantity).toBe(300)
    expect(supabase.fridge.find((f) => f.id === 'f2')).toBeUndefined()
    expect(supabase.history).toHaveLength(1)
    expect(supabase.history[0].meal_type).toBe('dinner')
  })

  it('get_shopping_list aggregates missing items from saved recipes and planned meals, hiding fridge and pantry', async () => {
    const supabase = createMockSupabase({
      fridge: [{ id: 'f1', user_id: USER.id, name: 'Spaghetti', quantity: 500, unit: 'g', category: 'grains' }],
      staples: ['eggs'],
      saved: [
        {
          user_id: USER.id,
          recipe_id: 300,
          recipe_json: {
            id: 300,
            title: 'Spaghetti alla Carbonara',
            extendedIngredients: [
              { name: 'spaghetti', original: '200 g spaghetti', amount: 200, unit: 'g' },
              { name: 'eggs', original: '2 eggs', amount: 2, unit: '' },
              { name: 'pancetta', original: '100 g pancetta', amount: 100, unit: 'g' },
            ],
          },
        },
      ],
      plan: [
        {
          id: 1,
          user_id: USER.id,
          week_start: getMondayIso(),
          slot_day: 2,
          slot_type: 'dinner',
          recipe_id: '301',
          recipe_json: {
            id: 301,
            title: 'Tomato Basil Soup',
            extendedIngredients: [
              { name: 'fresh basil', original: '1 bunch fresh basil', amount: 1, unit: 'bunch' },
              { name: 'eggs', original: '1 egg', amount: 1, unit: '' },
            ],
          },
        },
      ],
      checks: [{ user_id: USER.id, ingredient_name: 'pancetta' }],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const res = await tools.get_shopping_list({ weeks: 2 })
    const payload = JSON.parse(res.content[0].text)

    expect(payload.total_missing).toBe(2)
    expect(payload.items.map((i) => i.name)).toEqual(['fresh basil', 'pancetta'])
    expect(payload.items.find((i) => i.name === 'pancetta').checked).toBe(true)
    expect(payload.checked_count).toBe(1)
    expect(payload.by_recipe).toHaveLength(2)
  })
})

describe('Dec 25 bug-report regressions', () => {
  const EMPANADAS_ROW = {
    id: 45,
    title: 'Empanadas',
    cook_time: null,
    servings: 4,
    image_url: 'https://www.themealdb.com/images/media/meals/empanadas.jpg',
    ingredient_lines: [
      '500g All purpose flour',
      '200g Butter',
      '120ml Water',
      '1 tsp Salt',
      '500g Ground Beef',
      '2 chopped Onion',
      '4 Chopped Egg',
      '100g Green Olives',
      '1 teaspoon Cumin',
      '1 teaspoon Paprika',
      'To taste Salt',
      'To taste Pepper',
      '12 ounces (340g) Brown Lentils',
      '12 ounces Carrots',
    ],
    instructions: [
      'Make the Dough: Mix flour and salt in a large bowl. Add butter, using your fingers to blend into a crumbly texture. Gradually add water, mixing until a dough forms. Wrap and chill for 30 minutes.',
      'Prepare the Filling: Cook onions in a pan until translucent. Add ground beef, cooking until browned. Stir in spices, then remove from heat. Once cooled, mix in eggs and olives.',
      'Assemble: Roll out the dough and cut into circles. Place a spoonful of filling in each, fold over, and seal the edges.',
      'Cook: Bake at 200°C (400°F) for 20-25 minutes, or until golden.',
      'Pro Tips:',
      '',
      'For a flakier crust, incorporate a tablespoon of vinegar into the dough mixture.',
    ].join('\r\n'),
    tags: [],
    quality_score: 2,
  }

  it('never matches derived head-noun items (Ground Beef vs Beef broth, olive vs olive oil, tomato vs tomato paste)', async () => {
    const { ingredientMatches, findBestFridgeMatch } = await import('../src/lib/ingredientMatch.js')
    expect(ingredientMatches('Beef broth', 'Ground Beef')).toBe(false)
    expect(ingredientMatches('Chicken stock', 'Chicken breast')).toBe(false)
    expect(ingredientMatches('Tomato paste', 'Tomato')).toBe(false)
    expect(ingredientMatches('Garlic powder', 'Garlic')).toBe(false)
    expect(ingredientMatches('Olive oil', 'Green Olives')).toBe(false)
    expect(ingredientMatches('Egg wash', 'Eggs')).toBe(false)
    expect(ingredientMatches('Beef broth', 'Beef stock')).toBe(true)

    // Even when Beef broth sits ahead of Ground Beef, dry run deducts Ground Beef only
    const supabase = createMockSupabase({
      recipes: [EMPANADAS_ROW],
      fridge: [
        { id: 'broth', user_id: USER.id, name: 'Beef broth', quantity: 500, unit: 'ml', category: 'pantry' },
        { id: 'beef', user_id: USER.id, name: 'Ground Beef', quantity: 100, unit: 'g', category: 'protein' },
      ],
      staples: [],
    })
    const best = findBestFridgeMatch('Ground Beef', supabase.fridge)
    expect(best.id).toBe('beef')

    const tools = createToolHandlers({ supabase, user: USER })
    const dry = JSON.parse((await tools.mark_cooked({ recipe_id: 45, dry_run: true })).content[0].text)
    expect(dry.deductions.some((d) => d.ingredient === 'Beef broth')).toBe(false)
    expect(dry.deductions.find((d) => d.ingredient === 'Ground Beef')).toMatchObject({
      action: 'deleted',
      previous_quantity: 100,
      deducted_quantity: 500,
      shortfall: true,
      short_by: 400,
    })
    expect(dry.deductions.find((d) => d.ingredient === 'Ground Beef').note).toContain('short by 400 g')
  })

  it('matches cheese varieties and herb leaves while guarding cream cheese/curry leaf, and refuses 1 + 125 unitless sums', async () => {
    const { ingredientMatches } = await import('../src/lib/ingredientMatch.js')
    expect(ingredientMatches('Mozzarella', 'Mozzarella cheese')).toBe(true)
    expect(ingredientMatches('Parmesan', 'Parmesan cheese')).toBe(true)
    expect(ingredientMatches('Feta', 'Feta cheese')).toBe(true)
    expect(ingredientMatches('Basil', 'Basil leaves')).toBe(true)
    expect(ingredientMatches('Mint', 'Mint leaves')).toBe(true)
    expect(ingredientMatches('Cream', 'Cream cheese')).toBe(false)
    expect(ingredientMatches('Cottage', 'Cottage cheese')).toBe(false)
    expect(ingredientMatches('Curry', 'Curry leaf')).toBe(false)

    const supabase = createMockSupabase({
      fridge: [{ id: 'm1', user_id: USER.id, name: 'Mozzarella', quantity: 200, unit: 'g', category: 'dairy' }],
      staples: [],
      saved: [
        {
          user_id: USER.id,
          recipe_id: 1077,
          recipe_json: {
            id: 1077,
            title: 'Crafty Crescent Lasagna',
            extendedIngredients: [
              { name: 'tomato paste', original: '1 tomato paste', amount: 1, unit: '' },
              { name: 'Mozzarella cheese', original: '150 g Mozzarella cheese', amount: 150, unit: 'g' },
            ],
          },
        },
        {
          user_id: USER.id,
          recipe_id: 1039,
          recipe_json: {
            id: 1039,
            title: 'English Pub Beef & Kidney Stew',
            extendedIngredients: [
              { name: 'tomato paste', original: '125 tomato paste', amount: 125, unit: '' },
            ],
          },
        },
      ],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const list = JSON.parse((await tools.get_shopping_list({ weeks: 2 })).content[0].text)

    // Mozzarella cheese is covered by Mozzarella in fridge
    expect(list.items.some((i) => /mozzarella/i.test(i.name))).toBe(false)
    // Unitless 1 and 125 must NOT be summed into 126
    const paste = list.items.find((i) => /tomato paste/i.test(i.name))
    expect(paste.display).toBe('1 + 125')
  })

  it('deducts tracked-quantity staples, converts tsp spices to grams with estimates, and never wipes salt for "To taste"', async () => {
    const supabase = createMockSupabase({
      recipes: [EMPANADAS_ROW],
      fridge: [
        { id: 's1', user_id: USER.id, name: 'Salt', quantity: 50, unit: 'g', category: 'pantry' },
        { id: 'o1', user_id: USER.id, name: 'Onion', quantity: 3, unit: '', category: 'produce' },
        { id: 'e1', user_id: USER.id, name: 'Eggs', quantity: 26, unit: '', category: 'dairy' },
        { id: 'fl1', user_id: USER.id, name: 'All-purpose flour', quantity: 1000, unit: 'g', category: 'grains' },
        { id: 'b1', user_id: USER.id, name: 'Butter', quantity: 250, unit: 'g', category: 'dairy' },
        { id: 'c1', user_id: USER.id, name: 'Cumin', quantity: 50, unit: 'g', category: 'pantry' },
        { id: 'p1', user_id: USER.id, name: 'Paprika', quantity: 50, unit: 'g', category: 'pantry' },
        { id: 'w1', user_id: USER.id, name: 'Water', quantity: null, unit: '', category: 'pantry' },
      ],
      staples: ['salt', 'onion', 'eggs', 'flour', 'butter', 'water'],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const dry = JSON.parse((await tools.mark_cooked({ recipe_id: 45, dry_run: true })).content[0].text)

    // Tracked staples deduct cleanly (eggs 26 -> 22, flour 1000 -> 500, butter 250 -> 50, onion 3 -> 1, salt 50 -> 44)
    expect(dry.deductions.find((d) => d.ingredient === 'Eggs')).toMatchObject({ deducted_quantity: 4, remaining_quantity: 22 })
    expect(dry.deductions.find((d) => d.ingredient === 'All-purpose flour')).toMatchObject({ deducted_quantity: 500, remaining_quantity: 500 })
    expect(dry.deductions.find((d) => d.ingredient === 'Butter')).toMatchObject({ deducted_quantity: 200, remaining_quantity: 50 })
    expect(dry.deductions.find((d) => d.ingredient === 'Onion')).toMatchObject({ deducted_quantity: 2, remaining_quantity: 1 })
    expect(dry.deductions.find((d) => d.ingredient === 'Salt')).toMatchObject({
      action: 'updated',
      deducted_quantity: 6,
      remaining_quantity: 44,
      estimated: true,
    })

    // Cumin & Paprika (1 tsp vs 50 g) now convert via density table as estimates
    expect(dry.deductions.find((d) => d.ingredient === 'Cumin')).toMatchObject({
      action: 'updated',
      estimated: true,
      remaining_quantity: 47.9,
    })
    expect(dry.deductions.find((d) => d.ingredient === 'Paprika')).toMatchObject({
      action: 'updated',
      estimated: true,
      remaining_quantity: 47.7,
    })

    // Untracked staple (Water with quantity: null) is skipped cleanly as pantry_staple
    expect(dry.skipped.find((s) => s.ingredient === 'Water')).toMatchObject({ reason: 'pantry_staple' })

    // Even when salt is NOT a staple, "To taste Salt" alone never triggers deletion
    const noStapleTools = createToolHandlers({
      supabase: createMockSupabase({
        recipes: [{ ...EMPANADAS_ROW, ingredient_lines: ['To taste Salt'] }],
        fridge: [{ id: 's1', user_id: USER.id, name: 'Salt', quantity: 50, unit: 'g', category: 'pantry' }],
        staples: [],
      }),
      user: USER,
    })
    const saltRes = JSON.parse((await noStapleTools.mark_cooked({ recipe_id: 45, dry_run: true })).content[0].text)
    expect(saltRes.deductions).toHaveLength(0)
    expect(saltRes.skipped[0]).toMatchObject({ ingredient: 'Salt', reason: 'non_numeric_quantity' })
  })

  it('parses BeaverTails and DB-wide unit typos, hyphenated mixed fractions, and purpose prefixes', async () => {
    const { parseIngredientLine } = await import('../src/lib/recipeParsing.js')
    expect(parseIngredientLine('2 parts Yeast')).toMatchObject({ amount: 2, unit: 'part', name: 'Yeast' })
    expect(parseIngredientLine('6 tblsp Butter')).toMatchObject({ amount: 6, unit: 'tbsp', name: 'Butter' })
    expect(parseIngredientLine('2-1/2 cups Flour')).toMatchObject({ amount: 2.5, unit: 'cup', name: 'Flour' })
    expect(parseIngredientLine('for frying Oil')).toMatchObject({ amount: null, unit: 'for frying', name: 'Oil' })
    expect(parseIngredientLine('garnish Sugar')).toMatchObject({ amount: null, unit: 'garnish', name: 'Sugar' })
    expect(parseIngredientLine('garnish Lemon')).toMatchObject({ amount: null, unit: 'garnish', name: 'Lemon' })
    expect(parseIngredientLine('To Glaze Egg')).toMatchObject({ amount: null, unit: 'to glaze', name: 'Egg' })
    expect(parseIngredientLine('For brushing Milk')).toMatchObject({ amount: null, unit: 'for brushing', name: 'Milk' })
    expect(parseIngredientLine('Sprinkling Chilli')).toMatchObject({ amount: null, unit: 'sprinkling', name: 'Chilli' })
    expect(parseIngredientLine('1 knob Butter')).toMatchObject({ amount: 1, unit: 'knob', name: 'Butter' })
    expect(parseIngredientLine('1 tbls Black Treacle')).toMatchObject({ amount: 1, unit: 'tbsp', name: 'Black Treacle' })
    expect(parseIngredientLine('1 -2 tsp coarse black pepper')).toMatchObject({ amount: 1, unit: 'tsp', name: 'coarse black pepper' })

    const beavertails = {
      id: 141,
      title: 'BeaverTails',
      cook_time: 30,
      servings: 6,
      image_url: 'https://www.themealdb.com/images/media/meals/beavertails.jpg',
      ingredient_lines: [
        '1/2 cup Water',
        '2 parts Yeast',
        '1/2 cup Sugar',
        '1/2 cup Milk',
        '6 tblsp Butter',
        '2 Eggs',
        '1 ½ tsp Salt',
        '2-1/2 cups Flour',
        'for frying Oil',
        'garnish Lemon',
        'garnish Sugar',
        'garnish Cinnamon',
      ],
      instructions: '1. Mix warm water, yeast, and sugar.\n2. Knead with milk, butter, eggs, salt, and flour.',
      tags: [],
      quality_score: 2,
    }
    const tools = createToolHandlers({
      supabase: createMockSupabase({
        recipes: [beavertails],
        fridge: [
          { id: 'ye', user_id: USER.id, name: 'Instant Yeast', quantity: 10, unit: 'g', category: 'pantry' },
          { id: 'oi', user_id: USER.id, name: 'Olive oil', quantity: 500, unit: 'ml', category: 'pantry' },
          { id: 'bu', user_id: USER.id, name: 'Butter', quantity: 250, unit: 'g', category: 'dairy' },
          { id: 'su', user_id: USER.id, name: 'Sugar', quantity: 500, unit: 'g', category: 'pantry' },
        ],
        staples: ['water', 'salt'],
      }),
      user: USER,
    })
    const detail = JSON.parse((await tools.get_recipe({ recipe_id: 141 })).content[0].text)
    const missing = detail.missing.map((i) => i.name)
    expect(missing).not.toContain('Yeast')
    expect(missing).not.toContain('Oil')
    expect(missing).not.toContain('Butter')
    expect(missing).not.toContain('Sugar')
  })

  it('strips quantity words, matches pepper/yeast/oil, splits labeled steps, and estimates chill+bake time', async () => {
    const supabase = createMockSupabase({
      recipes: [{
        ...EMPANADAS_ROW,
        ingredient_lines: [
          ...EMPANADAS_ROW.ingredient_lines,
          '1 packet Active Dry Yeast',
          'Drizzle (for cooking) sunflower oil',
        ],
      }],
      fridge: [
        { id: 'beef', user_id: USER.id, name: 'Ground Beef', quantity: 100, unit: 'g', category: 'protein' },
        { id: 'fl', user_id: USER.id, name: 'All-purpose flour', quantity: 500, unit: 'g', category: 'grains' },
        { id: 'bu', user_id: USER.id, name: 'Butter', quantity: 200, unit: 'g', category: 'dairy' },
        { id: 'eg', user_id: USER.id, name: 'Eggs', quantity: 4, unit: '', category: 'dairy' },
        { id: 'on', user_id: USER.id, name: 'Yellow Onion', quantity: 2, unit: '', category: 'produce' },
        { id: 'ol', user_id: USER.id, name: 'Green Olives', quantity: 100, unit: 'g', category: 'pantry' },
        { id: 'ye', user_id: USER.id, name: 'Instant Yeast', quantity: 1, unit: 'packet', category: 'pantry' },
        { id: 'oi', user_id: USER.id, name: 'Olive oil', quantity: 500, unit: 'ml', category: 'pantry' },
      ],
      staples: ['salt', 'black pepper', 'water', 'cumin', 'paprika'],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const detail = JSON.parse((await tools.get_recipe({ recipe_id: 45 })).content[0].text)

    const allNames = [...detail.have, ...detail.missing].map((i) => i.name)
    expect(allNames).toContain('Cumin')
    expect(allNames).toContain('Pepper')
    expect(allNames).toContain('Carrots')
    expect(allNames).toContain('Brown Lentils')
    expect(allNames.some((n) => /^(teaspoon|ounces|to taste|drizzle)\b/i.test(n))).toBe(false)

    const missingNames = detail.missing.map((i) => i.name)
    expect(missingNames).not.toContain('Pepper')
    expect(missingNames).not.toContain('Active Dry Yeast')
    expect(missingNames).not.toContain('sunflower oil')

    expect(detail.match_pct).toBeLessThan(80)
    expect(detail.short_ingredients.some((s) => /Ground Beef/i.test(s.name) && s.coverage_pct === 20)).toBe(true)

    expect(detail.instructions.length).toBeGreaterThanOrEqual(5)
    expect(detail.instructions.some((s) => /^Pro Tips:?$/i.test(s.step))).toBe(false)
    expect(detail.instructions.some((s) => s.step.startsWith('Tip:'))).toBe(true)
    expect(detail.ready_in_minutes).toBeGreaterThanOrEqual(60)
  })

  it('decodes &amp;, strips dangling "(Adopted", deduplicates carrots, and preserves/combines quantities', async () => {
    const supabase = createMockSupabase({
      fridge: [],
      staples: ['black pepper', 'yeast', 'oil'],
      saved: [
        {
          user_id: USER.id,
          recipe_id: 1039,
          recipe_json: {
            id: 1039,
            title: 'English Pub Beef &amp; Kidney Stew in Yorkshire Pudding (Adopted',
            extendedIngredients: [
              { name: 'Carrot', original: 'Carrots', amount: null, unit: '' },
              { name: 'ounces Carrots', original: '12 ounces Carrots', amount: null, unit: '' },
              { name: 'To taste Pepper', original: 'To taste Pepper', amount: null, unit: '' },
              { name: 'Flour', original: '200 g Flour', amount: 200, unit: 'g' },
              { name: 'Flour', original: '100 g Flour', amount: 100, unit: 'g' },
              { name: 'Garlic', original: '2 Garlic', amount: 2, unit: '' },
              { name: 'Garlic Clove', original: '50 g Garlic', amount: 50, unit: 'g' },
            ],
          },
        },
      ],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const list = JSON.parse((await tools.get_shopping_list({ weeks: 2 })).content[0].text)

    expect(list.by_recipe[0].label).toBe('English Pub Beef & Kidney Stew in Yorkshire Pudding')
    const carrots = list.items.find((i) => /carrot/i.test(i.name))
    expect(carrots).toMatchObject({ amount: 12, unit: 'oz', display: '12 oz' })

    const flour = list.items.find((i) => /flour/i.test(i.name))
    expect(flour).toMatchObject({ amount: 300, unit: 'g', display: '300 g' })

    const garlic = list.items.find((i) => /garlic/i.test(i.name))
    expect(garlic.display).toBe('2 + 50 g')
  })

  it('parses container units after parenthetical pack sizes cleanly', () => {
    expect(parseIngredientLine('1 (6 oz) can tomato paste')).toEqual({
      amount: 1,
      unit: 'can',
      name: 'tomato paste',
    })
    expect(parseIngredientLine('2 (8 oz) cans crescent dinner rolls')).toEqual({
      amount: 2,
      unit: 'can',
      name: 'crescent dinner rolls',
    })
    expect(parseIngredientLine('3 (8 oz) packages cream cheese')).toEqual({
      amount: 3,
      unit: 'package',
      name: 'cream cheese',
    })
  })

  it('blocks hidden (quality_score=0) recipes in get_recipe and mark_cooked, and warns in get_shopping_list', async () => {
    const supabase = createMockSupabase({
      recipes: [{
        id: 1088,
        title: 'Dinner Rolls',
        quality_score: 0,
        ingredient_lines: ['18 tsp salt', '8 cup milk'],
      }],
      saved: [{
        user_id: USER.id,
        recipe_id: 1088,
        recipe_json: {
          id: 1088,
          title: 'Dinner Rolls',
          extendedIngredients: [{ name: 'salt', original: '18 tsp salt', amount: 18, unit: 'tsp' }],
        },
      }],
    })
    const tools = createToolHandlers({ supabase, user: USER })

    const getRes = await tools.get_recipe({ recipe_id: 1088 })
    expect(getRes.isError).toBe(true)
    expect(getRes.content[0].text).toMatch(/temporarily hidden/i)
    expect(getRes.content[0].text).not.toMatch(/18 tsp salt/i)

    const cookRes = await tools.mark_cooked({ recipe_id: 1088, dry_run: true })
    expect(cookRes.isError).toBe(true)
    expect(cookRes.content[0].text).toMatch(/temporarily hidden/i)

    const list = JSON.parse((await tools.get_shopping_list({ weeks: 2 })).content[0].text)
    expect(list.warnings).toHaveLength(1)
    expect(list.warnings[0]).toMatch(/Dinner Rolls.*temporarily hidden/i)
    expect(list.by_recipe[0].hidden_warning).toMatch(/temporarily hidden/i)
  })

  it('merges "1 (6 oz) can tomato paste" and "1 tbsp tomato paste" under a single tomato paste entry', async () => {
    const supabase = createMockSupabase({
      saved: [
        {
          user_id: USER.id,
          recipe_id: 1077,
          recipe_json: {
            id: 1077,
            title: 'Crafty Crescent Lasagna',
            extendedIngredients: [{ name: 'tomato paste', original: '1 (6 oz) can tomato paste', amount: 1, unit: 'can' }],
          },
        },
        {
          user_id: USER.id,
          recipe_id: 1039,
          recipe_json: {
            id: 1039,
            title: 'English Pub Beef & Kidney Stew in Yorkshire Pudding',
            extendedIngredients: [{ name: 'tomato paste', original: '1 tbsp tomato paste', amount: 1, unit: 'tbsp' }],
          },
        },
      ],
    })
    const tools = createToolHandlers({ supabase, user: USER })
    const list = JSON.parse((await tools.get_shopping_list({ weeks: 2 })).content[0].text)

    const tpItems = list.items.filter((i) => /tomato paste/i.test(i.name))
    expect(tpItems).toHaveLength(1)
    expect(tpItems[0].name).toBe('tomato paste')
    expect(tpItems[0].display).toBe('1 can + 1 tbsp')
  })

  it('keeps ¼ and ⅛ fractions exact in get_recipe and get_shopping_list', async () => {
    const supabase = createMockSupabase({
      recipes: [{
        id: 2001,
        title: 'Herb Gratin',
        servings: 4,
        quality_score: 2,
        ingredient_lines: [
          '1/4 cup parmesan cheese',
          '1/4 tsp tarragon',
          '1/8 tsp cayenne pepper',
        ],
      }],
      saved: [{
        user_id: USER.id,
        recipe_id: 2001,
        recipe_json: {
          id: 2001,
          title: 'Herb Gratin',
          extendedIngredients: [
            { name: 'parmesan cheese', original: '1/4 cup parmesan cheese', amount: 0.25, unit: 'cup' },
            { name: 'tarragon', original: '1/4 tsp tarragon', amount: 0.25, unit: 'tsp' },
            { name: 'cayenne pepper', original: '1/8 tsp cayenne pepper', amount: 0.125, unit: 'tsp' },
          ],
        },
      }],
    })
    const tools = createToolHandlers({ supabase, user: USER })

    const rec = JSON.parse((await tools.get_recipe({ recipe_id: 2001 })).content[0].text)
    expect(rec.allergen_note).toBe('Diet tags are automatic. Check ingredient labels if you have an allergy.')
    expect(rec.missing.find((i) => i.name === 'parmesan cheese').display).toBe('¼ cup parmesan cheese')
    expect(rec.missing.find((i) => i.name === 'tarragon').display).toBe('¼ tsp tarragon')
    expect(rec.missing.find((i) => i.name === 'cayenne pepper').display).toBe('⅛ tsp cayenne pepper')

    const list = JSON.parse((await tools.get_shopping_list({ weeks: 2 })).content[0].text)
    expect(list.items.find((i) => i.name === 'parmesan cheese').display).toBe('¼ cup')
    expect(list.items.find((i) => i.name === 'tarragon').display).toBe('¼ tsp')
    expect(list.items.find((i) => i.name === 'cayenne pepper').display).toBe('⅛ tsp')
  })
})

describe('MCP abuse and rate-limit guards', () => {
  it('throttles repeated auth failures per IP before calling authenticate again', async () => {
    const { createRateLimiter } = await import('./_lib/rateLimit.js')
    const authSpy = vi.fn(async () => ({
      ok: false,
      status: 401,
      error: 'invalid_token',
      message: 'Invalid token.',
    }))
    const handler = createMcpHandler({
      authenticate: authSpy,
      authFailLimiter: createRateLimiter({ maxRequests: 2, windowMs: 60_000 }),
      userLimiter: createRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
    })

    const makeReq = () => createMockReq({ headers: { 'x-real-ip': '203.0.113.7', authorization: 'Bearer bad' } })
    const r1 = createMockRes()
    const r2 = createMockRes()
    const r3 = createMockRes()
    await handler(makeReq(), r1)
    await handler(makeReq(), r2)
    await handler(makeReq(), r3)

    expect(r1.statusCode).toBe(401)
    expect(r2.statusCode).toBe(401)
    expect(r3.statusCode).toBe(429)
    expect(r3.getHeader('Retry-After')).toBeTruthy()
    expect(authSpy).toHaveBeenCalledTimes(2)
  })

  it('throttles excessive authenticated MCP requests per user with 429 and Retry-After', async () => {
    const { createRateLimiter } = await import('./_lib/rateLimit.js')
    const supabase = createMockSupabase()
    const handler = createMcpHandler({
      authenticate: async () => ({ ok: true, user: USER, supabase }),
      authFailLimiter: createRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      userLimiter: createRateLimiter({ maxRequests: 1, windowMs: 60_000 }),
    })

    const req1 = createMockReq({
      headers: { authorization: 'Bearer valid', accept: 'application/json' },
      body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } } },
    })
    const req2 = createMockReq({
      headers: { authorization: 'Bearer valid', accept: 'application/json' },
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    })
    const res1 = createMockRes()
    const res2 = createMockRes()
    await handler(req1, res1)
    await handler(req2, res2)

    expect(res1.statusCode).toBe(200)
    expect(res2.statusCode).toBe(429)
    expect(res2.getHeader('Retry-After')).toBeTruthy()
  })

  it('rejects oversized Bearer tokens, untrusted *.vercel.app origins, and localhost in production', async () => {
    const { extractBearerToken, isAllowedOrigin, getPublicOrigin } = await import('./_lib/auth.js')
    expect(extractBearerToken({ headers: { authorization: `Bearer ${'a'.repeat(4097)}` } })).toBeNull()
    expect(extractBearerToken({ headers: { authorization: 'Bearer good.jwt.token' } })).toBe('good.jwt.token')
    expect(isAllowedOrigin('https://evil-forage-clone.vercel.app', { headers: { host: 'forages.cv' } })).toBe(false)
    expect(isAllowedOrigin('https://forages.cv', { headers: { host: 'forages.cv' } })).toBe(true)

    const prevEnv = process.env.VERCEL_ENV
    process.env.VERCEL_ENV = 'production'
    try {
      expect(isAllowedOrigin('http://localhost:3000', { headers: { host: 'forages.cv' } })).toBe(false)
    } finally {
      if (prevEnv === undefined) delete process.env.VERCEL_ENV
      else process.env.VERCEL_ENV = prevEnv
    }

    expect(getPublicOrigin({ headers: { host: 'forages.cv', 'x-forwarded-proto': 'javascript' } })).toBe('https://forages.cv')
  })

  it('caps concurrent unauthenticated MCP bursts at authFailLimiter maxRequests', async () => {
    const { createRateLimiter } = await import('./_lib/rateLimit.js')
    const authSpy = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15))
      return { ok: false, status: 401, error: 'invalid_token', message: 'Invalid token.' }
    })
    const handler = createMcpHandler({
      authenticate: authSpy,
      authFailLimiter: createRateLimiter({ maxRequests: 2, windowMs: 60_000 }),
      userLimiter: createRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
    })

    const results = await Promise.all(
      Array.from({ length: 8 }, () => {
        const res = createMockRes()
        return handler(createMockReq({ headers: { 'x-real-ip': '203.0.113.99', authorization: 'Bearer bad' } }), res).then(() => res)
      }),
    )

    expect(authSpy).toHaveBeenCalledTimes(2)
    expect(results.filter((r) => r.statusCode === 401)).toHaveLength(2)
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(6)
  })

  it('caps add_fridge_items parsed text output at 100 items, validates calendar dates, and sanitizes DB errors', async () => {
    const supabase = createMockSupabase()
    const handlers = createToolHandlers({ supabase, user: USER })
    const manyItems = Array.from({ length: 130 }, (_, i) => `item${i}`).join(', ')
    const res = await handlers.add_fridge_items({ text: manyItems })
    const payload = JSON.parse(res.content[0].text)
    expect(payload.total_processed).toBe(100)
    expect(payload.added_count).toBe(100)

    const itemSchema = TOOL_METADATA.add_fridge_items.inputSchema.items.unwrap().element
    expect(itemSchema.safeParse({ name: 'milk', expires_on: '2026-99-99' }).success).toBe(false)
    expect(itemSchema.safeParse({ name: 'milk', expires_on: '2026-02-30' }).success).toBe(false)
    expect(itemSchema.safeParse({ name: 'milk', expires_on: '2026-12-30' }).success).toBe(true)

    const errSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: async () => ({ data: null, error: { message: 'relation public.secret_col violated' } }),
          }),
        }),
      }),
    }
    const errHandlers = createToolHandlers({ supabase: errSupabase, user: USER })
    const errRes = await errHandlers.get_fridge()
    expect(errRes.isError).toBe(true)
    expect(errRes.content[0].text).not.toContain('secret_col')
  })
})
