import { useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'
import { Icon } from '../icons.jsx'
import { effectiveBrand, ensureBrandFonts, blockVisual, FONT_NAMES, WEIGHTS } from '../brand.js'

// ---------- small form controls in the studio design language ----------

function L({ children, top }) {
  return (
    <div style={{ font: '700 10px/1 var(--font-mono)', letterSpacing: '.11em', textTransform: 'uppercase', color: 'var(--text-muted)', margin: `${top ? 18 : 0}px 0 9px` }}>
      {children}
    </div>
  )
}

function Seg({ opts, val, onPick }) {
  return (
    <div style={{ display: 'flex', gap: 3, background: 'var(--surface-app)', border: '1px solid var(--border-default)', borderRadius: 8, padding: 3 }}>
      {opts.map((o) => (
        <button key={o.v} type="button" onClick={() => onPick(o.v)}
          style={{ flex: 1, cursor: 'pointer', border: 'none', borderRadius: 5, padding: '7px 4px', font: '600 11px/1 var(--font-ui)', background: val === o.v ? 'var(--accent)' : 'transparent', color: val === o.v ? '#fff' : 'var(--text-secondary)' }}>
          {o.t}
        </button>
      ))}
    </div>
  )
}

function Toggle({ on, onClick }) {
  return (
    <button type="button" onClick={onClick}
      style={{ width: 44, height: 25, borderRadius: 999, border: 'none', cursor: 'pointer', background: on ? 'var(--accent)' : 'var(--surface-active)', position: 'relative', transition: 'background .15s', flex: 'none' }}>
      <span style={{ position: 'absolute', top: 3, left: on ? 22 : 3, width: 19, height: 19, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.35)' }} />
    </button>
  )
}

function Slider({ min, max, step, val, onCh, unit }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <input type="range" min={min} max={max} step={step} value={val} onChange={(e) => onCh(Number(e.target.value))} style={{ flex: 1 }} />
      <span style={{ font: '600 11px/1 var(--font-mono)', color: 'var(--text-secondary)', width: 42, textAlign: 'right' }}>{val}{unit || ''}</span>
    </div>
  )
}

function ColorField({ value, onCh, label }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
      <input type="color" value={value} onChange={(e) => onCh(e.target.value)}
        style={{ width: 30, height: 30, padding: 2, border: '1px solid var(--border-default)', borderRadius: 7, background: 'var(--surface-app)', cursor: 'pointer' }} />
      <div style={{ flex: 1 }}>
        {label && <div style={{ font: '400 11.5px/1.2 var(--font-ui)', color: 'var(--text-secondary)' }}>{label}</div>}
        <div style={{ font: '500 10px/1 var(--font-mono)', color: 'var(--text-muted)', marginTop: label ? 2 : 0 }}>{value}</div>
      </div>
    </div>
  )
}

function Row({ label, sub, children, last }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderBottom: last ? 'none' : '1px solid var(--border-subtle)' }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ font: '600 13px/1.3 var(--font-ui)', color: 'var(--text-strong)' }}>{label}</div>
        {sub && <div style={{ font: '400 11.5px/1.4 var(--font-ui)', color: 'var(--text-muted)', marginTop: 3 }}>{sub}</div>}
      </div>
      {children}
    </div>
  )
}

// ---------- color string helpers ----------

