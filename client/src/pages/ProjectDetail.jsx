import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api.js'

export default function ProjectDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [project, setProject] = useState(null)
  const [designs, setDesigns] = useState([])
  const [templates, setTemplates] = useState([])
  const [showNew, setShowNew] = useState(false)
  const [selected, setSelected] = useState(null) // null = blank canvas
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  async function load() {
    const data = await api(`/projects/${id}`)
    setProject(data.project)
    setDesigns(data.designs)
  }

  useEffect(() => {
    load().catch((e) => setError(e.message))
    api('/templates')
      .then(({ templates }) => setTemplates(templates))
      .catch(() => {})
  }, [id])

  async function createDesign(e) {
    e.preventDefault()
    setError('')
    try {
      const { design } = await api.post(`/projects/${id}/designs`, {
        name: name || undefined,
        templateKey: selected || undefined,
      })
      navigate(`/designs/${design.id}`)
    } catch (err) {
      setError(err.message)
    }
  }

  async function removeDesign(d) {
    if (!confirm(`Delete design "${d.name}"?`)) return
    await api.delete(`/designs/${d.id}`)
    await load()
  }

  const categories = [...new Set(templates.map((t) => t.category))]

  if (!project) {
    return (
      <main className="page">
        {error ? <p className="error-msg">{error}</p> : <p>Loading…</p>}
      </main>
    )
  }

  return (
    <main className="page">
      <div className="row between" style={{ marginBottom: 22 }}>
        <div>
          <h1>{project.name}</h1>
          <p className="sub" style={{ margin: 0 }}>
            {project.description || 'Schematics in this project.'}
          </p>
        </div>
        <button className="btn primary" onClick={() => { setShowNew(true); setSelected(null); setName('') }}>
          New design
        </button>
      </div>

      {error && <p className="error-msg">{error}</p>}

      {designs.length === 0 && (
        <div className="empty">no designs yet — start from a template or a blank canvas</div>
      )}

      <div className="grid">
        {designs.map((d) => (
          <Link className="card" to={`/designs/${d.id}`} key={d.id}>
            <h3>{d.name}</h3>
            <p>{d.template_key ? `template · ${d.template_key}` : 'custom schematic'}</p>
            <span className="meta">
              {d.block_count ?? 0} blocks · updated {new Date(d.updated_at).toLocaleDateString()}
            </span>
            <span>
              <button
                className="btn danger"
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={(e) => {
                  e.preventDefault()
                  removeDesign(d)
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
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={createDesign}>
            <h2>New design</h2>
            <div className="field">
              <label htmlFor="d-name">Name (optional, defaults to template name)</label>
              <input id="d-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>

            <div className="template-list">
              <div
                className={`template-item ${selected === null ? 'selected' : ''}`}
                onClick={() => setSelected(null)}
              >
                <div style={{ flex: 1 }}>
                  <div className="t-name">Blank canvas</div>
                  <div className="t-desc">Start from nothing.</div>
                </div>
              </div>

              {categories.map((cat) => (
                <div key={cat}>
                  <span className="mlabel" style={{ margin: '12px 0 8px' }}>{cat}</span>
                  {templates
                    .filter((t) => t.category === cat)
                    .map((t) => (
                      <div
                        key={t.key}
                        className={`template-item ${selected === t.key ? 'selected' : ''}`}
                        style={{ marginBottom: 8 }}
                        onClick={() => setSelected(t.key)}
                      >
                        <div style={{ flex: 1 }}>
                          <div className="t-name">{t.name}</div>
                          <div className="t-desc">{t.description}</div>
                        </div>
                        <span className="t-cat">{t.blockCount} blocks</span>
                      </div>
                    ))}
                </div>
              ))}
            </div>

            {error && <p className="error-msg">{error}</p>}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowNew(false)}>Cancel</button>
              <button className="btn primary">Create design</button>
            </div>
          </form>
        </div>
      )}
    </main>
  )
}
