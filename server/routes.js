import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { pool } from './db.js'
import { login, signToken, requireAuth, requireAdmin } from './auth.js'
import { listTemplates, getTemplate } from './templates.js'
import { autoLayout } from '../shared/layout.js'
import { recordRevision } from './revisions.js'
import { getLimits, setLimits, usageByUser, usageTotals, recentEvents, rateLimitEnabled } from './ratelimit.js'
import crypto from 'node:crypto'

export const api = Router()

// ---------- auth ----------

api.post('/auth/login', async (req, res) => {
  const { username, password } = req.body || {}
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password are required' })
  }
  const user = await login(username, password)
  if (!user) return res.status(401).json({ error: 'Invalid credentials' })
  res.json({ token: signToken(user), user })
})

// Self-registration: open, but rate-limited per IP (in-memory — single
// instance assumption, same as the agent run registry).
const regHits = new Map()
const REG_LIMIT = 10
const REG_WINDOW_MS = 60 * 60 * 1000

api.post('/auth/register', async (req, res) => {
  const ip = req.ip || 'unknown'
  const now = Date.now()
  const hit = regHits.get(ip)
  if (!hit || now > hit.resetAt) {
    regHits.set(ip, { count: 1, resetAt: now + REG_WINDOW_MS })
  } else if (++hit.count > REG_LIMIT) {
    return res.status(429).json({ error: 'Too many registrations from this address — try again later' })
  }

  const username = String(req.body?.username || '').trim()
  const password = req.body?.password
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._@-]{2,63}$/.test(username)) {
    return res.status(400).json({ error: 'Username must be 3-64 characters: letters, digits, . _ @ -' })
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' })
  }
  const hash = await bcrypt.hash(String(password), 10)
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (username, password_hash, role) VALUES ($1, $2, 'user')
       RETURNING id, username, role`,
      [username, hash]
    )
    res.status(201).json({ token: signToken(rows[0]), user: rows[0] })
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'That username is taken' })
    throw e
  }
})

api.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user })
})

// ---------- templates ----------

api.get('/templates', requireAuth, (req, res) => {
  res.json({ templates: listTemplates() })
})

api.get('/templates/:key', requireAuth, (req, res) => {
  const t = getTemplate(req.params.key)
  if (!t) return res.status(404).json({ error: 'Unknown template' })
  res.json({ template: t })
})

// ---------- helpers ----------

async function getProject(id) {
  const { rows } = await pool.query('SELECT * FROM projects WHERE id = $1', [id])
  return rows[0] || null
}

async function getDesign(id) {
  const { rows } = await pool.query(
    `SELECT d.*, p.user_id FROM designs d
     JOIN projects p ON p.id = d.project_id
     WHERE d.id = $1`,
    [id]
  )
  return rows[0] || null
}

function canAccess(req, ownerId) {
  return req.user.role === 'admin' || req.user.id === ownerId
}

// Never ship the checkpoint blob with design payloads (checkpoint_at stays).
function publicDesign(d) {
  if (!d) return d
  const { checkpoint, ...rest } = d
  return rest
}

function validDesignData(data) {
  return (
    data &&
    typeof data === 'object' &&
    Array.isArray(data.blocks) &&
    Array.isArray(data.conns)
  )
}

// ---------- brands ----------
// Brands are shared across the workspace: everyone can list and use them,
// only the creator or an admin can modify them.

function validBrandConfig(config) {
  return config && typeof config === 'object' && !Array.isArray(config)
}

api.get('/brands', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT b.*, u.username AS creator,
            (SELECT count(*)::int FROM designs d WHERE d.brand_id = b.id) AS design_count
     FROM brands b JOIN users u ON u.id = b.user_id
     ORDER BY b.id`
  )
  res.json({ brands: rows })
})

api.post('/brands', requireAuth, async (req, res) => {
  const { name, config = {} } = req.body || {}
  if (!name || !name.trim()) return res.status(400).json({ error: 'name is required' })
  if (!validBrandConfig(config)) return res.status(400).json({ error: 'config must be an object' })
  const { rows } = await pool.query(
    'INSERT INTO brands (user_id, name, config) VALUES ($1, $2, $3) RETURNING *',
    [req.user.id, name.trim(), JSON.stringify(config)]
  )
  res.status(201).json({ brand: rows[0] })
})

