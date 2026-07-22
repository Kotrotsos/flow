const KEY = 'flow.theme'

export function getTheme() {
  const t = localStorage.getItem(KEY)
  return t === 'Light' ? 'Light' : 'Dark'
}

export function applyTheme(theme) {
  const dark = String(theme).toLowerCase() !== 'light'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function setTheme(theme) {
  localStorage.setItem(KEY, theme)
  applyTheme(theme)
}
