// Pure editor logic: history (undo/redo), marquee selection, alignment,
// distribution, smart-guide snapping. RED-first for T2/T3.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createAutosave,
  createHistory,
  blocksInRect,
  alignBlocks,
  distributeBlocks,
  computeSnap,
} from '../client/src/editor-core.js'

const state = (n) => ({ blocks: [{ id: 'b', x: n, y: 0, w: 10, h: 10, variant: 'block' }], conns: [] })

// ---------- history ----------

test('history: undo returns the pushed state, redo returns forward', () => {
  const h = createHistory()
  h.push(state(1))              // snapshot before mutating 1 -> 2
  assert.equal(h.canUndo(), true)
  const prev = h.undo(state(2)) // current is 2
  assert.equal(prev.blocks[0].x, 1)
  assert.equal(h.canRedo(), true)
  const fwd = h.redo(prev)
  assert.equal(fwd.blocks[0].x, 2)
})

test('history: a new push clears the redo stack', () => {
  const h = createHistory()
  h.push(state(1))
  h.undo(state(2))
  h.push(state(1)) // new divergent edit
  assert.equal(h.canRedo(), false)
})

test('history: undo with empty past returns null', () => {
  const h = createHistory()
  assert.equal(h.undo(state(0)), null)
  assert.equal(h.canUndo(), false)
})

test('history: coalesces rapid pushes with the same key', () => {
  const h = createHistory()
  h.push(state(1), 'title:b')
  h.push(state(2), 'title:b') // same burst — must NOT add a second entry
  h.push(state(3), 'title:b')
  const prev = h.undo(state(4))
  assert.equal(prev.blocks[0].x, 1) // one undo jumps to before the burst
  assert.equal(h.canUndo(), false)
})

test('history: different keys do not coalesce; cap evicts oldest', () => {
  const h = createHistory(3)
  h.push(state(1), 'a')
  h.push(state(2), 'b')
  h.push(state(3), 'c')
  h.push(state(4), 'd') // exceeds cap of 3 — state(1) evicted
  let cur = state(5)
  cur = h.undo(cur); assert.equal(cur.blocks[0].x, 4)
  cur = h.undo(cur); assert.equal(cur.blocks[0].x, 3)
  cur = h.undo(cur); assert.equal(cur.blocks[0].x, 2)
  assert.equal(h.undo(cur), null)
})

// ---------- marquee ----------

const B = (id, x, y, w = 100, h = 50, variant = 'block') => ({ id, x, y, w, h, variant })

test('marquee: intersecting blocks selected; containers need full containment', () => {
  const blocks = [
    B('in', 10, 10),                                  // fully inside
    B('cross', 90, 90),                                // partially inside
    B('out', 500, 500),                                // outside
    B('cont-part', 50, 50, 400, 400, 'container'),     // partially inside — excluded
    B('cont-full', 20, 20, 60, 60, 'container'),       // fully inside — included
  ]
  const ids = blocksInRect(blocks, { x: 0, y: 0, w: 150, h: 150 })
  assert.deepEqual(new Set(ids), new Set(['in', 'cross', 'cont-full']))
})

// ---------- align / distribute ----------

test('align left/right/top and horizontal centers', () => {
  const blocks = [B('a', 0, 0), B('b', 50, 100), B('c', 200, 250, 60, 20)]
  const left = alignBlocks(blocks, ['a', 'b', 'c'], 'left')
  assert.deepEqual(left.filter((b) => ['a', 'b', 'c'].includes(b.id)).map((b) => b.x), [0, 0, 0])
  const right = alignBlocks(blocks, ['a', 'b', 'c'], 'right')
  assert.deepEqual(right.map((b) => b.x + b.w), [260, 260, 260])
  const top = alignBlocks(blocks, ['a', 'b', 'c'], 'top')
  assert.deepEqual(top.map((b) => b.y), [0, 0, 0])
  const centerV = alignBlocks(blocks, ['a', 'b', 'c'], 'center-v') // shared vertical axis (x centers)
  const cxs = centerV.map((b) => b.x + b.w / 2)
  assert.ok(cxs.every((c) => Math.abs(c - cxs[0]) < 0.001))
})

test('align only touches the given ids', () => {
  const blocks = [B('a', 0, 0), B('b', 50, 100), B('other', 999, 999)]
  const out = alignBlocks(blocks, ['a', 'b'], 'left')
  assert.equal(out.find((b) => b.id === 'other').x, 999)
})

