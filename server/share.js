// Public share links, mounted at /s — no auth. A design with a share_token
// gets a read-only HTML page, a raw SVG (embeddable, always current), and a
// raw JSON endpoint.
import { Router } from 'express'
import { pool } from './db.js'
import { renderSVG, safeColor } from './svg.js'

export const publicRouter = Router()

async function bySharedToken(token) {
  const { rows } = await pool.query(
    `SELECT d.id, d.name, d.data, d.updated_at, b.config AS brand_config, b.name AS brand_name
     FROM designs d LEFT JOIN brands b ON b.id = d.brand_id
     WHERE d.share_token = $1`,
    [token]
  )
  return rows[0] || null
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Extensions pick the representation; .svg/.json are registered before the
// bare page route so they match first.
publicRouter.get('/:token.svg', async (req, res) => {
  const row = await bySharedToken(req.params.token)
  if (!row) return res.status(404).type('text/plain').send('Not found')
  const svg = renderSVG(row.data, row.brand_config, { background: req.query.bg !== '0' })
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache')
  res.send(svg)
})

publicRouter.get('/:token.json', async (req, res) => {
  const row = await bySharedToken(req.params.token)
  if (!row) return res.status(404).json({ error: 'Not found' })
  res.setHeader('Cache-Control', 'no-cache')
  res.json({ name: row.name, updated_at: row.updated_at, data: row.data })
})

publicRouter.get('/:token', async (req, res) => {
  const row = await bySharedToken(req.params.token)
  if (!row) return res.status(404).type('text/plain').send('Not found')
  const svg = renderSVG(row.data, row.brand_config)
  const bg = safeColor(row.brand_config && row.brand_config.canvasBg, '#0e1116')
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache')
  res.send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(row.name)} — Flow</title>
<style>
  * { margin: 0; box-sizing: border-box; }
  body { min-height: 100vh; display: flex; flex-direction: column; background: ${bg};
         font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace; }
  header { display: flex; align-items: center; gap: 10px; padding: 14px 20px; }
  header .prompt { color: #3fb950; font-weight: 700; }
  header .name { color: #e6e9ef; font-size: 14px; font-weight: 600;
                 font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
  header .meta { color: #6c7482; font-size: 11px; margin-left: auto; }
  main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 12px 20px 20px; }
  main svg { max-width: 100%; height: auto; }
  footer { padding: 10px 20px 16px; color: #6c7482; font-size: 11px; }
  footer a { color: #6a86f5; text-decoration: none; }
</style>
</head>
<body>
<header><span class="prompt">❯</span><span class="name">${esc(row.name)}</span><span class="meta">updated ${new Date(row.updated_at).toISOString().slice(0, 16).replace('T', ' ')} UTC</span></header>
<main>${svg}</main>
<footer>read-only share · made with <a href="/">Flow</a> · <a href="/s/${esc(req.params.token)}.svg">svg</a> · <a href="/s/${esc(req.params.token)}.json">json</a></footer>
</body>
</html>`)
})
