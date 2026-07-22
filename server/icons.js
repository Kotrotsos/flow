// Icon catalog search — one lookup shared by the design agent's find_icons
// tool and the MCP list_icons tool. Sets: 'lucide' (built-in line icons,
// tinted by element color) and 'azure' (full-color Azure service icons built
// by scripts/build-iconsets.mjs).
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

let azureCatalog = null
function azure() {
  if (azureCatalog) return azureCatalog
  try {
    azureCatalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'iconsets', 'azure', 'manifest.json'), 'utf8'))
  } catch {
    azureCatalog = []
  }
  return azureCatalog
}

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
  if (!set || set === 'azure') {
    for (const e of azure()) {
      if (e.name.includes(q) || e.title.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)) {
        out.push({ set: 'azure', name: e.name, title: e.title, category: e.category })
        if (out.length >= CAP) break
      }
    }
  }
  return out.slice(0, CAP)
}
