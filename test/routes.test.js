// API surface tests over the real app + local Postgres. RED-first for
// T4 (autolayout endpoint), T5 (revisions), T6 (share/SVG).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startServer, stopServer, api, login, scratchProject } from './helpers.js'
import { verifyDesign } from '../server/verify.js'

let token
let projectId
let cleanup

before(async () => {
  await startServer()
  token = await login()
  const scratch = await scratchProject(token)
  projectId = scratch.projectId
  cleanup = scratch.cleanup
})

after(async () => {
  await cleanup()
  await stopServer()
})

async function newDesign(body = {}) {
  const r = await api(`/api/projects/${projectId}/designs`, { method: 'POST', token, body })
  assert.equal(r.status, 201)
  return r.body.design
}

// ---------- auto-layout (T4) ----------

test('POST /designs/:id/autolayout squares up near-aligned blocks', async () => {
  const messy = {
    blocks: [
      { id: 'a', variant: 'block', x: 100, y: 402, w: 190, h: 62, icon: 'box', color: '#8b93a1', title: 'A', desc: '' },
      { id: 'b', variant: 'block', x: 400, y: 396, w: 190, h: 62, icon: 'box', color: '#8b93a1', title: 'B', desc: '' },
      { id: 'c', variant: 'block', x: 700, y: 411, w: 190, h: 62, icon: 'box', color: '#8b93a1', title: 'C', desc: '' },
    ],
    conns: [
      { id: 'c1', from: { block: 'a', side: 'right', port: 1 }, to: { block: 'b', side: 'left', port: 1 }, route: 'tight', radius: 12, arrow: 'end', color: '#8b93a1', width: 2, dash: 'dashed' },
    ],
  }
  const d = await newDesign({ name: 'layout test', data: messy })
  const r = await api(`/api/designs/${d.id}/autolayout`, { method: 'POST', token })
  assert.equal(r.status, 200)
  const out = r.body.design.data
  const [a, b, c] = ['a', 'b', 'c'].map((id) => out.blocks.find((x) => x.id === id))
  assert.equal(a.y, b.y, 'row squared up')
  assert.equal(b.y, c.y)
  assert.deepEqual([a.x, b.x, c.x], [100, 400, 700], 'no horizontal sweep')
  const report = verifyDesign(out)
  assert.ok(!report.issues.some((i) => i.code.startsWith('misaligned')))
})

test('autolayout requires access', async () => {
  const d = await newDesign({ name: 'auth test', templateKey: 'routing' })
  const r = await api(`/api/designs/${d.id}/autolayout`, { method: 'POST' })
  assert.equal(r.status, 401)
})

// ---------- version history (T5) ----------

test('saving data records revisions; identical saves dedup', async () => {
  const d = await newDesign({ name: 'rev test', templateKey: 'agent-loop' })
  const data1 = { blocks: [{ id: 'x', variant: 'block', x: 0, y: 0, w: 190, h: 62, icon: 'box', color: '#8b93a1', title: 'X', desc: '' }], conns: [] }
  await api(`/api/designs/${d.id}`, { method: 'PUT', token, body: { data: data1 } })
  await api(`/api/designs/${d.id}`, { method: 'PUT', token, body: { data: data1 } }) // identical — no new revision
  const data2 = { ...data1, blocks: [{ ...data1.blocks[0], x: 100 }] }
  await api(`/api/designs/${d.id}`, { method: 'PUT', token, body: { data: data2 } })

  const r = await api(`/api/designs/${d.id}/revisions`, { token })
  assert.equal(r.status, 200)
  const revs = r.body.revisions
  // create (template) + data1 + data2 = 3; the duplicate save adds nothing
  assert.equal(revs.length, 3)
  assert.ok(revs.every((x) => x.source))
  assert.ok(!('data' in revs[0]), 'list omits the data blob')
  assert.ok('blockCount' in revs[0])
})

test('revision fetch + restore round-trip', async () => {
  const d = await newDesign({ name: 'restore test', templateKey: 'routing' })
  const empty = { blocks: [{ id: 'only', variant: 'block', x: 0, y: 0, w: 190, h: 62, icon: 'box', color: '#8b93a1', title: 'ONLY', desc: '' }], conns: [] }
  await api(`/api/designs/${d.id}`, { method: 'PUT', token, body: { data: empty } })

  const list = await api(`/api/designs/${d.id}/revisions`, { token })
  const first = list.body.revisions[list.body.revisions.length - 1] // oldest = template state
  const one = await api(`/api/designs/${d.id}/revisions/${first.id}`, { token })
  assert.equal(one.status, 200)
  assert.ok(Array.isArray(one.body.revision.data.blocks))
  assert.ok(one.body.revision.data.blocks.length > 1, 'template revision has full data')

  const restored = await api(`/api/designs/${d.id}/revisions/${first.id}/restore`, { method: 'POST', token })
  assert.equal(restored.status, 200)
  assert.equal(restored.body.design.data.blocks.length, one.body.revision.data.blocks.length)

  const after = await api(`/api/designs/${d.id}/revisions`, { token })
  assert.equal(after.body.revisions[0].source, 'restore')
})

