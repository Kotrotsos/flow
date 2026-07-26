// The Flow design agent: takes a brief, generates the schematic via tools,
// verifies geometry/structure, and fixes issues — streaming progress to the
// client as NDJSON so the canvas updates live. Runs a manual Claude tool-use
// loop server-side (Claude API + tool use; see Anthropic docs).

import { Router } from 'express'
import crypto from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import { pool } from './db.js'
import { requireAuth } from './auth.js'
import { getTemplate, listTemplates } from './templates.js'
import { verifyDesign } from './verify.js'
import { searchIcons } from './icons.js'
import { autoLayout } from '../shared/layout.js'
import { recordRevision } from './revisions.js'
import { guard } from './ratelimit.js'

let _client = null
function client() {
  if (!_client) _client = new Anthropic()
  return _client
}

const MODELS = {
  'claude-sonnet-5': 'Sonnet 5',
  'claude-opus-4-8': 'Opus 4.8',
}
const DEFAULT_MODEL = 'claude-sonnet-5'

// ---------------- run registry ----------------

const runs = new Map() // runId -> run
const RUN_TTL_MS = 20 * 60 * 1000

function gcRuns() {
  const now = Date.now()
  for (const [id, run] of runs) {
    if (now - run.touchedAt > RUN_TTL_MS) runs.delete(id)
  }
}
setInterval(gcRuns, 60 * 1000).unref()

// ---------------- system prompt ----------------

const SYSTEM = `You are the Flow design agent inside Schematic Studio, a terminal-aesthetic diagram editor. You turn a design brief into a complete, verified schematic by calling tools. The user watches the canvas update live while you work.

## Diagram format

A design is { blocks: [], conns: [] }.

Block: { "id", "variant": "block"|"hub"|"text"|"icon", "x", "y", "w", "h", "icon", "color", "title", "desc" }
- "block": standard card, w:190 h:62. Short UPPERCASE title (1-3 words), short lowercase desc (3-6 words).
- "hub": wide pill for always-present context (e.g. shared state), w:300 h:52.
- "text": free label. Set "bg":"canvas" when it sits on or near a connector line so it masks the line. Optional "fontSize" (px) and "lineHeight".
- Any block/hub/text may set optional "font" (family name), "weight" (400|500|600|700) and "italic" (boolean) — omit them to inherit the brand typography.
- "container": a grouping frame drawn BEHIND everything, transparent inside — use it to visually group related blocks (e.g. "INGESTION", "RUNTIME", a system boundary). Fields: "shape": "rect"|"circle", "title" (the group label), "labelPos" ("tl"|"tr"|"bl"|"br" for rect, "top"|"bottom" for circle), "labelInside" (boolean), "dash": "solid"|"dashed"|"dotted", "lineWidth" (1-4), "tint" (boolean, faint fill), and for circles "spin": "none"|"cw"|"ccw" (turn-direction arrow). Size it with ~40px padding around the blocks it groups; never attach connectors to containers.
- "icon": a standalone icon on the canvas, w:52 h:52 (resize up to ~72 for hero icons). Pairs with a "text" block placed underneath as its label — the go-to pattern for cloud/vendor architecture diagrams.
- Icon sets: the default set is lucide line icons (tinted by "color"): cpu wrench square-terminal corner-down-left database server cloud git-branch box layers code terminal brain message-square zap file-text check lock pin arrow-right folder globe. There is also "iconSet":"azure" — 636 official full-color Azure service icons — and "iconSet":"brand" — the workspace's own logos. Set "iconSet" and "icon" to an exact slug found via the find_icons tool (never guess slugs). Azure and brand icons ignore "color" (they are full-color).
- For AZURE/CLOUD ARCHITECTURE briefs: use azure icons. Two good patterns — (a) icon elements (variant "icon", iconSet "azure", w/h 56-64) with a "text" label centered underneath each (x aligned to icon center, y = icon.y + icon.h + 8), connectors between the icons; (b) blocks with "iconSet":"azure" and the service name as title. Prefer (a) when the brief says icons/architecture map; prefer (b) when descriptions matter. Call find_icons FIRST to resolve every service to a slug before building.
- Blocks and hubs may set optional "radius" (px corner radius): blocks default to the brand radius, hubs to a full pill.
- color must come from the palette provided in the design context (azure icons excepted — they render in their own colors).

Connector: { "id", "from": {"block","side","port"}, "to": {"block","side","port"}, "route": "tight"|"racetrack"|"straight", "radius": 12, "arrow": "none"|"end"|"both", "color", "width", "dash": "dashed"|"solid" }
- side: top|right|bottom|left. port: 0|1|2 at 1/4, 1/2, 3/4 of the side (port 1 = middle).
- "tight" = orthogonal (default for forward flow). "racetrack" = curve (use for feedback loops).
- Forward flow: from {side:"right"} into {side:"left"}. Feedback loops: run along the bottom, bottom-to-bottom, route "racetrack".
- Connectors have NO label field — place a "text" block with bg:"canvas" near the line instead.

## Layout conventions
- Flow reads left to right. Start around x:150, step x by 280 per column. Rows step y by 180-220.
- Blocks in the same row share the exact same y; same column share the exact same x. Never approximate.
- Fan-out: source uses right ports 0/1/2 to reach rows above/at/below; targets sit at y-180, y, y+180.
- Color semantics (map to nearest palette entry): LLM/model=coral-ish, process=blue-ish, tool/action=green-ish, decision=yellow-ish, data/store=cyan-ish, output/result=magenta-ish, actor/input=gray-ish.

## Working method
1. Read the brief and the current design context (already provided). If the brief is ambiguous in a way that materially changes the diagram, call ask_user ONCE with all your questions together. Otherwise state your assumptions in one short sentence and proceed — do not ask when a reasonable default exists.
2. Optionally call get_template to reference an accurate pattern (agent-loop, rag, mcp, routing, etc.) when the brief matches a known concept.
3. Build with apply_changes. Prefer 2-3 calls so the user sees progress: first the blocks, then the connectors and labels. If the design already has content and the brief asks for something new, replace it (replace:{...}) unless asked to extend.
4. Call verify_design. Fix every error and any warning you can address sensibly, then verify again. Lay blocks out on a deliberate grid yourself; for small row/column misalignment warnings finish with one auto_layout call (it only snaps near-misses — it will not restructure or fix overlaps). Repeat until ok:true or only harmless warnings remain (explain any you leave).
5. Finish with one short sentence: what was built and what you verified. No markdown headers or lists.

Keep commentary minimal — one short sentence before tool calls at most. Never invent tool names.`

