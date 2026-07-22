// Server-side SVG renderer for designs. Produces standalone, GitHub-safe
// SVG: no CSS variables, no color-mix(), colors computed as literal hex.
// Geometry mirrors the editor exactly (ports at 1/4-1/2-3/4, tight route
// with 24px escape stubs and rounded corners, racetrack beziers).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as lucide from 'lucide-react'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// ---------- brand resolution (hex math, no CSS functions) ----------

const FONT_CSS = {
  'System': "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  'Inter': "'Inter', system-ui, sans-serif",
  'DM Sans': "'DM Sans', system-ui, sans-serif",
  'Manrope': "'Manrope', system-ui, sans-serif",
  'Space Grotesk': "'Space Grotesk', system-ui, sans-serif",
  'Sora': "'Sora', system-ui, sans-serif",
  'Outfit': "'Outfit', system-ui, sans-serif",
  'Archivo': "'Archivo', system-ui, sans-serif",
  'IBM Plex Sans': "'IBM Plex Sans', system-ui, sans-serif",
  'JetBrains Mono': "'JetBrains Mono', ui-monospace, Menlo, monospace",
  'IBM Plex Mono': "'IBM Plex Mono', ui-monospace, monospace",
  'Space Mono': "'Space Mono', ui-monospace, monospace",
  'Fira Code': "'Fira Code', ui-monospace, monospace",
  'Roboto Mono': "'Roboto Mono', ui-monospace, monospace",
  'Caveat': "'Caveat', cursive",
  'Shantell Sans': "'Shantell Sans', cursive",
  'Bebas Neue': "'Bebas Neue', sans-serif",
}

const STUDIO = {
  fontTitle: 'JetBrains Mono', fontBody: 'System',
  titleSize: 11, bodySize: 11.5, titleUppercase: true,
  titleWeight: 700, bodyWeight: 400,
  canvasBg: '#0e1116',
  palette: ['#4f97df', '#3fb950', '#e3b341', '#db6d5a', '#d08bf0', '#5fd0d8', '#8b93a1'],
  blockBase: '#23262e', blockText: '#e6e9ef', blockSubText: '#8b93a1',
  fill: 'tint', tintPct: 10,
  radius: 10, border: true, borderWidth: 1,
  shadow: false, shadowColor: 'rgba(0,0,0,0.45)', shadowBlur: 14,
  connWidth: 2, connDash: 'dashed', connColor: '#8b93a1', arrowScale: 1,
}

// Stored designs and brands are user-supplied JSON rendered into SVG/HTML
// attributes on the PUBLIC share routes — only let strict color syntax and
// finite numbers through.
const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|transparent|none|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\))$/
export const safeColor = (v, fb) => (typeof v === 'string' && COLOR_RE.test(v.trim()) ? v.trim() : fb)
const num = (v, fb) => (Number.isFinite(Number(v)) ? Number(v) : fb)

function resolveBrand(config) {
  const b = { ...STUDIO, ...(config || {}) }
  // brand configs store CSS-var block bases only for the studio default
  if (typeof b.blockBase !== 'string' || !b.blockBase.startsWith('#')) b.blockBase = STUDIO.blockBase
  if (typeof b.blockText !== 'string' || !b.blockText.startsWith('#')) b.blockText = STUDIO.blockText
  if (!Array.isArray(b.palette) || !b.palette.length) b.palette = STUDIO.palette
  b.blockBase = safeColor(b.blockBase, STUDIO.blockBase)
  b.blockText = safeColor(b.blockText, STUDIO.blockText)
  b.blockSubText = safeColor(b.blockSubText, STUDIO.blockSubText)
  b.canvasBg = safeColor(b.canvasBg, STUDIO.canvasBg)
  b.connColor = safeColor(b.connColor, STUDIO.connColor)
  b.shadowColor = safeColor(b.shadowColor, STUDIO.shadowColor)
  b.palette = b.palette.map((c) => safeColor(c, STUDIO.palette[0]))
  for (const k of ['titleSize', 'bodySize', 'titleWeight', 'bodyWeight', 'tintPct', 'radius', 'borderWidth', 'shadowBlur', 'connWidth', 'arrowScale']) {
    b[k] = num(b[k], STUDIO[k])
  }
  return b
}

