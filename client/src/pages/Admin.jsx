import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'

function timeAgo(ts) {
  if (!ts) return '—'
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

// One row of editable rate limits. Placeholder shows the effective default when
// no per-user override is set.
function LimitCell({ u, onSave }) {
  const ov = u.limits.overrides
  const [v, setV] = useState({
    agentPerMin: ov.agentPerMin ?? '',
    agentPerDay: ov.agentPerDay ?? '',
    mcpPerWindow: ov.mcpPerWindow ?? '',
  })
  const [busy, setBusy] = useState(false)
  const dirty =
    String(v.agentPerMin) !== String(ov.agentPerMin ?? '') ||
    String(v.agentPerDay) !== String(ov.agentPerDay ?? '') ||
    String(v.mcpPerWindow) !== String(ov.mcpPerWindow ?? '')

  async function save() {
    setBusy(true)
    try {
      await onSave(u.id, {
        agentPerMin: v.agentPerMin === '' ? null : Number(v.agentPerMin),
        agentPerDay: v.agentPerDay === '' ? null : Number(v.agentPerDay),
        mcpPerWindow: v.mcpPerWindow === '' ? null : Number(v.mcpPerWindow),
      })
    } finally {
      setBusy(false)
    }
  }

  const box = (key, ph) => (
    <input
      className="lim-input"
      value={v[key]}
      placeholder={String(ph)}
      onChange={(e) => setV({ ...v, [key]: e.target.value.replace(/[^0-9]/g, '') })}
      title="Blank = default"
    />
  )
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {box('agentPerMin', 2)}<span className="usage-cell">/m</span>
      {box('agentPerDay', 10)}<span className="usage-cell">/d</span>
      <span style={{ color: 'var(--border-strong)' }}>·</span>
      {box('mcpPerWindow', 5)}<span className="usage-cell">mcp</span>
      {dirty && (
        <button className="btn primary mini" onClick={save} disabled={busy} style={{ marginLeft: 4 }}>
          {busy ? '…' : 'Save'}
        </button>
      )}
    </div>
  )
}

