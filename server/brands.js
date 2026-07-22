// Preset brands seeded into the brands table on first boot.
// Config shape (mirrored by client/src/brand.js):
//   fontTitle, fontBody          — family keys from the curated font list
//   titleSize, bodySize          — px
//   titleUppercase               — bool
//   canvasBg, canvasDot          — canvas colors
//   palette                      — 7 swatches offered in the inspector
//   blockBase                    — base surface color blocks are built on
//   blockText, blockSubText      — title / description colors
//   fill                         — 'tint' | 'solid' | 'transparent'
//   tintPct                      — % of block color mixed into blockBase
//   radius, border, borderWidth  — block shape
//   shadow, shadowColor, shadowBlur — shadowColor 'auto' = glow in block color
//   connWidth, connDash, connColor, arrowScale — connector defaults

export const presetBrands = [
  {
    name: 'Caret Dark',
    config: {
      fontTitle: 'JetBrains Mono', fontBody: 'System',
      titleSize: 11, bodySize: 11.5, titleUppercase: true,
      canvasBg: '#0e1116', canvasDot: 'rgba(255,255,255,0.11)',
      palette: ['#4f97df', '#3fb950', '#e3b341', '#db6d5a', '#d08bf0', '#5fd0d8', '#8b93a1'],
      blockBase: '#23262e', blockText: '#e6e9ef', blockSubText: '#8b93a1',
      fill: 'tint', tintPct: 10,
      radius: 10, border: true, borderWidth: 1,
      shadow: false, shadowColor: 'rgba(0,0,0,0.45)', shadowBlur: 14,
      connWidth: 2, connDash: 'dashed', connColor: '#8b93a1', arrowScale: 1,
    },
  },
  {
    name: 'Caret Light',
    config: {
      fontTitle: 'JetBrains Mono', fontBody: 'System',
      titleSize: 11, bodySize: 11.5, titleUppercase: true,
      canvasBg: '#e9edf3', canvasDot: 'rgba(20,27,45,0.12)',
      palette: ['#2a82d6', '#239a3f', '#c9820a', '#c65445', '#9a44c7', '#147a8c', '#6b7280'],
      blockBase: '#f6f8fa', blockText: '#20242b', blockSubText: '#6b7280',
      fill: 'tint', tintPct: 10,
      radius: 10, border: true, borderWidth: 1,
      shadow: false, shadowColor: 'rgba(20,27,45,0.12)', shadowBlur: 12,
      connWidth: 2, connDash: 'dashed', connColor: '#6b7280', arrowScale: 1,
    },
  },
  {
    name: 'Blueprint',
    config: {
      fontTitle: 'Space Mono', fontBody: 'IBM Plex Sans',
      titleSize: 11, bodySize: 11.5, titleUppercase: true,
      canvasBg: '#123a63', canvasDot: 'rgba(255,255,255,0.16)',
      palette: ['#eaf2fb', '#ffd166', '#7fd4ff', '#a9ffcb', '#ffa3a3', '#d0bfff', '#cfe0f4'],
      blockBase: '#123a63', blockText: '#eaf2fb', blockSubText: '#a9c4e0',
      fill: 'transparent', tintPct: 0,
      radius: 2, border: true, borderWidth: 1.5,
      shadow: false, shadowColor: 'rgba(0,0,0,0.3)', shadowBlur: 10,
      connWidth: 1.5, connDash: 'solid', connColor: '#cfe0f4', arrowScale: 0.9,
    },
  },
  {
    name: 'Neon',
    config: {
      fontTitle: 'Space Grotesk', fontBody: 'Space Grotesk',
      titleSize: 12, bodySize: 11.5, titleUppercase: false,
      canvasBg: '#0a0b12', canvasDot: 'rgba(255,255,255,0.08)',
      palette: ['#00e5ff', '#ff2ec4', '#c6ff00', '#ff9f1c', '#8b5cf6', '#00ffa3', '#94a3b8'],
      blockBase: '#12141f', blockText: '#f5f7ff', blockSubText: '#8e96b3',
      fill: 'tint', tintPct: 16,
      radius: 14, border: true, borderWidth: 1.5,
      shadow: true, shadowColor: 'auto', shadowBlur: 22,
      connWidth: 2.5, connDash: 'solid', connColor: '#94a3b8', arrowScale: 1.2,
    },
  },
  {
    name: 'Paper',
    config: {
      fontTitle: 'Inter', fontBody: 'Inter',
      titleSize: 12, bodySize: 11.5, titleUppercase: false,
      canvasBg: '#faf9f6', canvasDot: 'rgba(26,26,26,0.10)',
      palette: ['#3b82f6', '#16a34a', '#d97706', '#dc2626', '#9333ea', '#0891b2', '#525252'],
      blockBase: '#ffffff', blockText: '#1a1a1a', blockSubText: '#6b6b6b',
      fill: 'solid', tintPct: 0,
      radius: 8, border: true, borderWidth: 1,
      shadow: true, shadowColor: 'rgba(20,20,20,0.08)', shadowBlur: 10,
      connWidth: 1.5, connDash: 'solid', connColor: '#525252', arrowScale: 1,
    },
  },
]