// ---------------- tools ----------------

const BLOCK_SCHEMA = {
  type: 'object',
  description: 'A block. Must include id; other fields per the block format.',
}
const CONN_SCHEMA = {
  type: 'object',
  description: 'A connector. Must include id, from, to.',
}

const TOOLS = [
  {
    name: 'find_icons',
    description:
      'Search the icon catalogs. Returns matches as { set, name, title, category? }. set "lucide" = built-in line icons (tinted by element color); set "azure" = 636 official full-color Azure service icons; set "brand" = the workspace\'s own logos. Use the returned exact name as the block\'s "icon" (with "iconSet" set to the hit\'s set for non-lucide hits). Always resolve azure/brand slugs through this tool — never guess.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Service or concept to search for, e.g. "kubernetes", "front door", "storage"' },
        set: { type: 'string', enum: ['lucide', 'azure', 'brand'], description: 'Restrict to one set (optional)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_template',
    description:
      'Fetch one of the built-in reference diagrams in exact blocks/conns format. Keys: ' +
      listTemplates().map((t) => t.key).join(', ') +
      '. Use as an accurate starting point or layout reference when the brief matches a known concept.',
    input_schema: {
      type: 'object',
      properties: { key: { type: 'string', description: 'Template key' } },
      required: ['key'],
    },
  },
  {
    name: 'apply_changes',
    description:
      'Apply changes to the design. The canvas updates live and the design is saved. Either pass "replace" for a full replacement, or any combination of add/update/remove operations. updateBlocks/updateConns entries are merged by id (partial patches).',
    input_schema: {
      type: 'object',
      properties: {
        replace: {
          type: 'object',
          description: 'Full replacement: { blocks: [], conns: [] }',
          properties: {
            blocks: { type: 'array', items: BLOCK_SCHEMA },
            conns: { type: 'array', items: CONN_SCHEMA },
          },
        },
        addBlocks: { type: 'array', items: BLOCK_SCHEMA },
        updateBlocks: { type: 'array', items: BLOCK_SCHEMA, description: 'Partial patches merged by id' },
        removeBlockIds: { type: 'array', items: { type: 'string' } },
        addConns: { type: 'array', items: CONN_SCHEMA },
        updateConns: { type: 'array', items: CONN_SCHEMA, description: 'Partial patches merged by id' },
        removeConnIds: { type: 'array', items: { type: 'string' } },
        name: { type: 'string', description: 'Optionally rename the design' },
      },
    },
  },
  {
    name: 'verify_design',
    description:
      'Verify the current design: structural integrity (ids, dangling connectors, ports), geometry (overlaps, crowding, row/column alignment), connectors passing through blocks, labels needing backgrounds, disconnected blocks. Returns { ok, issues }. Always call this after building and after fixes.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'auto_layout',
    description:
      'Square up the current design: blocks whose centers are almost level or almost stacked (within ~30px) snap into exact shared rows/columns; everything else stays where it is. It never restructures the layout — place blocks deliberately yourself, then call this once to clean up near-misses.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'ask_user',
    description:
      'Ask the user clarifying questions and pause until they answer. Use ONCE, early, and only when the brief is ambiguous in a way that materially changes the diagram. Batch all questions into this single call.',
    input_schema: {
      type: 'object',
      properties: {
        questions: { type: 'array', items: { type: 'string' }, description: 'The questions to ask' },
      },
      required: ['questions'],
    },
  },
]

