// Geometric + structural verification of a schematic design.
// Pure function over { blocks, conns } — used by the design agent to check
// its own work, and exposed via the API for anyone else.

const SIDES = ['top', 'right', 'bottom', 'left']

function portPoint(b, side, i) {
  const f = (i + 1) / 4
  if (side === 'top') return { x: b.x + b.w * f, y: b.y, nx: 0, ny: -1 }
  if (side === 'bottom') return { x: b.x + b.w * f, y: b.y + b.h, nx: 0, ny: 1 }
  if (side === 'left') return { x: b.x, y: b.y + b.h * f, nx: -1, ny: 0 }
  return { x: b.x + b.w, y: b.y + b.h * f, nx: 1, ny: 0 }
}

// Orthogonal ("tight") route waypoints — mirrors the editor's routing.
function orthPoints(P0, P1, midT) {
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

// Sampled points along a connector's path (approximates curves).
function connPath(c, bmap) {
  const A = bmap[c.from.block], B = bmap[c.to.block]
  if (!A || !B) return []
  const P0 = portPoint(A, c.from.side, c.from.port)
  const P1 = portPoint(B, c.to.side, c.to.port)
  if (c.route === 'straight') return [P0, P1]
  if (c.route === 'racetrack') {
    if (Array.isArray(c.waypoints) && c.waypoints.length) return [P0, ...c.waypoints, P1]
    const dd = Math.max(90, Math.hypot(P1.x - P0.x, P1.y - P0.y) * 0.62)
    const c0 = c.h0 ? { x: P0.x + c.h0.dx, y: P0.y + c.h0.dy } : { x: P0.x + P0.nx * dd, y: P0.y + P0.ny * dd }
    const c1 = c.h1 ? { x: P1.x + c.h1.dx, y: P1.y + c.h1.dy } : { x: P1.x + P1.nx * dd, y: P1.y + P1.ny * dd }
    const pts = []
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, mt = 1 - t
      pts.push({
        x: mt * mt * mt * P0.x + 3 * mt * mt * t * c0.x + 3 * mt * t * t * c1.x + t * t * t * P1.x,
        y: mt * mt * mt * P0.y + 3 * mt * mt * t * c0.y + 3 * mt * t * t * c1.y + t * t * t * P1.y,
      })
    }
    return pts
  }
  return orthPoints(P0, P1, c.midT)
}

function rectsOverlap(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y
}

function segmentIntersectsRect(p1, p2, r) {
  const minx = Math.min(p1.x, p2.x), maxx = Math.max(p1.x, p2.x)
  const miny = Math.min(p1.y, p2.y), maxy = Math.max(p1.y, p2.y)
  if (maxx < r.x || minx > r.x + r.w || maxy < r.y || miny > r.y + r.h) return false
  // sample along the segment (segments are short after curve sampling)
  const steps = 12
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = p1.x + (p2.x - p1.x) * t
    const y = p1.y + (p2.y - p1.y) * t
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true
  }
  return false
}

