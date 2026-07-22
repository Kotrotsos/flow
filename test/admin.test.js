// Admin API: overview metrics, per-user limits and role management, plus the
// HTTP enforcement path for rate limits (flag flipped on in a before hook).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startServer, stopServer, api, login } from './helpers.js'

let adminToken
let userToken
const scratch = []

async function register(username, password = 'hunter22') {
  const r = await api('/api/auth/register', { method: 'POST', body: { username, password } })
  scratch.push(r.body.user.id)
  return r.body
}

before(async () => {
  await startServer()
  adminToken = await login('admin@example.com', 'devadmin')
  userToken = await login('demo', 'devuser')
})

after(async () => {
  const { pool } = await import('../server/db.js')
  if (scratch.length) await pool.query('DELETE FROM users WHERE id = ANY($1)', [scratch])
  await stopServer()
})

test('overview is admin-only and carries metrics, limits and usage', async () => {
  const forbidden = await api('/api/admin/overview', { token: userToken })
  assert.equal(forbidden.status, 403)

  const { status, body } = await api('/api/admin/overview', { token: adminToken })
  assert.equal(status, 200)
  assert.ok(Array.isArray(body.users))
  assert.ok(body.totals && typeof body.totals.userCount === 'number')
  const admin = body.users.find((u) => u.username === 'admin@example.com')
  assert.equal(admin.role, 'admin')
  assert.ok(admin.limits && typeof admin.limits.agentPerMin === 'number')
  assert.ok(admin.usage && typeof admin.usage.agent_day === 'number')
})

test('admin can set and clear a user\'s rate limits', async () => {
  const { user } = await register(`lim-${Math.random().toString(36).slice(2, 8)}`)
  const set = await api(`/api/admin/users/${user.id}/limits`, {
    method: 'PUT', token: adminToken, body: { agentPerMin: 9, agentPerDay: 40, mcpPerWindow: 3 },
  })
  assert.equal(set.status, 200)
  assert.equal(set.body.limits.agentPerMin, 9)

  const view = await api('/api/admin/overview', { token: adminToken })
  const row = view.body.users.find((u) => u.id === user.id)
  assert.equal(row.limits.agentPerMin, 9)
  assert.equal(row.limits.overrides.mcpPerWindow, 3)

  const cleared = await api(`/api/admin/users/${user.id}/limits`, {
    method: 'PUT', token: adminToken, body: { agentPerMin: null, agentPerDay: null, mcpPerWindow: null },
  })
  assert.equal(cleared.body.limits.agentPerMin, 2, 'falls back to default')
})

test('admin can promote and demote roles but not self-demote', async () => {
  const { user } = await register(`role-${Math.random().toString(36).slice(2, 8)}`)
  const up = await api(`/api/admin/users/${user.id}/role`, { method: 'PUT', token: adminToken, body: { role: 'admin' } })
  assert.equal(up.status, 200)
  assert.equal(up.body.user.role, 'admin')
  const down = await api(`/api/admin/users/${user.id}/role`, { method: 'PUT', token: adminToken, body: { role: 'user' } })
  assert.equal(down.body.user.role, 'user')

  const me = await api('/api/auth/me', { token: adminToken })
  const self = await api(`/api/admin/users/${me.body.user.id}/role`, { method: 'PUT', token: adminToken, body: { role: 'user' } })
  assert.equal(self.status, 400, 'cannot demote your own admin account')

  const bad = await api(`/api/admin/users/${user.id}/role`, { method: 'PUT', token: adminToken, body: { role: 'superuser' } })
  assert.equal(bad.status, 400)

  const notAdmin = await api(`/api/admin/users/${user.id}/limits`, { method: 'PUT', token: userToken, body: { agentPerMin: 1 } })
  assert.equal(notAdmin.status, 403)
})

test('agent route returns 429 once the per-minute budget is spent', async () => {
  const { user, token } = await register(`rl-${Math.random().toString(36).slice(2, 8)}`)
  const { pool } = await import('../server/db.js')
  // A fresh project + design owned by this user to pass access checks.
  const proj = await api('/api/projects', { method: 'POST', token, body: { name: 'rl' } })
  const design = await api(`/api/projects/${proj.body.project.id}/designs`, { method: 'POST', token, body: { name: 'd' } })
  // Pre-spend the minute budget (default 2) via direct usage rows.
  await pool.query(`INSERT INTO usage_events (user_id, kind) VALUES ($1,'agent'),($1,'agent')`, [user.id])

  process.env.FLOW_RATELIMIT = 'on'
  try {
    const res = await api(`/api/designs/${design.body.design.id}/agent`, {
      method: 'POST', token, body: { brief: 'anything' }, raw: true,
    })
    assert.equal(res.status, 429)
    assert.ok(res.headers.get('retry-after'))
  } finally {
    process.env.FLOW_RATELIMIT = 'off'
  }
})
