// Icon catalog search — one lookup shared by the design agent's find_icons
// tool and the MCP list_icons tool. Sets: 'lucide' (built-in line icons,
// tinted by element color), 'azure' (full-color Azure service icons built
// by scripts/build-iconsets.mjs) and 'brand' (workspace logos, committed
// directly to server/iconsets/brand/).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const LUCIDE_ICONS = [
  'cpu', 'wrench', 'square-terminal', 'corner-down-left', 'database', 'server',
  'cloud', 'git-branch', 'box', 'layers', 'code', 'terminal', 'brain',
  'message-square', 'zap', 'file-text', 'check', 'lock', 'pin', 'arrow-right',
  'folder', 'globe',
]

const catalogs = new Map()
function catalog(set) {
  if (catalogs.has(set)) return catalogs.get(set)
  let entries
  try {
    entries = JSON.parse(fs.readFileSync(path.join(__dirname, 'iconsets', set, 'manifest.json'), 'utf8'))
  } catch {
    entries = []
  }
  catalogs.set(set, entries)
  return entries
}

const SVG_SETS = ['azure', 'brand']
const CAP = 40

export function searchIcons(query, set) {
  const q = String(query || '').toLowerCase().trim()
  if (!q) return []
  const out = []
  if (!set || set === 'lucide') {
    for (const name of LUCIDE_ICONS) {
      if (name.includes(q)) out.push({ set: 'lucide', name, title: name })
    }
  }
  for (const s of SVG_SETS) {
    if (set && set !== s) continue
    for (const e of catalog(s)) {
      if (e.name.includes(q) || e.title.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)) {
        out.push({ set: s, name: e.name, title: e.title, category: e.category })
        if (out.length >= CAP) break
      }
    }
  }
  return out.slice(0, CAP)
}
