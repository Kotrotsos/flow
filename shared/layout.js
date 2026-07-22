// Auto-align: nudge blocks into line with their near neighbors instead of
// re-laying-out the whole diagram. Blocks whose centers are almost level
// (within TOL px) snap to a shared row; blocks whose centers are almost
// stacked snap to a shared column. The anchor of each group is the member
// closest to the group median, so most pieces stay put and the strays nudge
// into place. Everything else — spacing, ordering, containers, connector
// geometry — is left exactly as the user arranged it.

const TOL = 30

const isAlignable = (b) =>
  (b.variant === 'block' || b.variant === 'hub' || b.variant === 'icon' || b.variant === 'text') &&
  Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.w) && Number.isFinite(b.h)

// Greedy 1-D clustering of centers, then snap each cluster to the member
// nearest its median. Returns Map<id, snappedCenter> for members that move
// (or stay — identity snaps are included and harmless).
function snapAxis(items, center, tol) {
  const sorted = [...items].sort((a, b) => center(a) - center(b))
  const out = new Map()
  let cluster = []
  const flush = () => {
    if (cluster.length >= 2) {
      const centers = cluster.map(center).sort((a, b) => a - b)
      const median = centers[Math.floor(centers.length / 2)]
      let anchor = cluster[0]
      for (const b of cluster) {
        if (Math.abs(center(b) - median) < Math.abs(center(anchor) - median)) anchor = b
      }
      const target = center(anchor)
      for (const b of cluster) out.set(b.id, target)
    }
    cluster = []
  }
  for (const b of sorted) {
    if (cluster.length) {
      const mean = cluster.reduce((s, x) => s + center(x), 0) / cluster.length
      if (Math.abs(center(b) - mean) > tol) flush()
    }
    cluster.push(b)
  }
  flush()
  return out
}

export function autoLayout(data, opts = {}) {
  const tol = opts.tol ?? TOL
  const blocks = data.blocks || []
  const conns = data.conns || []

  const nodes = blocks.filter(isAlignable)
  if (nodes.length < 2) return { blocks: blocks.map((b) => ({ ...b })), conns: conns.map((c) => ({ ...c })) }

  const rowSnap = snapAxis(nodes, (b) => b.y + b.h / 2, tol)
  const colSnap = snapAxis(nodes, (b) => b.x + b.w / 2, tol)

  return {
    blocks: blocks.map((b) => {
      if (!isAlignable(b)) return { ...b }
      const y = rowSnap.has(b.id) ? Math.round(rowSnap.get(b.id) - b.h / 2) : b.y
      const x = colSnap.has(b.id) ? Math.round(colSnap.get(b.id) - b.w / 2) : b.x
      return { ...b, x, y }
    }),
    conns: conns.map((c) => ({ ...c })),
  }
}