function hexToRgba(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${a})`
}

function parseColorAlpha(str, fallbackHex = '#888888', fallbackA = 0.12) {
  if (typeof str === 'string' && str.startsWith('#')) return { hex: str.slice(0, 7), a: 1 }
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)[,\s]*([\d.]+)?\s*\)/.exec(str || '')
  if (!m) return { hex: fallbackHex, a: fallbackA }
  const toHex = (n) => Number(n).toString(16).padStart(2, '0')
  return { hex: '#' + toHex(m[1]) + toHex(m[2]) + toHex(m[3]), a: m[4] == null ? 1 : parseFloat(m[4]) }
}

// ---------- live preview ----------

function arrowPath(x, y, deg, a) {
  return (
    <path d={`M 0 0 L ${-a * 1.7} ${-a} L ${-a * 1.7} ${a} Z`} transform={`translate(${x} ${y}) rotate(${deg})`} />
  )
}

function PreviewBlock({ B, b }) {
  const vis = blockVisual(B, b)
  if (b.variant === 'text') {
    const textBg = b.bg === 'canvas' ? B.canvasBg
      : b.bg === 'surface' ? B.blockBase
      : (typeof b.bg === 'string' && b.bg.startsWith('#')) ? b.bg
      : 'transparent'
    return (
      <div style={{ position: 'absolute', left: b.x, top: b.y, padding: '2px 6px', borderRadius: 6, background: textBg, font: `${B.titleWeight || 700} ${B.titleSize + 1}px/1.2 ${B.fontTitle}`, letterSpacing: '.06em', color: b.color }}>
        {b.title}
      </div>
    )
  }
  if (b.variant === 'hub') {
    return (
      <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, display: 'flex', alignItems: 'center', gap: 8, borderRadius: 999, padding: '0 16px', background: vis.fillBg, border: vis.border, boxShadow: vis.shadow }}>
        <span style={{ color: b.color, display: 'flex' }}><Icon name={b.icon} size={13} /></span>
        <span style={{ ...vis.titleStyle, font: `${B.titleWeight || 700} ${Math.max(9, B.titleSize - 1)}px/1 ${B.fontTitle}`, letterSpacing: '.06em', color: b.color }}>{b.title}</span>
        {b.desc && <span style={{ font: `${B.bodyWeight || 400} ${B.bodySize}px/1 ${B.fontBody}`, color: B.blockSubText, whiteSpace: 'nowrap' }}>{b.desc}</span>}
      </div>
    )
  }
  return (
    <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center', borderRadius: B.radius, padding: '0 13px', background: vis.fillBg, border: vis.border, boxShadow: vis.shadow }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ color: b.color, display: 'flex' }}><Icon name={b.icon} size={14} /></span>
        <span style={vis.titleStyle}>{b.title}</span>
      </div>
      {b.desc && <div style={vis.descStyle}>{b.desc}</div>}
    </div>
  )
}

export function BrandPreview({ config, height = 280 }) {
  const B = effectiveBrand(config, true)
  const pal = B.palette
  const blocks = [
    { variant: 'block', x: 40, y: 52, w: 175, h: 56, icon: 'cpu', color: pal[3] || pal[0], title: 'MODEL', desc: 'reads context, decides' },
    { variant: 'block', x: 340, y: 52, w: 175, h: 56, icon: 'wrench', color: pal[0], title: 'TOOL RUN', desc: 'executes for real' },
    { variant: 'hub', x: 100, y: 190, w: 250, h: 40, icon: 'pin', color: pal[3] || pal[0], title: 'ALWAYS IN CONTEXT', desc: 'system prompt' },
    { variant: 'text', x: 480, y: 156, color: pal[5] || pal[1], title: 'feedback' },
  ]
  const w = B.connWidth
  const dash = B.connDash === 'solid' ? undefined : B.connDash === 'dotted' ? `0.1 ${Math.max(4, w * 3)}` : `${w * 3.6} ${w * 3.4}`
  const a = (6 + w * 1.5) * (B.arrowScale || 1)
  return (
    <div style={{ position: 'relative', height, borderRadius: 10, border: '1px solid var(--border-default)', overflow: 'hidden', background: B.canvasBg, backgroundImage: `radial-gradient(${B.canvasDot} 1.7px, transparent 1.7px)`, backgroundSize: '24px 24px' }}>
      <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }}>
        <g fill="none" stroke={B.connColor} strokeWidth={w} strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round" opacity={0.92}>
          <path d="M 215 80 L 330 80" />
          <path d={`M 427 108 C 470 170 430 210 358 210`} stroke={pal[3] || pal[0]} />
        </g>
        <g fill={B.connColor}>{arrowPath(336, 80, 0, a)}</g>
        <g fill={pal[3] || pal[0]}>{arrowPath(354, 210, 172, a)}</g>
      </svg>
      {blocks.map((b, i) => <PreviewBlock key={i} B={B} b={b} />)}
    </div>
  )
}

// ---------- page ----------

const SECTION = { background: 'var(--surface-panel)', border: '1px solid var(--border-default)', borderRadius: 10, padding: 16 }

export default function Brands({ user }) {
  const [brands, setBrands] = useState([])
  const [selId, setSelId] = useState(null)
  const [draft, setDraft] = useState(null) // { name, config }
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load(keepSel) {
    const { brands } = await api('/brands')
    setBrands(brands)
    const still = brands.find((b) => b.id === (keepSel ?? selId))
    const sel = still || brands[0] || null
    setSelId(sel ? sel.id : null)
    setDraft(sel ? { name: sel.name, config: { ...sel.config } } : null)
    setDirty(false)
  }

  useEffect(() => { load().catch((e) => setError(e.message)) }, [])
  useEffect(() => { if (draft) ensureBrandFonts(draft.config) }, [draft])

  const selected = brands.find((b) => b.id === selId)
  const canEdit = selected && (user.role === 'admin' || selected.user_id === user.id)

  function pick(b) {
    setSelId(b.id)
    setDraft({ name: b.name, config: { ...b.config } })
    setDirty(false)
    setError('')
  }

  function up(patch) {
    setDraft((d) => ({ ...d, config: { ...d.config, ...patch } }))
    setDirty(true)
  }

  async function save() {
    if (!selected || !draft) return
    setBusy(true)
    setError('')
    try {
      await api.put(`/brands/${selected.id}`, { name: draft.name, config: draft.config })
      await load(selected.id)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  async function create(fromConfig, name) {
    setBusy(true)
    setError('')
    try {
      const base = fromConfig || effectiveBrand(null, true)
      const config = { ...base }
      // effectiveBrand resolves font keys to CSS stacks; store keys instead.
      if (!fromConfig) {
        config.fontTitle = 'JetBrains Mono'
        config.fontBody = 'System'
        config.blockBase = '#23262e'
        config.blockText = '#e6e9ef'
        config.blockSubText = '#8b93a1'
      }
      const { brand } = await api.post('/brands', { name: name || 'New brand', config })
      await load(brand.id)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  async function remove() {
    if (!selected) return
    if (!confirm(`Delete brand "${selected.name}"? Designs using it fall back to the studio default.`)) return
    setBusy(true)
    try {
      await api.delete(`/brands/${selected.id}`)
      await load(null)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const c = draft ? effectiveBrand(draft.config, true) : null
  const raw = draft ? draft.config : {}
  const dot = parseColorAlpha(raw.canvasDot, '#ffffff', 0.11)
  const shadowAuto = raw.shadowColor === 'auto'
  const shadowCol = shadowAuto ? { hex: '#000000', a: 0.45 } : parseColorAlpha(raw.shadowColor, '#000000', 0.45)

  return (
    <main className="page" style={{ maxWidth: 1240 }}>
      <div className="row between" style={{ marginBottom: 22 }}>
        <div>
          <h1>Branding</h1>
          <p className="sub" style={{ margin: 0 }}>
            Themes for your schematics: colors, fonts, block shape, connector weight. Pick a brand per design in the editor.
          </p>
        </div>
        <div className="row">
          {selected && (
            <button className="btn" disabled={busy} onClick={() => create({ ...draft.config }, `${draft.name} copy`)}>
              Duplicate
            </button>
          )}
          <button className="btn primary" disabled={busy} onClick={() => create(null)}>
            New brand
          </button>
        </div>
      </div>

      {error && <p className="error-msg">{error}</p>}

      <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start' }}>
        {/* brand list */}
        <div style={{ width: 250, flex: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {brands.map((b) => {
            const pal = Array.isArray(b.config.palette) ? b.config.palette : []
            return (
              <div key={b.id} onClick={() => pick(b)}
                style={{ cursor: 'pointer', background: 'var(--surface-raised)', border: `1px solid ${b.id === selId ? 'var(--accent)' : 'var(--border-default)'}`, outline: b.id === selId ? '1px solid var(--accent)' : 'none', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ font: '700 11px/1.3 var(--font-mono)', letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--text-strong)' }}>{b.name}</div>
                <div style={{ display: 'flex', gap: 4, margin: '8px 0 6px' }}>
                  <span style={{ width: 14, height: 14, borderRadius: 4, background: b.config.canvasBg, border: '1px solid var(--border-strong)' }} />
                  {pal.slice(0, 7).map((col, i) => (
                    <span key={i} style={{ width: 14, height: 14, borderRadius: 4, background: col }} />
                  ))}
                </div>
                <div style={{ font: '500 10px/1.5 var(--font-mono)', color: 'var(--text-muted)' }}>
                  {b.config.fontTitle || 'JetBrains Mono'} · {b.design_count} design{b.design_count === 1 ? '' : 's'} · {b.creator}
                </div>
              </div>
            )
          })}
          {brands.length === 0 && <div className="empty" style={{ padding: 20 }}>no brands yet</div>}
        </div>

        {/* editor */}
        {draft && c && (
          <div style={{ flex: 1, minWidth: 0 }}>
            <BrandPreview config={draft.config} />

            <div className="row between" style={{ margin: '14px 0 18px' }}>
              <input
                value={draft.name}
                disabled={!canEdit}
                onChange={(e) => { setDraft((d) => ({ ...d, name: e.target.value })); setDirty(true) }}
                style={{ width: 320, font: '600 13px/1.2 var(--font-ui)' }}
                aria-label="Brand name"
              />
              <div className="row">
                {!canEdit && <span className="pill">read only · {selected.creator}</span>}
                {dirty && <span style={{ font: '500 11px/1 var(--font-mono)', color: 'var(--warning, #e3b341)' }}>unsaved</span>}
                {canEdit && <button className="btn danger" disabled={busy} onClick={remove}>Delete</button>}
                {canEdit && <button className="btn primary" disabled={busy || !dirty} onClick={save}>Save brand</button>}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18, opacity: canEdit ? 1 : 0.6, pointerEvents: canEdit ? 'auto' : 'none' }}>
              <div style={SECTION}>
                <L>Typography</L>
                <Row label="Title font" sub="Block titles, hubs, text labels">
                  <select value={raw.fontTitle || 'JetBrains Mono'} onChange={(e) => up({ fontTitle: e.target.value })} style={{ width: 170 }}>
                    {FONT_NAMES.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </Row>
                <Row label="Body font" sub="Block descriptions">
                  <select value={raw.fontBody || 'System'} onChange={(e) => up({ fontBody: e.target.value })} style={{ width: 170 }}>
                    {FONT_NAMES.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </Row>
                <Row label="Title weight">
                  <div style={{ width: 230 }}>
                    <Seg opts={WEIGHTS.map((w) => ({ v: w.v, t: w.t }))} val={c.titleWeight} onPick={(v) => up({ titleWeight: v })} />
                  </div>
                </Row>
                <Row label="Body weight">
                  <div style={{ width: 230 }}>
                    <Seg opts={WEIGHTS.map((w) => ({ v: w.v, t: w.t }))} val={c.bodyWeight} onPick={(v) => up({ bodyWeight: v })} />
                  </div>
                </Row>
                <Row label="Title size">
                  <div style={{ width: 190 }}><Slider min={9} max={16} step={0.5} val={c.titleSize} onCh={(v) => up({ titleSize: v })} unit="px" /></div>
                </Row>
                <Row label="Body size">
                  <div style={{ width: 190 }}><Slider min={9} max={16} step={0.5} val={c.bodySize} onCh={(v) => up({ bodySize: v })} unit="px" /></div>
                </Row>
                <Row label="Uppercase titles" last>
                  <Toggle on={!!c.titleUppercase} onClick={() => up({ titleUppercase: !c.titleUppercase })} />
                </Row>

                <L top>Canvas</L>
                <ColorField label="Background" value={c.canvasBg} onCh={(v) => up({ canvasBg: v })} />
                <ColorField label="Grid dots" value={dot.hex} onCh={(v) => up({ canvasDot: hexToRgba(v, dot.a) })} />
                <Row label="Dot opacity" last>
                  <div style={{ width: 190 }}><Slider min={0} max={0.5} step={0.01} val={dot.a} onCh={(v) => up({ canvasDot: hexToRgba(dot.hex, v) })} /></div>
                </Row>

                <L top>Palette</L>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
                  {c.palette.map((col, i) => (
                    <input key={i} type="color" value={col}
                      onChange={(e) => {
                        const palette = [...c.palette]
                        palette[i] = e.target.value
                        up({ palette })
                      }}
                      style={{ width: '100%', height: 34, padding: 2, border: '1px solid var(--border-default)', borderRadius: 7, background: 'var(--surface-app)', cursor: 'pointer' }} />
                  ))}
                </div>
              </div>

              <div style={SECTION}>
                <L>Blocks</L>
                <Row label="Fill" sub="How block color is applied">
                  <div style={{ width: 230 }}>
                    <Seg opts={[{ v: 'tint', t: 'Tint' }, { v: 'solid', t: 'Solid' }, { v: 'transparent', t: 'None' }]} val={c.fill} onPick={(v) => up({ fill: v })} />
                  </div>
                </Row>
                {c.fill === 'tint' && (
                  <Row label="Tint strength">
                    <div style={{ width: 190 }}><Slider min={0} max={40} step={1} val={c.tintPct} onCh={(v) => up({ tintPct: v })} unit="%" /></div>
                  </Row>
                )}
                <Row label="Corner radius">
                  <div style={{ width: 190 }}><Slider min={0} max={24} step={1} val={c.radius} onCh={(v) => up({ radius: v })} unit="px" /></div>
                </Row>
                <Row label="Border" sub="Outline in the block color">
                  <Toggle on={!!c.border} onClick={() => up({ border: !c.border })} />
                </Row>
                {c.border && (
                  <Row label="Border width">
                    <div style={{ width: 190 }}><Slider min={0.5} max={4} step={0.5} val={c.borderWidth} onCh={(v) => up({ borderWidth: v })} unit="px" /></div>
                  </Row>
                )}
                <Row label="Shadow">
                  <Toggle on={!!c.shadow} onClick={() => up({ shadow: !c.shadow })} />
                </Row>
                {c.shadow && (
                  <>
                    <Row label="Glow in block color" sub="Shadow picks up each block's color">
                      <Toggle on={shadowAuto} onClick={() => up({ shadowColor: shadowAuto ? hexToRgba('#000000', 0.45) : 'auto' })} />
                    </Row>
                    {!shadowAuto && (
                      <div style={{ padding: '10px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                        <ColorField label="Shadow color" value={shadowCol.hex} onCh={(v) => up({ shadowColor: hexToRgba(v, shadowCol.a) })} />
                        <Slider min={0} max={0.8} step={0.01} val={shadowCol.a} onCh={(v) => up({ shadowColor: hexToRgba(shadowCol.hex, v) })} />
                      </div>
                    )}
                    <Row label="Shadow blur">
                      <div style={{ width: 190 }}><Slider min={2} max={40} step={1} val={c.shadowBlur} onCh={(v) => up({ shadowBlur: v })} unit="px" /></div>
                    </Row>
                  </>
                )}
                <div style={{ padding: '10px 0 0' }}>
                  <ColorField label="Block surface" value={raw.blockBase && raw.blockBase.startsWith('#') ? raw.blockBase : '#23262e'} onCh={(v) => up({ blockBase: v })} />
                  <ColorField label="Title text" value={raw.blockText && raw.blockText.startsWith('#') ? raw.blockText : '#e6e9ef'} onCh={(v) => up({ blockText: v })} />
                  <ColorField label="Description text" value={raw.blockSubText && raw.blockSubText.startsWith('#') ? raw.blockSubText : '#8b93a1'} onCh={(v) => up({ blockSubText: v })} />
                </div>

                <L top>Connectors</L>
                <Row label="Line thickness" sub="Default for new connectors">
                  <div style={{ width: 190 }}><Slider min={1} max={5} step={0.5} val={c.connWidth} onCh={(v) => up({ connWidth: v })} unit="px" /></div>
                </Row>
                <Row label="Line style">
                  <div style={{ width: 170 }}>
                    <Seg opts={[{ v: 'solid', t: 'Solid' }, { v: 'dashed', t: 'Dashed' }, { v: 'dotted', t: 'Dotted' }]} val={c.connDash} onPick={(v) => up({ connDash: v })} />
                  </div>
                </Row>
                <Row label="Arrow size" sub="Scales every arrowhead">
                  <div style={{ width: 190 }}><Slider min={0.5} max={2} step={0.1} val={c.arrowScale} onCh={(v) => up({ arrowScale: v })} unit="×" /></div>
                </Row>
                <Row label="Default color" last>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {c.palette.map((col, i) => (
                      <button key={i} type="button" onClick={() => up({ connColor: col })} title={col}
                        style={{ width: 22, height: 22, borderRadius: 6, cursor: 'pointer', background: col, border: c.connColor === col ? '2px solid var(--text-strong)' : '1px solid rgba(0,0,0,.25)' }} />
                    ))}
                  </div>
                </Row>
              </div>
            </div>
          </div>
        )}

        {!draft && brands.length === 0 && (
          <div style={{ flex: 1 }} className="empty">create a brand to get started</div>
        )}
      </div>
    </main>
  )
}
