// Flow MCP server — streamable HTTP at /mcp, stateless (one server+transport
// per request), authenticated with the same JWT bearer tokens as the REST API.
// Gives agent clients (Claude Code, Claude Desktop, etc.) first-class tools
// over projects, designs, templates, brands, verification, layout, sharing,
// and the design agent itself.
import { Router } from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { pool } from './db.js'
import { requireAuth } from './auth.js'
import { listTemplates, getTemplate } from './templates.js'
import { verifyDesign } from './verify.js'
import { searchIcons } from './icons.js'
import { autoLayout } from '../shared/layout.js'
import { recordRevision } from './revisions.js'
import { guard } from './ratelimit.js'
import { createAgentRun, agentLoop, getDesignRow, getBrandContext, normalizeData } from './agent.js'

const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] })
const fail = (msg) => ({ content: [{ type: 'text', text: `Error: ${msg}` }], isError: true })

async function ownedDesign(id, user) {
  const design = await getDesignRow(id)
  if (!design) throw new Error('Design not found')
  if (user.role !== 'admin' && design.user_id !== user.id) throw new Error('Design not found')
  return design
}

async function saveDesign(design, { name, data, brandId }, source) {
  const next = data !== undefined ? data : design.data
  const newName = name && name.trim() ? name.trim() : null
  await pool.query(
    `UPDATE designs SET name = COALESCE($1, name), data = $2,
       brand_id = COALESCE($3, brand_id), updated_at = now() WHERE id = $4`,
    [newName, JSON.stringify(next), brandId ?? null, design.id]
  )
  if (data !== undefined) await recordRevision(design.id, newName || design.name, next, source)
}

// Mutating tools count against the 'mcp' bucket; generate_design is an agent
// run and counts against the stricter 'agent' bucket instead. Read-only tools
// (list_*, get_*, verify) are never rate limited.
const MCP_MUTATING = new Set([
  'create_project', 'create_design', 'update_design', 'delete_design',
  'auto_layout', 'share_design',
])