function sanitizeBlock(b, fallbackColor) {
  const out = { ...b }
  out.x = num(b.x, 0); out.y = num(b.y, 0)
  out.w = num(b.w, 120); out.h = num(b.h, 44)
  out.color = safeColor(b.color, fallbackColor)
  if (b.bg != null && b.bg !== 'canvas') out.bg = safeColor(b.bg, null)
  if (b.weight != null) out.weight = num(b.weight, null)
  if (b.size != null) out.size = num(b.size, null)
  if (b.lineHeight != null) out.lineHeight = num(b.lineHeight, null)
  if (b.lineWidth != null) out.lineWidth = num(b.lineWidth, null)
  if (b.radius != null) out.radius = num(b.radius, null)
  return out
}

function sanitizeConn(c, fallbackColor) {
  const out = { ...c }
  out.color = safeColor(c.color, fallbackColor)
  if (c.width != null) out.width = num(c.width, 2)
  if (c.radius != null) out.radius = num(c.radius, 12)
  if (c.midT != null) out.midT = num(c.midT, 0.5)
  if (c.h0) out.h0 = { dx: num(c.h0.dx, 0), dy: num(c.h0.dy, 0) }
  if (c.h1) out.h1 = { dx: num(c.h1.dx, 0), dy: num(c.h1.dy, 0) }
  if (Array.isArray(c.waypoints)) out.waypoints = c.waypoints.map((w) => ({ x: num(w?.x, 0), y: num(w?.y, 0) }))
  return out
}

function hexToRgb(hex) {
  const h = hex.replace('#', '')
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)]
}