export function verifyDesign(data) {
  const issues = []
  const err = (code, message) => issues.push({ severity: 'error', code, message })
  const warn = (code, message) => issues.push({ severity: 'warning', code, message })

  const blocks = Array.isArray(data?.blocks) ? data.blocks : []
  const conns = Array.isArray(data?.conns) ? data.conns : []

  if (blocks.length === 0) {
    err('empty', 'The design has no blocks.')
    return { ok: false, issues }
  }

  // --- structural checks ---
  const ids = new Set()
  for (const b of blocks) {
    if (!b.id) err('block-no-id', 'A block is missing an id.')
    else if (ids.has(b.id)) err('dup-id', `Duplicate block id "${b.id}".`)
    else ids.add(b.id)
    if (!['block', 'hub', 'text', 'icon', 'container'].includes(b.variant)) {
      err('bad-variant', `Block "${b.id}" has invalid variant "${b.variant}".`)
    }
    if (!(Number.isFinite(b.x) && Number.isFinite(b.y) && b.w > 0 && b.h > 0)) {
      err('bad-geometry', `Block "${b.id}" has invalid x/y/w/h.`)
    }
    if (b.variant !== 'text' && b.variant !== 'icon' && b.variant !== 'container' && !b.title) {
      warn('no-title', `Block "${b.id}" has no title.`)
    }
  }
  const bmap = {}
  blocks.forEach((b) => { bmap[b.id] = b })

  const cids = new Set()
  for (const c of conns) {
    if (!c.id) err('conn-no-id', 'A connector is missing an id.')
    else if (cids.has(c.id)) err('dup-conn-id', `Duplicate connector id "${c.id}".`)
    else cids.add(c.id)
    for (const end of ['from', 'to']) {
      const e = c[end]
      if (!e || !bmap[e.block]) { err('dangling-conn', `Connector "${c.id}" ${end} references missing block "${e?.block}".`); continue }
      if (!SIDES.includes(e.side)) err('bad-side', `Connector "${c.id}" ${end}.side "${e.side}" must be one of ${SIDES.join('/')}.`)
      if (![0, 1, 2].includes(e.port)) err('bad-port', `Connector "${c.id}" ${end}.port ${e.port} must be 0, 1 or 2.`)
      if (bmap[e.block] && bmap[e.block].variant === 'text') {
        warn('conn-to-text', `Connector "${c.id}" attaches to text label "${e.block}" — attach to a block or hub instead.`)
      }
    }
    if (c.from?.block && c.from.block === c.to?.block) {
      warn('self-loop', `Connector "${c.id}" connects block "${c.from.block}" to itself.`)
    }
  }

  // --- overlap checks (solid shapes: block/hub/icon) ---
  const solid = blocks.filter((b) => b.variant !== 'text' && b.variant !== 'container' && Number.isFinite(b.x))
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i], b = solid[j]
      if (rectsOverlap(a, b, -6)) {
        err('overlap', `Blocks "${a.id}" and "${b.id}" overlap — move them apart.`)
      } else if (rectsOverlap(a, b, 20)) {
        warn('crowded', `Blocks "${a.id}" and "${b.id}" are closer than 20px — give them breathing room.`)
      }
    }
  }
  // text labels sitting on top of solid blocks
  for (const t of blocks.filter((b) => b.variant === 'text')) {
    for (const s of solid) {
      if (rectsOverlap(t, s, -4)) warn('text-on-block', `Text label "${t.id}" overlaps block "${s.id}".`)
    }
  }

  // --- alignment checks: near-misses on rows / columns ---
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i], b = solid[j]
      if (a.variant !== b.variant || a.h !== b.h) continue
      const dy = Math.abs(a.y - b.y)
      const dx = Math.abs(a.x - b.x)
      if (dy > 0 && dy <= 12 && Math.abs(a.x - b.x) < 900) {
        warn('misaligned-row', `Blocks "${a.id}" (y=${a.y}) and "${b.id}" (y=${b.y}) are ${dy}px from sharing a row — align their y values.`)
      }
      if (dx > 0 && dx <= 12 && Math.abs(a.y - b.y) < 900) {
        warn('misaligned-col', `Blocks "${a.id}" (x=${a.x}) and "${b.id}" (x=${b.x}) are ${dx}px from sharing a column — align their x values.`)
      }
    }
  }

  // --- port collisions: two connectors sharing the exact same port ---
  const portUse = new Map()
  for (const c of conns) {
    for (const end of ['from', 'to']) {
      const e = c[end]
      if (!e || !bmap[e.block]) continue
      const key = `${e.block}/${e.side}/${e.port}`
      if (portUse.has(key)) {
        warn('port-collision', `Connectors "${portUse.get(key)}" and "${c.id}" both use port ${key} — arrows will stack; use a different port.`)
      } else portUse.set(key, c.id)
    }
  }

  // --- connectors passing through unrelated blocks ---
  for (const c of conns) {
    const pts = connPath(c, bmap)
    if (pts.length < 2) continue
    for (const b of solid) {
      if (b.id === c.from?.block || b.id === c.to?.block) continue
      const inner = { x: b.x + 4, y: b.y + 4, w: b.w - 8, h: b.h - 8 }
      let hit = false
      for (let i = 0; i < pts.length - 1 && !hit; i++) {
        if (segmentIntersectsRect(pts[i], pts[i + 1], inner)) hit = true
      }
      if (hit) warn('conn-through-block', `Connector "${c.id}" passes through block "${b.id}" — reroute it or move the block.`)
    }
  }

  // --- text labels crossing lines without a background ---
  for (const t of blocks.filter((b) => b.variant === 'text' && !b.bg)) {
    for (const c of conns) {
      const pts = connPath(c, bmap)
      let hit = false
      for (let i = 0; i < pts.length - 1 && !hit; i++) {
        if (segmentIntersectsRect(pts[i], pts[i + 1], t)) hit = true
      }
      if (hit) {
        warn('label-needs-bg', `Text label "${t.id}" sits on connector "${c.id}" without a background — set bg:"canvas" so it masks the line.`)
        break
      }
    }
  }

  // --- disconnected blocks (islands) ---
  if (conns.length > 0) {
    const connected = new Set()
    conns.forEach((c) => { if (c.from) connected.add(c.from.block); if (c.to) connected.add(c.to.block) })
    for (const b of solid) {
      if (b.variant === 'icon') continue
      if (!connected.has(b.id)) warn('island', `Block "${b.id}" has no connectors — connect it or remove it.`)
    }
  }

  const ok = !issues.some((i) => i.severity === 'error')
  return { ok, issues }
}