async function getBrand(id) {
  const { rows } = await pool.query('SELECT * FROM brands WHERE id = $1', [id])
  return rows[0] || null
}

api.get('/brands/:id', requireAuth, async (req, res) => {
  const brand = await getBrand(req.params.id)
  if (!brand) return res.status(404).json({ error: 'Brand not found' })
  res.json({ brand })
})

api.put('/brands/:id', requireAuth, async (req, res) => {
  const brand = await getBrand(req.params.id)
  if (!brand) return res.status(404).json({ error: 'Brand not found' })
  if (!canAccess(req, brand.user_id)) return res.status(403).json({ error: 'Forbidden' })
  const name = req.body?.name?.trim() || brand.name
  let config = brand.config
  if (req.body?.config !== undefined) {
    if (!validBrandConfig(req.body.config)) {
      return res.status(400).json({ error: 'config must be an object' })
    }
    config = req.body.config
  }
  const { rows } = await pool.query(
    'UPDATE brands SET name = $1, config = $2, updated_at = now() WHERE id = $3 RETURNING *',
    [name, JSON.stringify(config), brand.id]
  )
  res.json({ brand: rows[0] })
})

api.delete('/brands/:id', requireAuth, async (req, res) => {
  const brand = await getBrand(req.params.id)
  if (!brand) return res.status(404).json({ error: 'Brand not found' })
  if (!canAccess(req, brand.user_id)) return res.status(403).json({ error: 'Forbidden' })
  await pool.query('DELETE FROM brands WHERE id = $1', [brand.id])
  res.json({ ok: true })
})

// ---------- projects ----------

api.get('/projects', requireAuth, async (req, res) => {
  const all = req.query.all === '1' && req.user.role === 'admin'
  const { rows } = await pool.query(
    `SELECT p.*, u.username AS owner,
            (SELECT count(*)::int FROM designs d WHERE d.project_id = p.id) AS design_count
     FROM projects p JOIN users u ON u.id = p.user_id
     ${all ? '' : 'WHERE p.user_id = $1'}
     ORDER BY p.updated_at DESC`,
    all ? [] : [req.user.id]
  )
  res.json({ projects: rows })
})

api.post('/projects', requireAuth, async (req, res) => {
  const { name, description = '' } = req.body || {}
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'name is required' })
  }
  const { rows } = await pool.query(
    'INSERT INTO projects (user_id, name, description) VALUES ($1, $2, $3) RETURNING *',
    [req.user.id, name.trim(), description]
  )
  res.status(201).json({ project: rows[0] })
})

