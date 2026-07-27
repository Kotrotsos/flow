# Troubleshooting

## Verifier codes → fixes

`verify_design` returns `{ ok, issues }`; `ok` is false while any
severity-`error` issue remains. Fix errors always; fix warnings unless
deliberate.

| code | severity | fix |
| --- | --- | --- |
| `empty` | error | add blocks before anything else |
| `block-no-id` / `dup-id` | error | unique string ids (`b1`, `b2`...) |
| `bad-variant` | error | one of block/hub/text/icon/container |
| `bad-geometry` | error | numeric x/y/w/h, w and h > 0 |
| `conn-no-id` / `dup-conn-id` | error | unique conn ids (`c1`, `c2`...) |
| `dangling-conn` | error | endpoint references a missing block id |
| `bad-side` / `bad-port` | error | side top/right/bottom/left, port 0/1/2 |
| `overlap` | error | blocks intersect — respace to the grid pitch |
| `crowded` | warning | < 20px apart — widen the gap |
| `conn-to-text` | warning | attach connectors to blocks/hubs, not labels |
| `self-loop` | warning | usually a wrong endpoint; if intentional, keep |
| `text-on-block` | warning | move the label off the block face |
| `misaligned-row` / `misaligned-col` | warning | equalize y (rows) / x (cols); `auto_layout` snaps near-misses in one call |
| `port-collision` | warning | two conns share block+side+port — move one to port 0/2 |
| `conn-through-block` | warning | reroute via other sides/ports, or move the block out of the path |
| `label-needs-bg` | warning | edge label on a line: set `bg: "canvas"` |
| `island` | warning | connect the block or drop it (watermark logo icons are exempt from good taste here — leave them unconnected) |

Prefer one `update_design` fixing every issue over one call per issue, then
re-verify. `auto_layout` handles the misaligned-* family wholesale but
touches nothing else.

## API errors

- **401** — token expired (30-day TTL) or wrong: re-login via
  `POST /api/auth/login`, or ask the user for a fresh token from the
  editor's "Agent access" dialog.
- **`data must be { blocks: [], conns: [] }`** — both keys, both arrays,
  every block with id/x/y/w/h. Send the *complete* design each time:
  `update_design` replaces `data` wholesale, it does not merge.
- **Rate limit (mcp-window)** — default 60 mutating calls per rolling 30
  min. Batch edits; if it still bites, wait it out or ask an admin to raise
  the per-user limit on the Admin page.
- **Rate limit (agent)** — `generate_design` is capped separately (2/min,
  10/day): it spends the server's Anthropic budget. Author JSON yourself
  instead.
- **`generate_design` looks like a hang** — it blocks the MCP call for its
  entire server-side model loop (often minutes) with zero output until done.
  Never call it as part of a codebase-diagram task; if you must use it, warn
  the user it will be silent for a while first.
- **Colors changed after saving** — non-palette colors normalize to the
  nearest of the 7 studio colors. Only use palette hexes (format.md).

## Editor sync

- Open editors poll every few seconds and auto-reload external saves when
  the canvas has no unsaved edits; with unsaved edits the user gets a
  "changed outside this editor" banner instead. If the user says they can't
  see your change, they're likely mid-edit — ask them to save or reload.
- You and the user share one document with last-write-wins semantics:
  `get_design` immediately before every `update_design`, or you'll silently
  revert their latest visual tweaks. Every save is revision-tracked, so
  mistakes are recoverable from version history (editor → History).

## Icons

- Unknown slug renders as an empty square in the editor and nothing in SVG
  export. Slugs come from `list_icons`, never from memory.
- A wide wordmark logo letterboxes inside the square icon frame — prefer the
  square mark variant for watermarks; use the wordmark only in wide `icon`
  blocks (e.g. w 190, h 30).
