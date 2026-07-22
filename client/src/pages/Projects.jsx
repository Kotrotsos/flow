import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'

export default function Projects({ user }) {
  const [projects, setProjects] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  async function load(all) {
    const { projects } = await api(`/projects${all ? '?all=1' : ''}`)
    setProjects(projects)
  }

  useEffect(() => {
    load(showAll).catch((e) => setError(e.message))
  }, [showAll])

  async function createProject(e) {
    e.preventDefault()
    setError('')
    try {
      await api.post('/projects', { name, description })
      setShowNew(false)
      setName('')
      setDescription('')
      await load(showAll)
    } catch (err) {
      setError(err.message)
    }
  }

  async function removeProject(p) {
    if (!confirm(`Delete project "${p.name}" and all its designs?`)) return
    await api.delete(`/projects/${p.id}`)
    await load(showAll)
  }

  return (
    <main className="page">
      <div className="row between" style={{ marginBottom: 22 }}>
        <div>
          <h1>Projects</h1>
          <p className="sub" style={{ margin: 0 }}>A project groups related schematics.</p>
        </div>
        <div className="row">
          {user.role === 'admin' && (
            <button className="btn" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show mine' : 'Show all users'}
            </button>
          )}
          <button className="btn primary" onClick={() => setShowNew(true)}>
            New project
          </button>
        </div>
      </div>

      {error && <p className="error-msg">{error}</p>}

      {projects && projects.length === 0 && (
        <div className="empty">no projects yet — create your first one</div>
      )}

      <div className="grid">
        {(projects || []).map((p) => (
          <Link className="card" to={`/projects/${p.id}`} key={p.id}>
            <h3>{p.name}</h3>
            {p.description && <p>{p.description}</p>}
            <span className="meta">
              {p.design_count} design{p.design_count === 1 ? '' : 's'}
              {showAll && ` · ${p.owner}`}
            </span>
            <span>
              <button
                className="btn danger"
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={(e) => {
                  e.preventDefault()
                  removeProject(p)
                }}
              >
                Delete
              </button>
            </span>
          </Link>
        ))}
      </div>

      {showNew && (
        <div className="modal-backdrop" onClick={() => setShowNew(false)}>
          <form className="modal" style={{ width: 440 }} onClick={(e) => e.stopPropagation()} onSubmit={createProject}>
            <h2>New project</h2>
            <div className="field">
              <label htmlFor="p-name">Name</label>
              <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
            </div>
            <div className="field">
              <label htmlFor="p-desc">Description (optional)</label>
              <textarea
                id="p-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowNew(false)}>Cancel</button>
              <button className="btn primary">Create</button>
            </div>
          </form>
        </div>
      )}
    </main>
  )
}