// color-mix(in srgb, color pct%, base) as literal hex
function mixHex(color, pct, base) {
  try {
    const a = hexToRgb(color)
    const b = hexToRgb(base)
    const t = pct / 100
    const out = a.map((c, i) => Math.round(c * t + b[i] * (1 - t)))
    return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`
  } catch {
    return base
  }
}

// ---------- geometry (mirrors the editor) ----------

function portPoint(b, side, i) {
  const f = (i + 1) / 4
  if (side === 'top') return { x: b.x + b.w * f, y: b.y, nx: 0, ny: -1 }
  if (side === 'bottom') return { x: b.x + b.w * f, y: b.y + b.h, nx: 0, ny: 1 }
  if (side === 'left') return { x: b.x, y: b.y + b.h * f, nx: -1, ny: 0 }
  return { x: b.x + b.w, y: b.y + b.h * f, nx: 1, ny: 0 }
}

function orthPts(P0, P1, midT) {
  const s = 24
  const s0 = { x: P0.x + P0.nx * s, y: P0.y + P0.ny * s }
  const s1 = { x: P1.x + P1.nx * s, y: P1.y + P1.ny * s }
  const h0 = P0.nx !== 0, h1 = P1.nx !== 0
  const t = midT == null ? 0.5 : midT
  if (h0 && h1) { const mx = s0.x + (s1.x - s0.x) * t; return [P0, s0, { x: mx, y: s0.y }, { x: mx, y: s1.y }, s1, P1] }
  if (!h0 && !h1) { const my = s0.y + (s1.y - s0.y) * t; return [P0, s0, { x: s0.x, y: my }, { x: s1.x, y: my }, s1, P1] }
  if (h0 && !h1) return [P0, s0, { x: s1.x, y: s0.y }, s1, P1]
  return [P0, s0, { x: s0.x, y: s1.y }, s1, P1]
}

function roundedPath(pts, r) {
  if (pts.length < 2) return ''
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1]
    const v1 = { x: p1.x - p0.x, y: p1.y - p0.y }, v2 = { x: p2.x - p1.x, y: p2.y - p1.y }
    const l1 = Math.hypot(v1.x, v1.y) || 1, l2 = Math.hypot(v2.x, v2.y) || 1
    const rr = Math.min(r, l1 / 2, l2 / 2)
    const a = { x: p1.x - v1.x / l1 * rr, y: p1.y - v1.y / l1 * rr }
    const c = { x: p1.x + v2.x / l2 * rr, y: p1.y + v2.y / l2 * rr }
    d += ` L ${a.x} ${a.y} Q ${p1.x} ${p1.y} ${c.x} ${c.y}`
  }
  d += ` L ${pts[pts.length - 1].x} ${pts[pts.length - 1].y}`
  return d
}

function catmull(points) {
  if (points.length < 2) return ''
  if (points.length === 2) return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`
  let d = `M ${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i], p1 = points[i], p2 = points[i + 1], p3 = points[i + 2] || p2
    d += ` C ${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6} ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6} ${p2.x} ${p2.y}`
  }
  return d
}

function connGeom(c, bmap) {
  const A = bmap[c.from?.block], B = bmap[c.to?.block]
  if (!A || !B) return null
  const P0 = portPoint(A, c.from.side, c.from.port)
  const P1 = portPoint(B, c.to.side, c.to.port)
  let d, adir, ctrl = null
  if (c.route === 'straight') {
    d = `M ${P0.x} ${P0.y} L ${P1.x} ${P1.y}`
    const vx = P1.x - P0.x, vy = P1.y - P0.y, L = Math.hypot(vx, vy) || 1
    adir = { x: vx / L, y: vy / L }
  } else if (c.route === 'racetrack') {
    const wps = c.waypoints || []
    if (wps.length) {
      d = catmull([P0, ...wps, P1])
      const lp = wps[wps.length - 1]
      const vx = P1.x - lp.x, vy = P1.y - lp.y, L = Math.hypot(vx, vy) || 1
      adir = { x: vx / L, y: vy / L }
    } else {
      const dd = Math.max(90, Math.hypot(P1.x - P0.x, P1.y - P0.y) * 0.62)
      const c0 = c.h0 ? { x: P0.x + c.h0.dx, y: P0.y + c.h0.dy } : { x: P0.x + P0.nx * dd, y: P0.y + P0.ny * dd }
      const c1 = c.h1 ? { x: P1.x + c.h1.dx, y: P1.y + c.h1.dy } : { x: P1.x + P1.nx * dd, y: P1.y + P1.ny * dd }
      ctrl = { c0, c1 }
      d = `M ${P0.x} ${P0.y} C ${c0.x} ${c0.y} ${c1.x} ${c1.y} ${P1.x} ${P1.y}`
      const vx = P1.x - c1.x, vy = P1.y - c1.y, L = Math.hypot(vx, vy) || 1
      adir = { x: vx / L, y: vy / L }
    }
  } else {
    d = roundedPath(orthPts(P0, P1, c.midT), c.radius == null ? 12 : c.radius)
    adir = { x: -P1.nx, y: -P1.ny }
  }
  const ang = Math.atan2(adir.y, adir.x) * 180 / Math.PI
  const sang = Math.atan2(P0.ny, P0.nx) * 180 / Math.PI
  return { d, P0, P1, ang, sang, ctrl }
}

function dashArray(dash, w) {
  if (dash === 'solid') return null
  if (dash === 'dotted') return `0.1 ${Math.max(4, w * 3)}`
  return `${w * 3.6} ${w * 3.4}`
}

// ---------- helpers ----------

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Azure (and future) icon sets: full-color SVG files on disk, inlined as
// nested <svg> with position/size injected. Names are slug-allowlisted so
// stored design data can never address arbitrary files.
const ICONSET_DIR = path.join(__dirname, 'iconsets')
const iconsetCache = new Map()
function iconsetSvg(set, name, x, y, size) {
  if (!/^[a-z0-9-]+$/.test(String(set)) || !/^[a-z0-9-]+$/.test(String(name))) return ''
  const key = `${set}/${name}`
  if (!iconsetCache.has(key)) {
    let raw = null
    try { raw = fs.readFileSync(path.join(ICONSET_DIR, set, `${name}.svg`), 'utf8') } catch { raw = null }
    if (raw) {
      raw = raw.replace(/^<\?xml[^>]*\?>\s*/, '')
      // strip any root width/height so our injected size wins
      raw = raw.replace(/^<svg([^>]*)>/, (m, attrs) => `<svg${attrs.replace(/\s(width|height)="[^"]*"/g, '')}>`)
    }
    iconsetCache.set(key, raw)
  }
  const raw = iconsetCache.get(key)
  if (!raw) return ''
  return raw.replace('<svg', `<svg x="${x}" y="${y}" width="${size}" height="${size}"`)
}

function toPascal(name) {
  return String(name).split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('')
}

function iconSvg(name, x, y, size, color, set) {
  if (set && set !== 'lucide') return iconsetSvg(set, name, x, y, size)
  const Cmp = lucide[toPascal(name)]
  if (!Cmp) return ''
  try {
    return renderToStaticMarkup(createElement(Cmp, { x, y, width: size, height: size, color, strokeWidth: 2 }))
  } catch {
    return ''
  }
}

// ---------- renderer ----------