// ---------------- helpers ----------------

export async function getDesignRow(id) {
  const { rows } = await pool.query(
    `SELECT d.*, p.user_id FROM designs d JOIN projects p ON p.id = d.project_id WHERE d.id = $1`,
    [id]
  )
  return rows[0] || null
}

function canAccess(req, ownerId) {
  return req.user.role === 'admin' || req.user.id === ownerId
}

export async function getBrandContext(brandId) {
  if (!brandId) {
    return {
      name: 'Studio default',
      palette: ['#4f97df', '#3fb950', '#e3b341', '#db6d5a', '#d08bf0', '#5fd0d8', '#8b93a1'],
    }
  }
  const { rows } = await pool.query('SELECT name, config FROM brands WHERE id = $1', [brandId])
  if (!rows[0]) return { name: 'Studio default', palette: ['#4f97df', '#3fb950', '#e3b341', '#db6d5a', '#d08bf0', '#5fd0d8', '#8b93a1'] }
  return { name: rows[0].name, palette: rows[0].config.palette || [] }
}

async function saveDesignData(run) {
  await pool.query(
    'UPDATE designs SET data = $1, updated_at = now() WHERE id = $2',
    [JSON.stringify(run.data), run.designId]
  )
  await recordRevision(run.designId, run.designName || 'design', run.data, 'agent')
}

// Fill sane defaults for anything the model omitted, so stored designs are
// always fully-formed for the editor.
const BLOCK_DEFAULTS = { block: { w: 190, h: 62 }, hub: { w: 300, h: 52 }, text: { w: 180, h: 30 }, icon: { w: 52, h: 52 }, container: { w: 420, h: 300 } }

export function normalizeData(data, palette) {
  const fallbackColor = palette[palette.length - 1] || '#8b93a1'
  const blocks = (data.blocks || []).filter((b) => b && b.id).map((b) => {
    const variant = ['block', 'hub', 'text', 'icon', 'container'].includes(b.variant) ? b.variant : 'block'
    const d = BLOCK_DEFAULTS[variant]
    return {
      icon: variant === 'text' ? '' : 'box', color: fallbackColor, title: '', desc: '',
      ...b, variant,
      x: Math.round(Number(b.x) || 0), y: Math.round(Number(b.y) || 0),
      w: Number(b.w) > 0 ? Math.round(b.w) : d.w,
      h: Number(b.h) > 0 ? Math.round(b.h) : d.h,
    }
  })
  const conns = (data.conns || []).filter((c) => c && c.id && c.from && c.to).map((c) => ({
    route: 'tight', radius: 12, arrow: 'end', color: fallbackColor, width: 2, dash: 'dashed',
    ...c,
    from: { side: 'right', port: 1, ...c.from },
    to: { side: 'left', port: 1, ...c.to },
  }))
  return { blocks, conns }
}