export default function Admin({ user }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ username: '', password: '', role: 'user' })
  const [formMsg, setFormMsg] = useState({ err: '', ok: '' })

  async function load() {
    setData(await api('/admin/overview'))
  }
  useEffect(() => { load().catch((e) => setError(e.message)) }, [])

  async function saveLimits(id, limits) {
    await api.put(`/admin/users/${id}/limits`, limits)
    await load()
  }
  async function setRole(u) {
    const next = u.role === 'admin' ? 'user' : 'admin'
    if (!confirm(`Make "${u.username}" ${next}?`)) return
    try { await api.put(`/admin/users/${u.id}/role`, { role: next }); await load() }
    catch (e) { setError(e.message) }
  }
  async function removeUser(u) {
    if (!confirm(`Delete user "${u.username}" and all their projects? This cannot be undone.`)) return
    try { await api.delete(`/admin/users/${u.id}`); await load() }
    catch (e) { setError(e.message) }
  }
  async function createUser(e) {
    e.preventDefault()
    setFormMsg({ err: '', ok: '' })
    try {
      await api.post('/admin/users', form)
      setFormMsg({ err: '', ok: `Created ${form.username}` })
      setForm({ username: '', password: '', role: 'user' })
      await load()
    } catch (err) { setFormMsg({ err: err.message, ok: '' }) }
  }

  if (error) return <main className="page"><h1>Admin</h1><p className="error-msg">{error}</p></main>
  if (!data) return <main className="page"><h1>Admin</h1><p className="sub">Loading…</p></main>

  const { users, projects, totals, recent, rateLimitEnabled } = data
  const metric = (k, v, m) => (
    <div className="metric"><div className="k">{k}</div><div className="v">{v}</div><div className="m">{m}</div></div>
  )

  return (
    <main className="page">
      <h1>Admin</h1>
      <p className="sub">
        Administer the workspace: users, roles, per-user rate limits, and live usage.
        {' '}Rate limiting is <b style={{ color: rateLimitEnabled ? 'var(--success,#3fb950)' : 'var(--error,#e2685c)' }}>
          {rateLimitEnabled ? 'enabled' : 'disabled'}</b>.
      </p>

      <div className="metric-grid">
        {metric('Users', totals.userCount, `${users.filter((u) => u.role === 'admin').length} admin`)}
        {metric('Projects', totals.projectCount, `${totals.designCount} designs`)}
        {metric('Agent runs', totals.agent_day, 'last 24h')}
        {metric('MCP actions', totals.mcp_day, 'last 24h')}
        {metric('Events', totals.total_all, 'all time')}
      </div>

      <div className="panel">
        <div className="panel-head">Users · roles · rate limits · usage</div>
        <div style={{ overflowX: 'auto' }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>User</th><th>Role</th><th>Work</th>
                <th>Rate limits (agent/min · /day · mcp/30m)</th>
                <th>Recent usage</th><th>Last active</th><th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td><b>{u.username}</b></td>
                  <td><span className={`pill ${u.role}`}>{u.role}</span></td>
                  <td className="usage-cell">{u.project_count}p · {u.design_count}d</td>
                  <td><LimitCell u={u} onSave={saveLimits} /></td>
                  <td className="usage-cell">
                    agent <b>{u.usage.agent_day}</b>/d · mcp <b>{u.usage.mcp_window}</b>/30m
                  </td>
                  <td className="usage-cell">{timeAgo(u.usage.last_active)}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button className="btn ghost mini" onClick={() => setRole(u)}
                      disabled={u.id === user.id} title={u.id === user.id ? 'This is you' : ''}>
                      {u.role === 'admin' ? 'Demote' : 'Promote'}
                    </button>
                    {u.id !== user.id && (
                      <button className="btn danger mini" onClick={() => removeUser(u)} style={{ marginLeft: 6 }}>
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">Register a user</div>
        <div className="panel-body">
          <form onSubmit={createUser} className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
            <div className="field" style={{ margin: 0, flex: 2, minWidth: 180 }}>
              <label>Username or email</label>
              <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            </div>
            <div className="field" style={{ margin: 0, flex: 2, minWidth: 180 }}>
              <label>Password (min 6 chars)</label>
              <input type="password" value={form.password} minLength={6} autoComplete="new-password"
                onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            </div>
            <div className="field" style={{ margin: 0, width: 120 }}>
              <label>Role</label>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
            </div>
            <button className="btn primary">Register</button>
          </form>
          {formMsg.err && <p className="error-msg">{formMsg.err}</p>}
          {formMsg.ok && <p className="ok-msg">{formMsg.ok}</p>}
        </div>
      </div>

      <div className="row" style={{ gap: 22, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div className="panel" style={{ flex: 2, minWidth: 320 }}>
          <div className="panel-head">All projects</div>
          <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead><tr><th>Project</th><th>Owner</th><th>Designs</th><th>Updated</th></tr></thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td><Link to={`/projects/${p.id}`}>{p.name}</Link></td>
                    <td className="usage-cell">{p.owner}</td>
                    <td className="usage-cell">{p.design_count}</td>
                    <td className="usage-cell">{timeAgo(p.updated_at)}</td>
                  </tr>
                ))}
                {projects.length === 0 && (
                  <tr><td colSpan={4} style={{ color: 'var(--text-muted)' }}>No projects yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel" style={{ flex: 1, minWidth: 260 }}>
          <div className="panel-head">Recent activity</div>
          <div className="panel-body">
            <div className="feed">
              {recent.length === 0 && <p className="sub" style={{ margin: 0 }}>No agent or MCP activity yet.</p>}
              {recent.map((e) => (
                <div className="feed-row" key={e.id}>
                  <span className={`tag ${e.kind}`}>{e.kind}</span>
                  <span className="who">{e.username}</span>
                  <span className="usage-cell" style={{ color: 'var(--text-muted)' }}>
                    {e.meta?.tool || e.meta?.designId ? (e.meta.tool || `design ${e.meta.designId}`) : ''}
                  </span>
                  <span className="when">{timeAgo(e.created_at)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