export function renderSVG(data, brandConfig, opts = {}) {
  const B = resolveBrand(brandConfig)
  const fallback = B.palette[B.palette.length - 1]
  const blocks = (Array.isArray(data?.blocks) ? data.blocks : []).map((b) => sanitizeBlock(b, fallback))
  const conns = (Array.isArray(data?.conns) ? data.conns : []).map((c) => sanitizeConn(c, B.connColor))
  const bmap = {}
  blocks.forEach((b) => { bmap[b.id] = b })

  const famTitle = (b) => FONT_CSS[b.font] || FONT_CSS[B.fontTitle] || FONT_CSS['JetBrains Mono']
  const famBody = (b) => FONT_CSS[b.font] || FONT_CSS[B.fontBody] || FONT_CSS['System']
  const titleText = (t) => (B.titleUppercase ? String(t ?? '').toUpperCase() : String(t ?? ''))
  const wTitle = (b) => b.weight || B.titleWeight || 700
  const styleAttr = (b) => (b.italic ? ' font-style="italic"' : '')

  // --- bounds ---
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity
  const ext = (x, y) => { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y) }
  blocks.forEach((b) => { if (Number.isFinite(b.x)) { ext(b.x, b.y); ext(b.x + b.w, b.y + b.h) } })
  conns.forEach((c) => {
    const g = connGeom(c, bmap)
    if (!g) return
    ext(g.P0.x, g.P0.y); ext(g.P1.x, g.P1.y)
    if (g.ctrl) { ext(g.ctrl.c0.x, g.ctrl.c0.y); ext(g.ctrl.c1.x, g.ctrl.c1.y) }
    ;(c.waypoints || []).forEach((w) => ext(w.x, w.y))
  })
  if (minx > maxx) { minx = 0; miny = 0; maxx = 400; maxy = 200 }
  const pad = 44
  minx -= pad; miny -= pad; maxx += pad; maxy += pad
  const W = Math.round(maxx - minx), H = Math.round(maxy - miny)

  const parts = []

  if (opts.background !== false) {
    parts.push(`<rect data-bg x="${minx}" y="${miny}" width="${W}" height="${H}" fill="${B.canvasBg}"/>`)
  }

  // --- containers first (behind everything) ---
  for (const b of blocks.filter((x) => x.variant === 'container')) {
    const lw = b.lineWidth || 1.5
    const da = dashArray(b.dash || 'dashed', lw)
    const daAttr = da ? ` stroke-dasharray="${da}"` : ''
    const fill = b.tint ? mixHex(b.color, 5, B.canvasBg) : 'none'
    if (b.shape === 'circle') {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2
      const rx = Math.max(1, (b.w - lw) / 2), ry = Math.max(1, (b.h - lw) / 2)
      parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${b.color}" stroke-width="${lw}" stroke-linecap="round"${daAttr}/>`)
      if (b.spin && b.spin !== 'none') {
        const aa = (6 + lw * 2) * (B.arrowScale || 1)
        const rot = b.spin === 'cw' ? 90 : -90
        parts.push(`<path d="M 0 0 L ${-aa * 1.7} ${-aa} L ${-aa * 1.7} ${aa} Z" transform="translate(${cx + rx} ${cy}) rotate(${rot})" fill="${b.color}"/>`)
      }
    } else {
      parts.push(`<rect x="${b.x + lw / 2}" y="${b.y + lw / 2}" width="${Math.max(1, b.w - lw)}" height="${Math.max(1, b.h - lw)}" rx="14" fill="${fill}" stroke="${b.color}" stroke-width="${lw}" stroke-linecap="round"${daAttr}/>`)
    }
    if (b.title) {
      const inside = b.labelInside !== false
      const pos = b.labelPos || (b.shape === 'circle' ? 'top' : 'tl')
      const fs = Math.max(9, (B.titleSize || 11) - 1)
      let tx, ty, anchor
      if (b.shape === 'circle') {
        tx = b.x + b.w / 2; anchor = 'middle'
        ty = pos === 'bottom' ? (inside ? b.y + b.h - 12 : b.y + b.h + 18) : (inside ? b.y + 18 : b.y - 12)
      } else {
        const rightSide = pos.includes('r')
        tx = rightSide ? b.x + b.w - 12 : b.x + 12
        anchor = rightSide ? 'end' : 'start'
        ty = pos.startsWith('b') ? (inside ? b.y + b.h - 12 : b.y + b.h + 18) : (inside ? b.y + 18 : b.y - 12)
      }
      parts.push(`<text x="${tx}" y="${ty}" text-anchor="${anchor}" font-family="${esc(famTitle(b))}" font-size="${fs}" font-weight="${wTitle(b)}"${styleAttr(b)} letter-spacing="0.8" fill="${b.color}">${esc(titleText(b.title))}</text>`)
    }
  }

  // --- connectors ---
  for (const c of conns) {
    const g = connGeom(c, bmap)
    if (!g) continue
    const w = c.width || 2
    const da = dashArray(c.dash || 'dashed', w)
    const daAttr = da ? ` stroke-dasharray="${da}"` : ''
    parts.push(`<path d="${g.d}" fill="none" stroke="${c.color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"${daAttr}/>`)
    const a = (6 + w * 1.5) * (B.arrowScale || 1)
    const tri = (x, y, ang) => `<path d="M 0 0 L ${-a * 1.7} ${-a} L ${-a * 1.7} ${a} Z" transform="translate(${x} ${y}) rotate(${ang})" fill="${c.color}"/>`
    if (c.arrow === 'end' || c.arrow === 'both') parts.push(tri(g.P1.x, g.P1.y, g.ang))
    if (c.arrow === 'both') parts.push(tri(g.P0.x, g.P0.y, g.sang))
  }

  // --- blocks ---
  for (const b of blocks) {
    if (!Number.isFinite(b.x) || b.variant === 'container') continue
    const fillBg = B.fill === 'transparent' ? 'none' : B.fill === 'solid' ? B.blockBase : mixHex(b.color, B.tintPct ?? 10, B.blockBase)
    const stroke = B.border ? ` stroke="${b.color}" stroke-width="${B.borderWidth || 1}"` : ''

    if (b.variant === 'icon') {
      const isz = Math.max(14, Math.round(Math.min(b.w, b.h) * 0.78))
      parts.push(iconSvg(b.icon || 'box', b.x + (b.w - isz) / 2, b.y + (b.h - isz) / 2, isz, b.color, b.iconSet))
      continue
    }

    if (b.variant === 'text') {
      const fs = b.fontSize || (B.titleSize || 11) + 1
      const bg = b.bg === 'canvas' ? B.canvasBg : b.bg === 'surface' ? B.blockBase : (typeof b.bg === 'string' && b.bg.startsWith('#')) ? b.bg : null
      if (bg) parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" fill="${bg}"/>`)
      parts.push(`<text x="${b.x + 8}" y="${b.y + b.h / 2}" dominant-baseline="central" font-family="${esc(famTitle(b))}" font-size="${fs}" font-weight="${b.weight || B.titleWeight || 700}"${styleAttr(b)} letter-spacing="0.7" fill="${b.color}">${esc(b.title ?? '')}</text>`)
      continue
    }

    if (b.variant === 'hub') {
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${b.radius ?? b.h / 2}" fill="${fillBg}"${stroke}/>`)
      const fs = Math.max(9, (B.titleSize || 11) - 1)
      let cx = b.x + 18
      if (b.icon) { parts.push(iconSvg(b.icon, cx, b.y + b.h / 2 - 7, 14, b.color, b.iconSet)); cx += 22 }
      parts.push(`<text x="${cx}" y="${b.y + b.h / 2}" dominant-baseline="central" font-family="${esc(famTitle(b))}" font-size="${fs}" font-weight="${wTitle(b)}"${styleAttr(b)} letter-spacing="0.7" fill="${b.color}">${esc(titleText(b.title))}</text>`)
      if (b.desc) {
        const approx = titleText(b.title).length * fs * 0.68
        parts.push(`<text x="${cx + approx + 10}" y="${b.y + b.h / 2}" dominant-baseline="central" font-family="${esc(famBody(b))}" font-size="${B.bodySize || 11.5}" font-weight="${B.bodyWeight || 400}"${styleAttr(b)} fill="${B.blockSubText}">${esc(b.desc)}</text>`)
      }
      continue
    }

    // standard block
    parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${b.radius ?? B.radius ?? 10}" fill="${fillBg}"${stroke}/>`)
    const titleY = b.desc ? b.y + b.h / 2 - 8 : b.y + b.h / 2
    let tx = b.x + 13
    if (b.icon) { parts.push(iconSvg(b.icon, tx, titleY - 7.5, 15, b.color, b.iconSet)); tx += 22 }
    parts.push(`<text x="${tx}" y="${titleY}" dominant-baseline="central" font-family="${esc(famTitle(b))}" font-size="${B.titleSize || 11}" font-weight="${wTitle(b)}"${styleAttr(b)} letter-spacing="0.6" fill="${B.blockText}">${esc(titleText(b.title))}</text>`)
    if (b.desc) {
      parts.push(`<text x="${b.x + 13}" y="${b.y + b.h / 2 + 11}" dominant-baseline="central" font-family="${esc(famBody(b))}" font-size="${B.bodySize || 11.5}" font-weight="${B.bodyWeight || 400}"${styleAttr(b)} fill="${B.blockSubText}">${esc(b.desc)}</text>`)
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minx} ${miny} ${W} ${H}" width="${W}" height="${H}" font-family="sans-serif">${parts.join('')}</svg>`
}