function buildServer(user, baseUrl) {
  const server = new McpServer({ name: 'flow', version: '1.0.0' })
  const tool = (name, description, shape, handler) =>
    server.tool(name, description, shape, async (args) => {
      const bucket = name === 'generate_design' ? 'agent' : MCP_MUTATING.has(name) ? 'mcp' : null
      if (bucket) {
        const g = await guard(user.id, bucket, { tool: name })
        if (!g.ok) return fail(g.message)
      }
      try { return await handler(args ?? {}) } catch (e) { return fail(e.message) }
    })

  tool('list_projects', 'List your projects with design counts.', {}, async () => {
    const { rows } = await pool.query(
      `SELECT p.id, p.name, p.description, COUNT(d.id)::int AS design_count
       FROM projects p LEFT JOIN designs d ON d.project_id = p.id
       WHERE $1 OR p.user_id = $2
       GROUP BY p.id ORDER BY p.created_at DESC`,
      [user.role === 'admin', user.id]
    )
    return ok(rows)
  })

  tool('create_project', 'Create a new project.', {
    name: z.string().min(1),
    description: z.string().optional(),
  }, async ({ name, description }) => {
    const { rows } = await pool.query(
      'INSERT INTO projects (user_id, name, description) VALUES ($1, $2, $3) RETURNING id, name, description',
      [user.id, name, description || '']
    )
    return ok(rows[0])
  })

  tool('list_designs', 'List designs in a project (id, name, block/conn counts, share status).', {
    projectId: z.number().int(),
  }, async ({ projectId }) => {
    const { rows } = await pool.query(
      `SELECT d.id, d.name, d.updated_at, d.share_token IS NOT NULL AS shared,
              jsonb_array_length(COALESCE(d.data->'blocks', '[]'::jsonb)) AS blocks,
              jsonb_array_length(COALESCE(d.data->'conns', '[]'::jsonb)) AS conns
       FROM designs d JOIN projects p ON p.id = d.project_id
       WHERE d.project_id = $1 AND ($2 OR p.user_id = $3)
       ORDER BY d.updated_at DESC`,
      [projectId, user.role === 'admin', user.id]
    )
    return ok(rows)
  })

  tool('get_design', 'Fetch a design: name, brand, share state, and full diagram data (blocks + conns).', {
    designId: z.number().int(),
  }, async ({ designId }) => {
    const d = await ownedDesign(designId, user)
    return ok({ id: d.id, name: d.name, projectId: d.project_id, brandId: d.brand_id, shared: !!d.share_token, updated_at: d.updated_at, data: d.data })
  })

  tool('create_design', 'Create a design in a project — blank, from a template key, or with explicit data.', {
    projectId: z.number().int(),
    name: z.string().optional(),
    templateKey: z.string().optional(),
    brandId: z.number().int().optional(),
    data: z.object({ blocks: z.array(z.any()), conns: z.array(z.any()) }).optional(),
  }, async ({ projectId, name, templateKey, brandId, data }) => {
    const { rows: proj } = await pool.query(
      'SELECT id, user_id FROM projects WHERE id = $1', [projectId])
    if (!proj[0] || (user.role !== 'admin' && proj[0].user_id !== user.id)) return fail('Project not found')
    let payload = data || { blocks: [], conns: [] }
    let tplName = null
    if (templateKey) {
      const tpl = getTemplate(templateKey)
      if (!tpl) return fail(`Unknown template "${templateKey}". Use list_templates.`)
      payload = { blocks: tpl.blocks, conns: tpl.conns }
      tplName = tpl.name
    }
    const { rows } = await pool.query(
      `INSERT INTO designs (project_id, name, template_key, data, brand_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, name`,
      [projectId, name || tplName || 'Untitled design', templateKey ?? null, JSON.stringify(payload), brandId ?? null]
    )
    await recordRevision(rows[0].id, rows[0].name, payload, 'create')
    return ok(rows[0])
  })

  tool('update_design', 'Update a design: rename, set brand, and/or replace diagram data. Data must be { blocks: [], conns: [] }; it is normalized against the brand palette. Block variants: block, hub, text, icon, container. Blocks take optional iconSet ("azure" or "brand" — resolve slugs via list_icons), radius (px), font/weight/italic. Icon elements ({ variant:"icon" }) with text labels underneath are the standard cloud-architecture pattern.', {
    designId: z.number().int(),
    name: z.string().optional(),
    brandId: z.number().int().optional(),
    data: z.object({ blocks: z.array(z.any()), conns: z.array(z.any()) }).passthrough().optional(),
  }, async ({ designId, name, brandId, data }) => {
    const design = await ownedDesign(designId, user)
    let next
    if (data !== undefined) {
      if (!Array.isArray(data.blocks) || !Array.isArray(data.conns)) {
        return fail('data must be an object with "blocks" and "conns" arrays')
      }
      const brand = await getBrandContext(brandId ?? design.brand_id)
      next = normalizeData(data, brand.palette)
    }
    await saveDesign(design, { name, data: next, brandId }, 'mcp')
    return ok({ id: design.id, updated: true })
  })

  tool('delete_design', 'Permanently delete a design (and its revisions). Irreversible.', {
    designId: z.number().int(),
  }, async ({ designId }) => {
    const design = await ownedDesign(designId, user)
    await pool.query('DELETE FROM designs WHERE id = $1', [design.id])
    return ok({ id: design.id, deleted: true })
  })

  tool('list_templates', 'List the built-in diagram templates (key, name, description).', {}, async () =>
    ok(listTemplates()))

  tool('get_template', 'Fetch a template with its full diagram data.', {
    key: z.string(),
  }, async ({ key }) => {
    const tpl = getTemplate(key)
    if (!tpl) return fail(`Unknown template "${key}"`)
    return ok(tpl)
  })

  tool('list_icons', 'Search the icon catalogs for canvas elements. Sets: "lucide" (built-in line icons, tinted by element color), "azure" (636 official full-color Azure service icons) and "brand" (the workspace\'s own logos). Returns { set, name, title, category? } — use the exact name as a block\'s "icon", plus "iconSet":"<set>" for non-lucide icons. Blocks/hubs/icons all take icons; the icon variant ({ variant:"icon", w:52, h:52 }) with a text label underneath is the standard pattern for cloud architecture diagrams.', {
    query: z.string().min(1),
    set: z.enum(['lucide', 'azure', 'brand']).optional(),
  }, async ({ query, set }) => ok(searchIcons(query, set)))

  tool('list_brands', 'List brands/themes (id, name) available for designs.', {}, async () => {
    // brands are workspace-shared: same visibility as REST GET /api/brands
    const { rows } = await pool.query('SELECT id, name FROM brands ORDER BY id')
    return ok(rows)
  })

  tool('verify_design', 'Run the structural verifier: overlaps, dangling connectors, off-canvas blocks, port collisions. Returns { ok, issues }.', {
    designId: z.number().int(),
  }, async ({ designId }) => {
    const design = await ownedDesign(designId, user)
    return ok(verifyDesign(design.data))
  })

  tool('auto_layout', 'Square up a design: near-aligned blocks snap into exact shared rows/columns (~30px tolerance); nothing is restructured or reordered. Saves the result and records a revision.', {
    designId: z.number().int(),
  }, async ({ designId }) => {
    const design = await ownedDesign(designId, user)
    if (!design.data || !Array.isArray(design.data.blocks) || !Array.isArray(design.data.conns)) {
      return fail('Design data is not { blocks, conns } — cannot auto-layout')
    }
    const laid = { ...design.data, ...autoLayout(design.data) }
    await saveDesign(design, { data: laid }, 'mcp')
    return ok({ id: design.id, blocks: laid.blocks.length, conns: laid.conns.length })
  })

  tool('share_design', 'Enable or disable the public read-only share link. Returns page/svg/json URLs; the SVG is embeddable and always current.', {
    designId: z.number().int(),
    enable: z.boolean(),
  }, async ({ designId, enable }) => {
    const design = await ownedDesign(designId, user)
    const token = enable ? (design.share_token || crypto.randomBytes(16).toString('base64url')) : null
    await pool.query('UPDATE designs SET share_token = $1 WHERE id = $2', [token, design.id])
    return ok({
      shareToken: token,
      urls: token ? {
        page: `${baseUrl}/s/${token}`,
        svg: `${baseUrl}/s/${token}.svg`,
        json: `${baseUrl}/s/${token}.json`,
      } : null,
    })
  })

  tool('generate_design', 'Run the Flow design agent on a design: give it a brief, it builds and verifies the diagram (may take a minute or two). Runs headless — the agent makes assumptions instead of asking questions. The previous state is checkpointed on the design.', {
    designId: z.number().int(),
    brief: z.string().min(1),
    model: z.enum(['claude-sonnet-5', 'claude-opus-4-8']).optional(),
  }, async ({ designId, brief, model }) => {
    const design = await ownedDesign(designId, user)
    const run = await createAgentRun(design, brief, model, { headless: true })
    run.userId = user.id
    let summary = ''
    let verify = null
    let error = null
    await agentLoop(run, (ev) => {
      if (ev.type === 'text') summary = ev.text
      else if (ev.type === 'verify') verify = ev.report
      else if (ev.type === 'error') error = ev.error
    })
    if (error) return fail(error)
    const after = await getDesignRow(design.id)
    return ok({
      status: run.status,
      summary,
      verify,
      blocks: after.data.blocks.length,
      conns: after.data.conns.length,
    })
  })

  return server
}

export const mcpRouter = Router()

mcpRouter.post('/', requireAuth, async (req, res) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`
  const server = buildServer(req.user, baseUrl)
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  })
  res.on('close', () => { transport.close(); server.close() })
  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  } catch (e) {
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null })
    }
  }
})

// Stateless server: no SSE stream to resume, no session to delete.
const methodNotAllowed = (req, res) => res.status(405).json({
  jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null,
})
mcpRouter.get('/', requireAuth, methodNotAllowed)
mcpRouter.delete('/', requireAuth, methodNotAllowed)
