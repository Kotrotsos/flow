import {
  ArrowLeft,
  ArrowRight,
  Box,
  Braces,
  Brain,
  Check,
  Cloud,
  Code,
  Copy,
  CornerDownLeft,
  Cpu,
  Database,
  Download,
  FileText,
  Folder,
  Frame,
  GitBranch,
  Globe,
  History,
  Image,
  Layers,
  LayoutGrid,
  Link,
  Lock,
  Maximize,
  MessageSquare,
  Minus,
  MousePointer2,
  Move,
  Pin,
  Plus,
  Save,
  Server,
  Settings,
  SquareTerminal,
  Terminal,
  Type,
  Undo2,
  Redo2,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react'

export const ICON_MAP = {
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  box: Box,
  braces: Braces,
  brain: Brain,
  check: Check,
  cloud: Cloud,
  code: Code,
  copy: Copy,
  'corner-down-left': CornerDownLeft,
  cpu: Cpu,
  database: Database,
  download: Download,
  'file-text': FileText,
  folder: Folder,
  frame: Frame,
  'git-branch': GitBranch,
  globe: Globe,
  history: History,
  image: Image,
  layers: Layers,
  'layout-grid': LayoutGrid,
  link: Link,
  lock: Lock,
  maximize: Maximize,
  'message-square': MessageSquare,
  minus: Minus,
  'mouse-pointer-2': MousePointer2,
  move: Move,
  pin: Pin,
  plus: Plus,
  save: Save,
  server: Server,
  settings: Settings,
  'square-terminal': SquareTerminal,
  terminal: Terminal,
  type: Type,
  'undo-2': Undo2,
  'redo-2': Redo2,
  upload: Upload,
  wrench: Wrench,
  x: X,
  zap: Zap,
}

// Icons available in the block inspector's icon grid (same set as the design).
export const BLOCK_ICONS = [
  'cpu', 'wrench', 'square-terminal', 'corner-down-left', 'database', 'server',
  'cloud', 'git-branch', 'box', 'layers', 'code', 'terminal', 'brain',
  'message-square', 'zap', 'file-text', 'check', 'lock', 'pin', 'arrow-right',
  'folder', 'globe',
]

export function Icon({ name, size = 15, color, set }) {
  if (set && set !== 'lucide' && name) {
    return (
      <span className="dcic" style={{ width: size, height: size, flex: 'none', display: 'inline-flex' }}>
        <img
          src={`/iconsets/${encodeURIComponent(set)}/${encodeURIComponent(name)}.svg`}
          width="100%" height="100%" draggable={false} alt=""
          style={{ display: 'block' }}
        />
      </span>
    )
  }
  const Cmp = ICON_MAP[name]
  return (
    <span
      className="dcic"
      style={{ width: size, height: size, flex: 'none', color: color || 'currentColor' }}
    >
      {Cmp ? <Cmp width="100%" height="100%" /> : null}
    </span>
  )
}