api.get('/projects/:id', requireAuth, async (req, res) => {
  const project = await getProject(req.params.id)
  if (!project) return res.status(404).json({ error: 'Project not found' })
  if (!canAccess(req, project.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  const { rows: designs } = await pool.query(
    `SELECT id, project_id, name, template_key, created_at, updated_at,
            jsonb_array_length(COALESCE(data->'blocks', data->'nodes')) AS block_count
     FROM designs WHERE project_id = $1 ORDER BY updated_at DESC`,
    [project.id]
  )
  res.json({ project, designs })
})

api.put('/projects/:id', requireAuth, async (req, res) => {
  const project = await getProject(req.params.id)
  if (!project) return res.status(404).json({ error: 'Project not found' })
  if (!canAccess(req, project.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  const name = req.body?.name?.trim() || project.name
  const description = req.body?.description ?? project.description
  const { rows } = await pool.query(
    'UPDATE projects SET name = $1, description = $2, updated_at = now() WHERE id = $3 RETURNING *',
    [name, description, project.id]
  )
  res.json({ project: rows[0] })
})

api.delete('/projects/:id', requireAuth, async (req, res) => {
  const project = await getProject(req.params.id)
  if (!project) return res.status(404).json({ error: 'Project not found' })
  if (!canAccess(req, project.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  await pool.query('DELETE FROM projects WHERE id = $1', [project.id])
  res.json({ ok: true })
})

// ---------- designs ----------

api.post('/projects/:id/designs', requireAuth, async (req, res) => {
  const project = await getProject(req.params.id)
  if (!project) return res.status(404).json({ error: 'Project not found' })
  if (!canAccess(req, project.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  const { name, templateKey = null, data = null, brandId = null } = req.body || {}

  let designData = { blocks: [], conns: [] }
  if (templateKey) {
    const t = getTemplate(templateKey)
    if (!t) return res.status(400).json({ error: `Unknown template: ${templateKey}` })
    designData = { blocks: t.blocks, conns: t.conns }
  }
  if (data) {
    if (!validDesignData(data)) {
      return res.status(400).json({ error: 'data must be { blocks: [], conns: [] }' })
    }
    designData = data
  }
  if (brandId !== null && !(await getBrand(brandId))) {
    return res.status(400).json({ error: `Unknown brand: ${brandId}` })
  }
  const designName =
    (name && name.trim()) ||
    (templateKey ? getTemplate(templateKey).name : 'Untitled design')

  const { rows } = await pool.query(
    'INSERT INTO designs (project_id, name, template_key, data, brand_id) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [project.id, designName, templateKey, JSON.stringify(designData), brandId]
  )
  if (designData.blocks.length) await recordRevision(rows[0].id, designName, designData, 'save')
  res.status(201).json({ design: rows[0] })
})

api.get('/designs/:id', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  res.json({ design: publicDesign(design) })
})

api.put('/designs/:id', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  const name = req.body?.name?.trim() || design.name
  let data = design.data
  if (req.body?.data !== undefined) {
    if (!validDesignData(req.body.data)) {
      return res.status(400).json({ error: 'data must be { blocks: [], conns: [] }' })
    }
    data = req.body.data
  }
  let brandId = design.brand_id
  if (req.body?.brandId !== undefined) {
    if (req.body.brandId !== null && !(await getBrand(req.body.brandId))) {
      return res.status(400).json({ error: `Unknown brand: ${req.body.brandId}` })
    }
    brandId = req.body.brandId
  }
  const { rows } = await pool.query(
    'UPDATE designs SET name = $1, data = $2, brand_id = $3, updated_at = now() WHERE id = $4 RETURNING *',
    [name, JSON.stringify(data), brandId, design.id]
  )
  if (req.body?.data !== undefined) await recordRevision(design.id, name, data, 'save')
  res.json({ design: publicDesign(rows[0]) })
})

api.post('/designs/:id/autolayout', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  if (!design.data || !Array.isArray(design.data.blocks) || !Array.isArray(design.data.conns)) {
    return res.status(400).json({ error: 'Design data is not { blocks, conns } — cannot auto-layout' })
  }
  const data = { ...design.data, ...autoLayout(design.data) }
  const { rows } = await pool.query(
    'UPDATE designs SET data = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [JSON.stringify(data), design.id]
  )
  await recordRevision(design.id, design.name, data, 'save')
  res.json({ design: publicDesign(rows[0]) })
})

api.post('/designs/:id/share', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) return res.status(403).json({ error: 'Forbidden' })
  const enable = req.body?.enable !== false
  const token = enable ? (design.share_token || crypto.randomBytes(16).toString('base64url')) : null
  await pool.query('UPDATE designs SET share_token = $1 WHERE id = $2', [token, design.id])
  const base = `${req.protocol}://${req.get('host')}`
  res.json({
    shareToken: token,
    urls: token ? {
      page: `${base}/s/${token}`,
      svg: `${base}/s/${token}.svg`,
      json: `${base}/s/${token}.json`,
    } : null,
  })
})

api.get('/designs/:id/revisions', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) return res.status(403).json({ error: 'Forbidden' })
  const { rows } = await pool.query(
    `SELECT id, name, source, created_at,
            jsonb_array_length(data->'blocks') AS "blockCount",
            jsonb_array_length(data->'conns') AS "connCount"
     FROM design_revisions WHERE design_id = $1 ORDER BY id DESC`,
    [design.id]
  )
  res.json({ revisions: rows })
})

api.get('/designs/:id/revisions/:revId', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) return res.status(403).json({ error: 'Forbidden' })
  const { rows } = await pool.query(
    'SELECT * FROM design_revisions WHERE id = $1 AND design_id = $2',
    [req.params.revId, design.id]
  )
  if (!rows[0]) return res.status(404).json({ error: 'Revision not found' })
  res.json({ revision: rows[0] })
})

