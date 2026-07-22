import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, setSession } from '../api.js'

export default function Login({ onLogin }) {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const registering = mode === 'register'

  function switchMode(next) {
    setMode(next)
    setError('')
    setConfirm('')
  }

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (registering && password !== confirm) {
      setError('Passwords do not match')
      return
    }
    setBusy(true)
    try {
      const path = registering ? '/auth/register' : '/auth/login'
      const { token, user } = await api.post(path, { username, password })
      setSession(token, user)
      onLogin(user)
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-box" onSubmit={submit}>
        <div className="auth-head">
          <span className="prompt">❯</span>
          <span className="t">Flow · Schematic Studio</span>
          <span className="dots">
            <span style={{ background: 'var(--dot-red)' }} />
            <span style={{ background: 'var(--dot-yellow)' }} />
            <span style={{ background: 'var(--dot-green)' }} />
          </span>
        </div>
        <div className="auth-body">
          <p className="auth-sub">
            {registering ? 'create your account · free' : 'login required · session expires in 30d'}
          </p>
          <div className="field">
            <label htmlFor="username">{registering ? 'Username' : 'Username or email'}</label>
            <input
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password{registering ? ' (min 6 characters)' : ''}</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={registering ? 'new-password' : 'current-password'}
            />
          </div>
          {registering && (
            <div className="field">
              <label htmlFor="confirm">Confirm password</label>
              <input
                id="confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
              />
            </div>
          )}
          {error && <p className="error-msg">{error}</p>}
          <button className="btn primary" style={{ width: '100%', padding: '11px' }} disabled={busy}>
            {busy
              ? registering ? 'Creating account…' : 'Signing in…'
              : registering ? 'Create account' : 'Sign in'}
          </button>
          <p className="auth-sub" style={{ marginTop: 14, marginBottom: 0, textAlign: 'center' }}>
            {registering ? (
              <>Already have an account?{' '}
                <a href="#" onClick={(e) => { e.preventDefault(); switchMode('login') }}>Sign in</a></>
            ) : (
              <>New here?{' '}
                <a href="#" onClick={(e) => { e.preventDefault(); switchMode('register') }}>Create an account</a></>
            )}
          </p>
        </div>
      </form>
    </div>
  )
}
