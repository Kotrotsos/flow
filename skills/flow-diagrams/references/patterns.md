# Layout patterns

Design on a grid first, then write coordinates. The verifier flags rows and
columns that are a few pixels off — exact alignment is cheaper than fixing it.

## The grid

- Standard blocks are 190×62. Use a **column pitch of 270–300px** (≥80px of
  horizontal gap) and a **row pitch of 120–140px**.
- Align block *edges*, not centers: same `y` for every block in a row, same
  `x` for every block in a column. Center a 300-wide hub over a 190-wide
  block by offsetting its x by −55.
- Main flow direction: **left→right** for pipelines and request flows,
  **top→bottom** for layered architectures (client / app / data tiers).
- 8–15 blocks per diagram. More than that: split into one design per
  subsystem inside the same project, or push detail into `desc` fields.

## Connectors

- Adjacent blocks in the flow: `route: "tight"`, `arrow: "end"`, exit `right`
  → enter `left` (or `bottom` → `top` for vertical flows), `port: 1`.
- **Feedback / return edges**: `route: "racetrack"` from a different port so
  the return arc doesn't overlap the forward edge — e.g. forward
  `right(1)→left(1)`, return `bottom(1)→bottom(1)`.
- Fan-out from one block: spread across ports `0/1/2` of the same side.
- Secondary/optional paths: `dash: "dashed"`, gray. Data-return paths:
  `arrow: "both"` or a second dashed edge.
- Edge labels: `text` block with `bg: "canvas"` at the connector midpoint,
  `fontSize` 10–11. Number them (`"1. resolve"`, `"2. fetch"`) to narrate a
  request flow.

## Grouping

- `container` (rect, `dash: "dashed"`, `labelPos: "tl"`) around each tier,
  zone, or deployment boundary. Pad ~30px on every side; keep container
  edges off blocks and connectors.
- `tint: true` for at most one or two emphasis zones per diagram.
- Circular flows (agent loops): `container` with `shape: "circle"` and
  `spin: "cw"`, blocks placed at compass points inside.

## Watermark (brand logo)

Default for every **new** design when the workspace has a `brand` iconset:

```json
{ "id": "logo", "variant": "icon", "iconSet": "brand", "icon": "<mark slug>",
  "x": <bboxRight - 52>, "y": <bboxTop - 90>, "w": 52, "h": 52 }
```

Top-right, ~40px clear of the topmost content (52-high icon at bboxTop − 90).
Prefer the square *mark* slug over a wide wordmark — wordmarks letterbox
inside the square icon frame. It's an ordinary block: mention the user can
move or delete it, and don't re-add it to a design where it was deleted.

## Recipes by diagram type

- **System overview**: containers per tier, blocks colored by role (see
  codebase-to-diagram.md), hub for a shared bus/gateway, stores at the
  bottom in green/cyan.
- **Request flow**: single left→right chain, numbered canvas-bg edge labels,
  actors as `icon` blocks (gray `globe`/`message-square`) at the far left.
- **Cloud deployment**: `azure` icons in `icon` blocks with a `text` label
  underneath (icon-plus-label pattern), containers for resource groups /
  VNets; resolve every slug via `list_icons`.
- **AI/agent concepts**: start from the closest template (`agent-loop`,
  `rag`, `react-loop`, `routing`...) via `get_template`, then adapt names.

## Brands (themes)

`list_brands` and pass `brandId` on create when the user has a house theme;
otherwise omit it for the studio default. Brands set canvas colors, fonts and
connector defaults — don't fight them with per-element `font`/`weight`
overrides unless the user asks.