api.post('/designs/:id/revisions/:revId/restore', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) return res.status(403).json({ error: 'Forbidden' })
  const { rows: revs } = await pool.query(
    'SELECT * FROM design_revisions WHERE id = $1 AND design_id = $2',
    [req.params.revId, design.id]
  )
  if (!revs[0]) return res.status(404).json({ error: 'Revision not found' })
  const { rows } = await pool.query(
    'UPDATE designs SET data = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [JSON.stringify(revs[0].data), design.id]
  )
  await recordRevision(design.id, design.name, revs[0].data, 'restore')
  res.json({ design: publicDesign(rows[0]) })
})

api.delete('/designs/:id', requireAuth, async (req, res) => {
  const design = await getDesign(req.params.id)
  if (!design) return res.status(404).json({ error: 'Design not found' })
  if (!canAccess(req, design.user_id)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  await pool.query('DELETE FROM designs WHERE id = $1', [design.id])
  res.json({ ok: true })
})

// ---------- admin ----------

api.get('/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.username, u.role, u.created_at,
            (SELECT count(*)::int FROM projects p WHERE p.user_id = u.id) AS project_count
     FROM users u ORDER BY u.id`
  )
  res.json({ users: rows })
})

api.post('/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const { username, password, role = 'user' } = req.body || {}
  if (!username || !username.trim() || !password || password.length < 6) {
    return res
      .status(400)
      .json({ error: 'username and a password of at least 6 characters are required' })
  }
  if (!['admin', 'user'].includes(role)) {
    return res.status(400).json({ error: 'role must be admin or user' })
  }
  const hash = await bcrypt.hash(password, 10)
  try {
    const { rows } = await pool.query(
      'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id, username, role, created_at',
      [username.trim(), hash, role]
    )
    res.status(201).json({ user: rows[0] })
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Username already exists' })
    }
    throw err
  }
})

api.delete('/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id)
  if (id === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account' })
  }
  const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [id])
  if (rowCount === 0) return res.status(404).json({ error: 'User not found' })
  res.json({ ok: true })
})

api.put('/admin/users/:id/limits', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id)
  const { rowCount } = await pool.query('SELECT 1 FROM users WHERE id = $1', [id])
  if (!rowCount) return res.status(404).json({ error: 'User not found' })
  const { agentPerMin, agentPerDay, mcpPerWindow } = req.body || {}
  await setLimits(id, { agentPerMin, agentPerDay, mcpPerWindow })
  res.json({ limits: await getLimits(id) })
})

api.put('/admin/users/:id/role', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id)
  const role = req.body?.role
  if (!['admin', 'user'].includes(role)) {
    return res.status(400).json({ error: 'role must be admin or user' })
  }
  if (id === req.user.id && role !== 'admin') {
    return res.status(400).json({ error: 'You cannot remove your own admin role' })
  }
  const { rows } = await pool.query(
    'UPDATE users SET role = $1 WHERE id = $2 RETURNING id, username, role',
    [role, id]
  )
  if (!rows[0]) return res.status(404).json({ error: 'User not found' })
  res.json({ user: rows[0] })
})

api.get('/admin/overview', requireAuth, requireAdmin, async (req, res) => {
  const { rows: users } = await pool.query(
    `SELECT u.id, u.username, u.role, u.created_at,
            (SELECT count(*)::int FROM projects p WHERE p.user_id = u.id) AS project_count,
            (SELECT count(*)::int FROM designs d JOIN projects p ON p.id = d.project_id
              WHERE p.user_id = u.id) AS design_count
     FROM users u ORDER BY u.id`
  )
  const { rows: projects } = await pool.query(
    `SELECT p.*, u.username AS owner,
            (SELECT count(*)::int FROM designs d WHERE d.project_id = p.id) AS design_count
     FROM projects p JOIN users u ON u.id = p.user_id
     ORDER BY p.updated_at DESC`
  )
  const usage = await usageByUser()
  const zero = { agent_min: 0, agent_day: 0, agent_total: 0, mcp_window: 0, mcp_day: 0, mcp_total: 0, last_active: null }
  for (const u of users) {
    u.limits = await getLimits(u.id)
    u.usage = usage.get(u.id) || zero
  }
  const totals = await usageTotals()
  totals.userCount = users.length
  totals.projectCount = projects.length
  totals.designCount = projects.reduce((s, p) => s + (p.design_count || 0), 0)
  res.json({ users, projects, totals, recent: await recentEvents(30), rateLimitEnabled: rateLimitEnabled() })
})
