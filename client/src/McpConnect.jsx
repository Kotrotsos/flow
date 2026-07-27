import { useState } from 'react'
import { Icon } from './icons.jsx'

// "Connect Claude via MCP" dialog — reachable from the global header on every
// page and from the editor's empty-state Agent access section. Self-contained:
// reads the server origin and the signed-in user's token itself.
export function McpConnectDialog({ onClose }) {
  const [copied, setCopied] = useState('')
  const origin = location.origin
  const token = localStorage.getItem('flow.token') || '<token>'
  const cmd = `claude mcp add --transport http flow ${origin}/mcp --header "Authorization: Bearer ${token}"`
  const json = JSON.stringify({ mcpServers: { flow: { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)

  function copy(text, key) {
    navigator.clipboard.writeText(text).catch(() => {})
    setCopied(key)
    setTimeout(() => setCopied(''), 1500)
  }

  const codeBox = (text, key) => (
    <div style={{ position: 'relative', marginTop: 8 }}>
      <pre style={{ margin: 0, background: 'var(--term-bg, #0e1116)', color: 'var(--term-fg, #c9d1de)', border: '1px solid var(--border-default)', borderRadius: 9, padding: '12px 90px 12px 14px', font: '500 11px/1.6 var(--font-mono)', whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 150, overflowY: 'auto' }}>{text}</pre>
      <button onClick={() => copy(text, key)} style={{ position: 'absolute', top: 8, right: 8, cursor: 'pointer', background: 'var(--surface-raised)', border: '1px solid var(--border-default)', color: copied === key ? 'var(--success, #3fb950)' : 'var(--text-secondary)', borderRadius: 7, padding: '6px 11px', font: '600 11px/1 var(--font-ui)' }}>{copied === key ? 'Copied' : 'Copy'}</button>
    </div>
  )
  const hd = (t) => <div style={{ font: '700 10px/1 var(--font-mono)', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--text-muted)', margin: '18px 0 4px' }}>{t}</div>
  const body = (t) => <div style={{ font: '400 12.5px/1.55 var(--font-ui)', color: 'var(--text-secondary)' }}>{t}</div>

  return (
    <div onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(4,7,12,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 620, maxWidth: '94vw', maxHeight: '86vh', background: 'var(--surface-panel)', border: '1px solid var(--border-strong)', borderRadius: 12, boxShadow: 'var(--shadow-lg)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-app)', flex: 'none' }}>
          <span style={{ color: 'var(--accent)', display: 'flex' }}><Icon name="square-terminal" size={16} /></span>
          <span style={{ font: '600 14px/1 var(--font-ui)', color: 'var(--text-strong)', flex: 1 }}>Connect Claude via MCP</span>
          <button onClick={onClose} title="Close" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}><Icon name="x" size={18} /></button>
        </div>
        <div style={{ padding: '4px 20px 20px', overflowY: 'auto' }}>
          {hd('What it is')}
          {body('Flow speaks the Model Context Protocol. Any MCP client — Claude Code, Claude Desktop, your own agents — can list projects, create and edit designs, search the icon catalogs, run the design agent on a brief, tidy layouts, and publish share links. The commands below are pre-filled with this server and your personal access token.')}
          {hd('Claude Code — one command')}
          {codeBox(cmd, 'mcp-cmd')}
          {body('Run it in any terminal. New Claude Code sessions get the flow tools automatically.')}
          {hd('Claude Desktop — settings › connectors › edit config')}
          {codeBox(json, 'mcp-json')}
          {hd('Then just ask Claude')}
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, font: '400 12.5px/1.7 var(--font-ui)', color: 'var(--text-secondary)' }}>
            <li>“Create a design in Flow of our payment pipeline and share it.”</li>
            <li>“Generate an Azure architecture diagram in Flow: Front Door, App Service, SQL.”</li>
            <li>“Tidy up design 14 and give me the share link.”</li>
          </ul>
          <div style={{ marginTop: 16, font: '400 11px/1.5 var(--font-ui)', color: 'var(--text-muted)', borderTop: '1px solid var(--border-default)', paddingTop: 12 }}>
            The token is your login for the API — treat it like a password. It expires after 30 days; reopen this dialog for a fresh command.
          </div>
        </div>
      </div>
    </div>
  )
}
