import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, getToken } from '../api.js'
import { Icon, BLOCK_ICONS } from '../icons.jsx'
import { getTheme, setTheme } from '../theme.js'
import { effectiveBrand, ensureBrandFonts, blockVisual, fontCss, ensureFont, FONT_GROUPS, WEIGHTS } from '../brand.js'
import { createAutosave, createHistory, blocksInRect, alignBlocks, distributeBlocks, computeSnap } from '../editor-core.js'
import { autoLayout } from '../../../shared/layout.js'

// Faithful port of "Schematic Studio" from the Terminal application
// design system (claude.ai/design), wired to the flow API for
// load/save instead of standalone state.

const h = React.createElement
const SKEY = 'schematic-studio:settings'
const PALETTE = ['#4f97df', '#3fb950', '#e3b341', '#db6d5a', '#d08bf0', '#5fd0d8', '#8b93a1']

// stroke dash pattern for solid | dashed | dotted (round line caps make dots)
function dashFor(dash, w) {
  if (dash === 'solid') return undefined
  if (dash === 'dotted') return `0.1 ${Math.max(4, w * 3)}`
  return `${w * 3.6} ${w * 3.4}`
}

// ---- legacy {nodes,edges} (React Flow era) → {blocks,conns} ----
const LEGACY_COLORS = {
  actor: '#8b93a1', io: '#8b93a1', process: '#4f97df', model: '#db6d5a',
  decision: '#e3b341', tool: '#3fb950', data: '#5fd0d8', output: '#d08bf0', note: '#8b93a1',
}
const LEGACY_ICONS = {
  actor: 'message-square', io: 'arrow-right', process: 'box', model: 'cpu',
  decision: 'git-branch', tool: 'wrench', data: 'database', output: 'check',
}
const SIDE = { t: 'top', r: 'right', b: 'bottom', l: 'left' }

function fromLegacy(data) {
  const blocks = [], conns = [], byId = {}
  let li = 0
  ;(data.nodes || []).forEach((n) => {
    const k = (n.data && n.data.kind) || 'process'
    const b = k === 'note'
      ? { id: n.id, variant: 'text', x: n.position.x, y: n.position.y, w: 240, h: 30, icon: '', color: LEGACY_COLORS.note, title: String(n.data.label || '').toLowerCase(), desc: '' }
      : { id: n.id, variant: 'block', x: n.position.x, y: n.position.y, w: 190, h: 62, icon: LEGACY_ICONS[k] || 'box', color: LEGACY_COLORS[k] || '#8b93a1', title: String(n.data.label || '').toUpperCase(), desc: (n.data && n.data.sublabel) || '' }
    byId[n.id] = b
    blocks.push(b)
  })
  ;(data.edges || []).forEach((e, i) => {
    const fs = SIDE[(e.sourceHandle || 'r-out')[0]] || 'right'
    const ts = SIDE[(e.targetHandle || 'l-in')[0]] || 'left'
    conns.push({
      id: 'c' + (i + 1),
      from: { block: e.source, side: fs, port: 1 },
      to: { block: e.target, side: ts, port: 1 },
      route: e.animated ? 'racetrack' : 'tight', radius: 12, arrow: 'end',
      color: e.animated ? '#db6d5a' : '#8b93a1', width: 2, dash: 'dashed',
    })
    if (e.label) {
      const A = byId[e.source], B = byId[e.target]
      if (A && B) {
        blocks.push({
          id: 'lt' + (++li), variant: 'text',
          x: Math.round((A.x + A.w / 2 + B.x + B.w / 2) / 2) - 70,
          y: Math.round((A.y + A.h / 2 + B.y + B.h / 2) / 2) - 34,
          w: 160, h: 30, icon: '', color: '#8b93a1', bg: 'canvas', title: String(e.label).toLowerCase(), desc: '',
        })
      }
    }
  })
  return { blocks, conns }
}

class SchematicEditor extends React.Component {
  state = {
    loaded: false,
    loadError: null,
    design: null,
    name: '',
    saveState: 'saved', // saved | dirty | saving
    blocks: [],
    conns: [],
    brands: [],
    brandId: null,
    sel: null,
    hoverBlock: null,
    settings: { theme: getTheme(), showGrid: true, snapGrid: false, alignTol: 30 },
    settingsOpen: false,
    historyOpen: false, revisions: null, previewRev: null, externalRev: null,
    linkOpen: false, shareInfo: null, copied: '', mcpOpen: false,
    studioOpen: false, studioText: '', studioErr: null,
    shareOpen: false, shareBg: true, sharePreview: null,
    view: { zoom: 1, panX: 0, panY: 0 },
    // design agent
    agentBrief: '',
    agentModel: localStorage.getItem('flow.agent.model') || 'claude-sonnet-5',
    agentBusy: false,
    agentAwaiting: false,
    agentQuestions: null,
    agentAnswer: '',
    agentRunId: null,
    agentLog: [],
    hasCheckpoint: false,
  }

  ICONS = BLOCK_ICONS
  PALETTE = PALETTE
  _bid = 100; _cid = 100

  componentDidMount() {
    try {
      const raw = localStorage.getItem(SKEY)
      if (raw) {
        const s = JSON.parse(raw)
        if (s && typeof s === 'object') {
          if (s.alignTol != null) s.alignTol = Math.min(80, Math.max(4, Number(s.alignTol) || 30))
          this.setState((st) => ({ settings: { ...st.settings, ...s, theme: getTheme() } }))
        }
      }
    } catch (e) { /* ignore */ }
    window.addEventListener('pointermove', this._onMove)
    window.addEventListener('pointerup', this._onUp)
    window.addEventListener('keydown', this._onKey)
    window.addEventListener('keyup', this._onKeyUp)
    window.addEventListener('beforeunload', this._flushSave)
    Promise.all([
      api(`/designs/${this.props.designId}`),
      api('/brands').catch(() => ({ brands: [] })),
    ])
      .then(([{ design }, { brands }]) => {
        let data = design.data || {}
        if (!Array.isArray(data.blocks) && Array.isArray(data.nodes)) data = fromLegacy(data)
        const blocks = Array.isArray(data.blocks) ? data.blocks : []
        const conns = Array.isArray(data.conns) ? data.conns : []
        this._reseedFrom(blocks, conns)
        const brandId = design.brand_id || null
        const brand = brands.find((b) => b.id === brandId)
        if (brand) ensureBrandFonts(brand.config)
        blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
        this._remoteStamp = design.updated_at
        this.setState(
          { design, name: design.name, blocks, conns, brands, brandId, loaded: true, hasCheckpoint: !!design.checkpoint_at, shareInfo: design.share_token ? { shareToken: design.share_token, urls: { page: `${location.origin}/s/${design.share_token}`, svg: `${location.origin}/s/${design.share_token}.svg`, json: `${location.origin}/s/${design.share_token}.json` } } : null },
          () => this._fitView()
        )
      })
      .catch((e) => this.setState({ loadError: e.message }))
    this._pollTimer = setInterval(this._pollRemote, 4000)
  }
  componentWillUnmount() {
    window.removeEventListener('pointermove', this._onMove)
    window.removeEventListener('pointerup', this._onUp)
    window.removeEventListener('keydown', this._onKey)
    window.removeEventListener('keyup', this._onKeyUp)
    window.removeEventListener('beforeunload', this._flushSave)
    if (this._canvasEl) this._canvasEl.removeEventListener('wheel', this._onWheel)
    if (this._agentFetchAbort) this._agentFetchAbort.abort()
    if (this._pollTimer) clearInterval(this._pollTimer)
    this._flushSave()
  }

  // ---------- external changes (MCP / REST agents) ----------
  // The design can be rewritten outside this tab — an MCP client, the REST
  // API, another session. Poll updated_at and pick up external saves: applied
  // directly when the canvas is clean, offered via a banner when local edits
  // would be clobbered.
  _pollRemote = async () => {
    const st = this.state
    if (!st.loaded || document.hidden || this._drag) return
    if (st.agentBusy || st.previewRev || st.saveState === 'saving') return
    try {
      const { design } = await api(`/designs/${this.props.designId}`)
      if (design.updated_at === this._remoteStamp) return
      if (this._drag || this.state.agentBusy || this.state.previewRev || this.state.saveState === 'saving') return
      if (this.state.saveState === 'dirty') {
        if (design.updated_at !== this._ignoreStamp) this.setState({ externalRev: design })
        return
      }
      this._applyRemote(design)
    } catch (e) { /* transient — retry on the next tick */ }
  }

  _applyRemote(design) {
    let data = design.data || {}
    if (!Array.isArray(data.blocks) && Array.isArray(data.nodes)) data = fromLegacy(data)
    const blocks = Array.isArray(data.blocks) ? data.blocks : []
    const conns = Array.isArray(data.conns) ? data.conns : []
    this._remoteStamp = design.updated_at
    this._ignoreStamp = null
    this._reseedFrom(blocks, conns)
    blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
    const brand = this.state.brands.find((b) => b.id === design.brand_id)
    if (brand) ensureBrandFonts(brand.config)
    this._snapHist('external')
    this.setState({
      blocks, conns, name: design.name, brandId: design.brand_id || null,
      saveState: 'saved', sel: null, externalRev: null,
      hasCheckpoint: !!design.checkpoint_at,
    }, () => this._fitView())
  }

  // ---------- design agent ----------
  _agentLogPush(entry) {
    this.setState(
      (s) => ({ agentLog: [...s.agentLog.slice(-79), entry] }),
      () => { if (this._logEl) this._logEl.scrollTop = this._logEl.scrollHeight }
    )
  }

  _onAgentEvent = (ev) => {
    if (ev.type === 'run') this.setState({ agentRunId: ev.runId })
    else if (ev.type === 'status') this._agentLogPush({ kind: 'status', text: ev.text })
    else if (ev.type === 'text') this._agentLogPush({ kind: 'text', text: ev.text })
    else if (ev.type === 'name') { this.setState({ name: ev.name }) }
    else if (ev.type === 'design') {
      const blocks = Array.isArray(ev.data.blocks) ? ev.data.blocks : []
      const conns = Array.isArray(ev.data.conns) ? ev.data.conns : []
      this._reseedFrom(blocks, conns)
      blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
      this._snapHist()
      this.setState({ blocks, conns, saveState: 'saved', sel: null }, () => this._fitView())
      this._agentLogPush({ kind: 'event', text: `canvas updated · ${blocks.length} blocks · ${conns.length} links` })
    } else if (ev.type === 'verify') {
      const errs = ev.report.issues.filter((i) => i.severity === 'error').length
      const warns = ev.report.issues.length - errs
      this._agentLogPush({
        kind: ev.report.ok ? 'ok' : 'warn',
        text: `verify: ${ev.report.ok ? 'ok' : 'not ok'} · ${errs} error${errs === 1 ? '' : 's'} · ${warns} warning${warns === 1 ? '' : 's'}`,
      })
    } else if (ev.type === 'question') {
      this.setState({ agentAwaiting: true, agentQuestions: ev.questions || [], agentRunId: ev.runId })
    } else if (ev.type === 'done') this._agentLogPush({ kind: 'ok', text: 'done' })
    else if (ev.type === 'error') this._agentLogPush({ kind: 'error', text: ev.error })
    else if (ev.type === 'stopped') this._agentLogPush({ kind: 'warn', text: 'stopped — Revert restores the last good design' })
  }

