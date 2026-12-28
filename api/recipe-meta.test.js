import { describe, expect, it, vi } from 'vitest'
import {
  buildRecipeMeta,
  createRecipeMetaHandler,
  escapeHtml,
  injectRecipeMeta,
} from './recipe-meta.js'

const SHELL_HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>Forage · Cook what is already in your fridge</title>
    <meta name="description" content="Default desc" />
    <meta property="og:title" content="Forage" />
    <meta property="og:description" content="Default OG" />
    <meta property="og:image" content="https://forages.cv/og-image.jpg" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Default alt" />
    <meta name="twitter:title" content="Forage" />
    <meta name="twitter:description" content="Default twitter" />
    <meta name="twitter:image" content="https://forages.cv/og-image.jpg" />
    <meta name="twitter:image:alt" content="Default alt" />
  </head>
  <body><div id="root"></div></body>
</html>`

function mockRes() {
  const headers = {}
  const res = {
    statusCode: 200,
    headers,
    body: '',
    setHeader(k, v) { headers[k.toLowerCase()] = v },
    status(code) { this.statusCode = code; return this },
    send(payload) { this.body = payload; return this },
    end(payload) { this.body = payload; return this },
  }
  return res
}

describe('api/recipe-meta', () => {
  it('HTML-escapes special characters and preserves literal $ sequences in replacements', () => {
    expect(escapeHtml(`A & B <script>"x"</script> 'y'`)).toBe(
      'A &amp; B &lt;script&gt;&quot;x&quot;&lt;/script&gt; &#39;y&#39;',
    )

    const meta = buildRecipeMeta({
      id: 42,
      title: `Mac &amp; Cheese $5 <script>alert(1)</script>`,
      image_url: 'https://cdn.example.com/mac.jpg',
      cook_time: 25,
      servings: 4,
      cuisine: 'American',
      tags: ['vegetarian'],
    })
    const html = injectRecipeMeta(SHELL_HTML, meta)

    expect(html).toContain('<title>Mac &amp; Cheese $5 &lt;script&gt;alert(1)&lt;/script&gt; · Forage</title>')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('<link rel="canonical" href="https://forages.cv/r/42" />')
    expect(html).toContain('<meta property="og:url" content="https://forages.cv/r/42" />')
    expect(html).toContain('<meta property="og:image" content="https://cdn.example.com/mac.jpg" />')
    expect(html).not.toContain('og:image:width')
  })

  it('returns 200 with cached recipe meta headers for valid public recipes', async () => {
    const handler = createRecipeMetaHandler({
      loadShell: vi.fn().mockResolvedValue(SHELL_HTML),
      fetchRecipe: vi.fn().mockResolvedValue({
        status: 'ok',
        row: {
          id: 7,
          title: 'Ghormeh Sabzi',
          image_url: 'https://cdn.example.com/ghormeh.webp',
          cook_time: 90,
          servings: 4,
          cuisine: 'Iranian',
          tags: ['gluten-free'],
          quality_score: 2,
        },
      }),
    })

    const res = mockRes()
    await handler({ method: 'GET', query: { id: '7' } }, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('public, s-maxage=86400, stale-while-revalidate=604800')
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(res.headers['x-forage-meta']).toBe('hit')
    expect(res.body).toContain('<title>Ghormeh Sabzi · Forage</title>')
    expect(res.body).toContain('Iranian recipe · 90 min · serves 4 · gluten-free')
    expect(res.body).toContain('<link rel="canonical" href="https://forages.cv/r/7" />')
  })

  it('returns 404 with noindex and no canonical for invalid IDs, missing recipes, and hidden recipes', async () => {
    const loadShell = vi.fn().mockResolvedValue(SHELL_HTML)

    for (const [query, fetchResult] of [
      [{ id: 'abc' }, null],
      [{ id: '0' }, null],
      [{ id: '999999' }, { status: 'not_found' }],
      [{ id: '1088' }, { status: 'ok', row: { id: 1088, title: 'Dinner Rolls', quality_score: 0 } }],
    ]) {
      const fetchRecipe = vi.fn().mockResolvedValue(fetchResult)
      const handler = createRecipeMetaHandler({ loadShell, fetchRecipe })
      const res = mockRes()
      await handler({ method: 'GET', query }, res)

      expect(res.statusCode).toBe(404)
      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow')
      expect(res.body).toContain('<meta name="robots" content="noindex, nofollow" />')
      expect(res.body).not.toContain('rel="canonical"')
      if (fetchResult === null) expect(fetchRecipe).not.toHaveBeenCalled()
    }
  })

  it('falls back cleanly to SPA shell with self-referencing canonical on backend error', async () => {
    const handler = createRecipeMetaHandler({
      loadShell: vi.fn().mockResolvedValue(SHELL_HTML),
      fetchRecipe: vi.fn().mockResolvedValue({ status: 'error' }),
    })

    const res = mockRes()
    await handler({ method: 'GET', query: { id: '42' } }, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['x-forage-meta']).toBe('fallback')
    expect(res.headers['x-robots-tag']).toBeUndefined()
    expect(res.body).toContain('<link rel="canonical" href="https://forages.cv/r/42" />')
    expect(res.body).toContain('<div id="root"></div>')
  })

  it('rejects non-GET/HEAD methods with 405', async () => {
    const handler = createRecipeMetaHandler({
      loadShell: vi.fn(),
      fetchRecipe: vi.fn(),
    })
    const res = mockRes()
    await handler({ method: 'POST', query: { id: '7' } }, res)
    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('GET, HEAD')
  })
})
