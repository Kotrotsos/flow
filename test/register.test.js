// Self-registration flow. RED-first. Own file: the register rate limiter is
// in-memory per process, and node:test isolates files into processes.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startServer, stopServer, api } from './helpers.js'

const uniq = () => `reg-${Math.random().toString(36).slice(2, 10)}`

before(async () => { await startServer() })
after(async () => { await stopServer() })

test('register creates a user and returns a working token', async () => {
  const username = uniq()
  const r = await api('/api/auth/register', { method: 'POST', body: { username, password: 'hunter22' } })
  assert.equal(r.status, 201)
  assert.equal(r.body.user.username, username)
  assert.equal(r.body.user.role, 'user')
  assert.ok(r.body.token)
  const me = await api('/api/auth/me', { token: r.body.token })
  assert.equal(me.body.user.username, username)
  const projects = await api('/api/projects', { token: r.body.token })
  assert.deepEqual(projects.body.projects, [], 'fresh account, empty workspace')
})

test('register cannot mass-assign the admin role', async () => {
  const r = await api('/api/auth/register', { method: 'POST', body: { username: uniq(), password: 'hunter22', role: 'admin' } })
  assert.equal(r.status, 201)
  assert.equal(r.body.user.role, 'user')
})

test('duplicate usernames are rejected with 409', async () => {
  const username = uniq()
  await api('/api/auth/register', { method: 'POST', body: { username, password: 'hunter22' } })
  const dup = await api('/api/auth/register', { method: 'POST', body: { username, password: 'other-pass' } })
  assert.equal(dup.status, 409)
})

test('weak passwords and bad usernames are rejected', async () => {
  const short = await api('/api/auth/register', { method: 'POST', body: { username: uniq(), password: 'abc' } })
  assert.equal(short.status, 400)
  const spacey = await api('/api/auth/register', { method: 'POST', body: { username: 'no spaces allowed', password: 'hunter22' } })
  assert.equal(spacey.status, 400)
  const tiny = await api('/api/auth/register', { method: 'POST', body: { username: 'ab', password: 'hunter22' } })
  assert.equal(tiny.status, 400)
})

// Keep last: it exhausts the per-IP budget for this process.
test('registration is rate limited per IP', async () => {
  let limited = false
  for (let i = 0; i < 12; i++) {
    const r = await api('/api/auth/register', { method: 'POST', body: { username: uniq(), password: 'hunter22' } })
    if (r.status === 429) { limited = true; break }
  }
  assert.ok(limited, 'a burst of registrations hits 429')
})
