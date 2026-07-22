// Harness-proving tests: pin the verifier's contract.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifyDesign } from '../server/verify.js'

const blk = (id, x, y, extra = {}) => ({ id, variant: 'block', x, y, w: 190, h: 62, icon: 'box', color: '#8b93a1', title: id.toUpperCase(), desc: '', ...extra })
const conn = (id, from, to) => ({ id, from: { block: from, side: 'right', port: 1 }, to: { block: to, side: 'left', port: 1 }, route: 'tight', radius: 12, arrow: 'end', color: '#8b93a1', width: 2, dash: 'dashed' })

test('empty design is an error', () => {
  const r = verifyDesign({ blocks: [], conns: [] })
  assert.equal(r.ok, false)
  assert.ok(r.issues.some((i) => i.code === 'empty'))
})

test('clean two-block chain verifies ok', () => {
  const r = verifyDesign({ blocks: [blk('a', 150, 150), blk('b', 430, 150)], conns: [conn('c1', 'a', 'b')] })
  assert.equal(r.ok, true)
  assert.equal(r.issues.length, 0)
})

test('overlap is an error, near-miss alignment a warning', () => {
  const r = verifyDesign({ blocks: [blk('a', 150, 150), blk('b', 200, 160)], conns: [] })
  assert.ok(r.issues.some((i) => i.code === 'overlap' && i.severity === 'error'))
  const r2 = verifyDesign({ blocks: [blk('a', 150, 150), blk('b', 430, 155)], conns: [conn('c1', 'a', 'b')] })
  assert.ok(r2.issues.some((i) => i.code === 'misaligned-row' && i.severity === 'warning'))
})

test('dangling connector is an error; containers exempt from overlap', () => {
  const r = verifyDesign({ blocks: [blk('a', 150, 150)], conns: [conn('c1', 'a', 'ghost')] })
  assert.ok(r.issues.some((i) => i.code === 'dangling-conn'))
  const r2 = verifyDesign({
    blocks: [blk('a', 150, 150), { id: 'g', variant: 'container', x: 100, y: 100, w: 400, h: 300, color: '#8b93a1', shape: 'rect' }],
    conns: [],
  })
  assert.ok(!r2.issues.some((i) => i.code === 'overlap'))
})
