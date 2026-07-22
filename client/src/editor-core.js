// Pure editor logic — no DOM, no React — so it is unit-testable in Node.
// Used by the Schematic Studio editor for undo/redo, marquee selection,
// alignment tools and smart-guide snapping.

// ---------- undo / redo ----------

// Snapshot-based history. Callers push the PRE-mutation state; undo returns
// it (stashing the current state for redo). Rapid pushes with the same
// `key` (slider drags, per-keystroke title edits) coalesce into one entry.
export function createHistory(limit = 100, coalesceMs = 1200) {
  const past = []
  const future = []
  let lastKey = null
  let lastTime = 0

  return {
    push(state, key) {
      const now = Date.now()
      if (key && key === lastKey && now - lastTime < coalesceMs) {
        lastTime = now
        future.length = 0
        return
      }
      past.push(state)
      if (past.length > limit) past.shift()
      future.length = 0
      lastKey = key || null
      lastTime = now
    },
    undo(current) {
      if (!past.length) return null
      lastKey = null
      future.push(current)
      return past.pop()
    },
    redo(current) {
      if (!future.length) return null
      lastKey = null
      past.push(current)
      if (past.length > limit) past.shift()
      return future.pop()
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    clear() { past.length = 0; future.length = 0; lastKey = null },
  }
}

// ---------- marquee selection ----------

// Blocks intersecting the rect are selected; containers only when FULLY
// enclosed (so dragging a marquee inside a group never grabs the frame).
export function blocksInRect(blocks, rect) {
  const rx2 = rect.x + rect.w
  const ry2 = rect.y + rect.h
  const out = []
  for (const b of blocks) {
    if (!Number.isFinite(b.x)) continue
    const bx2 = b.x + b.w
    const by2 = b.y + b.h
    if (b.variant === 'container') {
      if (b.x >= rect.x && b.y >= rect.y && bx2 <= rx2 && by2 <= ry2) out.push(b.id)
    } else if (b.x < rx2 && bx2 > rect.x && b.y < ry2 && by2 > rect.y) {
      out.push(b.id)
    }
  }
  return out
}

// ---------- align / distribute ----------

// mode: left | center-v | right | top | center-h | bottom
// center-v aligns x-centers on a shared vertical axis; center-h aligns
// y-centers on a shared horizontal axis.
const finiteRect = (b) => Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.w) && Number.isFinite(b.h)

export function alignBlocks(blocks, ids, mode) {
  const sel = blocks.filter((b) => ids.includes(b.id) && finiteRect(b))
  if (sel.length < 2) return blocks
  const min = (f) => Math.min(...sel.map(f))
  const max = (f) => Math.max(...sel.map(f))
  let target
  if (mode === 'left') target = min((b) => b.x)
  else if (mode === 'right') target = max((b) => b.x + b.w)
  else if (mode === 'top') target = min((b) => b.y)
  else if (mode === 'bottom') target = max((b) => b.y + b.h)
  else if (mode === 'center-v') target = (min((b) => b.x) + max((b) => b.x + b.w)) / 2
  else if (mode === 'center-h') target = (min((b) => b.y) + max((b) => b.y + b.h)) / 2
  else return blocks

  const apply = new Set(sel.map((b) => b.id))
  return blocks.map((b) => {
    if (!apply.has(b.id)) return b
    if (mode === 'left') return { ...b, x: Math.round(target) }
    if (mode === 'right') return { ...b, x: Math.round(target - b.w) }
    if (mode === 'top') return { ...b, y: Math.round(target) }
    if (mode === 'bottom') return { ...b, y: Math.round(target - b.h) }
    if (mode === 'center-v') return { ...b, x: Math.round(target - b.w / 2) }
    return { ...b, y: Math.round(target - b.h / 2) }
  })
}

// Equal gaps along an axis; the outermost two blocks stay in place.
export function distributeBlocks(blocks, ids, axis) {
  const sel = blocks.filter((b) => ids.includes(b.id) && finiteRect(b))
  if (sel.length < 3) return blocks
  const pos = axis === 'h' ? (b) => b.x : (b) => b.y
  const size = axis === 'h' ? (b) => b.w : (b) => b.h
  const sorted = [...sel].sort((a, b) => pos(a) - pos(b))
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const span = pos(last) + size(last) - pos(first)
  const total = sorted.reduce((s, b) => s + size(b), 0)
  const gap = (span - total) / (sorted.length - 1)
  const targets = new Map()
  let cursor = pos(first)
  for (const b of sorted) {
    targets.set(b.id, Math.round(cursor))
    cursor += size(b) + gap
  }
  // pin the last block exactly (rounding drift)
  targets.set(last.id, Math.round(pos(last)))
  return blocks.map((b) => {
    if (!targets.has(b.id)) return b
    return axis === 'h' ? { ...b, x: targets.get(b.id) } : { ...b, y: targets.get(b.id) }
  })
}

// ---------- smart guides ----------

// Compare the moving bounds' edges/centers against every static block's
// edges/centers; within `threshold`, snap (dx/dy) and emit guide lines.
// Guides: { axis:'v', x, y1, y2 } | { axis:'h', y, x1, x2 }
export function computeSnap(moving, statics, threshold = 6) {
  const mEdgesX = [moving.x, moving.x + moving.w / 2, moving.x + moving.w]
  const mEdgesY = [moving.y, moving.y + moving.h / 2, moving.y + moving.h]

  let best = { x: null, y: null }
  for (const s of statics) {
    const sEdgesX = [s.x, s.x + s.w / 2, s.x + s.w]
    const sEdgesY = [s.y, s.y + s.h / 2, s.y + s.h]
    for (const me of mEdgesX) {
      for (const se of sEdgesX) {
        const d = se - me
        if (Math.abs(d) <= threshold && (best.x === null || Math.abs(d) < Math.abs(best.x.d))) {
          best.x = { d, coord: se, s }
        }
      }
    }
    for (const me of mEdgesY) {
      for (const se of sEdgesY) {
        const d = se - me
        if (Math.abs(d) <= threshold && (best.y === null || Math.abs(d) < Math.abs(best.y.d))) {
          best.y = { d, coord: se, s }
        }
      }
    }
  }

  const guides = []
  const dx = best.x ? best.x.d : 0
  const dy = best.y ? best.y.d : 0
  if (best.x) {
    const s = best.x.s
    guides.push({
      axis: 'v',
      x: best.x.coord,
      y1: Math.min(moving.y + dy, s.y) - 12,
      y2: Math.max(moving.y + dy + moving.h, s.y + s.h) + 12,
    })
  }
  if (best.y) {
    const s = best.y.s
    guides.push({
      axis: 'h',
      y: best.y.coord,
      x1: Math.min(moving.x + dx, s.x) - 12,
      x2: Math.max(moving.x + dx + moving.w, s.x + s.w) + 12,
    })
  }
  return { dx, dy, guides }
}

// Debounced autosave: save idleMs after the last edit, but never let
// continuous editing go longer than maxWaitMs without a save.
export function createAutosave(fire, { idleMs = 2500, maxWaitMs = 15000 } = {}) {
  let timer = null
  let dirtySince = null
  const clear = () => { if (timer) { clearTimeout(timer); timer = null } }
  const fireNow = () => { clear(); dirtySince = null; fire() }
  return {
    touch() {
      const now = Date.now()
      if (dirtySince == null) dirtySince = now
      if (now - dirtySince >= maxWaitMs) { fireNow(); return }
      clear()
      timer = setTimeout(fireNow, idleMs)
    },
    flush() { if (timer) fireNow() },
    cancel() { clear(); dirtySince = null },
  }
}
