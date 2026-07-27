import { useState } from 'react'
import { Routes, Route, Link, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { getStoredUser, clearSession } from './api.js'
import { getTheme, setTheme } from './theme.js'
import { McpConnectDialog } from './McpConnect.jsx'
import Login from './pages/Login.jsx'
import Projects from './pages/Projects.jsx'
import ProjectDetail from './pages/ProjectDetail.jsx'
import Editor from './pages/Editor.jsx'
import Admin from './pages/Admin.jsx'
import Brands from './pages/Brands.jsx'

export default function App() {
  const [user, setUser] = useState(getStoredUser())
  const [theme, setThemeState] = useState(getTheme())
  const [mcpOpen, setMcpOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()

  function switchTheme(t) {
    setTheme(t)
    setThemeState(t)
  }

  function logout() {
    clearSession()
    setUser(null)
    navigate('/login')
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={setUser} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  // The editor is a full-viewport surface with its own chrome.
  const inEditor = location.pathname.startsWith('/designs/')
  if (inEditor) {
    return (
      <Routes>
        <Route path="/designs/:id" element={<Editor />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    )
  }

  return (
    <div className="app">
      <header className="topbar">
        <span className="prompt">❯</span>
        <Link to="/" className="brand">Flow</Link>
        <nav>
          <NavLink to="/" end>Projects</NavLink>
          <NavLink to="/brands">Branding</NavLink>
          {user.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
        </nav>
        <div className="spacer" />
        <button className="btn ghost" onClick={() => setMcpOpen(true)} title="Connect Claude Code or Desktop to this workspace">
          Agent access
        </button>
        <select
          value={theme}
          onChange={(e) => switchTheme(e.target.value)}
          aria-label="Theme"
        >
          <option value="Dark">Dark</option>
          <option value="Light">Light</option>
        </select>
        <span className="who">
          {user.username} {user.role === 'admin' && <span className="pill admin">admin</span>}
        </span>
        <button className="btn ghost" onClick={logout}>Sign out</button>
      </header>

      <Routes>
        <Route path="/" element={<Projects user={user} />} />
        <Route path="/projects/:id" element={<ProjectDetail user={user} />} />
        <Route path="/brands" element={<Brands user={user} />} />
        {user.role === 'admin' && <Route path="/admin" element={<Admin user={user} />} />}
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {mcpOpen && <McpConnectDialog onClose={() => setMcpOpen(false)} />}
    </div>
  )
}