test('distribute horizontal produces equal gaps and keeps ends', () => {
  const blocks = [B('a', 0, 0, 100, 50), B('b', 120, 0, 50, 50), B('c', 400, 0, 100, 50), B('d', 210, 0, 40, 50)]
  const out = distributeBlocks(blocks, ['a', 'b', 'c', 'd'], 'h')
  const sorted = out.filter((b) => ['a', 'b', 'c', 'd'].includes(b.id)).sort((x, y) => x.x - y.x)
  assert.equal(sorted[0].x, 0)                       // first stays
  assert.equal(sorted[3].x + sorted[3].w, 500)       // last stays
  const gaps = []
  for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i].x - (sorted[i - 1].x + sorted[i - 1].w))
  assert.ok(gaps.every((g) => Math.abs(g - gaps[0]) < 0.6), `gaps ${gaps}`)
})

// ---------- smart guides ----------

test('snap: edge within threshold snaps dx and emits a vertical guide', () => {
  const moving = { x: 103, y: 300, w: 100, h: 50 }         // left edge 103, target 100
  const statics = [B('s', 100, 0)]
  const r = computeSnap(moving, statics, 6)
  assert.equal(r.dx, -3)
  assert.ok(r.guides.some((g) => g.axis === 'v' && g.x === 100))
})

test('snap: centers and adjacent edges snap; nothing beyond threshold', () => {
  const statics = [B('s', 100, 100, 100, 100)] // edges y: 100/150/200, x: 100/150/200
  const moving = { x: 104, y: 202, w: 100, h: 100 }
  const r = computeSnap(moving, statics, 6)
  assert.equal(r.dx, -4) // center 154 → center 150
  assert.equal(r.dy, -2) // top 202 → static bottom 200 (adjacency snap)
  const far = computeSnap({ x: 300, y: 300, w: 10, h: 10 }, statics, 6)
  assert.equal(far.dx, 0)
  assert.equal(far.dy, 0)
  assert.equal(far.guides.length, 0)
})

test('align/distribute ignore blocks with non-finite coordinates', () => {
  const blocks = [
    { id: 'a', variant: 'block', x: 10, y: 10, w: 100, h: 50 },
    { id: 'b', variant: 'block', x: NaN, y: 20, w: 100, h: 50 },
    { id: 'c', variant: 'block', x: 300, y: 30, w: 100, h: 50 },
  ]
  const aligned = alignBlocks(blocks, ['a', 'b', 'c'], 'left')
  assert.equal(aligned.find((b) => b.id === 'a').x, 10)
  assert.equal(aligned.find((b) => b.id === 'c').x, 10)
  assert.ok(Number.isNaN(aligned.find((b) => b.id === 'b').x), 'poisoned block left untouched')
  const dist = distributeBlocks([...blocks, { id: 'd', variant: 'block', x: 600, y: 0, w: 100, h: 50 }], ['a', 'b', 'c', 'd'], 'h')
  for (const id of ['a', 'c', 'd']) {
    assert.ok(Number.isFinite(dist.find((b) => b.id === id).x), `${id} stays finite`)
  }
})

test('autosave: fires after idle, coalesces bursts', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let fired = 0
  const as = createAutosave(() => { fired++ }, { idleMs: 2500, maxWaitMs: 15000 })
  as.touch()
  t.mock.timers.tick(2000)
  assert.equal(fired, 0, 'quiet before idle window closes')
  as.touch()
  t.mock.timers.tick(2000)
  assert.equal(fired, 0, 'burst reset the idle window')
  t.mock.timers.tick(600)
  assert.equal(fired, 1, 'fires 2.5s after the last edit')
  t.mock.timers.tick(60000)
  assert.equal(fired, 1, 'no re-fire without new edits')
})

test('autosave: max wait forces a save during continuous editing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let fired = 0
  const as = createAutosave(() => { fired++ }, { idleMs: 2500, maxWaitMs: 15000 })
  for (let i = 0; i < 16; i++) { as.touch(); t.mock.timers.tick(1000) }
  assert.ok(fired >= 1, 'continuous edits still hit the disk by maxWait')
})

test('autosave: cancel drops the pending save, flush forces it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let fired = 0
  const as = createAutosave(() => { fired++ }, { idleMs: 2500, maxWaitMs: 15000 })
  as.touch()
  as.cancel()
  t.mock.timers.tick(60000)
  assert.equal(fired, 0, 'cancel drops the pending save')
  as.touch()
  as.flush()
  assert.equal(fired, 1, 'flush saves immediately')
  as.flush()
  assert.equal(fired, 1, 'flush with nothing pending is a no-op')
})