test('revisions are capped at 100 per design', async () => {
  const { recordRevision } = await import('../server/revisions.js')
  const { pool } = await import('../server/db.js')
  const d = await newDesign({ name: 'cap test' })
  for (let i = 0; i < 105; i++) {
    await recordRevision(d.id, 'cap test', { blocks: [{ id: `b${i}`, variant: 'block', x: i, y: 0, w: 190, h: 62 }], conns: [] }, 'save')
  }
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM design_revisions WHERE design_id = $1', [d.id])
  assert.ok(rows[0].n <= 100, `capped (got ${rows[0].n})`)
})

test('revisions require design access', async () => {
  const d = await newDesign({ name: 'rev auth' })
  const r = await api(`/api/designs/${d.id}/revisions`, {})
  assert.equal(r.status, 401)
})

// ---------- share links + SVG (T6) ----------

test('share enable → public page, svg and json; revoke → 404', async () => {
  const d = await newDesign({ name: 'share test', templateKey: 'agent-loop' })
  const on = await api(`/api/designs/${d.id}/share`, { method: 'POST', token, body: { enable: true } })
  assert.equal(on.status, 200)
  const t = on.body.shareToken
  assert.ok(t && t.length >= 16)
  assert.ok(on.body.urls.page.includes(`/s/${t}`))
  assert.ok(on.body.urls.svg.endsWith('.svg'))

  const page = await api(`/s/${t}`, { raw: true })
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.ok(html.includes('share test'), 'page shows the design name')
  assert.ok(html.includes('<svg'), 'page embeds the svg')

  const svg = await api(`/s/${t}.svg`, { raw: true })
  assert.equal(svg.status, 200)
  assert.match(svg.headers.get('content-type'), /image\/svg\+xml/)
  const body = await svg.text()
  assert.ok(body.startsWith('<svg'), 'raw svg document')
  assert.ok(body.includes('MODEL'), 'block titles render')
  assert.ok(body.includes('stroke-dasharray'), 'dashed connectors render')

  const json = await api(`/s/${t}.json`, { raw: true })
  assert.equal(json.status, 200)
  const jb = await json.json()
  assert.equal(jb.name, 'share test')
  assert.equal(jb.data.blocks.length, 5)

  const off = await api(`/api/designs/${d.id}/share`, { method: 'POST', token, body: { enable: false } })
  assert.equal(off.status, 200)
  assert.equal(off.body.shareToken, null)
  const gone = await api(`/s/${t}`, { raw: true })
  assert.equal(gone.status, 404)
})

test('share endpoints: wrong token 404, share requires auth', async () => {
  const bad = await api('/s/definitely-not-a-token', { raw: true })
  assert.equal(bad.status, 404)
  const d = await newDesign({ name: 'share auth' })
  const r = await api(`/api/designs/${d.id}/share`, { method: 'POST', body: { enable: true } })
  assert.equal(r.status, 401)
})

test('autolayout rejects malformed design data instead of wiping it', async () => {
  const created = await api(`/api/projects/${projectId}/designs`, {
    method: 'POST', token, body: { name: 'legacy shape' },
  })
  const id = created.body.design.id
  // simulate a legacy/foreign payload with no blocks/conns arrays
  const { pool } = await import('../server/db.js')
  await pool.query(`UPDATE designs SET data = '{"nodes": [{"id": "n1"}]}' WHERE id = $1`, [id])
  const res = await api(`/api/designs/${id}/autolayout`, { method: 'POST', token })
  assert.equal(res.status, 400)
  const after = await api(`/api/designs/${id}`, { token })
  assert.deepEqual(after.body.design.data.nodes, [{ id: 'n1' }], 'data untouched')
})

test('autolayout preserves unknown top-level data keys', async () => {
  const created = await api(`/api/projects/${projectId}/designs`, {
    method: 'POST', token, body: { name: 'extra keys', templateKey: 'routing' },
  })
  const id = created.body.design.id
  const design = created.body.design
  await api(`/api/designs/${id}`, {
    method: 'PUT', token,
    body: { data: { ...design.data, meta: { author: 'x' } } },
  })
  const res = await api(`/api/designs/${id}/autolayout`, { method: 'POST', token })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.design.data.meta, { author: 'x' }, 'extra key survives autolayout')
})

// ---------- iconsets ----------

test('iconset manifest and files are served', async () => {
  const man = await api('/iconsets/azure/manifest.json', { raw: true })
  assert.equal(man.status, 200)
  const entries = await man.json()
  assert.ok(entries.length > 500, 'full azure set present')
  assert.ok(entries.every((e) => e.name && e.title && e.category))
  const icon = await api(`/iconsets/azure/${entries[0].name}.svg`, { raw: true })
  assert.equal(icon.status, 200)
  assert.match(icon.headers.get('content-type'), /image\/svg\+xml/)
})

test('iconset misses 404 instead of falling through to the SPA', async () => {
  const missing = await api('/iconsets/azure/definitely-not-real.svg', { raw: true })
  assert.equal(missing.status, 404)
  const traversal = await api('/iconsets/azure/..%2f..%2fdb.js', { raw: true })
  assert.notEqual(traversal.status, 200)
})
