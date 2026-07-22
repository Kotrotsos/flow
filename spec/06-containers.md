# Containers (Grouping Frames)

## Overview

A container is a large, empty shape drawn **behind** every other element to
visually group them — a system boundary, a pipeline stage, a lane. It is
transparent inside; only its outline and its label respond to the pointer,
so grouped elements stay fully interactive.

## Fields

```json
{
  "id": "g1",
  "variant": "container",
  "x": 0, "y": 0, "w": 420, "h": 300,      // defaults 420×300
  "shape": "rect",          // rect | circle (ellipse fitting w×h)
  "color": "#8b93a1",       // stroke + label color (brand palette)
  "title": "GROUP",          // the label; empty = no label
  "labelPos": "tl",          // rect: tl | tr | bl | br — circle: top | bottom
  "labelInside": true,        // inside or outside the outline
  "dash": "dashed",          // solid | dashed | dotted
  "lineWidth": 1.5,           // 1–4, step 0.5
  "tint": false,              // faint fill: 5% of color
  "spin": "none"             // circle only: none | cw | ccw
}
```

## Behavior

- **Z-order**: always rendered at `zIndex 1`, beneath blocks/hubs/text
  (zIndex ≥ 2). PNG export draws containers first.
- **Hit model**: the wrapper is `pointerEvents: none`. An invisible 14px-wide
  SVG stroke along the outline (`pointerEvents: 'stroke'`) and the label are
  the only interactive surfaces — drag either to move; clicking inside the
  frame hits whatever block is there, or pans the canvas. Corner resize
  handles appear when selected.
- **No ports**: containers never show connection ports; connectors should not
  attach to them (agent is instructed accordingly).
- **Label**: brand typography (small mono, uppercase per brand) in the
  container color; honors per-element `font` / `weight` / `italic`.
  Rectangle: any corner, inside (10/6px margin) or outside (above/below the
  edge). Circle: horizontally centered, top or bottom, inside or outside.
- **Turn arrow** (circle only): a filled triangle on the stroke at the
  3-o'clock point, tangent to the circle — pointing down for `cw`, up for
  `ccw` — sized `(6 + lineWidth*2) * brand.arrowScale`. Depicts direction of
  rotation for cyclic diagrams.
- **Selection**: accent ring on the bounding box + corner handles; ring uses
  the shape's border radius (50% for circles).

## Inspector controls

Shape (Rectangle/Circle), Label position (TL/TR/BL/BR or Top/Bottom),
Inside/Outside, Line (Solid/Dashed/Dotted), Weight slider, Faint fill
toggle, Turn arrow (circle: None/Clockwise/Counter), plus the shared Title,
Font/Weight/Italic, and Color controls.

## Verification interplay

Containers are exempt from overlap, crowding, alignment, and island checks
(they are supposed to overlap blocks). They count as valid variants and must
still have valid geometry. See spec 10.

## Agent interplay

The design agent knows the container format and is instructed to use ~40px
padding around grouped blocks and never attach connectors to containers.

## Code

`client/src/pages/Editor.jsx` (container branch of `_renderBlock`,
`_panelBlock` container section, `_renderPNG` container pass),
`server/verify.js` (exemptions), `server/agent.js` (format spec +
normalization defaults).
