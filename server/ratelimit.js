// Per-user rate limiting + usage accounting, backed by the usage_events table.
// Two buckets:
//   'agent' — a design-agent run (REST stream OR MCP generate_design): default
//             2 per minute AND 10 per rolling day.
//   'mcp'   — a mutating MCP tool call (create/update/delete/auto_layout/share):
//             default 60 per rolling 30 minutes — generous enough for an
//             interactive agent editing session, still a hard stop for a
//             runaway loop. Read-only tools are not counted.
// Per-user overrides live in user_limits; a NULL column falls back to defaults.
import { pool } from './db.js'

export const RL_DEFAULTS = {
  agent: { perMin: 2, perDay: 10 },
  mcp: { perWindow: 60, windowMin: 30 },
}

// Enforcement is on by default; the test harness sets FLOW_RATELIMIT=off so the
// suite's rapid tool bursts aren't throttled. The limiter functions themselves
// always work — only guard() consults the flag.
export function rateLimitEnabled() {
  return process.env.FLOW_RATELIMIT !== 'off'
}

export async function getLimits(userId) {
  const { rows } = await pool.query(
    'SELECT agent_per_min, agent_per_day, mcp_per_window FROM user_limits WHERE user_id = $1',
    [userId]
  )
  const o = rows[0] || {}
  return {
    agentPerMin: o.agent_per_min ?? RL_DEFAULTS.agent.perMin,
    agentPerDay: o.agent_per_day ?? RL_DEFAULTS.agent.perDay,
    mcpPerWindow: o.mcp_per_window ?? RL_DEFAULTS.mcp.perWindow,
    mcpWindowMin: RL_DEFAULTS.mcp.windowMin,
    // The raw override values (null = using the default) — for the admin UI.
    overrides: {
      agentPerMin: o.agent_per_min ?? null,
      agentPerDay: o.agent_per_day ?? null,
      mcpPerWindow: o.mcp_per_window ?? null,
    },
  }
}

const normLimit = (v) =>
  v === null || v === undefined || v === '' ? null : Math.max(0, Math.floor(Number(v)))

export async function setLimits(userId, { agentPerMin, agentPerDay, mcpPerWindow } = {}) {
  await pool.query(
    `INSERT INTO user_limits (user_id, agent_per_min, agent_per_day, mcp_per_window, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (user_id) DO UPDATE SET
       agent_per_min = EXCLUDED.agent_per_min,
       agent_per_day = EXCLUDED.agent_per_day,
       mcp_per_window = EXCLUDED.mcp_per_window,
       updated_at = now()`,
    [userId, normLimit(agentPerMin), normLimit(agentPerDay), normLimit(mcpPerWindow)]
  )
}

async function countSince(userId, kind, seconds) {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM usage_events
     WHERE user_id = $1 AND kind = $2 AND created_at > now() - make_interval(secs => $3)`,
    [userId, kind, seconds]
  )
  return rows[0].n
}

async function record(userId, kind, meta) {
  await pool.query(
    'INSERT INTO usage_events (user_id, kind, meta) VALUES ($1, $2, $3)',
    [userId, kind, meta ? JSON.stringify(meta) : null]
  )
}

// Returns { ok } or { ok:false, scope, limit, retryAfter } WITHOUT recording.
export async function checkLimit(userId, kind) {
  const lim = await getLimits(userId)
  if (kind === 'agent') {
    if ((await countSince(userId, 'agent', 60)) >= lim.agentPerMin) {
      return { ok: false, scope: 'agent-per-minute', limit: lim.agentPerMin, retryAfter: 60 }
    }
    if ((await countSince(userId, 'agent', 86400)) >= lim.agentPerDay) {
      return { ok: false, scope: 'agent-per-day', limit: lim.agentPerDay, retryAfter: 3600 }
    }
    return { ok: true }
  }
  if (kind === 'mcp') {
    const secs = lim.mcpWindowMin * 60
    if ((await countSince(userId, 'mcp', secs)) >= lim.mcpPerWindow) {
      return { ok: false, scope: 'mcp-window', limit: lim.mcpPerWindow, retryAfter: secs }
    }
    return { ok: true }
  }
  return { ok: true }
}

// Check + record atomically-ish. When enforcement is off, always allow (and do
// not record — off is a test/dev convenience, not production behavior).
export async function guard(userId, kind, meta) {
  if (!rateLimitEnabled()) return { ok: true }
  const r = await checkLimit(userId, kind)
  if (!r.ok) {
    return { ...r, message: rateMessage(r) }
  }
  await record(userId, kind, meta)
  return { ok: true }
}

export function rateMessage(r) {
  if (r.scope === 'agent-per-minute') return `Rate limit: at most ${r.limit} agent runs per minute. Try again shortly.`
  if (r.scope === 'agent-per-day') return `Daily limit reached: ${r.limit} agent runs per day. Try again tomorrow.`
  if (r.scope === 'mcp-window') return `Rate limit: at most ${r.limit} MCP actions per ${RL_DEFAULTS.mcp.windowMin} minutes. Try again later.`
  return 'Rate limit exceeded.'
}

// Per-user usage counts across the standard windows, keyed by user id. Used by
// the admin overview.
export async function usageByUser() {
  const { rows } = await pool.query(
    `SELECT user_id,
       count(*) FILTER (WHERE kind='agent' AND created_at > now() - interval '1 minute')::int  AS agent_min,
       count(*) FILTER (WHERE kind='agent' AND created_at > now() - interval '1 day')::int      AS agent_day,
       count(*) FILTER (WHERE kind='agent')::int                                                AS agent_total,
       count(*) FILTER (WHERE kind='mcp'   AND created_at > now() - interval '30 minutes')::int AS mcp_window,
       count(*) FILTER (WHERE kind='mcp'   AND created_at > now() - interval '1 day')::int      AS mcp_day,
       count(*) FILTER (WHERE kind='mcp')::int                                                  AS mcp_total,
       max(created_at) AS last_active
     FROM usage_events GROUP BY user_id`
  )
  const map = new Map()
  for (const r of rows) map.set(r.user_id, r)
  return map
}

export async function usageTotals() {
  const { rows } = await pool.query(
    `SELECT
       count(*) FILTER (WHERE kind='agent' AND created_at > now() - interval '1 day')::int AS agent_day,
       count(*) FILTER (WHERE kind='mcp'   AND created_at > now() - interval '1 day')::int AS mcp_day,
       count(*) FILTER (WHERE created_at > now() - interval '1 day')::int                  AS total_day,
       count(*)::int AS total_all
     FROM usage_events`
  )
  return rows[0]
}

export async function recentEvents(limit = 40) {
  const { rows } = await pool.query(
    `SELECT e.id, e.kind, e.meta, e.created_at, u.username
     FROM usage_events e JOIN users u ON u.id = e.user_id
     ORDER BY e.id DESC LIMIT $1`,
    [Math.min(200, Math.max(1, limit))]
  )
  return rows
}
