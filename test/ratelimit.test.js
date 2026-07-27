// Rate-limiter unit tests against the real DB. Enforcement flag forced on.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
process.env.FLOW_RATELIMIT = 'on'
import { migrate, pool } from '../server/db.js'
import { guard, checkLimit, getLimits, setLimits, usageByUser, RL_DEFAULTS } from '../server/ratelimit.js'

const made = []
async function newUser() {
  const { rows } = await pool.query(
    `INSERT INTO users (username, password_hash, role) VALUES ($1, 'x', 'user') RETURNING id`,
    [`rl-${Math.random().toString(36).slice(2, 12)}`]
  )
  made.push(rows[0].id)
  return rows[0].id
}

before(async () => { await migrate() })
after(async () => {
  if (made.length) await pool.query(`DELETE FROM users WHERE id = ANY($1)`, [made])
  await pool.end()
})

test('agent: default 2/minute — the 3rd call is blocked', async () => {
  const u = await newUser()
  assert.equal((await guard(u, 'agent')).ok, true)
  assert.equal((await guard(u, 'agent')).ok, true)
  const third = await guard(u, 'agent')
  assert.equal(third.ok, false)
  assert.equal(third.scope, 'agent-per-minute')
  assert.match(third.message, /per minute/)
})

test('agent: per-day cap blocks once the daily budget is spent', async () => {
  const u = await newUser()
  await setLimits(u, { agentPerMin: 100, agentPerDay: 3, mcpPerWindow: null })
  for (let i = 0; i < 3; i++) assert.equal((await guard(u, 'agent')).ok, true)
  const over = await guard(u, 'agent')
  assert.equal(over.ok, false)
  assert.equal(over.scope, 'agent-per-day')
})

test('mcp: default per-window cap — the call over the limit is blocked', async () => {
  const u = await newUser()
  const cap = RL_DEFAULTS.mcp.perWindow
  for (let i = 0; i < cap; i++) assert.equal((await guard(u, 'mcp')).ok, true)
  const over = await guard(u, 'mcp')
  assert.equal(over.ok, false)
  assert.equal(over.scope, 'mcp-window')
})

test('per-user overrides raise or lower the ceiling', async () => {
  const u = await newUser()
  await setLimits(u, { agentPerMin: 1, agentPerDay: 1, mcpPerWindow: 1 })
  const lim = await getLimits(u)
  assert.equal(lim.agentPerMin, 1)
  assert.equal(lim.overrides.agentPerMin, 1)
  assert.equal((await guard(u, 'agent')).ok, true)
  assert.equal((await guard(u, 'agent')).ok, false)
  // clearing an override returns to the default
  await setLimits(u, { agentPerMin: null, agentPerDay: null, mcpPerWindow: null })
  assert.equal((await getLimits(u)).agentPerMin, 2)
})

test('enforcement flag off lets everything through and records nothing', async () => {
  const u = await newUser()
  process.env.FLOW_RATELIMIT = 'off'
  try {
    for (let i = 0; i < 20; i++) assert.equal((await guard(u, 'agent')).ok, true)
  } finally {
    process.env.FLOW_RATELIMIT = 'on'
  }
  assert.equal((await checkLimit(u, 'agent')).ok, true, 'no events recorded while off')
})

test('usageByUser reports per-window counts', async () => {
  const u = await newUser()
  await guard(u, 'agent')
  await guard(u, 'mcp')
  const map = await usageByUser()
  const row = map.get(u)
  assert.ok(row, 'user present in usage')
  assert.equal(row.agent_day, 1)
  assert.equal(row.mcp_window, 1)
})
