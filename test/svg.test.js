// Server-side SVG renderer. RED-first for T6.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderSVG } from '../server/svg.js'

const data = {
  blocks: [
    { id: 'a', variant: 'block', x: 150, y: 150, w: 190, h: 62, icon: 'cpu', color: '#db6d5a', title: 'Model', desc: 'reads context' },
    { id: 'b', variant: 'hub', x: 150, y: 350, w: 300, h: 52, icon: 'pin', color: '#db6d5a', title: 'Context', desc: 'always loaded' },
    { id: 't', variant: 'text', x: 400, y: 250, w: 120, h: 30, color: '#5fd0d8', bg: 'canvas', title: 'label' },
    { id: 'g', variant: 'container', x: 100, y: 100, w: 700, h: 400, color: '#8b93a1', shape: 'circle', title: 'Group', spin: 'cw', dash: 'dotted', lineWidth: 2 },
  ],
  conns: [
    { id: 'c1', from: { block: 'a', side: 'right', port: 1 }, to: { block: 'b', side: 'top', port: 1 }, route: 'tight', radius: 12, arrow: 'end', color: '#db6d5a', width: 2, dash: 'dashed' },
    { id: 'c2', from: { block: 'b', side: 'bottom', port: 1 }, to: { block: 'a', side: 'bottom', port: 0 }, route: 'racetrack', arrow: 'end', color: '#8b93a1', width: 2, dash: 'solid' },
  ],
}

test('renderSVG produces a complete standalone document', () => {
  const svg = renderSVG(data, null)
  assert.ok(svg.startsWith('<svg'))
  assert.ok(svg.trimEnd().endsWith('</svg>'))
  assert.match(svg, /viewBox="/)
  assert.ok(svg.includes('MODEL'), 'studio default uppercases titles')
  assert.ok(svg.includes('reads context'), 'descriptions render')
  assert.ok(svg.includes('<ellipse'), 'circle container renders as ellipse')
  assert.ok((svg.match(/<path/g) || []).length >= 3, 'connector paths + arrowheads + spin arrow')
})

test('renderSVG honors brand config and skips background when asked', () => {
  const brand = {
    canvasBg: '#123a63', palette: ['#eaf2fb'], blockBase: '#123a63',
    blockText: '#eaf2fb', blockSubText: '#a9c4e0', fill: 'transparent',
    titleUppercase: false, connColor: '#cfe0f4',
  }
  const withBg = renderSVG(data, brand)
  assert.ok(withBg.includes('#123a63'), 'brand canvas color present')
  assert.ok(withBg.includes('>Model<') || withBg.includes('Model'), 'no uppercase transform')
  const noBg = renderSVG(data, brand, { background: false })
  assert.ok(!noBg.includes('fill="#123a63" opacity="1" data-bg'), 'no background rect')
})

test('tint fills are computed as literal hex (no CSS color-mix)', () => {
  const svg = renderSVG(data, null)
  assert.ok(!svg.includes('color-mix'), 'GitHub-safe: no CSS color functions')
  assert.ok(!svg.includes('var(--'), 'no CSS variables')
})

test('renderSVG neutralizes hostile attribute values from stored data', () => {
  const evil = {
    blocks: [
      { id: 'x', variant: 'block', x: '"><script>alert(1)</script>', y: 100, w: 190, h: 62, color: '#fff" onload="alert(1)', title: '<script>t</script>', desc: 'd', weight: '700" onmouseover="x' },
    ],
    conns: [
      { id: 'c', from: { block: 'x', side: 'right', port: 1 }, to: { block: 'x', side: 'left', port: 1 }, color: 'url(javascript:alert(1))', width: '3" onclick="p' },
    ],
  }
  const brand = { canvasBg: '#000;}</style><script>z</script>', connColor: 'var(--x);"' }
  const svg = renderSVG(evil, brand)
  assert.ok(!svg.includes('<script'), 'no script element injection')
  assert.ok(!svg.includes('onload='), 'no handler via color attribute')
  assert.ok(!svg.includes('onmouseover='), 'no handler via weight attribute')
  assert.ok(!svg.includes('onclick='), 'no handler via conn width')
  assert.ok(!svg.includes('javascript:'), 'no javascript: url via conn color')
  assert.ok(!svg.includes('</style>'), 'no style breakout via brand canvasBg')
})

test('renderSVG embeds azure iconset icons', () => {
  const svg = renderSVG({
    blocks: [{ id: 'a', variant: 'block', x: 100, y: 100, w: 190, h: 62, icon: 'app-services', iconSet: 'azure', color: '#4f97df', title: 'App', desc: 'svc' }],
    conns: [],
  }, null)
  assert.ok(svg.includes('viewBox="0 0 18 18"'), 'azure svg content inlined')
  const bad = renderSVG({
    blocks: [{ id: 'b', variant: 'block', x: 100, y: 100, w: 190, h: 62, icon: '../../etc/passwd', iconSet: 'azure', color: '#4f97df', title: 'X', desc: '' }],
    conns: [],
  }, null)
  assert.ok(bad.startsWith('<svg'), 'hostile icon name renders without crashing')
  assert.ok(!bad.includes('passwd'), 'no file contents leak')
})

test('per-element radius overrides brand radius for blocks and hubs', () => {
  const d = {
    blocks: [
      { id: 'a', variant: 'block', x: 100, y: 100, w: 190, h: 62, icon: 'box', color: '#4f97df', title: 'SQ', desc: '', radius: 3 },
      { id: 'b', variant: 'block', x: 400, y: 100, w: 190, h: 62, icon: 'box', color: '#4f97df', title: 'BRAND', desc: '' },
      { id: 'h', variant: 'hub', x: 100, y: 300, w: 300, h: 52, icon: 'pin', color: '#4f97df', title: 'SQ HUB', radius: 8 },
      { id: 'h2', variant: 'hub', x: 100, y: 450, w: 300, h: 52, icon: 'pin', color: '#4f97df', title: 'PILL' },
    ],
    conns: [],
  }
  const svg = renderSVG(d, null)
  assert.ok(svg.includes('rx="3"'), 'block honors its own radius')
  assert.ok(svg.includes('rx="10"'), 'unset block falls back to brand radius')
  assert.ok(svg.includes('rx="8"'), 'hub honors its own radius')
  assert.ok(svg.includes('rx="26"'), 'unset hub stays a pill (h/2)')
  const hostile = renderSVG({
    blocks: [{ id: 'x', variant: 'block', x: 0, y: 0, w: 190, h: 62, icon: 'box', color: '#4f97df', title: 'X', desc: '', radius: '9" onload="alert(1)' }],
    conns: [],
  }, null)
  assert.ok(!hostile.includes('onload'), 'non-numeric radius neutralized')
})
