// Flow MCP server over streamable HTTP. RED-first for T7.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startServer, stopServer, api, login, scratchProject } from './helpers.js'

let base
let token
let scratch

before(async () => {
  base = await startServer()
  token = await login()
  scratch = await scratchProject(token)
})

after(async () => {
  await scratch.cleanup()
  await stopServer()
})

async function mcpClient() {
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  })
  const client = new Client({ name: 'flow-test', version: '1.0.0' })
  await client.connect(transport)
  return client
}

const textOf = (r) => r.content.find((c) => c.type === 'text')?.text
const jsonOf = (r) => JSON.parse(textOf(r))

test('mcp: initializes and lists the expected tools', async () => {
  const client = await mcpClient()
  const { tools } = await client.listTools()
  const names = tools.map((t) => t.name)
  for (const expected of [
    'list_projects', 'create_project', 'list_designs', 'get_design', 'create_design',
    'update_design', 'delete_design', 'list_templates', 'get_template', 'list_brands',
    'verify_design', 'auto_layout', 'share_design', 'generate_design', 'list_icons',
  ]) {
    assert.ok(names.includes(expected), `missing tool ${expected}`)
  }
  await client.close()
})

test('mcp: template → design → verify → autolayout → share round-trip', async () => {
  const client = await mcpClient()

  const tpls = jsonOf(await client.callTool({ name: 'list_templates', arguments: {} }))
  assert.equal(tpls.length, 11)

  const created = jsonOf(await client.callTool({
    name: 'create_design',
    arguments: { projectId: scratch.projectId, templateKey: 'routing', name: 'mcp made' },
  }))
  assert.ok(created.id)
  assert.equal(created.name, 'mcp made')

  const got = jsonOf(await client.callTool({ name: 'get_design', arguments: { designId: created.id } }))
  assert.equal(got.data.blocks.length, 6)

  const verdict = jsonOf(await client.callTool({ name: 'verify_design', arguments: { designId: created.id } }))
  assert.equal(verdict.ok, true)

  const laid = jsonOf(await client.callTool({ name: 'auto_layout', arguments: { designId: created.id } }))
  assert.ok(laid.blocks >= 6)

  const shared = jsonOf(await client.callTool({ name: 'share_design', arguments: { designId: created.id, enable: true } }))
  assert.ok(shared.urls.svg.includes('/s/'))
  const pub = await fetch(shared.urls.svg)
  assert.equal(pub.status, 200)

  // visible through the normal API too
  const viaApi = await api(`/api/designs/${created.id}`, { token })
  assert.equal(viaApi.body.design.name, 'mcp made')

  await client.close()
})

test('mcp: update_design validates data shape', async () => {
  const client = await mcpClient()
  const created = jsonOf(await client.callTool({
    name: 'create_design', arguments: { projectId: scratch.projectId, name: 'shape check' },
  }))
  const bad = await client.callTool({ name: 'update_design', arguments: { designId: created.id, data: { nope: true } } })
  assert.ok(bad.isError || /blocks/.test(textOf(bad)), 'invalid data rejected')
  await client.close()
})

test('mcp: list_brands returns the shared workspace brands', async () => {
  const client = await mcpClient()
  const brands = jsonOf(await client.callTool({ name: 'list_brands', arguments: {} }))
  assert.ok(Array.isArray(brands) && brands.length >= 5, 'seeded preset brands visible to a normal user')
  assert.ok(brands.every((b) => b.id && b.name))
  await client.close()
})

test('mcp: update_design ignores blank names', async () => {
  const client = await mcpClient()
  const created = jsonOf(await client.callTool({
    name: 'create_design', arguments: { projectId: scratch.projectId, name: 'keep me' },
  }))
  await client.callTool({ name: 'update_design', arguments: { designId: created.id, name: '   ' } })
  const got = jsonOf(await client.callTool({ name: 'get_design', arguments: { designId: created.id } }))
  assert.equal(got.name, 'keep me')
  await client.close()
})

test('mcp: auto_layout rejects malformed design data', async () => {
  const client = await mcpClient()
  const created = jsonOf(await client.callTool({
    name: 'create_design', arguments: { projectId: scratch.projectId, name: 'legacy mcp' },
  }))
  const { pool } = await import('../server/db.js')
  await pool.query(`UPDATE designs SET data = '{"nodes": []}' WHERE id = $1`, [created.id])
  const res = await client.callTool({ name: 'auto_layout', arguments: { designId: created.id } })
  assert.ok(res.isError, 'refuses to lay out non-{blocks,conns} data')
  await client.close()
})

test('mcp: list_icons searches both icon sets', async () => {
  const client = await mcpClient()
  const az = jsonOf(await client.callTool({ name: 'list_icons', arguments: { query: 'kubernetes' } }))
  assert.ok(az.some((i) => i.set === 'azure' && i.name === 'kubernetes-services'), 'azure hit')
  const lu = jsonOf(await client.callTool({ name: 'list_icons', arguments: { query: 'database' } }))
  assert.ok(lu.some((i) => i.set === 'lucide' && i.name === 'database'), 'lucide hit')
  const all = jsonOf(await client.callTool({ name: 'list_icons', arguments: { query: 'firewall', set: 'azure' } }))
  assert.ok(all.every((i) => i.set === 'azure'))
  await client.close()
})

test('mcp: rejects unauthenticated connections', async () => {
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`))
  const client = new Client({ name: 'anon', version: '1.0.0' })
  await assert.rejects(() => client.connect(transport))
})