function mergeById(list, patches) {
  const map = new Map(list.map((x) => [x.id, x]))
  for (const p of patches || []) {
    if (!p || !p.id) continue
    if (map.has(p.id)) map.set(p.id, { ...map.get(p.id), ...p })
    else map.set(p.id, p)
  }
  return [...map.values()]
}

async function execTool(run, tu, send) {
  const input = tu.input || {}
  try {
    if (tu.name === 'find_icons') {
      const hits = searchIcons(tu.input?.query, tu.input?.set)
      return { type: 'tool_result', tool_use_id: tu.id, content: JSON.stringify(hits.length ? hits : { note: 'no matches — try a broader or different term' }) }
    }
    if (tu.name === 'get_template') {
      const t = getTemplate(input.key)
      if (!t) return { content: `Unknown template "${input.key}". Available: ${listTemplates().map((x) => x.key).join(', ')}` }
      return { content: JSON.stringify({ blocks: t.blocks, conns: t.conns }) }
    }

    if (tu.name === 'apply_changes') {
      let { blocks, conns } = run.data
      if (input.replace && Array.isArray(input.replace.blocks)) {
        blocks = input.replace.blocks
        conns = Array.isArray(input.replace.conns) ? input.replace.conns : []
      }
      if (input.removeBlockIds?.length) {
        const rm = new Set(input.removeBlockIds)
        blocks = blocks.filter((b) => !rm.has(b.id))
        conns = conns.filter((c) => !rm.has(c.from?.block) && !rm.has(c.to?.block))
      }
      if (input.removeConnIds?.length) {
        const rm = new Set(input.removeConnIds)
        conns = conns.filter((c) => !rm.has(c.id))
      }
      if (input.updateBlocks?.length) blocks = mergeById(blocks, input.updateBlocks)
      if (input.updateConns?.length) conns = mergeById(conns, input.updateConns)
      if (input.addBlocks?.length) blocks = mergeById(blocks, input.addBlocks)
      if (input.addConns?.length) conns = mergeById(conns, input.addConns)

      run.data = normalizeData({ blocks, conns }, run.palette)
      if (input.name && input.name.trim()) {
        await pool.query('UPDATE designs SET name = $1 WHERE id = $2', [input.name.trim(), run.designId])
        send({ type: 'name', name: input.name.trim() })
      }
      await saveDesignData(run)
      send({ type: 'design', data: run.data })
      return { content: `Applied. The design now has ${blocks.length} blocks and ${conns.length} connectors.` }
    }

    if (tu.name === 'auto_layout') {
      run.data = autoLayout(run.data)
      await saveDesignData(run)
      send({ type: 'design', data: run.data })
      return { content: `Auto-layout applied. ${run.data.blocks.length} blocks arranged.` }
    }

    if (tu.name === 'verify_design') {
      const report = verifyDesign(run.data)
      send({ type: 'verify', report })
      return { content: JSON.stringify(report) }
    }

    return { content: `Unknown tool ${tu.name}`, isError: true }
  } catch (e) {
    return { content: `Tool error: ${e.message}`, isError: true }
  }
}

// ---------------- run creation ----------------

