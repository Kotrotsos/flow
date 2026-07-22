// Brand (theme) support for the schematic canvas.
// A brand config controls how diagrams LOOK — colors, fonts, block shape,
// connector weight — independent of the app chrome theme.

export const FONTS = {
  'System': {
    css: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif",
    gf: null,
  },
  'Inter': { css: "'Inter', system-ui, sans-serif", gf: 'Inter:ital,wght@0,400..700;1,400..700' },
  'DM Sans': { css: "'DM Sans', system-ui, sans-serif", gf: 'DM+Sans:ital,wght@0,400..700;1,400..700' },
  'Manrope': { css: "'Manrope', system-ui, sans-serif", gf: 'Manrope:wght@400..700' },
  'Space Grotesk': { css: "'Space Grotesk', system-ui, sans-serif", gf: 'Space+Grotesk:wght@400..700' },
  'Sora': { css: "'Sora', system-ui, sans-serif", gf: 'Sora:wght@400..700' },
  'Outfit': { css: "'Outfit', system-ui, sans-serif", gf: 'Outfit:wght@400..700' },
  'Archivo': { css: "'Archivo', system-ui, sans-serif", gf: 'Archivo:ital,wght@0,400..700;1,400..700' },
  'IBM Plex Sans': { css: "'IBM Plex Sans', system-ui, sans-serif", gf: 'IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500;1,600;1,700' },
  'JetBrains Mono': { css: "'JetBrains Mono', ui-monospace, monospace", gf: 'JetBrains+Mono:ital,wght@0,400..700;1,400..700' },
  'IBM Plex Mono': { css: "'IBM Plex Mono', ui-monospace, monospace", gf: 'IBM+Plex+Mono:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500;1,600;1,700' },
  'Space Mono': { css: "'Space Mono', ui-monospace, monospace", gf: 'Space+Mono:ital,wght@0,400;0,700;1,400;1,700' },
  'Fira Code': { css: "'Fira Code', ui-monospace, monospace", gf: 'Fira+Code:wght@400..700' },
  'Roboto Mono': { css: "'Roboto Mono', ui-monospace, monospace", gf: 'Roboto+Mono:ital,wght@0,400..700;1,400..700' },
  'Caveat': { css: "'Caveat', cursive", gf: 'Caveat:wght@400..700' },
  'Shantell Sans': { css: "'Shantell Sans', cursive", gf: 'Shantell+Sans:ital,wght@0,400..700;1,400..700' },
  'Bebas Neue': { css: "'Bebas Neue', sans-serif", gf: 'Bebas+Neue' },
}

export const WEIGHTS = [
  { v: 400, t: 'Reg' },
  { v: 500, t: 'Med' },
  { v: 600, t: 'Semi' },
  { v: 700, t: 'Bold' },
]

export const FONT_NAMES = Object.keys(FONTS)

export const FONT_GROUPS = [
  { label: 'Sans', fonts: ['System', 'Inter', 'DM Sans', 'Manrope', 'Space Grotesk', 'Sora', 'Outfit', 'Archivo', 'IBM Plex Sans'] },
  { label: 'Mono', fonts: ['JetBrains Mono', 'IBM Plex Mono', 'Space Mono', 'Fira Code', 'Roboto Mono'] },
  { label: 'Handwritten', fonts: ['Caveat', 'Shantell Sans'] },
  { label: 'Display', fonts: ['Bebas Neue'] },
]

export function fontCss(name) {
  return (FONTS[name] || FONTS['System']).css
}

// Inject a Google Fonts stylesheet for a family, once.
export function ensureFont(name) {
  const f = FONTS[name]
  if (!f || !f.gf) return
  const id = 'gf-' + name.replace(/\s+/g, '-').toLowerCase()
  if (document.getElementById(id)) return
  const link = document.createElement('link')
  link.id = id
  link.rel = 'stylesheet'
  link.href = `https://fonts.googleapis.com/css2?family=${f.gf}&display=swap`
  document.head.appendChild(link)
}

export function ensureBrandFonts(config) {
  if (!config) return
  ensureFont(config.fontTitle)
  ensureFont(config.fontBody)
}

// The studio default (Caret) — used when a design has no brand.
// dark = the app chrome theme.
export function effectiveBrand(config, dark) {
  if (!config) {
    return {
      fontTitle: fontCss('JetBrains Mono'),
      fontBody: fontCss('System'),
      titleSize: 11, bodySize: 11.5, titleUppercase: true,
      titleWeight: 700, bodyWeight: 400,
      canvasBg: dark ? '#0e1116' : '#e9edf3',
      canvasDot: dark ? 'rgba(255,255,255,0.11)' : 'rgba(20,27,45,0.12)',
      palette: ['#4f97df', '#3fb950', '#e3b341', '#db6d5a', '#d08bf0', '#5fd0d8', '#8b93a1'],
      blockBase: 'var(--surface-raised)',
      blockText: 'var(--text-strong)', blockSubText: 'var(--text-secondary)',
      fill: 'tint', tintPct: 10,
      radius: 10, border: true, borderWidth: 1,
      shadow: false, shadowColor: 'rgba(0,0,0,0.45)', shadowBlur: 14,
      connWidth: 2, connDash: 'dashed', connColor: '#8b93a1', arrowScale: 1,
    }
  }
  const d = effectiveBrand(null, true)
  const c = { ...d, ...config }
  c.fontTitle = fontCss(config.fontTitle || 'JetBrains Mono')
  c.fontBody = fontCss(config.fontBody || 'System')
  if (!Array.isArray(c.palette) || c.palette.length === 0) c.palette = d.palette
  return c
}

// Visual styles for a block under a brand. Shared by the editor canvas
// and the branding page preview so they can never drift apart.
export function blockVisual(B, b) {
  const fillBg =
    B.fill === 'transparent' ? 'transparent'
    : B.fill === 'solid' ? B.blockBase
    : `color-mix(in srgb, ${b.color} ${B.tintPct}%, ${B.blockBase})`
  const glow = B.shadowColor === 'auto'
    ? `color-mix(in srgb, ${b.color} 45%, transparent)`
    : B.shadowColor
  const shadow = B.shadow ? `0 4px ${B.shadowBlur}px ${glow}` : 'none'
  const border = B.border ? `${B.borderWidth}px solid ${b.color}` : 'none'
  const titleFont = `${B.titleWeight || 700} ${B.titleSize}px/1 ${B.fontTitle}`
  const titleStyle = {
    font: titleFont,
    letterSpacing: B.titleUppercase ? '.05em' : '0',
    textTransform: B.titleUppercase ? 'uppercase' : 'none',
    color: B.blockText,
    whiteSpace: 'nowrap',
  }
  const descStyle = {
    font: `${B.bodyWeight || 400} ${B.bodySize}px/1.3 ${B.fontBody}`,
    color: B.blockSubText,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }
  return { fillBg, shadow, border, titleStyle, descStyle }
}