  async _agentStream(body) {
    this.setState({ agentBusy: true, hasCheckpoint: true })
    this._agentFetchAbort = new AbortController()
    try {
      const res = await fetch(`/api/designs/${this.props.designId}/agent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify(body),
        signal: this._agentFetchAbort.signal,
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || `Agent request failed (${res.status})`)
      }
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim()
          buf = buf.slice(i + 1)
          if (line) { try { this._onAgentEvent(JSON.parse(line)) } catch { /* partial line */ } }
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') this._agentLogPush({ kind: 'error', text: e.message })
    } finally {
      this.setState({ agentBusy: false })
    }
  }

  _agentStart = () => {
    const brief = this.state.agentBrief.trim()
    if (!brief || this.state.agentBusy || this.state.agentAwaiting || this.state.previewRev) return
    localStorage.setItem('flow.agent.model', this.state.agentModel)
    this.setState({
      agentLog: [{ kind: 'status', text: `run started · ${this.state.agentModel === 'claude-opus-4-8' ? 'Opus 4.8' : 'Sonnet 5'}` }],
      agentQuestions: null, agentAwaiting: false, agentRunId: null,
    })
    this._agentStream({ brief, model: this.state.agentModel })
  }

  _agentAnswerSend = () => {
    const answer = this.state.agentAnswer.trim()
    if (!answer || !this.state.agentRunId || this.state.agentBusy || this.state.previewRev) return
    this._agentLogPush({ kind: 'text', text: `you: ${answer}` })
    this.setState({ agentAwaiting: false, agentQuestions: null, agentAnswer: '' })
    this._agentStream({ runId: this.state.agentRunId, answer })
  }

  _agentStop = () => {
    const { agentRunId } = this.state
    if (agentRunId) api.post(`/designs/${this.props.designId}/agent/stop`, { runId: agentRunId }).catch(() => {})
    if (this._agentFetchAbort) this._agentFetchAbort.abort()
    if (this.state.agentAwaiting) this._agentLogPush({ kind: 'warn', text: 'stopped — Revert restores the last good design' })
    this.setState({ agentAwaiting: false, agentQuestions: null, agentBusy: false })
  }

  _agentRevert = async () => {
    if (this.state.previewRev) return
    if (!confirm('Revert to the last good design (the state before the agent run)?')) return
    try {
      const { design } = await api.post(`/designs/${this.props.designId}/revert`, {})
      const data = design.data && Array.isArray(design.data.blocks) ? design.data : { blocks: [], conns: [] }
      this._reseedFrom(data.blocks, data.conns)
      this._snapHist()
      this.setState({
        blocks: data.blocks || [], conns: data.conns || [], name: design.name,
        saveState: 'saved', sel: null, agentAwaiting: false, agentQuestions: null, agentBusy: false,
      }, () => this._fitView())
      this._agentLogPush({ kind: 'ok', text: 'reverted to the last good design' })
    } catch (e) {
      this._agentLogPush({ kind: 'error', text: e.message })
    }
  }

  _setCanvas = (el) => {
    if (el && el !== this._canvasEl) {
      if (this._canvasEl) this._canvasEl.removeEventListener('wheel', this._onWheel)
      el.addEventListener('wheel', this._onWheel, { passive: false })
    }
    this._canvasEl = el
  }

  // ---------- undo / redo ----------
  _history = createHistory(100)

  // ---------- autosave ----------
  _editSeq = 0
  _autosave = createAutosave(() => {
    if (this._locked()) { this._autosave.cancel(); this._autosave.touch(); return }
    if (this.state.saveState === 'dirty') this._save()
  }, { idleMs: 2500, maxWaitMs: 15000 })

  _snapHist(key) {
    this._history.push({ blocks: this.state.blocks, conns: this.state.conns }, key)
  }

  _applyHistState(st2) {
    this._reseedFrom(st2.blocks, st2.conns)
    st2.blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
    this.setState({ blocks: st2.blocks, conns: st2.conns, sel: null })
    this._dirty()
  }

  _locked() { return this.state.agentBusy || !!this.state.previewRev }

  // ---------- version history ----------
  _openHistory = async () => {
    if (this.state.agentBusy || this.state.agentAwaiting) return
    try {
      const { revisions } = await api(`/designs/${this.props.designId}/revisions`)
      this.setState({ historyOpen: true, revisions })
    } catch (e) { alert(e.message) }
  }

  _previewRevision = async (rev) => {
    if (this.state.agentBusy || this.state.agentAwaiting) return
    try {
      const { revision } = await api(`/designs/${this.props.designId}/revisions/${rev.id}`)
      revision.data.blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
      if (!this.state.previewRev) this._beforePreview = { blocks: this.state.blocks, conns: this.state.conns }
      this._reseedFrom(revision.data.blocks, revision.data.conns)
      this.setState({
        previewRev: { id: revision.id, source: revision.source, created_at: revision.created_at },
        blocks: revision.data.blocks || [], conns: revision.data.conns || [],
        sel: null, historyOpen: false,
      }, () => this._fitView())
    } catch (e) { alert(e.message) }
  }

  _exitPreview = () => {
    const before = this._beforePreview
    this._beforePreview = null
    if (!before) { this.setState({ previewRev: null }); return }
    this._reseedFrom(before.blocks, before.conns)
    this.setState({ previewRev: null, blocks: before.blocks, conns: before.conns, sel: null }, () => this._fitView())
  }

  _restoreRevision = async (revId) => {
    try {
      const { design } = await api.post(`/designs/${this.props.designId}/revisions/${revId}/restore`, {})
      const data = design.data && Array.isArray(design.data.blocks) ? design.data : { blocks: [], conns: [] }
      if (this._beforePreview) this._history.push(this._beforePreview)
      else this._snapHist()
      data.blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
      this._beforePreview = null
      this._reseedFrom(data.blocks, data.conns)
      this.setState({
        previewRev: null, historyOpen: false,
        blocks: data.blocks || [], conns: data.conns || [],
        sel: null, saveState: 'saved',
      }, () => this._fitView())
    } catch (e) { alert(e.message) }
  }

  _selIds() { const sl = this.state.sel; return sl && sl.type === 'block' ? sl.ids : [] }
  _isSel(id) { return this._selIds().includes(id) }

  _undo = () => {
    if (this._locked()) return
    const prev = this._history.undo({ blocks: this.state.blocks, conns: this.state.conns })
    if (prev) this._applyHistState(prev)
  }

  _redo = () => {
    if (this._locked()) return
    const next = this._history.redo({ blocks: this.state.blocks, conns: this.state.conns })
    if (next) this._applyHistState(next)
  }

  // ---------- persistence ----------
  _dirty() {
    if (!this.state.loaded) return
    this._editSeq++
    if (this.state.saveState !== 'dirty') this.setState({ saveState: 'dirty' })
    this._autosave.touch()
  }
  _flushSave = () => {
    if (!this.state.loaded || this.state.saveState !== 'dirty' || this.state.previewRev) return
    this._autosave.cancel()
    try {
      const token = localStorage.getItem('flow.token')
      fetch(`/api/designs/${this.props.designId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ name: this.state.name, brandId: this.state.brandId, data: { blocks: this.state.blocks, conns: this.state.conns } }),
        keepalive: true,
      }).catch(() => {})
    } catch (e) { /* best effort */ }
  }

  _save = () => {
    if (!this.state.loaded || this.state.saveState === 'saving' || this.state.previewRev) return
    const seq = this._editSeq
    this.setState({ saveState: 'saving' })
    api.put(`/designs/${this.props.designId}`, {
      name: this.state.name,
      brandId: this.state.brandId,
      data: { blocks: this.state.blocks, conns: this.state.conns },
    })
      .then(({ design }) => {
        if (design) this._remoteStamp = design.updated_at
        if (this._editSeq === seq) { this.setState({ saveState: 'saved', externalRev: null }); this._autosave.cancel() }
        else { this.setState({ saveState: 'dirty' }); this._autosave.touch() }
      })
      .catch(() => { this.setState({ saveState: 'dirty' }); this._autosave.touch() })
  }

  // ---------- geometry ----------
  portPoint(b, side, i) {
    const f = (i + 1) / 4
    if (side === 'top') return { x: b.x + b.w * f, y: b.y, nx: 0, ny: -1 }
    if (side === 'bottom') return { x: b.x + b.w * f, y: b.y + b.h, nx: 0, ny: 1 }
    if (side === 'left') return { x: b.x, y: b.y + b.h * f, nx: -1, ny: 0 }
    return { x: b.x + b.w, y: b.y + b.h * f, nx: 1, ny: 0 }
  }
  _orth(P0, P1, midT) {
    const s = 24
    const s0 = { x: P0.x + P0.nx * s, y: P0.y + P0.ny * s }
    const s1 = { x: P1.x + P1.nx * s, y: P1.y + P1.ny * s }
    const h0 = P0.nx !== 0, h1 = P1.nx !== 0
    const t = (midT == null ? 0.5 : midT)
    if (h0 && h1) { const mx = s0.x + (s1.x - s0.x) * t; return { pts: [P0, s0, { x: mx, y: s0.y }, { x: mx, y: s1.y }, s1, P1], handle: { x: mx, y: (s0.y + s1.y) / 2, axis: 'x' } } }
    if (!h0 && !h1) { const my = s0.y + (s1.y - s0.y) * t; return { pts: [P0, s0, { x: s0.x, y: my }, { x: s1.x, y: my }, s1, P1], handle: { x: (s0.x + s1.x) / 2, y: my, axis: 'y' } } }
    if (h0 && !h1) return { pts: [P0, s0, { x: s1.x, y: s0.y }, s1, P1], handle: null }
    return { pts: [P0, s0, { x: s0.x, y: s1.y }, s1, P1], handle: null }
  }
  _round(pts, r) {
    if (pts.length < 2) return ''
    let d = 'M ' + pts[0].x + ' ' + pts[0].y
    for (let i = 1; i < pts.length - 1; i++) {
      const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1]
      const v1 = { x: p1.x - p0.x, y: p1.y - p0.y }, v2 = { x: p2.x - p1.x, y: p2.y - p1.y }
      const l1 = Math.hypot(v1.x, v1.y) || 1, l2 = Math.hypot(v2.x, v2.y) || 1
      const rr = Math.min(r, l1 / 2, l2 / 2)
      const a = { x: p1.x - v1.x / l1 * rr, y: p1.y - v1.y / l1 * rr }
      const c = { x: p1.x + v2.x / l2 * rr, y: p1.y + v2.y / l2 * rr }
      d += ' L ' + a.x + ' ' + a.y + ' Q ' + p1.x + ' ' + p1.y + ' ' + c.x + ' ' + c.y
    }
    const last = pts[pts.length - 1]
    d += ' L ' + last.x + ' ' + last.y
    return d
  }
  _bezierPts(P0, P1, c) {
    const dd = Math.max(90, Math.hypot(P1.x - P0.x, P1.y - P0.y) * 0.62)
    const c0 = (c && c.h0) ? { x: P0.x + c.h0.dx, y: P0.y + c.h0.dy } : { x: P0.x + P0.nx * dd, y: P0.y + P0.ny * dd }
    const c1 = (c && c.h1) ? { x: P1.x + c.h1.dx, y: P1.y + c.h1.dy } : { x: P1.x + P1.nx * dd, y: P1.y + P1.ny * dd }
    return { c0, c1 }
  }
  connGeom(c, bmap) {
    const A = bmap[c.from.block], B = bmap[c.to.block]
    if (!A || !B) return null
    const P0 = this.portPoint(A, c.from.side, c.from.port)
    const P1 = this.portPoint(B, c.to.side, c.to.port)
    let d, adir, ctrl = null, mid = null
    if (c.route === 'straight') {
      d = 'M ' + P0.x + ' ' + P0.y + ' L ' + P1.x + ' ' + P1.y
      const vx = P1.x - P0.x, vy = P1.y - P0.y, L = Math.hypot(vx, vy) || 1; adir = { x: vx / L, y: vy / L }
    } else if (c.route === 'racetrack') {
      const wps = c.waypoints || []
      if (wps.length) {
        d = this._catmull([P0, ...wps, P1])
        const lp = wps[wps.length - 1]; const vx = P1.x - lp.x, vy = P1.y - lp.y, L = Math.hypot(vx, vy) || 1; adir = { x: vx / L, y: vy / L }
      } else {
        const bp = this._bezierPts(P0, P1, c); ctrl = bp
        d = 'M ' + P0.x + ' ' + P0.y + ' C ' + bp.c0.x + ' ' + bp.c0.y + ' ' + bp.c1.x + ' ' + bp.c1.y + ' ' + P1.x + ' ' + P1.y
        const vx = P1.x - bp.c1.x, vy = P1.y - bp.c1.y, L = Math.hypot(vx, vy) || 1; adir = { x: vx / L, y: vy / L }
      }
    } else {
      const o = this._orth(P0, P1, c.midT); mid = o.handle
      d = this._round(o.pts, c.radius == null ? 12 : c.radius); adir = { x: -P1.nx, y: -P1.ny }
    }
    const ang = Math.atan2(adir.y, adir.x) * 180 / Math.PI
    const sang = Math.atan2(P0.ny, P0.nx) * 180 / Math.PI
    return { d, P0, P1, ang, sang, ctrl, mid, wps: (c.route === 'racetrack' ? (c.waypoints || []) : []) }
  }
  _pt(e) { const r = this._canvasEl.getBoundingClientRect(); const v = this.state.view; return { x: (e.clientX - r.left - v.panX) / v.zoom, y: (e.clientY - r.top - v.panY) / v.zoom } }
  _applyZoom(z, cx, cy) {
    if (!this._canvasEl) return
    z = Math.max(0.3, Math.min(2.5, z))
    const v = this.state.view, r = this._canvasEl.getBoundingClientRect()
    const ax = (cx == null ? r.width / 2 : cx), ay = (cy == null ? r.height / 2 : cy)
    const wx = (ax - v.panX) / v.zoom, wy = (ay - v.panY) / v.zoom
    this.setState({ view: { zoom: z, panX: ax - wx * z, panY: ay - wy * z } })
  }
  _resetView() { this.setState({ view: { zoom: 1, panX: 0, panY: 0 } }) }
  _fitView() {
    if (!this._canvasEl || !this.state.blocks.length) return
    const r = this._canvasEl.getBoundingClientRect()
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9
    this.state.blocks.forEach((b) => { minx = Math.min(minx, b.x); miny = Math.min(miny, b.y); maxx = Math.max(maxx, b.x + b.w); maxy = Math.max(maxy, b.y + b.h) })
    const pad = 90, bw = (maxx - minx) + pad * 2, bh = (maxy - miny) + pad * 2
    const z = Math.max(0.3, Math.min(1.6, Math.min(r.width / bw, r.height / bh)))
    const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2
    this.setState({ view: { zoom: z, panX: r.width / 2 - cx * z, panY: r.height / 2 - cy * z } })
  }
  _onWheel = (e) => {
    if (!this._canvasEl) return
    e.preventDefault()
    const r = this._canvasEl.getBoundingClientRect(), v = this.state.view
    if (e.ctrlKey || e.metaKey) { this._applyZoom(v.zoom * Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top) }
    else { this.setState({ view: { zoom: v.zoom, panX: v.panX - e.deltaX, panY: v.panY - e.deltaY } }) }
  }
  _endDown = (e, c, which) => {
    if (e.button !== 0) return
    e.stopPropagation(); e.preventDefault()
    this._drag = { mode: 'reconnect', id: c.id, which, cursor: null, before: { blocks: this.state.blocks, conns: this.state.conns } }
    this._hover = null; this.forceUpdate()
  }

  // ---------- interactions ----------
  _blockDown = (e, b) => {
    if (e.button !== 0) return
    e.stopPropagation()
    if (e.shiftKey) {
      const ids = this._selIds()
      const next = ids.includes(b.id) ? ids.filter((i) => i !== b.id) : [...ids, b.id]
      this.setState({ sel: next.length ? { type: 'block', ids: next } : null })
      return
    }
    const p = this._pt(e)
    const ids = this._isSel(b.id) ? this._selIds() : [b.id]
    const offsets = {}
    for (const id of ids) {
      const bb = this.state.blocks.find((x) => x.id === id)
      if (bb) offsets[id] = { ox: p.x - bb.x, oy: p.y - bb.y }
    }
    this._drag = { mode: 'move', ids, offsets, before: { blocks: this.state.blocks, conns: this.state.conns } }
    if (!this._isSel(b.id)) this.setState({ sel: { type: 'block', ids } })
  }
  _handleDown = (e, b, corner) => {
    if (e.button !== 0) return
    e.stopPropagation(); e.preventDefault()
    const fx = corner.indexOf('e') >= 0 ? b.x : b.x + b.w
    const fy = corner.indexOf('s') >= 0 ? b.y : b.y + b.h
    this._drag = { mode: 'resize', id: b.id, corner, fixed: { x: fx, y: fy }, before: { blocks: this.state.blocks, conns: this.state.conns } }
    if (!this._isSel(b.id)) this.setState({ sel: { type: 'block', ids: [b.id] } })
    else this.forceUpdate()
  }
  _ctrlDown = (e, c, which) => {
    if (e.button !== 0) return
    e.stopPropagation(); e.preventDefault()
    this._drag = { mode: 'ctrl', id: c.id, which, before: { blocks: this.state.blocks, conns: this.state.conns } }
    this.forceUpdate()
  }
  _midDown = (e, c) => {
    if (e.button !== 0) return
    e.stopPropagation(); e.preventDefault()
    this._drag = { mode: 'mid', id: c.id, before: { blocks: this.state.blocks, conns: this.state.conns } }
    this.forceUpdate()
  }
  _portDown = (e, b, side, port) => {
    e.stopPropagation(); e.preventDefault()
    const pp = this.portPoint(b, side, port)
    this._drag = { mode: 'connect', from: { block: b.id, side, port }, cursor: { x: pp.x, y: pp.y }, before: { blocks: this.state.blocks, conns: this.state.conns } }
    this._hover = null; this.forceUpdate()
  }
  _portEnter = (b, side, port) => { if (this._drag && (this._drag.mode === 'connect' || this._drag.mode === 'reconnect')) this._hover = { block: b.id, side, port } }
  _portLeave = () => { if (this._drag && (this._drag.mode === 'connect' || this._drag.mode === 'reconnect')) this._hover = null }
  _canvasDown = (e) => {
    if (e.button === 1 || e.shiftKey || this._space) {
      e.preventDefault()
      const v = this.state.view
      this._drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, px: v.panX, py: v.panY }
      this.forceUpdate()
      return
    }
    if (e.button !== 0 || this._locked()) return
    const p = this._pt(e)
    this._drag = { mode: 'marquee', sx: p.x, sy: p.y, cur: { x: p.x, y: p.y } }
    this.setState({ sel: null })
  }
  _onMove = (e) => {
    const d = this._drag; if (!d || !this._canvasEl) return
    if (d.mode === 'pan') { const v = this.state.view; this.setState({ view: { zoom: v.zoom, panX: d.px + (e.clientX - d.sx), panY: d.py + (e.clientY - d.sy) } }); return }
    if (d.mode !== 'connect' && d.mode !== 'reconnect') d.moved = true
    const p = this._pt(e)
    if (d.mode === 'marquee') {
      d.cur = { x: p.x, y: p.y }
      this.forceUpdate()
      return
    }
    if (d.mode === 'move') {
      const snapGrid = this.state.settings.snapGrid
      const idSet = new Set(d.ids)
      // proposed positions from the pointer
      const pos = {}
      for (const id of d.ids) {
        const o = d.offsets[id]
        if (o) pos[id] = { x: p.x - o.ox, y: p.y - o.oy }
      }
      this._guides = []
      if (snapGrid) {
        const ks = Object.keys(pos)
        if (ks.length) {
          let minx = Infinity, miny = Infinity
          for (const id of ks) { minx = Math.min(minx, pos[id].x); miny = Math.min(miny, pos[id].y) }
          const ddx = Math.round(minx / 12) * 12 - minx
          const ddy = Math.round(miny / 12) * 12 - miny
          for (const id of ks) pos[id] = { x: pos[id].x + ddx, y: pos[id].y + ddy }
        }
      } else {
        // smart guides: bounding box of the moving selection vs everything else
        let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity
        for (const id of Object.keys(pos)) {
          const b = this.state.blocks.find((x) => x.id === id)
          if (!b) continue
          minx = Math.min(minx, pos[id].x); miny = Math.min(miny, pos[id].y)
          maxx = Math.max(maxx, pos[id].x + b.w); maxy = Math.max(maxy, pos[id].y + b.h)
        }
        if (minx < Infinity) {
          const statics = this.state.blocks.filter((b) => !idSet.has(b.id) && Number.isFinite(b.x))
          const thr = Math.min(14, Math.max(2, 6 / this.state.view.zoom))
          const r = computeSnap({ x: minx, y: miny, w: maxx - minx, h: maxy - miny }, statics, thr)
          for (const id of Object.keys(pos)) pos[id] = { x: pos[id].x + r.dx, y: pos[id].y + r.dy }
          this._guides = r.guides
        }
      }
      this.setState((s) => ({
        blocks: s.blocks.map((b) => pos[b.id] ? { ...b, x: Math.round(pos[b.id].x), y: Math.round(pos[b.id].y) } : b),
      }))
    } else if (d.mode === 'resize') {
      const b0 = this.state.blocks.find((bb) => bb.id === d.id); const variant = b0 ? b0.variant : 'block'
      const MINW = variant === 'text' ? 70 : 120, MINH = variant === 'text' ? 28 : 44
      const snap = this.state.settings.snapGrid
      let px = p.x, py = p.y
      if (snap) { px = Math.round(px / 12) * 12; py = Math.round(py / 12) * 12 }
      const fx = d.fixed.x, fy = d.fixed.y
      let x, y, w, hh
      if (d.corner.indexOf('e') >= 0) { w = Math.max(MINW, px - fx); x = fx } else { w = Math.max(MINW, fx - px); x = fx - w }
      if (d.corner.indexOf('s') >= 0) { hh = Math.max(MINH, py - fy); y = fy } else { hh = Math.max(MINH, fy - py); y = fy - hh }
      x = Math.round(x); y = Math.round(y); w = Math.round(w); hh = Math.round(hh)
      this.setState((s) => ({ blocks: s.blocks.map((bb) => bb.id === d.id ? { ...bb, x, y, w, h: hh } : bb) }))
    } else if (d.mode === 'ctrl') {
      const c = this.state.conns.find((x) => x.id === d.id); if (!c) return
      const A = this.state.blocks.find((b) => b.id === c.from.block), B = this.state.blocks.find((b) => b.id === c.to.block)
      if (!A || !B) return
      const P = d.which === 'c0' ? this.portPoint(A, c.from.side, c.from.port) : this.portPoint(B, c.to.side, c.to.port)
      const off = { dx: Math.round(p.x - P.x), dy: Math.round(p.y - P.y) }
      this.setState((s) => ({ conns: s.conns.map((x) => x.id === d.id ? { ...x, [d.which === 'c0' ? 'h0' : 'h1']: off } : x) }))
    } else if (d.mode === 'mid') {
      const c = this.state.conns.find((x) => x.id === d.id); if (!c) return
      const A = this.state.blocks.find((b) => b.id === c.from.block), B = this.state.blocks.find((b) => b.id === c.to.block)
      if (!A || !B) return
      const P0 = this.portPoint(A, c.from.side, c.from.port), P1 = this.portPoint(B, c.to.side, c.to.port)
      const s0 = { x: P0.x + P0.nx * 24, y: P0.y + P0.ny * 24 }, s1 = { x: P1.x + P1.nx * 24, y: P1.y + P1.ny * 24 }
      const h0 = P0.nx !== 0, h1 = P1.nx !== 0
      let t
      if (h0 && h1) { const den = (s1.x - s0.x) || 1; t = (p.x - s0.x) / den }
      else if (!h0 && !h1) { const den = (s1.y - s0.y) || 1; t = (p.y - s0.y) / den }
      else return
      t = Math.max(0.04, Math.min(0.96, t))
      this.setState((s) => ({ conns: s.conns.map((x) => x.id === d.id ? { ...x, midT: t } : x) }))
    } else if (d.mode === 'waypoint') {
      const snap = this.state.settings.snapGrid; let x = p.x, y = p.y; if (snap) { x = Math.round(x / 12) * 12; y = Math.round(y / 12) * 12 } x = Math.round(x); y = Math.round(y)
      this.setState((s) => ({ conns: s.conns.map((c) => c.id === d.id ? { ...c, waypoints: (c.waypoints || []).map((w, i) => i === d.idx ? { x, y } : w) } : c) }))
    } else if (d.mode === 'connect' || d.mode === 'reconnect') {
      d.cursor = p; this.forceUpdate()
    }
  }
  _onUp = () => {
    const d = this._drag; if (!d) { return }
    this._guides = []
    if (d.mode === 'marquee') {
      const rect = {
        x: Math.min(d.sx, d.cur.x), y: Math.min(d.sy, d.cur.y),
        w: Math.abs(d.cur.x - d.sx), h: Math.abs(d.cur.y - d.sy),
      }
      this._drag = null
      if (rect.w > 4 || rect.h > 4) {
        const ids = blocksInRect(this.state.blocks, rect)
        this.setState({ sel: ids.length ? { type: 'block', ids } : null })
      } else {
        this.forceUpdate()
      }
      return
    }
    if (d.mode === 'connect') {
      const t = this._hover
      if (t && t.block !== d.from.block) {
        const id = 'c' + (++this._cid)
        const B = this._B || {}
        const nc = { id, from: d.from, to: t, route: 'tight', radius: 12, arrow: 'end', color: B.connColor || '#8b93a1', width: B.connWidth || 2, dash: B.connDash || 'dashed' }
        if (d.before) this._history.push(d.before)
        this.setState((s) => ({ conns: [...s.conns, nc], sel: { type: 'conn', id } }))
        this._dirty()
      }
    } else if (d.mode === 'reconnect') {
      const t = this._hover
      if (t) {
        const c = this.state.conns.find((x) => x.id === d.id)
        if (c) {
          const other = d.which === 'from' ? c.to : c.from
          if (t.block !== other.block) {
            const ep = { block: t.block, side: t.side, port: t.port }
            const patch = d.which === 'from' ? { from: ep } : { to: ep }
            if (d.before) this._history.push(d.before)
            this.setState((s) => ({ conns: s.conns.map((x) => x.id === d.id ? { ...x, ...patch, h0: null, h1: null } : x) }))
            this._dirty()
          }
        }
      }
    } else if (d.moved && (d.mode === 'move' || d.mode === 'resize' || d.mode === 'ctrl' || d.mode === 'mid' || d.mode === 'waypoint')) {
      if (d.before) this._history.push(d.before)
      this._dirty()
    }
    this._drag = null; this._hover = null; this.forceUpdate()
  }
  _onKey = (e) => {
    const ae = document.activeElement
    const editing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this._save(); return }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !editing) { e.preventDefault(); if (e.shiftKey) this._redo(); else this._undo(); return }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !editing) { e.preventDefault(); this._redo(); return }
    if (this._locked() && !editing && (e.key === 'Delete' || e.key === 'Backspace' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd'))) { e.preventDefault(); return }
    if (e.code === 'Space' && !editing) { this._space = true }
    if (e.key === 'Escape') {
      const d = this._drag
      if (d) {
        this._drag = null; this._guides = []; this._hover = null
        if (d.before) this.setState({ blocks: d.before.blocks, conns: d.before.conns })
        else this.forceUpdate()
      }
      return
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !editing) { e.preventDefault(); this._deleteSel(); return }
    if (e.key.toLowerCase() === 'd' && (e.metaKey || e.ctrlKey) && !editing) { e.preventDefault(); this._duplicate(); return }
    if (editing) return
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && this._selIds().length && !this._locked()) {
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      this._nudgeSel(
        e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
        e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
      )
      return
    }
    const v = this.state.view
    if (e.key === '=' || e.key === '+') { e.preventDefault(); this._applyZoom(v.zoom * 1.2) }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); this._applyZoom(v.zoom / 1.2) }
    else if (e.key === '0') { e.preventDefault(); this._resetView() }
    else if (e.key === '1' || e.key.toLowerCase() === 'f') { e.preventDefault(); this._fitView() }
  }
  _onKeyUp = (e) => { if (e.code === 'Space') { this._space = false } }

  _add = (variant) => {
    if (this._locked()) return
    const id = variant.charAt(0) + (++this._bid)
    const base = variant === 'hub' ? { w: 300, h: 52, icon: 'pin', title: 'ALWAYS IN CONTEXT', desc: 'system prompt · tools · history' }
      : variant === 'text' ? { w: 180, h: 34, icon: '', title: 'Label', desc: '' }
      : variant === 'icon' ? { w: 52, h: 52, icon: 'zap', title: '', desc: '' }
      : variant === 'container' ? { w: 420, h: 300, icon: '', title: 'GROUP', desc: '', shape: 'rect', dash: 'dashed', lineWidth: 1.5, labelPos: 'tl', labelInside: true }
      : { w: 190, h: 62, icon: 'box', title: 'BLOCK', desc: 'description' }
    const r = this._canvasEl ? this._canvasEl.getBoundingClientRect() : { width: 960, height: 640 }
    const v = this.state.view
    const cx = (r.width / 2 - v.panX) / v.zoom, cy = (r.height / 2 - v.panY) / v.zoom
    const n = this.state.blocks.length
    const pal = (this._B && this._B.palette) || ['#8b93a1']
    const nb = { id, variant, color: pal[pal.length - 1], x: Math.round(cx - base.w / 2 + ((n % 5) - 2) * 26), y: Math.round(cy - base.h / 2 + ((n % 5) - 2) * 26), ...base }
    this._snapHist()
    this.setState((s) => ({ blocks: [...s.blocks, nb], sel: { type: 'block', ids: [id] } }))
    this._dirty()
  }
  _upBlock = (id, patch) => { if (this._locked()) return; this._snapHist(`blk:${id}:${Object.keys(patch).join(',')}`); this.setState((s) => ({ blocks: s.blocks.map((b) => b.id === id ? { ...b, ...patch } : b) })); this._dirty() }
  _upConn = (id, patch) => { if (this._locked()) return; this._snapHist(`conn:${id}:${Object.keys(patch).join(',')}`); this.setState((s) => ({ conns: s.conns.map((c) => c.id === id ? { ...c, ...patch } : c) })); this._dirty() }
  _setVariant = (b, v) => {
    const d = v === 'hub' ? { w: 300, h: 52 }
      : v === 'text' ? { w: 180, h: 34 }
      : v === 'icon' ? { w: 52, h: 52 }
      : v === 'container' ? { w: 420, h: 300, shape: b.shape || 'rect', dash: b.dash || 'dashed', lineWidth: b.lineWidth || 1.5, labelPos: b.labelPos || 'tl', labelInside: b.labelInside !== false }
      : { w: 190, h: 62 }
    this._upBlock(b.id, { variant: v, ...d })
  }
  _duplicate = () => {
    if (this._locked()) return
    const ids = this._selIds(); if (!ids.length) return
    const copies = []
    const newIds = []
    for (const id of ids) {
      const b = this.state.blocks.find((x) => x.id === id)
      if (!b) continue
      const nid = b.variant.charAt(0) + (++this._bid)
      copies.push({ ...b, id: nid, x: b.x + 28, y: b.y + 28 })
      newIds.push(nid)
    }
    if (!copies.length) return
    this._snapHist()
    this.setState((s) => ({ blocks: [...s.blocks, ...copies], sel: { type: 'block', ids: newIds } }))
    this._dirty()
  }

  // ---------- racetrack waypoints ----------
  _catmull(points) {
    if (points.length < 2) return ''
    if (points.length === 2) return 'M ' + points[0].x + ' ' + points[0].y + ' L ' + points[1].x + ' ' + points[1].y
    let d = 'M ' + points[0].x + ' ' + points[0].y
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i - 1] || points[i], p1 = points[i], p2 = points[i + 1], p3 = points[i + 2] || p2
      const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6
      const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6
      d += ' C ' + c1x + ' ' + c1y + ' ' + c2x + ' ' + c2y + ' ' + p2.x + ' ' + p2.y
    }
    return d
  }
  _wpDown = (e, c, idx) => { if (e.button !== 0) return; e.stopPropagation(); e.preventDefault(); this._drag = { mode: 'waypoint', id: c.id, idx, before: { blocks: this.state.blocks, conns: this.state.conns } }; this.forceUpdate() }
  _addNode = (c) => {
    const A = this.state.blocks.find((b) => b.id === c.from.block), B = this.state.blocks.find((b) => b.id === c.to.block); if (!A || !B) return
    const P0 = this.portPoint(A, c.from.side, c.from.port), P1 = this.portPoint(B, c.to.side, c.to.port)
    const wps = c.waypoints ? [...c.waypoints] : []; let np
    if (!wps.length) { const bp = this._bezierPts(P0, P1, c); np = { x: Math.round(0.125 * P0.x + 0.375 * bp.c0.x + 0.375 * bp.c1.x + 0.125 * P1.x), y: Math.round(0.125 * P0.y + 0.375 * bp.c0.y + 0.375 * bp.c1.y + 0.125 * P1.y) } }
    else { const last = wps[wps.length - 1]; np = { x: Math.round((last.x + P1.x) / 2), y: Math.round((last.y + P1.y) / 2) } }
    wps.push(np); this._upConn(c.id, { waypoints: wps, h0: null, h1: null })
  }
  _removeNode = (c) => { const wps = (c.waypoints || []).slice(0, -1); this._upConn(c.id, { waypoints: wps.length ? wps : null }) }
  _removeNodeAt = (c, idx) => { const wps = (c.waypoints || []).filter((_, i) => i !== idx); this._upConn(c.id, { waypoints: wps.length ? wps : null }) }

  // ---------- import / export ----------
  _reseedFrom(blocks, conns) {
    let mb = this._bid || 100, mc = this._cid || 100
    ;(blocks || []).forEach((b) => { const n = parseInt(String(b.id).replace(/[^0-9]/g, ''), 10); if (!isNaN(n) && n > mb) mb = n })
    ;(conns || []).forEach((c) => { const n = parseInt(String(c.id).replace(/[^0-9]/g, ''), 10); if (!isNaN(n) && n > mc) mc = n })
    this._bid = mb; this._cid = mc
  }
  _loadDiagram(j) {
    if (!j || !Array.isArray(j.blocks) || !Array.isArray(j.conns)) { alert('JSON must contain blocks[] and conns[].'); return false }
    this._reseedFrom(j.blocks, j.conns)
    j.blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
    this._snapHist()
    this.setState({ blocks: j.blocks, conns: j.conns, sel: null })
    this._dirty()
    return true
  }
  _onFilePicked = (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) { return }
    const rd = new FileReader()
    rd.onload = () => { try { this._loadDiagram(JSON.parse(rd.result)) } catch (err) { alert('Could not parse JSON: ' + err.message) } }
    rd.readAsText(f); e.target.value = ''
  }
  _download(blob, name) { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1200) }
  _downloadJSON = () => { const data = JSON.stringify({ blocks: this.state.blocks, conns: this.state.conns }, null, 2); this._download(new Blob([data], { type: 'application/json' }), (this.state.name || 'schematic') + '.json') }
  _openStudio() { this.setState({ studioOpen: true, studioErr: null, studioText: JSON.stringify({ blocks: this.state.blocks, conns: this.state.conns }, null, 2) }) }
  _applyStudio() {
    let j; try { j = JSON.parse(this.state.studioText) } catch (e) { this.setState({ studioErr: 'Parse error: ' + e.message }); return }
    if (!j || !Array.isArray(j.blocks) || !Array.isArray(j.conns)) { this.setState({ studioErr: 'JSON must contain blocks[] and conns[].' }); return }
    this._reseedFrom(j.blocks, j.conns)
    j.blocks.forEach((b) => { if (b.font) ensureFont(b.font) })
    this._snapHist()
    this.setState({ blocks: j.blocks, conns: j.conns, sel: null, studioOpen: false, studioErr: null })
    this._dirty()
  }

  // ---------- PNG export ----------
  _roundRect(ctx, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath() }
  _renderPNG(scale, withBg) {
    const st = this.state, bmap = {}; st.blocks.forEach((b) => bmap[b.id] = b)
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9; const ext = (x, y) => { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y) }
    st.blocks.forEach((b) => { ext(b.x, b.y); ext(b.x + b.w, b.y + b.h) })
    st.conns.forEach((c) => { const g = this.connGeom(c, bmap); if (!g) return; ext(g.P0.x, g.P0.y); ext(g.P1.x, g.P1.y); if (g.ctrl) { ext(g.ctrl.c0.x, g.ctrl.c0.y); ext(g.ctrl.c1.x, g.ctrl.c1.y) } (c.waypoints || []).forEach((w) => ext(w.x, w.y)) })
    if (minx > maxx) { minx = miny = 0; maxx = maxy = 100 }
    const pad = 44; minx -= pad; miny -= pad; maxx += pad; maxy += pad
    const W = maxx - minx, H = maxy - miny
    const canvas = document.createElement('canvas'); canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale)
    const ctx = canvas.getContext('2d'); ctx.scale(scale, scale); ctx.translate(-minx, -miny)
    if (withBg) { ctx.fillStyle = getComputedStyle(this._canvasEl).backgroundColor || '#0e1116'; ctx.fillRect(minx, miny, W, H) }
    // containers first — they sit behind everything
    st.blocks.filter((b) => b.variant === 'container').forEach((b) => {
      const lw = b.lineWidth || 1.5
      ctx.save()
      ctx.strokeStyle = b.color; ctx.lineWidth = lw; ctx.lineCap = 'round'
      ctx.setLineDash(b.dash === 'solid' ? [] : b.dash === 'dotted' ? [0.1, Math.max(4, lw * 3)] : [lw * 3.6, lw * 3.4])
      ctx.beginPath()
      if (b.shape === 'circle') ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, Math.max(1, (b.w - lw) / 2), Math.max(1, (b.h - lw) / 2), 0, 0, Math.PI * 2)
      else this._roundRect(ctx, b.x + lw / 2, b.y + lw / 2, Math.max(1, b.w - lw), Math.max(1, b.h - lw), 14)
      if (b.tint) { ctx.save(); ctx.globalAlpha = 0.05; ctx.fillStyle = b.color; ctx.fill(); ctx.restore() }
      ctx.stroke(); ctx.setLineDash([])
      if (b.shape === 'circle' && b.spin && b.spin !== 'none') {
        const aa = (6 + lw * 2) * ((this._B && this._B.arrowScale) || 1)
        ctx.save()
        ctx.translate(b.x + b.w / 2 + Math.max(1, (b.w - lw) / 2), b.y + b.h / 2)
        ctx.rotate((b.spin === 'cw' ? 90 : -90) * Math.PI / 180)
        ctx.fillStyle = b.color
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-aa * 1.7, -aa); ctx.lineTo(-aa * 1.7, aa); ctx.closePath(); ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    })
    st.conns.forEach((c) => {
      const g = this.connGeom(c, bmap); if (!g) return; const cw = c.width || 2; ctx.save(); ctx.strokeStyle = c.color; ctx.lineWidth = cw; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash(c.dash === 'solid' ? [] : c.dash === 'dotted' ? [0.1, Math.max(4, cw * 3)] : [cw * 3.6, cw * 3.4]); try { ctx.stroke(new Path2D(g.d)) } catch (e) { /* ignore */ } ctx.setLineDash([])
      const a = (6 + cw * 1.5) * ((this._B && this._B.arrowScale) || 1); const tri = (x, y, ang) => { ctx.save(); ctx.translate(x, y); ctx.rotate(ang * Math.PI / 180); ctx.fillStyle = c.color; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-a * 1.7, -a); ctx.lineTo(-a * 1.7, a); ctx.closePath(); ctx.fill(); ctx.restore() }
      if (c.arrow === 'end' || c.arrow === 'both') tri(g.P1.x, g.P1.y, g.ang)
      if (c.arrow === 'both') tri(g.P0.x, g.P0.y, g.sang)
      ctx.restore()
    })
    const cr = this._canvasEl.getBoundingClientRect(), view = st.view
    const toW = (cx, cy) => ({ x: (cx - cr.left - view.panX) / view.zoom, y: (cy - cr.top - view.panY) / view.zoom })
    const iconTasks = []
    st.blocks.forEach((b) => {
      const el = this._canvasEl.querySelector('[data-block-id="' + b.id + '"]'); if (!el) return
      const cs = getComputedStyle(el); const radius = parseFloat(cs.borderTopLeftRadius) || 0; const bw = parseFloat(cs.borderTopWidth) || 0
      this._roundRect(ctx, b.x, b.y, b.w, b.h, radius)
      if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') { ctx.fillStyle = cs.backgroundColor; ctx.fill() }
      if (bw > 0) { ctx.lineWidth = bw; ctx.strokeStyle = cs.borderTopColor; ctx.stroke() }
      const leaves = el.children.length ? [...el.querySelectorAll('*')].filter((x) => x.children.length === 0 && x.textContent.trim()) : (el.textContent.trim() ? [el] : [])
      leaves.forEach((le) => { const r = le.getBoundingClientRect(); const w0 = toW(r.left, r.top); const s = getComputedStyle(le); ctx.fillStyle = s.color; ctx.textBaseline = 'top'; let ls = parseFloat(s.letterSpacing); if (isNaN(ls)) ls = 0; try { ctx.letterSpacing = ls + 'px' } catch (e) { /* ignore */ } ctx.font = (s.fontStyle || 'normal') + ' ' + (s.fontWeight || '400') + ' ' + s.fontSize + ' ' + s.fontFamily; ctx.fillText(le.textContent, w0.x, w0.y); try { ctx.letterSpacing = '0px' } catch (e) { /* ignore */ } })
      const isp = el.querySelector('.dcic'), svg = isp && isp.querySelector('svg'), img = isp && isp.querySelector('img')
      if (img) {
        const r = isp.getBoundingClientRect(); const w0 = toW(r.left, r.top); const sz = r.width / view.zoom
        iconTasks.push(new Promise((res) => { const im = new Image(); im.onload = () => res({ im, x: w0.x, y: w0.y, sz }); im.onerror = () => res(null); im.src = img.src }))
      } else if (svg) { const r = isp.getBoundingClientRect(); const w0 = toW(r.left, r.top); const sz = r.width / view.zoom; const col = getComputedStyle(isp).color; const clone = svg.cloneNode(true); clone.setAttribute('width', sz); clone.setAttribute('height', sz); clone.setAttribute('stroke', col); const str = new XMLSerializer().serializeToString(clone); const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str); iconTasks.push(new Promise((res) => { const im = new Image(); im.onload = () => res({ im, x: w0.x, y: w0.y, sz }); im.onerror = () => res(null); im.src = url })) }
    })
    return Promise.all(iconTasks).then((icons) => { icons.forEach((t) => { if (t) ctx.drawImage(t.im, t.x, t.y, t.sz, t.sz) }); return canvas })
  }
  _openShare() { this.setState({ shareOpen: true, shareBg: true, sharePreview: null }); setTimeout(() => this._refreshShare(), 0) }
  _toggleShareBg() { this.setState((s) => ({ shareBg: !s.shareBg, sharePreview: null })); setTimeout(() => this._refreshShare(), 0) }
  _refreshShare() { this._renderPNG(2, this.state.shareBg).then((cv) => { this._shareCanvas = cv; this.setState({ sharePreview: cv.toDataURL('image/png') }) }).catch(() => { this.setState({ sharePreview: null }) }) }
  _downloadPNG = () => { if (!this._shareCanvas) return; this._shareCanvas.toBlob((b) => { if (b) this._download(b, (this.state.name || 'schematic') + '.png') }, 'image/png') }

  _renderStudio() {
    const st = this.state
    return h('div', { onPointerDown: (e) => { if (e.target === e.currentTarget) this.setState({ studioOpen: false }) }, style: { position: 'absolute', inset: 0, zIndex: 60, background: 'rgba(4,7,12,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h('div', { style: { width: 680, maxWidth: '94vw', background: 'var(--surface-panel)', border: '1px solid var(--border-strong)', borderRadius: 12, boxShadow: 'var(--shadow-lg)', overflow: 'hidden', display: 'flex', flexDirection: 'column' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-app)' } },
          h('span', { style: { color: 'var(--accent)', display: 'flex' } }, h(Icon, { name: 'braces', size: 16 })),
          h('span', { style: { font: '600 14px/1 var(--font-ui)', color: 'var(--text-strong)', flex: 1 } }, 'Studio · diagram JSON'),
          h('button', { onClick: () => this.setState({ studioOpen: false }), title: 'Close', style: { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' } }, h(Icon, { name: 'x', size: 18 }))),
        h('div', { style: { padding: 20, display: 'flex', flexDirection: 'column', gap: 12 } },
          h('div', { style: { font: '400 12px/1.5 var(--font-ui)', color: 'var(--text-muted)' } }, 'Edit the raw diagram — handy for bulk text changes. Apply loads it back onto the canvas.'),
          h('textarea', { value: st.studioText, onChange: (e) => this.setState({ studioText: e.target.value }), spellCheck: false, style: { width: '100%', height: '46vh', resize: 'vertical', background: 'var(--term-bg, #0e1116)', color: 'var(--term-fg, #c9d1de)', border: '1px solid var(--border-default)', borderRadius: 8, padding: '12px 14px', font: '500 12px/1.6 var(--font-mono)', outline: 'none', whiteSpace: 'pre', overflow: 'auto' } }),
          st.studioErr ? h('div', { style: { font: '500 12px/1.4 var(--font-mono)', color: 'var(--error, #e2685c)' } }, st.studioErr) : null,
          h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end' } },
            h('button', { onClick: () => this._downloadJSON(), style: { cursor: 'pointer', background: 'transparent', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 8, padding: '9px 14px', font: '600 12px/1 var(--font-ui)', display: 'flex', alignItems: 'center', gap: 7 } }, h(Icon, { name: 'download', size: 14 }), 'Download'),
            h('button', { onClick: () => this._applyStudio(), style: { cursor: 'pointer', background: 'var(--accent)', border: 'none', color: '#fff', borderRadius: 8, padding: '9px 18px', font: '600 12px/1 var(--font-ui)' } }, 'Apply')))
      ))
  }
  _renderShare() {
    const st = this.state
    const toggle = (on, onClick) => h('button', { onClick, style: { width: 44, height: 25, borderRadius: 999, border: 'none', cursor: 'pointer', background: on ? 'var(--accent)' : 'var(--surface-active)', position: 'relative', flex: 'none' } }, h('span', { style: { position: 'absolute', top: 3, left: on ? 22 : 3, width: 19, height: 19, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.35)' } }))
    const checker = 'linear-gradient(45deg,rgba(136,136,136,.18) 25%,transparent 25%),linear-gradient(-45deg,rgba(136,136,136,.18) 25%,transparent 25%),linear-gradient(45deg,transparent 75%,rgba(136,136,136,.18) 75%),linear-gradient(-45deg,transparent 75%,rgba(136,136,136,.18) 75%)'
    return h('div', { onPointerDown: (e) => { if (e.target === e.currentTarget) this.setState({ shareOpen: false }) }, style: { position: 'absolute', inset: 0, zIndex: 60, background: 'rgba(4,7,12,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h('div', { style: { width: 600, maxWidth: '94vw', background: 'var(--surface-panel)', border: '1px solid var(--border-strong)', borderRadius: 12, boxShadow: 'var(--shadow-lg)', overflow: 'hidden', display: 'flex', flexDirection: 'column' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-app)' } },
          h('span', { style: { color: 'var(--accent)', display: 'flex' } }, h(Icon, { name: 'image', size: 16 })),
          h('span', { style: { font: '600 14px/1 var(--font-ui)', color: 'var(--text-strong)', flex: 1 } }, 'Share as PNG'),
          h('button', { onClick: () => this.setState({ shareOpen: false }), title: 'Close', style: { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' } }, h(Icon, { name: 'x', size: 18 }))),
        h('div', { style: { padding: 20, display: 'flex', flexDirection: 'column', gap: 16 } },
          h('div', { style: { borderRadius: 10, border: '1px solid var(--border-default)', minHeight: 220, maxHeight: '46vh', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'auto', padding: 12, background: st.shareBg ? 'var(--surface-app)' : '#0e1116', backgroundImage: st.shareBg ? 'none' : checker, backgroundSize: '18px 18px' } },
            st.sharePreview ? h('img', { src: st.sharePreview, style: { maxWidth: '100%', maxHeight: '42vh', display: 'block' } }) : h('span', { style: { font: '400 12px/1 var(--font-mono)', color: 'var(--text-muted)' } }, 'Rendering…')),
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 } },
            h('div', null, h('div', { style: { font: '600 13px/1.3 var(--font-ui)', color: 'var(--text-strong)' } }, 'Include background'), h('div', { style: { font: '400 11.5px/1.4 var(--font-ui)', color: 'var(--text-muted)', marginTop: 3 } }, 'Off exports a transparent PNG')),
            toggle(st.shareBg, () => this._toggleShareBg())),
          h('button', { onClick: () => this._downloadPNG(), disabled: !st.sharePreview, style: { width: '100%', cursor: st.sharePreview ? 'pointer' : 'default', background: 'var(--accent)', border: 'none', color: '#fff', borderRadius: 9, padding: '11px', font: '600 13px/1 var(--font-ui)', opacity: st.sharePreview ? 1 : 0.5, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 } }, h(Icon, { name: 'download', size: 15 }), 'Download PNG'))
      ))
  }
  _deleteSel = () => {
    if (this._locked()) return
    const sel = this.state.sel; if (!sel) return
    this._snapHist()
    if (sel.type === 'block') {
      const rm = new Set(sel.ids)
      this.setState((s) => ({
        blocks: s.blocks.filter((b) => !rm.has(b.id)),
        conns: s.conns.filter((c) => !rm.has(c.from.block) && !rm.has(c.to.block)),
        sel: null,
      }))
    } else this.setState((s) => ({ conns: s.conns.filter((c) => c.id !== sel.id), sel: null }))
    this._dirty()
  }

  // ---------- small render helpers ----------
  _tint(hex, pct) { return 'color-mix(in srgb, ' + hex + ' ' + pct + '%, var(--surface-raised))' }
  _L(t, top) { return h('div', { style: { font: '700 10px/1 var(--font-mono)', letterSpacing: '.11em', textTransform: 'uppercase', color: 'var(--text-muted)', margin: (top ? 18 : 0) + 'px 0 9px' } }, t) }
  _seg(opts, val, onPick) {
    return h('div', { style: { display: 'flex', gap: 3, background: 'var(--surface-app)', border: '1px solid var(--border-default)', borderRadius: 8, padding: 3 } },
      opts.map((o) => h('button', { key: o.v, onClick: () => onPick(o.v), style: { flex: 1, cursor: 'pointer', border: 'none', borderRadius: 5, padding: '7px 4px', font: '600 11px/1 var(--font-ui)', background: val === o.v ? 'var(--accent)' : 'transparent', color: val === o.v ? '#fff' : 'var(--text-secondary)', transition: 'background .12s' } }, o.t)))
  }
  _swatches(val, onPick) {
    return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
      this.PALETTE.map((c) => h('button', { key: c, onClick: () => onPick(c), title: c, style: { width: 26, height: 26, borderRadius: 7, cursor: 'pointer', background: c, border: val === c ? '2px solid var(--text-strong)' : '1px solid rgba(0,0,0,.25)', boxShadow: val === c ? '0 0 0 2px var(--surface-panel)' : 'none', outline: 'none' } })))
  }
  _slider(min, max, step, val, onCh) {
    return h('input', { type: 'range', min, max, step, value: val, onChange: (e) => onCh(Number(e.target.value)), style: { width: '100%' } })
  }
  _txt(val, onCh, ph) {
    return h('input', { value: val || '', placeholder: ph || '', className: 'tin', onChange: (e) => onCh(e.target.value), style: { width: '100%', background: 'var(--surface-app)', border: '1px solid var(--border-default)', borderRadius: 7, padding: '8px 10px', color: 'var(--text-strong)', font: '400 13px/1.3 var(--font-ui)', outline: 'none' } })
  }
  _dbtn(label, onClick) {
    return h('button', { onClick, style: { width: '100%', marginTop: 16, cursor: 'pointer', background: 'transparent', border: '1px solid color-mix(in srgb, var(--error,#dd4033) 55%, var(--border-default))', color: 'var(--error,#e2685c)', borderRadius: 8, padding: '9px', font: '600 12px/1 var(--font-ui)' } }, label)
  }

  // ---------- panels ----------
  _panelBlock(b) {
    const isText = b.variant === 'text', isIcon = b.variant === 'icon', isContainer = b.variant === 'container'
    const isBoxy = b.variant === 'block' || b.variant === 'hub'
    const showTitle = !isIcon, showDesc = !isText && !isIcon && !isContainer, showIconGrid = !isText && !isContainer
    const bgMode = !b.bg ? 'none'
      : b.bg === 'canvas' ? 'canvas'
      : b.bg === 'surface' ? 'surface'
      : 'custom'
    return h('div', null,
      this._L('Type'),
      this._seg([{ v: 'block', t: 'Block' }, { v: 'hub', t: 'Hub' }, { v: 'text', t: 'Text' }, { v: 'icon', t: 'Icon' }, { v: 'container', t: 'Frame' }], b.variant, (v) => this._setVariant(b, v)),
      showTitle && this._L(isText ? 'Text' : 'Title', true),
      showTitle && this._txt(b.title, (v) => this._upBlock(b.id, { title: v }), isText ? 'Text' : 'Title'),
      showDesc && h('div', { style: { marginTop: 9 } }, this._txt(b.desc, (v) => this._upBlock(b.id, { desc: v }), 'Description')),
      isContainer && this._L('Shape', true),
      isContainer && this._seg(
        [{ v: 'rect', t: 'Rectangle' }, { v: 'circle', t: 'Circle' }],
        b.shape === 'circle' ? 'circle' : 'rect',
        (v) => this._upBlock(b.id, { shape: v, labelPos: v === 'circle' ? 'top' : 'tl', spin: v === 'circle' ? (b.spin || 'none') : undefined })
      ),
      isContainer && this._L('Label position', true),
      isContainer && (b.shape === 'circle'
        ? this._seg([{ v: 'top', t: 'Top' }, { v: 'bottom', t: 'Bottom' }], b.labelPos || 'top', (v) => this._upBlock(b.id, { labelPos: v }))
        : this._seg([{ v: 'tl', t: 'TL' }, { v: 'tr', t: 'TR' }, { v: 'bl', t: 'BL' }, { v: 'br', t: 'BR' }], b.labelPos || 'tl', (v) => this._upBlock(b.id, { labelPos: v }))),
      isContainer && h('div', { style: { marginTop: 9 } },
        this._seg([{ v: 'in', t: 'Inside' }, { v: 'out', t: 'Outside' }], b.labelInside === false ? 'out' : 'in', (v) => this._upBlock(b.id, { labelInside: v === 'in' }))),
      isContainer && this._L('Line', true),
      isContainer && this._seg(
        [{ v: 'solid', t: 'Solid' }, { v: 'dashed', t: 'Dashed' }, { v: 'dotted', t: 'Dotted' }],
        b.dash || 'dashed',
        (v) => this._upBlock(b.id, { dash: v })
      ),
      isContainer && h('div', { style: { marginTop: 10, display: 'flex', alignItems: 'center', gap: 10 } },
        h('span', { style: { font: '400 11px/1 var(--font-ui)', color: 'var(--text-muted)', width: 42 } }, 'Weight'),
        this._slider(1, 4, 0.5, b.lineWidth || 1.5, (v) => this._upBlock(b.id, { lineWidth: v }))),
      isContainer && h('div', { style: { marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
        h('span', { style: { font: '400 12px/1 var(--font-ui)', color: 'var(--text-secondary)' } }, 'Faint fill'),
        h('button', {
          onClick: () => this._upBlock(b.id, { tint: !b.tint }),
          style: { width: 44, height: 25, borderRadius: 999, border: 'none', cursor: 'pointer', background: b.tint ? 'var(--accent)' : 'var(--surface-active)', position: 'relative', transition: 'background .15s', flex: 'none' },
        }, h('span', { style: { position: 'absolute', top: 3, left: b.tint ? 22 : 3, width: 19, height: 19, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.35)' } }))),
      isContainer && b.shape === 'circle' && this._L('Turn arrow', true),
      isContainer && b.shape === 'circle' && this._seg(
        [{ v: 'none', t: 'None' }, { v: 'cw', t: 'Clockwise' }, { v: 'ccw', t: 'Counter' }],
        b.spin || 'none',
        (v) => this._upBlock(b.id, { spin: v })
      ),
      showIconGrid && this._L('Icon', true),
      showIconGrid && h('div', { style: { marginBottom: 8 } },
        this._seg([{ v: '', t: 'Default' }, { v: 'azure', t: 'Azure' }, { v: 'brand', t: 'Brand' }], this._pickSetFor(b), (v) => {
          if (v) { this._loadIconset(v); this.setState({ iconQuery: '' }) }
          else if (b.iconSet) this._upBlock(b.id, { iconSet: null, icon: this.ICONS.includes(b.icon) ? b.icon : 'box' })
          this.setState({ pickSet: { id: b.id, set: v } })
        })),
      showIconGrid && this._pickSetFor(b) ? this._svgIconGrid(b, this._pickSetFor(b)) :
      showIconGrid && h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 } },
        this.ICONS.map((nm) => h('button', { key: nm, onClick: () => this._upBlock(b.id, { icon: nm, iconSet: null }), title: nm, style: { aspectRatio: '1', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', borderRadius: 7, background: b.icon === nm && !b.iconSet ? this._tint(b.color, 22) : 'var(--surface-app)', border: '1px solid ' + (b.icon === nm && !b.iconSet ? b.color : 'var(--border-default)'), color: b.icon === nm && !b.iconSet ? b.color : 'var(--text-secondary)' } }, h(Icon, { name: nm, size: 16 })))),
      !isIcon && this._L('Font', true),
      !isIcon && h('select', {
        value: b.font || '',
        onChange: (e) => {
          const v = e.target.value || null
          if (v) ensureFont(v)
          this._upBlock(b.id, { font: v })
        },
        style: { width: '100%', background: 'var(--surface-app)', border: '1px solid var(--border-default)', borderRadius: 7, padding: '8px 10px', color: 'var(--text-strong)', font: '400 13px/1.3 var(--font-ui)', outline: 'none' },
      },
        h('option', { value: '' }, 'Brand default'),
        FONT_GROUPS.map((g) => h('optgroup', { key: g.label, label: g.label },
          g.fonts.map((f) => h('option', { key: f, value: f }, f))))),
      !isIcon && this._L('Weight', true),
      !isIcon && this._seg(
        WEIGHTS.map((w) => ({ v: w.v, t: w.t })),
        b.weight || (this._B ? this._B.titleWeight : 700),
        (v) => this._upBlock(b.id, { weight: v })
      ),
      !isIcon && h('div', { style: { marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
        h('span', { style: { font: '400 12px/1 var(--font-ui)', color: 'var(--text-secondary)' } }, 'Italic'),
        h('button', {
          onClick: () => this._upBlock(b.id, { italic: !b.italic }),
          style: { width: 44, height: 25, borderRadius: 999, border: 'none', cursor: 'pointer', background: b.italic ? 'var(--accent)' : 'var(--surface-active)', position: 'relative', transition: 'background .15s', flex: 'none' },
        }, h('span', { style: { position: 'absolute', top: 3, left: b.italic ? 22 : 3, width: 19, height: 19, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.35)' } }))),
      isBoxy && this._L('Corner radius', true),
      isBoxy && h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        this._slider(0, 40, 1, b.radius ?? (b.variant === 'hub' ? Math.round(b.h / 2) : ((this._B && this._B.radius) ?? 10)), (v) => this._upBlock(b.id, { radius: v })),
        h('span', { style: { font: '600 11px/1 var(--font-mono)', color: 'var(--text-secondary)', width: 30, textAlign: 'right' } }, (b.radius ?? (b.variant === 'hub' ? Math.round(b.h / 2) : ((this._B && this._B.radius) ?? 10))) + ''),
        h('button', {
          onClick: () => this._upBlock(b.id, { radius: null }),
          title: 'Reset to brand default',
          style: { cursor: 'pointer', background: b.radius == null ? 'var(--surface-active)' : 'var(--surface-app)', border: '1px solid var(--border-default)', color: b.radius == null ? 'var(--text-strong)' : 'var(--text-secondary)', borderRadius: 6, padding: '5px 8px', font: '600 10px/1 var(--font-ui)', flex: 'none' },
        }, 'Auto')),
      isText && this._L('Size', true),
      isText && h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        this._slider(8, 48, 1, b.fontSize || ((this._B ? this._B.titleSize : 11) + 1), (v) => this._upBlock(b.id, { fontSize: v })),
        h('span', { style: { font: '600 11px/1 var(--font-mono)', color: 'var(--text-secondary)', width: 38, textAlign: 'right' } }, (b.fontSize || ((this._B ? this._B.titleSize : 11) + 1)) + 'px')),
      isText && this._L('Line height', true),
      isText && h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        this._slider(0.9, 2.2, 0.05, b.lineHeight || 1.2, (v) => this._upBlock(b.id, { lineHeight: v })),
        h('span', { style: { font: '600 11px/1 var(--font-mono)', color: 'var(--text-secondary)', width: 38, textAlign: 'right' } }, (b.lineHeight || 1.2).toFixed(2))),
      this._L('Color', true),
      this._swatches(b.color, (c) => this._upBlock(b.id, { color: c })),
      isText && this._L('Background', true),
      isText && this._seg(
        [{ v: 'none', t: 'None' }, { v: 'canvas', t: 'Canvas' }, { v: 'surface', t: 'Surface' }, { v: 'custom', t: 'Custom' }],
        bgMode,
        (v) => this._upBlock(b.id, {
          bg: v === 'none' ? null
            : v === 'custom' ? (typeof b.bg === 'string' && b.bg.startsWith('#') ? b.bg : '#23262e')
            : v,
        })
      ),
      isText && h('div', { style: { marginTop: 8, font: '400 11px/1.45 var(--font-ui)', color: 'var(--text-muted)' } },
        'Canvas masks connector lines running underneath the label.'),
      isText && bgMode === 'custom' && h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 9 } },
        h('input', { type: 'color', value: b.bg, onChange: (e) => this._upBlock(b.id, { bg: e.target.value }), style: { width: 30, height: 30, padding: 2, border: '1px solid var(--border-default)', borderRadius: 7, background: 'var(--surface-app)', cursor: 'pointer' } }),
        h('span', { style: { font: '500 11px/1 var(--font-mono)', color: 'var(--text-muted)' } }, b.bg)),
      h('button', { onClick: this._duplicate, style: { width: '100%', marginTop: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-primary)', borderRadius: 8, padding: '9px', font: '600 12px/1 var(--font-ui)' } }, h(Icon, { name: 'copy', size: 14 }), 'Duplicate', h('span', { style: { font: '500 10px/1 var(--font-mono)', color: 'var(--text-muted)' } }, '⌘D')),
      h('div', { style: { marginTop: 8 } }, this._dbtn('Delete block', this._deleteSel))
    )
  }
  _panelConn(c) {
    return h('div', null,
      this._L('Route'),
      this._seg([{ v: 'tight', t: 'Tight' }, { v: 'racetrack', t: 'Racetrack' }, { v: 'straight', t: 'Straight' }], c.route, (v) => this._upConn(c.id, { route: v })),
      c.route === 'tight' && h('div', null,
        this._L('Corner radius', true),
        this._slider(0, 40, 1, c.radius == null ? 12 : c.radius, (v) => this._upConn(c.id, { radius: v })),
        h('div', { style: { marginTop: 10, font: '400 11.5px/1.45 var(--font-ui)', color: 'var(--text-muted)' } }, 'Drag the ● waypoint on the canvas to steer the path.'),
        h('button', { onClick: () => this._upConn(c.id, { midT: 0.5 }), style: { marginTop: 9, width: '100%', cursor: 'pointer', background: 'transparent', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '7px', font: '600 11px/1 var(--font-ui)' } }, 'Reset waypoint')),
      c.route === 'racetrack' && h('div', null,
        h('div', { style: { marginTop: 14, font: '400 11.5px/1.45 var(--font-ui)', color: 'var(--text-muted)' } }, (c.waypoints && c.waypoints.length) ? 'Drag the ● nodes to steer the path. Double-click a node to remove it.' : 'Drag the two ○ handles to shape the curve, or add nodes for a more complex path.'),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 10 } },
          h('button', { onClick: () => this._addNode(c), style: { flex: 1, cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-primary)', borderRadius: 7, padding: '8px', font: '600 11px/1 var(--font-ui)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 } }, h(Icon, { name: 'plus', size: 13 }), 'Add node'),
          (c.waypoints && c.waypoints.length) ? h('button', { onClick: () => this._removeNode(c), style: { flex: 1, cursor: 'pointer', background: 'transparent', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '8px', font: '600 11px/1 var(--font-ui)' } }, 'Remove node') : null),
        h('button', { onClick: () => this._upConn(c.id, { h0: null, h1: null, waypoints: null }), style: { marginTop: 8, width: '100%', cursor: 'pointer', background: 'transparent', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '7px', font: '600 11px/1 var(--font-ui)' } }, 'Reset curve')),
      this._L('Arrow', true),
      this._seg([{ v: 'none', t: 'None' }, { v: 'end', t: 'End' }, { v: 'both', t: 'Both' }], c.arrow, (v) => this._upConn(c.id, { arrow: v })),
      this._L('Line', true),
      this._seg([{ v: 'solid', t: 'Solid' }, { v: 'dashed', t: 'Dashed' }, { v: 'dotted', t: 'Dotted' }], c.dash || 'dashed', (v) => this._upConn(c.id, { dash: v })),
      h('div', { style: { marginTop: 10, display: 'flex', alignItems: 'center', gap: 10 } },
        h('span', { style: { font: '400 11px/1 var(--font-ui)', color: 'var(--text-muted)', width: 42 } }, 'Weight'),
        this._slider(1, 5, 0.5, c.width || 2, (v) => this._upConn(c.id, { width: v }))),
      this._L('Color', true),
      this._swatches(c.color, (col) => this._upConn(c.id, { color: col })),
      this._dbtn('Delete connector', this._deleteSel)
    )
  }
  _autoLayout = () => {
    if (this._locked() || !this.state.blocks.length) return
    this._snapHist()
    const out = autoLayout({ blocks: this.state.blocks, conns: this.state.conns }, { tol: this.state.settings.alignTol })
    this.setState({ blocks: out.blocks, conns: out.conns })
    this._dirty()
  }

  _alignSel = (mode) => {
    if (this._locked()) return
    const ids = this._selIds(); if (ids.length < 2) return
    this._snapHist()
    this.setState((s) => ({ blocks: alignBlocks(s.blocks, ids, mode) }))
    this._dirty()
  }

  _distributeSel = (axis) => {
    if (this._locked()) return
    const ids = this._selIds(); if (ids.length < 3) return
    this._snapHist()
    this.setState((s) => ({ blocks: distributeBlocks(s.blocks, ids, axis) }))
    this._dirty()
  }

  _nudgeSel(dx, dy) {
    const ids = new Set(this._selIds()); if (!ids.size) return
    this._snapHist('nudge:' + [...ids].sort().join(','))
    this.setState((s) => ({ blocks: s.blocks.map((b) => ids.has(b.id) ? { ...b, x: b.x + dx, y: b.y + dy } : b) }))
    this._dirty()
  }

  _pickSetFor(b) {
    const ps = this.state.pickSet
    return ps && ps.id === b.id ? ps.set : (b.iconSet || '')
  }

  _loadIconset(set) {
    if (this._iconsets && this._iconsets[set]) return
    this._iconsets = this._iconsets || {}
    fetch(`/iconsets/${set}/manifest.json`)
      .then((r) => (r.ok ? r.json() : []))
      .then((entries) => { this._iconsets[set] = entries; this.forceUpdate() })
      .catch(() => { this._iconsets[set] = [] })
  }

  _svgIconGrid(b, set) {
    const entries = (this._iconsets && this._iconsets[set]) || null
    const q = (this.state.iconQuery || '').toLowerCase().trim()
    const hits = entries
      ? (q ? entries.filter((e) => e.title.toLowerCase().includes(q) || e.category.includes(q)) : entries).slice(0, 72)
      : []
    return h('div', null,
      h('input', {
        value: this.state.iconQuery || '', placeholder: set === 'azure' ? 'Search 600+ Azure icons…' : 'Search brand icons…',
        onChange: (e) => this.setState({ iconQuery: e.target.value }),
        style: { width: '100%', boxSizing: 'border-box', background: 'var(--surface-input)', border: '1px solid var(--border-default)', borderRadius: 7, padding: '7px 9px', color: 'var(--text-primary)', font: '500 11.5px/1.3 var(--font-ui)', outline: 'none', marginBottom: 8 },
      }),
      entries === null
        ? h('div', { style: { font: '400 11px/1.4 var(--font-ui)', color: 'var(--text-muted)', padding: '6px 0' } }, 'loading icons…')
        : h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6, maxHeight: 236, overflowY: 'auto' } },
            hits.map((e) => h('button', {
              key: e.name, title: `${e.title} · ${e.category}`,
              onClick: () => this._upBlock(b.id, { icon: e.name, iconSet: set }),
              style: { aspectRatio: '1', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', borderRadius: 7, padding: 4, background: b.icon === e.name && b.iconSet === set ? this._tint(b.color, 22) : 'var(--surface-app)', border: '1px solid ' + (b.icon === e.name && b.iconSet === set ? b.color : 'var(--border-default)') },
            }, h(Icon, { name: e.name, size: 18, set })))))
  }

  _panelMulti(ids) {
    const abtn = (label, onClick, disabled) => h('button', {
      onClick, disabled,
      style: { cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1, background: 'var(--surface-app)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '8px 4px', font: '600 11px/1 var(--font-ui)' },
    }, label)
    const canDistribute = ids.length >= 3
    return h('div', null,
      this._L('Align'),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 } },
        abtn('Left', () => this._alignSel('left')),
        abtn('Center', () => this._alignSel('center-v')),
        abtn('Right', () => this._alignSel('right')),
        abtn('Top', () => this._alignSel('top')),
        abtn('Middle', () => this._alignSel('center-h')),
        abtn('Bottom', () => this._alignSel('bottom'))),
      this._L('Distribute', true),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 } },
        abtn('Horizontal', () => this._distributeSel('h'), !canDistribute),
        abtn('Vertical', () => this._distributeSel('v'), !canDistribute)),
      h('div', { style: { marginTop: 14, font: '400 11.5px/1.5 var(--font-ui)', color: 'var(--text-muted)' } },
        'Arrow keys nudge 1px, Shift+arrows 10px. Shift-click toggles blocks in the selection.'),
      h('button', { onClick: this._duplicate, style: { width: '100%', marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-primary)', borderRadius: 8, padding: '9px', font: '600 12px/1 var(--font-ui)' } }, h(Icon, { name: 'copy', size: 14 }), 'Duplicate ' + ids.length),
      h('div', { style: { marginTop: 8 } }, this._dbtn('Delete ' + ids.length + ' elements', this._deleteSel))
    )
  }

  _panelEmpty() {
    const tip = (icon, txt) => h('div', { style: { display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 13 } },
      h('span', { style: { color: 'var(--accent)', marginTop: 1 } }, h(Icon, { name: icon, size: 15 })),
      h('span', { style: { font: '400 12.5px/1.5 var(--font-ui)', color: 'var(--text-secondary)' } }, txt))
    return h('div', null,
      this._L('Getting started'),
      h('div', { style: { marginTop: 4 } },
        tip('box', 'Add a block, hub, text label, or icon from the toolbar.'),
        tip('git-branch', 'Hover a block and drag from one of its 3 ports ● per side to another to connect.'),
        tip('move', 'Drag blocks anywhere — connected lines follow and stay centered on each side.'),
        tip('copy', 'Select a block and press ⌘/Ctrl-D (or Duplicate) to clone it.'),
        tip('mouse-pointer-2', 'Click a block or line to edit it here. Delete removes the selection.')
      ),
      this._L('Agent access', true),
      h('button', {
        onClick: () => this.setState({ mcpOpen: true }),
        style: { width: '100%', marginTop: 4, display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-primary)', borderRadius: 8, padding: '10px 12px', font: '600 12px/1.3 var(--font-ui)', textAlign: 'left' },
      },
        h('span', { style: { color: 'var(--accent)', display: 'flex', flex: 'none' } }, h(Icon, { name: 'square-terminal', size: 15 })),
        h('span', { style: { flex: 1 } }, 'Connect Claude via MCP',
          h('div', { style: { font: '400 11px/1.4 var(--font-ui)', color: 'var(--text-muted)', marginTop: 2 } }, 'Let Claude Code or Desktop create and edit designs here')),
        h('span', { style: { color: 'var(--text-muted)', display: 'flex', flex: 'none' } }, h(Icon, { name: 'arrow-right', size: 13 })))
    )
  }

  // ---------- block + port render ----------
  _renderBlock(b) {
    const st = this.state
    const B = this._B || effectiveBrand(null, true)
    const vis = blockVisual(B, b)
    const seld = st.sel && st.sel.type === 'block' && st.sel.ids.includes(b.id)
    const dragging = this._drag && this._drag.mode === 'move' && this._drag.ids && this._drag.ids.includes(b.id)
    const ring = seld ? '0 0 0 2px var(--accent)' : ''
    const shadow = [ring, vis.shadow !== 'none' ? vis.shadow : ''].filter(Boolean).join(', ') || 'none'
    const base = { position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, zIndex: seld ? 4 : 2, cursor: dragging ? 'grabbing' : 'grab', userSelect: 'none', touchAction: 'none', boxShadow: shadow, transition: dragging ? 'none' : 'box-shadow .12s' }
    const dprops = { 'data-block-id': b.id, onPointerDown: (e) => this._blockDown(e, b), onMouseEnter: () => this.setState({ hoverBlock: b.id }), onMouseLeave: () => this.setState((s) => s.hoverBlock === b.id ? { hoverBlock: null } : null) }
    const selTint = `color-mix(in srgb, ${b.color} 14%, ${B.blockBase})`
    // per-element typography overrides, falling back to the brand
    const famTitle = b.font ? fontCss(b.font) : B.fontTitle
    const famBody = b.font ? fontCss(b.font) : B.fontBody
    const wTitle = b.weight || B.titleWeight || 700
    const wBody = B.bodyWeight || 400
    const ital = b.italic ? 'italic ' : ''
    let inner
    if (b.variant === 'container') {
      const lw = b.lineWidth || 1.5
      const shape = b.shape === 'circle' ? 'circle' : 'rect'
      const dashArr = dashFor(b.dash || 'dashed', lw)
      const tintFill = b.tint ? `color-mix(in srgb, ${b.color} 5%, transparent)` : 'transparent'
      const inside = b.labelInside !== false
      const pos = b.labelPos || (shape === 'circle' ? 'top' : 'tl')
      const ls = { position: 'absolute', pointerEvents: 'auto', cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none', font: `${ital}${wTitle} ${Math.max(9, B.titleSize - 1)}px/1 ${famTitle}`, letterSpacing: '.08em', textTransform: B.titleUppercase ? 'uppercase' : 'none', color: b.color, whiteSpace: 'nowrap', padding: '2px 4px' }
      if (shape === 'circle') {
        ls.left = '50%'; ls.transform = 'translateX(-50%)'
        if ((pos === 'bottom')) { if (inside) ls.bottom = 8; else ls.bottom = -26 } else { if (inside) ls.top = 8; else ls.top = -26 }
      } else {
        ls[pos.includes('r') ? 'right' : 'left'] = inside ? 10 : 2
        ls[pos.startsWith('b') ? 'bottom' : 'top'] = inside ? 6 : -26
      }
      const cx = b.w / 2, cy = b.h / 2
      const rx = Math.max(1, (b.w - lw) / 2), ry = Math.max(1, (b.h - lw) / 2)
      const spin = shape === 'circle' ? (b.spin || 'none') : 'none'
      const aa = (6 + lw * 2) * (B.arrowScale || 1)
      const down = (e) => this._blockDown(e, b)
      inner = h('div', { style: { ...base, cursor: 'default', pointerEvents: 'none', zIndex: 1, boxShadow: seld ? '0 0 0 2px var(--accent)' : 'none', borderRadius: shape === 'circle' ? '50%' : 14 }, 'data-block-id': b.id },
        h('svg', { style: { position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' } },
          shape === 'rect'
            ? h('rect', { x: lw / 2, y: lw / 2, width: Math.max(1, b.w - lw), height: Math.max(1, b.h - lw), rx: 14, fill: tintFill, stroke: b.color, strokeWidth: lw, strokeDasharray: dashArr, strokeLinecap: 'round' })
            : h('ellipse', { cx, cy, rx, ry, fill: tintFill, stroke: b.color, strokeWidth: lw, strokeDasharray: dashArr, strokeLinecap: 'round' }),
          spin !== 'none' && h('path', { d: `M 0 0 L ${-aa * 1.7} ${-aa} L ${-aa * 1.7} ${aa} Z`, transform: `translate(${cx + rx} ${cy}) rotate(${spin === 'cw' ? 90 : -90})`, fill: b.color }),
          shape === 'rect'
            ? h('rect', { x: lw / 2, y: lw / 2, width: Math.max(1, b.w - lw), height: Math.max(1, b.h - lw), rx: 14, fill: 'none', stroke: 'transparent', strokeWidth: 14, style: { pointerEvents: 'stroke', cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none' }, onPointerDown: down })
            : h('ellipse', { cx, cy, rx, ry, fill: 'none', stroke: 'transparent', strokeWidth: 14, style: { pointerEvents: 'stroke', cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none' }, onPointerDown: down })
        ),
        b.title && h('div', { style: ls, onPointerDown: down }, b.title)
      )
    } else if (b.variant === 'icon') {
      const isz = Math.max(14, Math.round(Math.min(b.w, b.h) * 0.78))
      inner = h('div', { style: { ...base, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, background: seld ? selTint : 'transparent', color: b.color }, ...dprops }, h(Icon, { name: b.icon || 'box', size: isz, set: b.iconSet }))
    } else if (b.variant === 'text') {
      const textBg = b.bg === 'canvas' ? B.canvasBg
        : b.bg === 'surface' ? B.blockBase
        : (typeof b.bg === 'string' && b.bg.startsWith('#')) ? b.bg
        : 'transparent'
      const bgFinal = seld && textBg === 'transparent' ? selTint : textBg
      const tSize = b.fontSize || B.titleSize + 1
      const tLh = b.lineHeight || 1.2
      inner = h('div', { style: { ...base, display: 'flex', alignItems: 'center', borderRadius: 6, padding: '0 8px', background: bgFinal, font: `${ital}${wTitle} ${tSize}px/${tLh} ${famTitle}`, letterSpacing: '.06em', color: b.color }, ...dprops }, b.title)
    } else if (b.variant === 'hub') {
      inner = h('div', { style: { ...base, display: 'flex', alignItems: 'center', gap: 9, borderRadius: b.radius ?? 999, padding: '0 18px', background: vis.fillBg, border: vis.border }, ...dprops },
        h('span', { style: { color: b.color } }, h(Icon, { name: b.icon, size: 14, set: b.iconSet })),
        h('span', { style: { ...vis.titleStyle, font: `${ital}${wTitle} ${Math.max(9, B.titleSize - 1)}px/1 ${famTitle}`, letterSpacing: '.06em', color: b.color } }, b.title),
        b.desc && h('span', { style: { font: `${ital}${wBody} ${B.bodySize}px/1 ${famBody}`, color: B.blockSubText, whiteSpace: 'nowrap' } }, b.desc))
    } else {
      inner = h('div', { style: { ...base, display: 'flex', flexDirection: 'column', gap: 5, justifyContent: 'center', borderRadius: b.radius ?? B.radius, padding: '0 13px', background: vis.fillBg, border: vis.border }, ...dprops },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 7 } },
          h('span', { style: { color: b.color } }, h(Icon, { name: b.icon, size: 15, set: b.iconSet })),
          h('span', { style: { ...vis.titleStyle, font: `${ital}${wTitle} ${B.titleSize}px/1 ${famTitle}` } }, b.title)),
        b.desc && h('div', { style: { ...vis.descStyle, font: `${ital}${wBody} ${B.bodySize}px/1.3 ${famBody}` } }, b.desc))
    }
    return inner
  }
  _renderPorts(b) {
    const sides = ['top', 'right', 'bottom', 'left']
    const els = []
    sides.forEach((side) => [0, 1, 2].forEach((port) => {
      const p = this.portPoint(b, side, port)
      els.push(h('div', {
        key: b.id + side + port,
        onPointerDown: (e) => this._portDown(e, b, side, port),
        onMouseEnter: () => this._portEnter(b, side, port),
        onMouseLeave: this._portLeave,
        style: { position: 'absolute', left: p.x, top: p.y, width: 11, height: 11, marginLeft: -5.5, marginTop: -5.5, borderRadius: '50%', background: 'var(--surface-content)', border: '2px solid var(--accent)', cursor: 'crosshair', zIndex: 6, touchAction: 'none' } }))
    }))
    return els
  }
  _renderHandles(b) {
    const corners = [
      { k: 'nw', x: b.x, y: b.y, cur: 'nwse-resize' },
      { k: 'ne', x: b.x + b.w, y: b.y, cur: 'nesw-resize' },
      { k: 'se', x: b.x + b.w, y: b.y + b.h, cur: 'nwse-resize' },
      { k: 'sw', x: b.x, y: b.y + b.h, cur: 'nesw-resize' },
    ]
    return corners.map((c) => h('div', {
      key: b.id + 'H' + c.k,
      onPointerDown: (e) => this._handleDown(e, b, c.k),
      style: { position: 'absolute', left: c.x, top: c.y, width: 10, height: 10, marginLeft: -5, marginTop: -5, borderRadius: 2, background: 'var(--surface-content)', border: '1.5px solid var(--accent)', cursor: c.cur, zIndex: 7, touchAction: 'none' } }))
  }

  _setSetting(patch) {
    if (patch.theme) setTheme(patch.theme)
    this.setState((s) => {
      const settings = { ...s.settings, ...patch }
      try { localStorage.setItem(SKEY, JSON.stringify({ showGrid: settings.showGrid, snapGrid: settings.snapGrid, alignTol: settings.alignTol })) } catch (e) { /* ignore */ }
      return { settings }
    })
  }
  _renderSettings() {
    const S = this.state.settings
    const heading = (t) => h('div', { style: { font: '700 10px/1 var(--font-mono)', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--text-muted)', margin: '20px 0 4px' } }, t)
    const row = (label, sub, control, last) => h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 0', borderBottom: last ? 'none' : '1px solid var(--border-default)' } },
      h('div', { style: { minWidth: 0 } }, h('div', { style: { font: '600 13px/1.3 var(--font-ui)', color: 'var(--text-strong)' } }, label), sub && h('div', { style: { font: '400 11.5px/1.4 var(--font-ui)', color: 'var(--text-muted)', marginTop: 3 } }, sub)), control)
    const toggle = (on, onClick) => h('button', { onClick, style: { width: 44, height: 25, borderRadius: 999, border: 'none', cursor: 'pointer', background: on ? 'var(--accent)' : 'var(--surface-active)', position: 'relative', transition: 'background .15s', flex: 'none' } }, h('span', { style: { position: 'absolute', top: 3, left: on ? 22 : 3, width: 19, height: 19, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.35)' } }))
    return h('div', { onPointerDown: (e) => { if (e.target === e.currentTarget) this.setState({ settingsOpen: false }) }, style: { position: 'absolute', inset: 0, zIndex: 60, background: 'rgba(4,7,12,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h('div', { style: { width: 452, maxWidth: '92vw', background: 'var(--surface-panel)', border: '1px solid var(--border-strong)', borderRadius: 12, boxShadow: 'var(--shadow-lg)', overflow: 'hidden' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-app)' } },
          h('span', { style: { color: 'var(--accent)', display: 'flex' } }, h(Icon, { name: 'settings', size: 16 })),
          h('span', { style: { font: '600 14px/1 var(--font-ui)', letterSpacing: '-.01em', color: 'var(--text-strong)', flex: 1 } }, 'Settings'),
          h('button', { onClick: () => this.setState({ settingsOpen: false }), title: 'Close', style: { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' } }, h(Icon, { name: 'x', size: 18 }))),
        h('div', { style: { padding: '2px 20px 20px' } },
          heading('Appearance'),
          row('Theme', 'Dark editorial or light canvas', h('div', { style: { width: 172, flex: 'none' } }, this._seg([{ v: 'Dark', t: 'Dark' }, { v: 'Light', t: 'Light' }], S.theme, (v) => this._setSetting({ theme: v })))),
          heading('Canvas'),
          row('Show grid', 'Dot grid beneath the schematic', toggle(S.showGrid, () => this._setSetting({ showGrid: !S.showGrid }))),
          row('Snap to grid', 'Snap blocks and resizing to 12px', toggle(S.snapGrid, () => this._setSetting({ snapGrid: !S.snapGrid }))),
          heading('Tidy'),
          row('Align tolerance', 'How close blocks must be for Align to snap them into a row or column',
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, width: 172, flex: 'none' } },
              h('input', {
                type: 'range', min: 4, max: 80, step: 2, value: S.alignTol,
                onChange: (e) => this._setSetting({ alignTol: Number(e.target.value) }),
                style: { flex: 1, accentColor: 'var(--accent)' },
              }),
              h('span', { style: { font: '600 11px/1 var(--font-mono)', color: 'var(--text-secondary)', width: 34, textAlign: 'right' } }, `${S.alignTol}px`)), true)
        )
      ))
  }

  _toggleShare = async (enable) => {
    try {
      const r = await api.post(`/designs/${this.props.designId}/share`, { enable })
      this.setState({ shareInfo: r.shareToken ? r : null })
    } catch (e) { alert(e.message) }
  }

  _copy = (text, key) => {
    navigator.clipboard.writeText(text).then(() => {
      this.setState({ copied: key })
      setTimeout(() => this.setState({ copied: '' }), 1500)
    })
  }

  _renderLinkShare() {
    const st = this.state
    const info = st.shareInfo
    const row = (label, url, key) => h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 } },
      h('span', { style: { font: '700 10px/1 var(--font-mono)', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--text-muted)', width: 44, flex: 'none' } }, label),
      h('input', { readOnly: true, value: url, onFocus: (e) => e.target.select(), style: { flex: 1, background: 'var(--surface-input)', border: '1px solid var(--border-default)', borderRadius: 7, padding: '7px 9px', color: 'var(--text-secondary)', font: '500 11px/1.3 var(--font-mono)', outline: 'none' } }),
      h('button', { onClick: () => this._copy(url, key), style: { cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: st.copied === key ? 'var(--success, #3fb950)' : 'var(--text-secondary)', borderRadius: 7, padding: '7px 11px', font: '600 11px/1 var(--font-ui)', width: 72 } }, st.copied === key ? 'Copied' : 'Copy'))
    const toggle = h('button', { onClick: () => this._toggleShare(!info), style: { width: 44, height: 25, borderRadius: 999, border: 'none', cursor: 'pointer', background: info ? 'var(--accent)' : 'var(--surface-active)', position: 'relative', transition: 'background .15s', flex: 'none' } },
      h('span', { style: { position: 'absolute', top: 3, left: info ? 22 : 3, width: 19, height: 19, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.35)' } }))
    return h('div', { onPointerDown: (e) => { if (e.target === e.currentTarget) this.setState({ linkOpen: false }) }, style: { position: 'absolute', inset: 0, zIndex: 60, background: 'rgba(4,7,12,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h('div', { style: { width: 560, maxWidth: '94vw', background: 'var(--surface-panel)', border: '1px solid var(--border-strong)', borderRadius: 12, boxShadow: 'var(--shadow-lg)', overflow: 'hidden' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-app)' } },
          h('span', { style: { color: 'var(--accent)', display: 'flex' } }, h(Icon, { name: 'link', size: 16 })),
          h('span', { style: { font: '600 14px/1 var(--font-ui)', color: 'var(--text-strong)', flex: 1 } }, 'Share link'),
          h('button', { onClick: () => this.setState({ linkOpen: false }), title: 'Close', style: { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' } }, h(Icon, { name: 'x', size: 18 }))),
        h('div', { style: { padding: 20 } },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 } },
            h('div', null,
              h('div', { style: { font: '600 13px/1.3 var(--font-ui)', color: 'var(--text-strong)' } }, 'Public read-only link'),
              h('div', { style: { font: '400 11.5px/1.4 var(--font-ui)', color: 'var(--text-muted)', marginTop: 3 } }, 'Anyone with the link can view. The SVG stays current as you edit — embed it in READMEs and docs.')),
            toggle),
          info && h('div', { style: { marginTop: 12 } },
            row('page', info.urls.page, 'page'),
            row('svg', info.urls.svg, 'svg'),
            row('json', info.urls.json, 'json'),
            h('div', { style: { marginTop: 12, font: '400 11px/1.5 var(--font-mono)', color: 'var(--text-muted)' } }, `markdown embed: ![${st.name}](${info.urls.svg})`)),
          info && h('button', { onClick: () => this._toggleShare(true), title: 'Generate a new token; the old link stops working', style: { marginTop: 14, cursor: 'pointer', background: 'transparent', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '7px 12px', font: '600 11px/1 var(--font-ui)', display: 'none' } }, 'Rotate link'))
      ))
  }

  _renderMcpHelp() {
    const st = this.state
    const origin = location.origin
    const token = localStorage.getItem('flow.token') || '<token>'
    const cmd = `claude mcp add --transport http flow ${origin}/mcp --header "Authorization: Bearer ${token}"`
    const json = JSON.stringify({ mcpServers: { flow: { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)
    const codeBox = (text, key, mono) => h('div', { style: { position: 'relative', marginTop: 8 } },
      h('pre', { style: { margin: 0, background: 'var(--term-bg, #0e1116)', color: 'var(--term-fg, #c9d1de)', border: '1px solid var(--border-default)', borderRadius: 9, padding: '12px 90px 12px 14px', font: '500 11px/1.6 var(--font-mono)', whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 150, overflowY: 'auto' } }, text),
      h('button', { onClick: () => this._copy(text, key), style: { position: 'absolute', top: 8, right: 8, cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: st.copied === key ? 'var(--success, #3fb950)' : 'var(--text-secondary)', borderRadius: 7, padding: '6px 11px', font: '600 11px/1 var(--font-ui)' } }, st.copied === key ? 'Copied' : 'Copy'))
    const hd = (t) => h('div', { style: { font: '700 10px/1 var(--font-mono)', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--text-muted)', margin: '18px 0 4px' } }, t)
    const body = (t) => h('div', { style: { font: '400 12.5px/1.55 var(--font-ui)', color: 'var(--text-secondary)' } }, t)
    return h('div', { onPointerDown: (e) => { if (e.target === e.currentTarget) this.setState({ mcpOpen: false }) }, style: { position: 'absolute', inset: 0, zIndex: 60, background: 'rgba(4,7,12,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h('div', { style: { width: 620, maxWidth: '94vw', maxHeight: '86vh', background: 'var(--surface-panel)', border: '1px solid var(--border-strong)', borderRadius: 12, boxShadow: 'var(--shadow-lg)', overflow: 'hidden', display: 'flex', flexDirection: 'column' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-app)', flex: 'none' } },
          h('span', { style: { color: 'var(--accent)', display: 'flex' } }, h(Icon, { name: 'square-terminal', size: 16 })),
          h('span', { style: { font: '600 14px/1 var(--font-ui)', color: 'var(--text-strong)', flex: 1 } }, 'Connect Claude via MCP'),
          h('button', { onClick: () => this.setState({ mcpOpen: false }), title: 'Close', style: { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' } }, h(Icon, { name: 'x', size: 18 }))),
        h('div', { style: { padding: '4px 20px 20px', overflowY: 'auto' } },
          hd('What it is'),
          body('Flow speaks the Model Context Protocol. Any MCP client — Claude Code, Claude Desktop, your own agents — can list projects, create and edit designs, search the icon catalogs, run the design agent on a brief, tidy layouts, and publish share links. The commands below are pre-filled with this server and your personal access token.'),
          hd('Claude Code — one command'),
          codeBox(cmd, 'mcp-cmd'),
          body('Run it in any terminal. New Claude Code sessions get the flow tools automatically.'),
          hd('Claude Desktop — settings › connectors › edit config'),
          codeBox(json, 'mcp-json'),
          hd('Then just ask Claude'),
          h('ul', { style: { margin: '6px 0 0', paddingLeft: 18, font: '400 12.5px/1.7 var(--font-ui)', color: 'var(--text-secondary)' } },
            h('li', null, '“Create a design in Flow of our payment pipeline and share it.”'),
            h('li', null, '“Generate an Azure architecture diagram in Flow: Front Door, App Service, SQL.”'),
            h('li', null, '“Tidy up design 14 and give me the share link.”')),
          h('div', { style: { marginTop: 16, font: '400 11px/1.5 var(--font-ui)', color: 'var(--text-muted)', borderTop: '1px solid var(--border-default)', paddingTop: 12 } },
            'The token is your login for the API — treat it like a password. It expires after 30 days; reopen this dialog for a fresh command.'))))
  }

  _renderHistory() {
    const st = this.state
    const badge = (src) => h('span', { style: { font: '600 9.5px/1 var(--font-mono)', letterSpacing: '.06em', textTransform: 'uppercase', padding: '3px 7px', borderRadius: 20, border: '1px solid var(--border-default)', color: src === 'agent' ? 'var(--accent)' : src === 'restore' ? 'var(--warning, #e3b341)' : 'var(--text-muted)' } }, src)
    return h('div', { onPointerDown: (e) => { if (e.target === e.currentTarget) this.setState({ historyOpen: false }) }, style: { position: 'absolute', inset: 0, zIndex: 60, background: 'rgba(4,7,12,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h('div', { style: { width: 560, maxWidth: '94vw', maxHeight: '80vh', background: 'var(--surface-panel)', border: '1px solid var(--border-strong)', borderRadius: 12, boxShadow: 'var(--shadow-lg)', overflow: 'hidden', display: 'flex', flexDirection: 'column' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-app)' } },
          h('span', { style: { color: 'var(--accent)', display: 'flex' } }, h(Icon, { name: 'history', size: 16 })),
          h('span', { style: { font: '600 14px/1 var(--font-ui)', color: 'var(--text-strong)', flex: 1 } }, 'Version history'),
          h('button', { onClick: () => this.setState({ historyOpen: false }), title: 'Close', style: { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' } }, h(Icon, { name: 'x', size: 18 }))),
        h('div', { className: 'stx', style: { overflowY: 'auto', padding: '8px 0' } },
          (st.revisions || []).length === 0 && h('div', { style: { padding: 20, font: '400 12px/1.5 var(--font-mono)', color: 'var(--text-muted)' } }, 'no revisions yet — save the design or run the agent'),
          (st.revisions || []).map((r) => h('div', { key: r.id, style: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 20px', borderBottom: '1px solid var(--border-subtle)' } },
            badge(r.source),
            h('div', { style: { flex: 1, minWidth: 0 } },
              h('div', { style: { font: '600 12px/1.3 var(--font-ui)', color: 'var(--text-strong)' } }, new Date(r.created_at).toLocaleString()),
              h('div', { style: { font: '500 10.5px/1.4 var(--font-mono)', color: 'var(--text-muted)' } }, `${r.blockCount ?? 0} blocks · ${r.connCount ?? 0} links`)),
            h('button', { onClick: () => this._previewRevision(r), style: { cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '6px 11px', font: '600 11px/1 var(--font-ui)' } }, 'Preview'),
            h('button', { onClick: () => { if (confirm('Restore this revision as the current design?')) this._restoreRevision(r.id) }, style: { cursor: 'pointer', background: 'var(--accent)', border: 'none', color: '#fff', borderRadius: 7, padding: '6px 11px', font: '600 11px/1 var(--font-ui)' } }, 'Restore')))
        )
      ))
  }

  _renderPreviewBanner() {
    const pr = this.state.previewRev
    if (!pr) return null
    return h('div', { style: { position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 40, display: 'flex', alignItems: 'center', gap: 12, background: 'var(--surface-panel)', border: '1px solid var(--warning, #e3b341)', borderRadius: 10, boxShadow: 'var(--shadow-md)', padding: '9px 14px' } },
      h('span', { style: { font: '600 11px/1.4 var(--font-mono)', color: 'var(--warning, #e3b341)' } }, `previewing revision · ${new Date(pr.created_at).toLocaleString()}`),
      h('button', { onClick: () => this._restoreRevision(pr.id), style: { cursor: 'pointer', background: 'var(--accent)', border: 'none', color: '#fff', borderRadius: 7, padding: '6px 12px', font: '600 11px/1 var(--font-ui)' } }, 'Restore'),
      h('button', { onClick: this._exitPreview, style: { cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '6px 12px', font: '600 11px/1 var(--font-ui)' } }, 'Exit preview'))
  }

  _renderExternalBanner() {
    const ext = this.state.externalRev
    if (!ext || this.state.previewRev) return null
    return h('div', { style: { position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 40, display: 'flex', alignItems: 'center', gap: 12, background: 'var(--surface-panel)', border: '1px solid var(--warning, #e3b341)', borderRadius: 10, boxShadow: 'var(--shadow-md)', padding: '9px 14px' } },
      h('span', { style: { font: '600 11px/1.4 var(--font-mono)', color: 'var(--warning, #e3b341)' } }, 'design changed outside this editor'),
      h('button', { onClick: () => this._applyRemote(ext), title: 'Discards your unsaved edits (still available via undo)', style: { cursor: 'pointer', background: 'var(--accent)', border: 'none', color: '#fff', borderRadius: 7, padding: '6px 12px', font: '600 11px/1 var(--font-ui)' } }, 'Load newest'),
      h('button', { onClick: () => { this._ignoreStamp = ext.updated_at; this.setState({ externalRev: null }) }, title: 'Keep editing — your next save overwrites the external change (recoverable from version history)', style: { cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 7, padding: '6px 12px', font: '600 11px/1 var(--font-ui)' } }, 'Keep mine'))
  }

  _renderZoomBar(view) {
    const btn = (icon, onClick, title) => h('button', { onClick, title, style: { width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', borderRadius: 7 } }, h(Icon, { name: icon, size: 15 }))
    return h('div', { onPointerDown: (e) => e.stopPropagation(), style: { position: 'absolute', right: 16, bottom: 16, display: 'flex', alignItems: 'center', gap: 2, padding: 4, background: 'var(--surface-panel)', border: '1px solid var(--border-default)', borderRadius: 10, boxShadow: '0 2px 12px rgba(0,0,0,.28)', zIndex: 20 } },
      btn('minus', () => this._applyZoom(this.state.view.zoom / 1.2), 'Zoom out  (−)'),
      h('button', { onClick: () => this._resetView(), title: 'Reset to 100%  (0)', style: { minWidth: 54, height: 30, border: 'none', background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', font: '600 12px/1 var(--font-mono)', borderRadius: 7 } }, Math.round(view.zoom * 100) + '%'),
      btn('plus', () => this._applyZoom(this.state.view.zoom * 1.2), 'Zoom in  (+)'),
      h('div', { style: { width: 1, height: 18, background: 'var(--border-default)', margin: '0 3px' } }),
      btn('maximize', () => this._fitView(), 'Fit to view  (F)')
    )
  }

  _renderAgentLog() {
    const st = this.state
    if (!st.agentLog.length && !st.agentAwaiting) return null
    const color = (k) => k === 'error' ? 'var(--error, #e2685c)'
      : k === 'warn' ? 'var(--warning, #e3b341)'
      : k === 'ok' ? 'var(--success, #3fb950)'
      : k === 'text' ? 'var(--text-primary)'
      : 'var(--text-muted)'
    const prefix = (k) => k === 'status' ? '· ' : k === 'event' ? '▸ ' : k === 'ok' ? '✓ ' : k === 'warn' ? '! ' : k === 'error' ? '✗ ' : ''
    return h('div', {
      className: 'stx',
      ref: (el) => { this._logEl = el },
      onPointerDown: (e) => e.stopPropagation(),
      style: { position: 'absolute', left: 16, bottom: 16, width: 420, maxHeight: 250, overflowY: 'auto', zIndex: 25, background: 'var(--surface-panel)', border: '1px solid var(--border-default)', borderRadius: 10, boxShadow: 'var(--shadow-md)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 5 } },
      !st.agentBusy && !st.agentAwaiting && h('button', {
        onClick: () => this.setState({ agentLog: [] }),
        title: 'Dismiss',
        style: { position: 'absolute', top: 6, right: 8, border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', font: '600 12px/1 var(--font-mono)' },
      }, '✕'),
      st.agentLog.map((l, i) => h('div', { key: i, style: { font: '500 11px/1.5 var(--font-mono)', color: color(l.kind), whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, prefix(l.kind) + l.text)),
      st.agentBusy && h('div', { style: { font: '500 11px/1.5 var(--font-mono)', color: 'var(--text-muted)' } }, '▮ working…'),
      st.agentAwaiting && h('div', { style: { marginTop: 4, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' } },
        (st.agentQuestions || []).map((q, i) => h('div', { key: i, style: { font: '600 11.5px/1.5 var(--font-ui)', color: 'var(--text-strong)', marginBottom: 4 } }, '? ' + q)),
        h('div', { style: { display: 'flex', gap: 6, marginTop: 6 } },
          h('input', {
            value: st.agentAnswer,
            autoFocus: true,
            placeholder: 'your answer…',
            onChange: (e) => this.setState({ agentAnswer: e.target.value }),
            onKeyDown: (e) => { if (e.key === 'Enter') this._agentAnswerSend() },
            style: { flex: 1, background: 'var(--surface-input)', border: '1px solid var(--border-default)', borderRadius: 7, padding: '7px 9px', color: 'var(--text-strong)', font: '400 12px/1.3 var(--font-ui)', outline: 'none' },
          }),
          h('button', { onClick: this._agentAnswerSend, style: { cursor: 'pointer', background: 'var(--accent)', border: 'none', color: '#fff', borderRadius: 7, padding: '7px 12px', font: '600 11px/1 var(--font-ui)' } }, 'Send')))
    )
  }

  _renderAgentBar() {
    const st = this.state
    const busy = st.agentBusy || st.agentAwaiting
    return h('div', { style: { flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', background: 'var(--surface-app)', borderTop: '1px solid var(--border-default)' } },
      h('span', { style: { color: 'var(--term-prompt, #3fb950)', font: '700 14px/1 var(--font-mono)' } }, '❯'),
      h('input', {
        value: st.agentBrief,
        placeholder: st.agentAwaiting ? 'the agent asked a question — answer in the panel above' : 'describe a diagram — the agent designs and verifies it on the canvas…',
        disabled: busy,
        onChange: (e) => this.setState({ agentBrief: e.target.value }),
        onKeyDown: (e) => { if (e.key === 'Enter') this._agentStart() },
        style: { flex: 1, minWidth: 0, background: 'var(--surface-input)', border: '1px solid var(--border-default)', borderRadius: 8, padding: '8px 11px', color: 'var(--text-strong)', font: '500 12px/1.4 var(--font-mono)', outline: 'none', opacity: busy ? 0.6 : 1 },
      }),
      h('select', {
        value: st.agentModel,
        disabled: busy,
        onChange: (e) => this.setState({ agentModel: e.target.value }),
        'aria-label': 'Agent model',
        style: { width: 'auto', flex: 'none', font: '500 11px/1.2 var(--font-mono)', color: 'var(--text-secondary)', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', borderRadius: 8, padding: '7px 9px', outline: 'none' },
      },
        h('option', { value: 'claude-sonnet-5' }, 'Sonnet 5'),
        h('option', { value: 'claude-opus-4-8' }, 'Opus 4.8')),
      busy
        ? h('button', { onClick: this._agentStop, style: { cursor: 'pointer', background: 'transparent', border: '1px solid color-mix(in srgb, var(--error,#dd4033) 55%, var(--border-default))', color: 'var(--error,#e2685c)', borderRadius: 8, padding: '8px 16px', font: '600 12px/1 var(--font-ui)' } }, 'Stop')
        : h('button', { onClick: this._agentStart, disabled: !st.agentBrief.trim(), style: { cursor: st.agentBrief.trim() ? 'pointer' : 'default', background: 'var(--accent)', border: 'none', color: '#fff', borderRadius: 8, padding: '8px 16px', font: '600 12px/1 var(--font-ui)', opacity: st.agentBrief.trim() ? 1 : 0.5 } }, 'Run agent'),
      st.hasCheckpoint && h('button', { onClick: this._agentRevert, title: 'Restore the design as it was before the last agent run', style: { cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)', borderRadius: 8, padding: '8px 12px', font: '600 12px/1 var(--font-ui)' } }, 'Revert')
    )
  }

  render() {
    const st = this.state
    if (st.loadError) {
      return h('div', { style: { padding: 40, font: '400 13px/1.5 var(--font-mono)', color: 'var(--error, #e2685c)' } }, st.loadError)
    }
    const S = st.settings
    const view = st.view || { zoom: 1, panX: 0, panY: 0 }
    const dark = String(S.theme).toLowerCase() !== 'light'
    const showGrid = S.showGrid !== false
    const themeVars = dark ? {
      '--text-strong': 'var(--n-900)', '--text-primary': 'var(--n-800)', '--text-secondary': 'var(--n-600)', '--text-muted': 'var(--n-500)',
      '--border-subtle': 'var(--n-150)', '--border-default': 'var(--n-200)', '--border-strong': 'var(--n-300)', '--success': 'var(--green-600)', '--warning': 'var(--ansi-yellow)',
    } : {}
    const brandRow = st.brands.find((b) => b.id === st.brandId)
    const B = effectiveBrand(brandRow ? brandRow.config : null, dark)
    this._B = B
    this.PALETTE = B.palette
    const canvasBg = B.canvasBg
    const dot = B.canvasDot
    const bmap = {}; st.blocks.forEach((b) => bmap[b.id] = b)

    // connectors
    const svgKids = []
    st.conns.forEach((c) => {
      const g = this.connGeom(c, bmap); if (!g) return
      const seld = st.sel && st.sel.type === 'conn' && st.sel.id === c.id
      const cw = c.width || 2
      const dash = dashFor(c.dash || 'dashed', cw)
      if (seld) svgKids.push(h('path', { key: c.id + 'sel', d: g.d, fill: 'none', stroke: 'var(--accent)', strokeWidth: cw + 8, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.2 }))
      svgKids.push(h('path', { key: c.id + 'v', d: g.d, fill: 'none', stroke: c.color, strokeWidth: cw, strokeDasharray: dash, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.92 }))
      svgKids.push(h('path', { key: c.id + 'h', d: g.d, fill: 'none', stroke: 'transparent', strokeWidth: 16, style: { pointerEvents: 'stroke', cursor: 'pointer' }, onClick: (e) => { e.stopPropagation(); this.setState({ sel: { type: 'conn', id: c.id } }) } }))
      const a = (6 + cw * 1.5) * (B.arrowScale || 1)
      if (c.arrow === 'end' || c.arrow === 'both')
        svgKids.push(h('path', { key: c.id + 'ae', d: 'M 0 0 L ' + (-a * 1.7) + ' ' + (-a) + ' L ' + (-a * 1.7) + ' ' + a + ' Z', transform: 'translate(' + g.P1.x + ' ' + g.P1.y + ') rotate(' + g.ang + ')', fill: c.color }))
      if (c.arrow === 'both')
        svgKids.push(h('path', { key: c.id + 'as', d: 'M 0 0 L ' + (-a * 1.7) + ' ' + (-a) + ' L ' + (-a * 1.7) + ' ' + a + ' Z', transform: 'translate(' + g.P0.x + ' ' + g.P0.y + ') rotate(' + g.sang + ')', fill: c.color }))
    })
    // rubber-band (new connection or endpoint reconnect)
    if (this._drag && (this._drag.mode === 'connect' || this._drag.mode === 'reconnect')) {
      let sp = null; const cu = this._drag.cursor
      if (this._drag.mode === 'connect') { const A = bmap[this._drag.from.block]; if (A) sp = this.portPoint(A, this._drag.from.side, this._drag.from.port) }
      else { const c = st.conns.find((x) => x.id === this._drag.id); if (c) { const other = this._drag.which === 'from' ? c.to : c.from; const O = bmap[other.block]; if (O) sp = this.portPoint(O, other.side, other.port) } }
      if (sp && cu) {
        svgKids.push(h('path', { key: 'rb', d: 'M ' + sp.x + ' ' + sp.y + ' L ' + cu.x + ' ' + cu.y, fill: 'none', stroke: 'var(--accent)', strokeWidth: 2, strokeDasharray: '5 5', opacity: 0.8 }))
        svgKids.push(h('circle', { key: 'rbc', cx: cu.x, cy: cu.y, r: 4, fill: 'var(--accent)' }))
      }
    }

    // selected-connector control handles + guides
    let connHandles = null
    if (st.sel && st.sel.type === 'conn') {
      const cc = st.conns.find((x) => x.id === st.sel.id)
      const g = cc ? this.connGeom(cc, bmap) : null
      const hdot = (key, x, y, onDown, filled, cur) => h('div', { key, onPointerDown: onDown, style: { position: 'absolute', left: x, top: y, width: 14, height: 14, marginLeft: -7, marginTop: -7, borderRadius: '50%', background: filled ? 'var(--accent)' : 'var(--surface-content)', border: '2px solid ' + (filled ? 'var(--surface-content)' : 'var(--accent)'), cursor: cur || 'grab', zIndex: 8, touchAction: 'none', boxShadow: '0 1px 4px rgba(0,0,0,.35)' } })
      if (cc && g) {
        const diamond = (key, x, y, onDown, filled, title) => h('div', { key, title, onPointerDown: onDown, style: { position: 'absolute', left: x, top: y, width: 15, height: 15, marginLeft: -7.5, marginTop: -7.5, borderRadius: 3, background: filled ? cc.color : 'var(--surface-content)', border: '2px solid ' + (filled ? 'var(--surface-content)' : cc.color), transform: 'rotate(45deg)', cursor: 'crosshair', zIndex: 9, touchAction: 'none', boxShadow: '0 1px 4px rgba(0,0,0,.4)' } })
        const eps = [diamond('ep0', g.P0.x, g.P0.y, (e) => this._endDown(e, cc, 'from'), false, 'Drag to re-attach the start'),
          diamond('ep1', g.P1.x, g.P1.y, (e) => this._endDown(e, cc, 'to'), true, 'Drag to re-attach the end')]
        let extra = []
        if (cc.route === 'racetrack' && g.ctrl) {
          svgKids.push(h('path', { key: 'gd0', d: 'M ' + g.P0.x + ' ' + g.P0.y + ' L ' + g.ctrl.c0.x + ' ' + g.ctrl.c0.y, stroke: 'var(--accent)', strokeWidth: 1, strokeDasharray: '3 4', opacity: 0.55, fill: 'none' }))
          svgKids.push(h('path', { key: 'gd1', d: 'M ' + g.P1.x + ' ' + g.P1.y + ' L ' + g.ctrl.c1.x + ' ' + g.ctrl.c1.y, stroke: 'var(--accent)', strokeWidth: 1, strokeDasharray: '3 4', opacity: 0.55, fill: 'none' }))
          extra = [hdot('ch0', g.ctrl.c0.x, g.ctrl.c0.y, (e) => this._ctrlDown(e, cc, 'c0'), false, 'grab'),
            hdot('ch1', g.ctrl.c1.x, g.ctrl.c1.y, (e) => this._ctrlDown(e, cc, 'c1'), false, 'grab')]
        } else if (cc.route === 'racetrack' && g.wps && g.wps.length) {
          extra = g.wps.map((w, i) => h('div', { key: 'wp' + i, title: 'Drag to move · double-click to remove', onPointerDown: (e) => this._wpDown(e, cc, i), onDoubleClick: (e) => { e.stopPropagation(); this._removeNodeAt(cc, i) }, style: { position: 'absolute', left: w.x, top: w.y, width: 14, height: 14, marginLeft: -7, marginTop: -7, borderRadius: '50%', background: 'var(--surface-content)', border: '2px solid var(--accent)', cursor: 'grab', zIndex: 8, touchAction: 'none', boxShadow: '0 1px 4px rgba(0,0,0,.35)' } }))
        } else if (cc.route === 'tight' && g.mid) {
          extra = [hdot('chm', g.mid.x, g.mid.y, (e) => this._midDown(e, cc), true, g.mid.axis === 'x' ? 'ew-resize' : (g.mid.axis === 'y' ? 'ns-resize' : 'grab'))]
        }
        connHandles = eps.concat(extra)
      }
    }

    const showPortsFor = (b) => (st.sel && st.sel.type === 'block' && st.sel.ids.length === 1 && st.sel.ids[0] === b.id) || st.hoverBlock === b.id || (this._drag && (this._drag.mode === 'connect' || this._drag.mode === 'reconnect'))

    // panel body
    let panelBody, panelTitle
    if (st.sel && st.sel.type === 'block' && st.sel.ids.length > 1) { panelBody = this._panelMulti(st.sel.ids); panelTitle = st.sel.ids.length + ' selected' }
    else if (st.sel && st.sel.type === 'block') { const b = bmap[st.sel.ids[0]]; panelBody = b ? this._panelBlock(b) : this._panelEmpty(); panelTitle = b ? (b.variant === 'hub' ? 'Hub' : b.variant === 'text' ? 'Text' : b.variant === 'container' ? 'Container' : 'Block') : 'Inspector' }
    else if (st.sel && st.sel.type === 'conn') { const c = st.conns.find((x) => x.id === st.sel.id); panelBody = c ? this._panelConn(c) : this._panelEmpty(); panelTitle = 'Connector' }
    else { panelBody = this._panelEmpty(); panelTitle = 'Inspector' }

    const tbtn = (icon, label, onClick) => h('button', { onClick, style: { display: 'flex', alignItems: 'center', gap: 9, width: '100%', cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', borderRadius: 8, padding: '9px 11px', color: 'var(--text-primary)', font: '600 12px/1 var(--font-ui)', textAlign: 'left' } }, h('span', { style: { color: 'var(--accent)' } }, h(Icon, { name: icon, size: 15 })), label)
    const hbtn = (icon, onClick, title, disabled) => h('button', { onClick: disabled ? undefined : onClick, title, disabled: !!disabled, style: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--surface-raised)', color: 'var(--text-secondary)', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.4 : 1 } }, h(Icon, { name: icon, size: 16 }))

    const saveLabel = st.saveState === 'saving' ? 'saving…' : st.saveState === 'dirty' ? 'unsaved' : 'saved'
    const saveColor = st.saveState === 'dirty' ? 'var(--warning, #e3b341)' : 'var(--text-muted)'

    return h('div', { 'data-theme': dark ? 'dark' : undefined, style: { position: 'relative', width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', background: canvasBg, color: 'var(--text-primary)', ...themeVars, '--accent': dark ? '#4f97df' : '#2f6fd0' } },
      // header
      h('div', { style: { height: 52, flex: 'none', display: 'flex', alignItems: 'center', gap: 11, padding: '0 18px', background: 'var(--surface-app)', borderBottom: '1px solid var(--border-default)' } },
        hbtn('arrow-left', () => this.props.navigate(st.design ? `/projects/${st.design.project_id}` : '/'), 'Back to project'),
        h('span', { style: { color: 'var(--term-prompt, #3fb950)', font: '700 16px/1 var(--font-mono)' } }, '❯'),
        h('span', { style: { font: '600 14px/1 var(--font-ui)', letterSpacing: '-.01em', color: 'var(--text-strong)' } }, 'Schematic Studio'),
        h('input', {
          value: st.name,
          onChange: (e) => { this.setState({ name: e.target.value }); this._dirty() },
          spellCheck: false,
          'aria-label': 'Design name',
          style: { font: '500 11px/1 var(--font-mono)', color: 'var(--text-muted)', background: 'transparent', border: '1px solid transparent', borderRadius: 6, padding: '6px 8px', outline: 'none', width: 220 },
        }),
        h('div', { style: { flex: 1 } }),
        h('select', {
          value: st.brandId == null ? '' : String(st.brandId),
          onChange: (e) => {
            const brandId = e.target.value === '' ? null : Number(e.target.value)
            const row = st.brands.find((x) => x.id === brandId)
            if (row) ensureBrandFonts(row.config)
            this.setState({ brandId })
            this._dirty()
          },
          title: 'Brand — manage themes in the Branding section',
          'aria-label': 'Brand',
          style: { width: 'auto', font: '500 11px/1.2 var(--font-mono)', color: 'var(--text-secondary)', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', borderRadius: 8, padding: '7px 9px', outline: 'none', maxWidth: 170 },
        },
          h('option', { value: '' }, 'Studio default'),
          st.brands.map((b) => h('option', { key: b.id, value: String(b.id) }, b.name))
        ),
        h('span', { style: { font: '400 11px/1.4 var(--font-ui)', color: 'var(--text-muted)' } }, st.blocks.length + ' blocks · ' + st.conns.length + ' links'),
        h('span', { style: { font: '500 11px/1 var(--font-mono)', color: saveColor } }, saveLabel),
        h('div', { style: { width: 1, height: 20, background: 'var(--border-default)', margin: '0 4px' } }),
        hbtn('undo-2', this._undo, 'Undo  (⌘Z)', !this._history.canUndo() || this._locked()),
        hbtn('redo-2', this._redo, 'Redo  (⇧⌘Z)', !this._history.canRedo() || this._locked()),
        hbtn('save', this._save, 'Save  (⌘S)'),
        hbtn('link', () => this.setState({ linkOpen: true }), 'Share link'),
        hbtn('history', this._openHistory, 'Version history', st.agentBusy || st.agentAwaiting),
        hbtn('braces', () => this._openStudio(), 'Studio · edit JSON'),
        hbtn('download', () => this._downloadJSON(), 'Download JSON'),
        hbtn('upload', () => this._fileInput && this._fileInput.click(), 'Upload JSON'),
        hbtn('image', () => this._openShare(), 'Share as PNG'),
        hbtn('settings', () => this.setState({ settingsOpen: true }), 'Settings')
      ),
      // body
      h('div', { style: { flex: 1, display: 'flex', minHeight: 0 } },
        // toolbar
        h('div', { className: 'stx', style: { width: 176, flex: 'none', background: 'var(--surface-panel)', borderRight: '1px solid var(--border-default)', padding: 16, display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' } },
          this._L('Add'),
          tbtn('box', 'Block', () => this._add('block')),
          tbtn('pin', 'Hub', () => this._add('hub')),
          tbtn('type', 'Text', () => this._add('text')),
          tbtn('zap', 'Icon', () => this._add('icon')),
          tbtn('frame', 'Container', () => this._add('container')),
          this._L('Tidy', true),
          tbtn('layout-grid', 'Align', this._autoLayout),
          h('div', { style: { marginTop: 'auto', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 9 } },
            h('div', { style: { font: '400 11px/1.5 var(--font-ui)', color: 'var(--text-muted)' } }, 'Drag a port ● to connect. Drag a ◆ endpoint onto another node to re-attach. Del removes the selection.'),
            h('div', { style: { font: '400 11px/1.5 var(--font-ui)', color: 'var(--text-muted)' } }, 'Scroll to pan · ⌘/Ctrl-scroll or + / − to zoom · Shift-drag to pan · F to fit'))
        ),
        // canvas
        h('div', { ref: this._setCanvas, onPointerDown: this._canvasDown,
          style: { position: 'relative', flex: 1, overflow: 'hidden', background: canvasBg,
            backgroundImage: showGrid ? ('radial-gradient(' + dot + ' 1.7px, transparent 1.7px)') : 'none',
            backgroundSize: (24 * view.zoom) + 'px ' + (24 * view.zoom) + 'px', backgroundPosition: view.panX + 'px ' + view.panY + 'px',
            cursor: (this._drag && this._drag.mode === 'pan') ? 'grabbing' : ((this._drag && (this._drag.mode === 'connect' || this._drag.mode === 'reconnect')) ? 'crosshair' : (this._space ? 'grab' : 'default')) } },
          h('div', { style: { position: 'absolute', left: 0, top: 0, transform: 'translate(' + view.panX + 'px,' + view.panY + 'px) scale(' + view.zoom + ')', transformOrigin: '0 0', pointerEvents: (st.agentBusy || st.previewRev) ? 'none' : 'auto' } },
            h('svg', { style: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, pointerEvents: 'none', overflow: 'visible' } }, svgKids),
            st.blocks.map((b) => h(React.Fragment, { key: b.id }, this._renderBlock(b), (b.variant !== 'container' && showPortsFor(b)) ? this._renderPorts(b) : null, (st.sel && st.sel.type === 'block' && st.sel.ids.length === 1 && st.sel.ids[0] === b.id) ? this._renderHandles(b) : null)),
            connHandles,
            (this._drag && this._drag.mode === 'marquee') && h('div', {
              style: {
                position: 'absolute',
                left: Math.min(this._drag.sx, this._drag.cur.x),
                top: Math.min(this._drag.sy, this._drag.cur.y),
                width: Math.abs(this._drag.cur.x - this._drag.sx),
                height: Math.abs(this._drag.cur.y - this._drag.sy),
                border: '1px dashed var(--accent)',
                background: 'color-mix(in srgb, var(--accent) 8%, transparent)',
                pointerEvents: 'none', zIndex: 30,
              },
            }),
            (this._guides && this._guides.length > 0) && h('svg', { style: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'visible', pointerEvents: 'none', zIndex: 31 } },
              this._guides.map((g, i) => g.axis === 'v'
                ? h('line', { key: i, x1: g.x, y1: g.y1, x2: g.x, y2: g.y2, stroke: 'var(--accent)', strokeWidth: 1 / view.zoom, strokeDasharray: `${4 / view.zoom} ${3 / view.zoom}` })
                : h('line', { key: i, x1: g.x1, y1: g.y, x2: g.x2, y2: g.y, stroke: 'var(--accent)', strokeWidth: 1 / view.zoom, strokeDasharray: `${4 / view.zoom} ${3 / view.zoom}` })))
          ),
          this._renderZoomBar(view),
          this._renderAgentLog(),
          this._renderPreviewBanner(),
          this._renderExternalBanner()
        ),
        // inspector
        h('div', { className: 'stx', style: { width: 288, flex: 'none', background: 'var(--surface-panel)', borderLeft: '1px solid var(--border-default)', display: 'flex', flexDirection: 'column', overflowY: 'auto' } },
          h('div', { style: { height: 44, flex: 'none', display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px', borderBottom: '1px solid var(--border-default)' } },
            h('span', { style: { font: '700 11px/1 var(--font-mono)', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--text-secondary)' } }, panelTitle)),
          h('div', { style: { padding: 16 } }, panelBody)
        )
      ),
      this._renderAgentBar(),
      st.linkOpen ? this._renderLinkShare() : null,
      st.mcpOpen ? this._renderMcpHelp() : null,
      st.historyOpen ? this._renderHistory() : null,
      st.settingsOpen ? this._renderSettings() : null,
      st.studioOpen ? this._renderStudio() : null,
      st.shareOpen ? this._renderShare() : null,
      h('input', { type: 'file', accept: 'application/json,.json', ref: (el) => this._fileInput = el, onChange: this._onFilePicked, style: { display: 'none' } })
    )
  }
}

export default function Editor() {
  const { id } = useParams()
  const navigate = useNavigate()
  return <SchematicEditor key={id} designId={id} navigate={navigate} />
}