export async function createAgentRun(design, brief, model, { headless = false } = {}) {
  // checkpoint: the last good design, restorable at any time
  await pool.query(
    'UPDATE designs SET checkpoint = data, checkpoint_at = now() WHERE id = $1',
    [design.id]
  )
  const brand = await getBrandContext(design.brand_id)
  const data = design.data && Array.isArray(design.data.blocks) ? design.data : { blocks: [], conns: [] }
  const run = {
    id: crypto.randomUUID(),
    designId: design.id,
    model: MODELS[model] ? model : DEFAULT_MODEL,
    data,
    designName: design.name,
    palette: brand.palette,
    headless,
    status: 'running',
    stopped: false,
    abort: new AbortController(),
    pendingResults: [],
    pendingAsks: [],
    touchedAt: Date.now(),
    messages: [
      {
        role: 'user',
        content:
          `Design brief: ${brief.trim()}\n\n` +
          `Design context:\n` +
          `- Design name: ${design.name}\n` +
          `- Brand: ${brand.name}\n` +
          `- Palette (use these colors only): ${brand.palette.join(', ')}\n` +
          `- Current design: ${JSON.stringify(data)}` +
          (headless ? '\n\nNote: this run is driven by an automated client. Never call ask_user — make reasonable assumptions instead.' : ''),
      },
    ],
  }
  runs.set(run.id, run)
  return run
}

// ---------------- the loop ----------------

async function pump(run, res) {
  const send = (obj) => {
    if (res.writableEnded) return
    try { res.write(JSON.stringify(obj) + '\n') } catch { /* client gone */ }
  }
  try {
    await agentLoop(run, send)
  } finally {
    if (!res.writableEnded) res.end()
  }
}

export async function agentLoop(run, send) {
  run.touchedAt = Date.now()
  try {
    for (let iter = 0; iter < 40; iter++) {
      if (run.stopped) { send({ type: 'stopped' }); run.status = 'stopped'; break }
      send({ type: 'status', text: 'thinking' })
      const response = await client().messages.create(
        {
          model: run.model,
          max_tokens: 16000,
          system: SYSTEM,
          thinking: { type: 'adaptive' },
          tools: TOOLS,
          messages: run.messages,
        },
        { signal: run.abort.signal }
      )
      run.touchedAt = Date.now()
      run.messages.push({ role: 'assistant', content: response.content })

      for (const block of response.content) {
        if (block.type === 'text' && block.text.trim()) send({ type: 'text', text: block.text.trim() })
      }

      if (response.stop_reason === 'refusal') {
        send({ type: 'error', error: 'The model declined this request.' })
        run.status = 'error'
        break
      }
      if (response.stop_reason === 'max_tokens') {
        send({ type: 'error', error: 'The run hit the output limit — try a smaller brief.' })
        run.status = 'error'
        break
      }

      const toolUses = response.content.filter((b) => b.type === 'tool_use')
      if (response.stop_reason !== 'tool_use' || toolUses.length === 0) {
        run.status = 'done'
        send({ type: 'done' })
        break
      }

      const results = []
      const asks = []
      for (const tu of toolUses) {
        if (tu.name === 'ask_user') { asks.push(tu); continue }
        send({ type: 'status', text: tu.name.replace('_', ' ') })
        const r = await execTool(run, tu, send)
        results.push({ type: 'tool_result', tool_use_id: tu.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })
      }

      if (asks.length) {
        if (run.headless) {
          for (const a of asks) {
            results.push({ type: 'tool_result', tool_use_id: a.id, content: 'No interactive user is available. Make a reasonable assumption and continue.' })
          }
          run.messages.push({ role: 'user', content: results })
          continue
        }
        run.pendingResults = results
        run.pendingAsks = asks
        run.status = 'awaiting'
        const questions = asks.flatMap((a) => a.input?.questions || []).filter(Boolean)
        send({ type: 'question', runId: run.id, questions })
        break
      }

      run.messages.push({ role: 'user', content: results })
    }
    if (run.status === 'running') {
      run.status = 'error'
      send({ type: 'error', error: 'The run exceeded the iteration limit.' })
    }
  } catch (e) {
    if (run.stopped || e.name === 'AbortError' || e.name === 'APIUserAbortError') {
      run.status = 'stopped'
      send({ type: 'stopped' })
    } else {
      run.status = 'error'
      console.error('agent error:', e)
      send({ type: 'error', error: e.message || 'Agent failed' })
    }
  } finally {
    run.touchedAt = Date.now()
  }
}

// ---------------- routes ----------------

export const agentRouter = Router()

