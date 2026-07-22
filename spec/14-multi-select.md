# Multi-select, alignment and smart guides

## Overview

The editor selection model is `{ type: 'block', ids: [...] }` — multiple blocks
can be selected and manipulated together. Pure geometry lives in
`client/src/editor-core.js`; interaction wiring in `client/src/pages/Editor.jsx`.

## Selecting

- **Marquee**: pointer-down on empty canvas starts a rubber-band rectangle
  (rendered in the transform layer). On release, `blocksInRect(blocks, rect)`
  selects every intersecting block — except **containers**, which must be
  *fully contained* to be caught (so a marquee inside a frame doesn't grab the
  frame). Drags under 4px are treated as clicks (clear selection).
- **Shift-click** toggles a block in/out of the selection.
- Plain click selects just that block; clicking a selected block keeps the
  group (so a group drag can start from any member).

## Group operations

- **Group drag**: all selected blocks move together; per-block offsets are
  captured at pointer-down.
- **Smart guides**: while dragging, `computeSnap(movingRect, staticRects,
  threshold)` compares left/center/right and top/middle/bottom of the moving
  bounds against all unselected blocks, returns `{ dx, dy, guides }` and the
  editor renders accent-colored guide lines. Threshold is `6 / zoom`, clamped
  to [2, 14]. Adjacent-edge snapping (my top to your bottom) is intentional.
  Guides clear on pointer-up.
- **Align** (2+ selected): left / center-v / right / top / center-h / bottom
  via `alignBlocks`.
- **Distribute** (3+ selected): horizontal or vertical via `distributeBlocks` —
  first and last stay pinned, gaps equalize.
- **Multi delete / duplicate**: duplicate offsets copies +24/+24 and remaps
  internal connectors; delete removes all selected blocks and their connectors.
- **Nudge**: arrow keys move the selection 1px (10px with Shift), coalesced
  into a single undo step.

The right panel shows a multi-select mode (`_panelMulti`) with align /
distribute / duplicate / delete controls when 2+ blocks are selected.

## Acceptance criteria

1. Marquee never selects a container unless fully enclosed.
2. Group drag preserves relative offsets exactly.
3. Guides appear only while dragging and disappear on drop.
4. Align/distribute/nudge are single undo steps and blocked while locked
   (agent run or revision preview).
