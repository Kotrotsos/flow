# Schematic Studio Editor

## Overview

The full-viewport diagram editor at `/designs/:id` — a faithful port of the
"Schematic Studio" design (Caret terminal design system). Layout: header bar,
left toolbar (Add: Block / Hub / Text / Icon / Container), infinite pan/zoom
canvas, right inspector panel, bottom design-agent bar.

## Document model

A design is `{ blocks: [], conns: [] }`.

Connector:

```json
{
  "id": "c1",
  "from": { "block": "b1", "side": "right", "port": 1 },
  "to":   { "block": "b2", "side": "left",  "port": 1 },
  "route": "tight",          // tight | racetrack | straight
  "radius": 12,               // tight: corner radius 0-40
  "arrow": "end",            // none | end | both
  "color": "#8b93a1",
  "width": 2,                 // 1-5, step 0.5 (renderer falls back to 2)
  "dash": "dashed",          // solid | dashed | dotted
  "midT": 0.5,                // tight: draggable waypoint position (0.04-0.96)
  "h0": {"dx","dy"}, "h1": {...}, // racetrack: bezier handle offsets
  "waypoints": [{"x","y"}]   // racetrack: catmull-rom nodes (replaces h0/h1)
}
```

Blocks: see spec 05 (elements) and 06 (containers).

## Ports & connecting

- Every non-text, non-container element has 3 ports per side at 1/4, 1/2,
  3/4 (ports 0/1/2), shown on hover/selection.
- Drag from a port → rubber-band line → drop on another element's port to
  create a connector (defaults: tight, dashed, arrow end, brand connector
  color/width).
- Selecting a connector shows endpoint diamonds (drag to re-attach either
  end), plus route-specific handles: tight → one mid waypoint dot;
  racetrack → two bezier handles, or draggable nodes when waypoints exist
  (double-click a node to remove; Add/Remove node buttons in inspector).

## Routing

- **tight**: orthogonal with rounded corners (radius control), 24px escape
  stub from each port, midT waypoint for parallel-facing ports.
- **racetrack**: cubic bezier (default control points along port normals,
  distance `max(90, 0.62·distance)`), or catmull-rom through explicit
  waypoints.
- **straight**: direct line.
- Dash rendering: `dashFor(dash, w)` — dashed `w*3.6 w*3.4`, dotted
  `0.1 max(4, w*3)` with round caps (dots).
- Arrowheads: triangle sized `(6 + width*1.5) * brand.arrowScale`.

## Canvas & view

- Pan: scroll, Shift-drag, middle-drag, or Space-drag. Zoom: ⌘/Ctrl-scroll
  or `+`/`−` (0.3–2.5×). `0` resets, `F`/`1` fits content. Zoom bar bottom
  right (−, %, +, fit).
- Dot grid background (toggle in Settings), scales with zoom.
- Blocks drag freely (Snap-to-grid setting: 12px). Corner resize handles on
  selection (min 120×44; text 70×28).

## Editing

- Click block/connector → inspector panel (see specs 05–08 for controls).
- Multi-select: marquee on empty canvas, shift-click to toggle, group drag
  with smart snap guides, align/distribute panel, arrow-key nudge (spec 14).
- Every mutation is undoable: ⌘/Ctrl-Z / ⌘/Ctrl-Shift-Z, header buttons
  (spec 13).
- Backspace/Delete removes the selection (block deletion removes attached
  connectors). ⌘/Ctrl-D duplicates the selection (+24px offset). Esc cancels
  a drag.
- Toolbar Tidy → Align snaps near-aligned blocks into exact rows/columns (spec 15).
- Design name is editable inline in the header (mono filename style).
- Save: header button or ⌘/Ctrl-S → `PUT /api/designs/:id` with
  `{ name, brandId, data }`. Save state indicator: saved / unsaved / saving.
  Dirty tracking only fires on actual mutations (zero-distance clicks don't
  mark dirty).

## Header tools

- Back to project, brand selector (see spec 07), blocks·links counter, save
  state, then: Undo/Redo (spec 13), Save, **Studio** (raw JSON editor modal —
  edit/apply the whole document; validates blocks[]/conns[]), **Download
  JSON**, **Upload JSON**, **Share as PNG**, **Share link** (spec 17),
  **Version history** (spec 16), **Settings**.
- Share as PNG: renders the diagram to canvas at 2× (connectors + arrows from
  data; blocks from computed DOM styles so brand/typography are exact;
  containers drawn from data), optional transparent background, downloads
  `<name>.png`.
- Settings modal: Theme (Dark/Light — global app chrome; canvas follows the
  brand when one is set), Show grid, Snap to grid, Align tolerance (spec 15).
  Grid/snap/tolerance persist in localStorage `schematic-studio:settings`.

## Code

`client/src/pages/Editor.jsx` (single class component `SchematicEditor`),
`client/src/brand.js` (style resolution), `client/src/icons.jsx`.
