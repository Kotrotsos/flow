// Shared test harness: boots the real app on an ephemeral port against the
// local dev Postgres (docker flow-postgres on :5433). Tests create their own
// rows inside a dedicated project and clean up after themselves.
import '../server/env.js'
// Tests fire tool/route bursts; disable rate-limit enforcement unless a test
// explicitly flips FLOW_RATELIMIT back on in its own hook.
process.env.FLOW_RATELIMIT = process.env.FLOW_RATELIMIT || 'off'
import { migrate, pool } from '../server/db.js'
import { createApp } from '../server/app.js'

let server = null
let baseUrl = null

export async function startServer() {
  if (server) return baseUrl
  await migrate()
  const app = createApp()
  await new Promise((resolve) => {
    server = app.listen(0, resolve)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
  return baseUrl
}

export async function stopServer() {
  if (server) await new Promise((r) => server.close(r))
  server = null
  await pool.end().catch(() => {})
}

export async function api(path, { method = 'GET', token, body, raw = false } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (raw) return res
  let json = null
  try { json = await res.json() } catch { /* non-JSON */ }
  return { status: res.status, body: json }
}

export async function login(username = 'demo', password = 'devuser') {
  const { status, body } = await api('/api/auth/login', { method: 'POST', body: { username, password } })
  if (status !== 200) throw new Error(`login failed: ${status}`)
  return body.token
}

// Creates a scratch project; returns { projectId, cleanup }.
export async function scratchProject(token, name = `__test ${Date.now()}`) {
  const { status, body } = await api('/api/projects', { method: 'POST', token, body: { name } })
  if (status !== 201) throw new Error(`scratch project failed: ${status}`)
  const projectId = body.project.id
  return {
    projectId,
    cleanup: () => api(`/api/projects/${projectId}`, { method: 'DELETE', token }),
  }
}
