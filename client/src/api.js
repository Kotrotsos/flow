const TOKEN_KEY = 'flow.token'
const USER_KEY = 'flow.user'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY))
  } catch {
    return null
  }
}

export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user))
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(`/api${path}`, { ...options, headers })

  // A 401 from login means bad credentials, not an expired session — let the
  // server's message ("Invalid credentials") reach the form.
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    clearSession()
    if (window.location.pathname !== '/login') {
      window.location.href = '/login'
    }
    throw new Error('Session expired')
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`)
  return body
}

api.post = (path, data) => api(path, { method: 'POST', body: JSON.stringify(data) })
api.put = (path, data) => api(path, { method: 'PUT', body: JSON.stringify(data) })
api.delete = (path) => api(path, { method: 'DELETE' })
