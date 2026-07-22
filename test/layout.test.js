// Auto-align: nudge blocks into line with near neighbors — never a full
// re-layout sweep. RED-first for the align rewrite.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoLayout } from '../shared/layout.js'
import { getTemplate } from '../server/templates.js'

const blk = (id, x, y, extra = {}) => ({ id, variant: 'block', x, y, w: 190, h: 62, icon: 'box', color: '#8b93a1', title: id.toUpperCase(), desc: '', ...extra })
const conn = (id, from, to, extra = {}) => ({ id, from: { block: from, side: 'right', port: 1 }, to: { block: to, side: 'left', port: 1 }, route: 'tight', radius: 12, arrow: 'end', color: '#8b93a1', width: 2, dash: 'dashed', ...extra })
const byId = (blocks, id) => blocks.find((b) => b.id === id)
const cy = (b) => b.y + b.h / 2
const cx = (b) => b.x + b.w / 2

test('near-aligned row snaps to one shared center-y, x untouched', () => {
  const out = autoLayout({
    blocks: [blk('a', 100, 100), blk('b', 400, 108), blk('c', 700, 94)],
    conns: [],
  })
  const [a, b, c] = ['a', 'b', 'c'].map((id) => byId(out.blocks, id))
  assert.equal(cy(a), cy(b))
  assert.equal(cy(b), cy(c))
  assert.equal(a.x, 100); assert.equal(b.x, 400); assert.equal(c.x, 700)
})

test('the least-moved member anchors the row (an existing position is kept)', () => {
  const out = autoLayout({
    blocks: [blk('a', 100, 100), blk('b', 400, 102), blk('c', 700, 120)],
    conns: [],
  })
  const ys = ['a', 'b', 'c'].map((id) => byId(out.blocks, id).y)
  assert.equal(new Set(ys).size, 1, 'one row after align')
  assert.ok(ys[0] === 100 || ys[0] === 102, 'snapped to an existing member, not an average')
})

test('blocks beyond tolerance are left exactly where they are', () => {
  const input = {
    blocks: [blk('a', 100, 100), blk('b', 400, 300), blk('c', 900, 700)],
    conns: [conn('c1', 'a', 'b')],
  }
  const out = autoLayout(input)
  for (const id of ['a', 'b', 'c']) {
    assert.equal(byId(out.blocks, id).x, byId(input.blocks, id).x, `${id} x`)
    assert.equal(byId(out.blocks, id).y, byId(input.blocks, id).y, `${id} y`)
  }
})

test('near-aligned column snaps to one shared center-x, y untouched', () => {
  const out = autoLayout({
    blocks: [blk('a', 100, 100), blk('b', 112, 300), blk('c', 91, 500)],
    conns: [],
  })
  const [a, b, c] = ['a', 'b', 'c'].map((id) => byId(out.blocks, id))
  assert.equal(cx(a), cx(b))
  assert.equal(cx(b), cx(c))
  assert.equal(a.y, 100); assert.equal(b.y, 300); assert.equal(c.y, 500)
})

test('mixed variants align by center despite different sizes', () => {
  const out = autoLayout({
    blocks: [
      blk('a', 100, 100),
      { id: 'h', variant: 'hub', x: 400, y: 110, w: 300, h: 52, color: '#8b93a1', title: 'HUB' },
      { id: 't', variant: 'text', x: 780, y: 118, w: 120, h: 30, color: '#8b93a1', title: 'label' },
    ],
    conns: [],
  })
  const [a, h, t] = ['a', 'h', 't'].map((id) => byId(out.blocks, id))
  assert.equal(cy(a), cy(h))
  assert.equal(cy(h), cy(t))
})

test('containers and connector geometry are untouched', () => {
  const input = {
    blocks: [
      { id: 'g', variant: 'container', x: 50, y: 50, w: 800, h: 300, color: '#8b93a1', shape: 'rect', title: 'G' },
      blk('a', 100, 100), blk('b', 400, 106),
    ],
    conns: [conn('c1', 'a', 'b', { waypoints: [{ x: 300, y: 90 }], midT: 0.4 })],
  }
  const out = autoLayout(input)
  const g = byId(out.blocks, 'g')
  assert.deepEqual({ x: g.x, y: g.y, w: g.w, h: g.h }, { x: 50, y: 50, w: 800, h: 300 })
  assert.deepEqual(out.conns[0].waypoints, [{ x: 300, y: 90 }])
  assert.equal(out.conns[0].midT, 0.4)
})

test('non-finite coordinates are skipped, never poisoned', () => {
  const out = autoLayout({
    blocks: [blk('a', 100, 100), blk('b', 400, 104), blk('n', NaN, 108)],
    conns: [],
  })
  assert.equal(cy(byId(out.blocks, 'a')), cy(byId(out.blocks, 'b')))
  assert.ok(Number.isNaN(byId(out.blocks, 'n').x), 'poisoned block untouched')
  assert.ok(Number.isFinite(byId(out.blocks, 'a').y))
})

test('empty and single-block designs pass through', () => {
  assert.deepEqual(autoLayout({ blocks: [], conns: [] }), { blocks: [], conns: [] })
  const one = autoLayout({ blocks: [blk('a', 123, 456)], conns: [] })
  assert.equal(byId(one.blocks, 'a').x, 123)
  assert.equal(byId(one.blocks, 'a').y, 456)
})

test('already-aligned templates pass through unchanged (no sweep)', () => {
  for (const key of ['routing', 'agent-loop']) {
    const t = getTemplate(key)
    const out = autoLayout({ blocks: t.blocks, conns: t.conns })
    for (const b of t.blocks) {
      const b2 = byId(out.blocks, b.id)
      assert.deepEqual({ x: b2.x, y: b2.y }, { x: b.x, y: b.y }, `${key}/${b.id} untouched`)
    }
  }
})

test('align is stable when run twice', () => {
  const messy = {
    blocks: [blk('a', 100, 100), blk('b', 400, 111), blk('c', 700, 93), blk('d', 108, 300)],
    conns: [],
  }
  const once = autoLayout(messy)
  const twice = autoLayout(once)
  for (const b of once.blocks) {
    const b2 = byId(twice.blocks, b.id)
    assert.deepEqual({ x: b2.x, y: b2.y }, { x: b.x, y: b.y }, `stable ${b.id}`)
  }
})

test('opts.tol controls the snap distance', () => {
  const pair = (y2) => ({ blocks: [blk('a', 100, 100), blk('b', 400, y2)], conns: [] })
  const tight = autoLayout(pair(120), { tol: 5 })
  assert.notEqual(byId(tight.blocks, 'a').y, byId(tight.blocks, 'b').y, 'tol 5 leaves a 20px offset alone')
  const loose = autoLayout(pair(140), { tol: 60 })
  assert.equal(byId(loose.blocks, 'a').y, byId(loose.blocks, 'b').y, 'tol 60 snaps a 40px offset')
})
