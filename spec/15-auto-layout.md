# Auto-align

## Overview

One-click "square things up": blocks that are *almost* aligned snap into
exact shared rows and columns; nothing else moves. It is a nudge, not a
re-layout — the user's arrangement (ordering, spacing, containers, connector
geometry) is preserved exactly. Pure function `autoLayout(data, opts)` in
`shared/layout.js` (shared between client and server), exposed as:

- Editor toolbar: **Tidy → Align** (`layout-grid` icon) — snapshots history,
  applies in place (no view jump). The tolerance is user-adjustable in
  Settings → Tidy → Align tolerance (4–80px slider, default 30, persisted in
  localStorage).
- REST: `POST /api/designs/:id/autolayout` — applies, saves, records a
  revision. 400s on non-`{blocks, conns}` data; unknown top-level keys are
  preserved.
- Design agent tool `auto_layout` (the agent is prompted to place blocks
  deliberately itself and finish with one align call).
- MCP tool `auto_layout`.

## Algorithm

1. Alignable elements: blocks, hubs, icons, text — anything with finite
   geometry. Containers and connectors are never touched.
2. Per axis (rows use center-y, columns use center-x): sort centers, cluster
   greedily — a block joins the current cluster while its center is within
   **30px** (`opts.tol`) of the cluster's running mean.
3. Each cluster of 2+ snaps to its **anchor** — the member closest to the
   cluster median — so most blocks keep their exact position and the strays
   nudge into line. Averages are never used (no everyone-moves-a-little).
4. Singletons and out-of-tolerance blocks are returned byte-identical.

## Acceptance criteria

1. A hand-laid row with a few pixels of jitter becomes one exact row; x
   positions untouched (and the symmetric case for columns).
2. Blocks farther than the tolerance from any neighbor never move.
3. An already-aligned design passes through unchanged; running align twice
   equals running it once.
4. Containers, connector waypoints/handles/midT are untouched; non-finite
   coordinates are skipped, never poisoned.
5. Applying via REST records a `design_revisions` entry.