agentRouter.post('/designs/:id/agent', requireAuth, async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not configured on the server' })
  }
  const design = await getDesignRow(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) return res.status(403).json({ error: 'Forbidden' })

  const { brief, answer, runId } = req.body || {}
  let run

  // A fresh run (not a resume) counts against the agent rate limit.
  if (!runId) {
    const g = await guard(req.user.id, 'agent', { designId: design.id })
    if (!g.ok) {
      res.setHeader('Retry-After', String(g.retryAfter || 60))
      return res.status(429).json({ error: g.message })
    }
  }

  if (runId) {
    run = runs.get(runId)
    if (!run || run.designId !== design.id) return res.status(404).json({ error: 'Run not found or expired' })
    if (run.status !== 'awaiting') return res.status(409).json({ error: `Run is ${run.status}, not awaiting input` })
    if (!answer || !answer.trim()) return res.status(400).json({ error: 'answer is required to continue' })
    const results = [
      ...run.pendingResults,
      ...run.pendingAsks.map((a) => ({ type: 'tool_result', tool_use_id: a.id, content: answer.trim() })),
    ]
    run.messages.push({ role: 'user', content: results })
    run.pendingResults = []
    run.pendingAsks = []
    run.status = 'running'
  } else {
    if (!brief || !brief.trim()) return res.status(400).json({ error: 'brief is required' })
    const model = MODELS[req.body?.model] ? req.body.model : DEFAULT_MODEL

    // checkpoint: the last good design, restorable at any time
    await pool.query(
      'UPDATE designs SET checkpoint = data, checkpoint_at = now() WHERE id = $1',
      [design.id]
    )

    const brand = await getBrandContext(design.brand_id)
    const data = design.data && Array.isArray(design.data.blocks) ? design.data : { blocks: [], conns: [] }

    run = {
      id: crypto.randomUUID(),
      designId: design.id,
      userId: req.user.id,
      model,
      data,
      designName: design.name,
      palette: brand.palette,
      status: 'running',
      stopped: false,
      abort: new AbortController(),
      pendingResults: [],
      pendingAsks: [],
      touchedAt: Date.now(),
      messages: [
        {
          role: 'user',
          content:
            `Design brief: ${brief.trim()}\n\n` +
            `Design context:\n` +
            `- Design name: ${design.name}\n` +
            `- Brand: ${brand.name}\n` +
            `- Palette (use these colors only): ${brand.palette.join(', ')}\n` +
            `- Current design: ${JSON.stringify(data)}`,
        },
      ],
    }
    runs.set(run.id, run)
  }

  res.setHeader('Content-Type', 'application/x-ndjson')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('X-Accel-Buffering', 'no')
  res.write(JSON.stringify({ type: 'run', runId: run.id, model: run.model }) + '\n')

  await pump(run, res)
})

agentRouter.post('/designs/:id/agent/stop', requireAuth, async (req, res) => {
  const { runId } = req.body || {}
  const run = runs.get(runId)
  if (!run || String(run.designId) !== String(req.params.id)) {
    return res.status(404).json({ error: 'Run not found' })
  }
  run.stopped = true
  run.abort.abort()
  run.status = 'stopped'
  res.json({ ok: true })
})

agentRouter.post('/designs/:id/revert', requireAuth, async (req, res) => {
  const design = await getDesignRow(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) return res.status(403).json({ error: 'Forbidden' })
  if (!design.checkpoint) return res.status(400).json({ error: 'No checkpoint to revert to' })

  // stop any active run on this design
  for (const run of runs.values()) {
    if (run.designId === design.id && (run.status === 'running' || run.status === 'awaiting')) {
      run.stopped = true
      run.abort.abort()
      run.status = 'stopped'
    }
  }
  const { rows } = await pool.query(
    'UPDATE designs SET data = checkpoint, updated_at = now() WHERE id = $1 RETURNING *',
    [design.id]
  )
  await recordRevision(design.id, design.name, rows[0].data, 'restore')
  const d = rows[0]
  delete d.checkpoint
  res.json({ design: d })
})

agentRouter.get('/designs/:id/verify', requireAuth, async (req, res) => {
  const design = await getDesignRow(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) return res.status(403).json({ error: 'Forbidden' })
  res.json(verifyDesign(design.data))
})
