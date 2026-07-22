# Undo / Redo

## Overview

Snapshot-based history for every editor mutation. Implemented as pure logic in
`client/src/editor-core.js` (`createHistory`) with call sites throughout
`client/src/pages/Editor.jsx`.

## Model

- `createHistory(limit = 100, coalesceMs = 1200)` returns
  `{ push(state, key), undo(current), redo(current), canUndo(), canRedo(), clear() }`.
- `push` stores the **pre-mutation** snapshot (`{ blocks, conns }`, deep-cloned).
  New pushes clear the redo stack. The stack is capped at `limit` (oldest dropped).
- **Coalescing**: a push with the same non-null `key` within `coalesceMs` of the
  previous push is skipped, so a slider drag or continuous typing produces one
  undo step, not dozens. Keys look like `blk:<id>:<propnames>`, `conn:<id>:<props>`,
  `nudge`.
- `undo(current)` pushes `current` to the redo stack and returns the previous
  snapshot; `redo(current)` is symmetric.

## Snapshot points

Every mutation path snapshots first: inspector property edits, drag/resize/
port-drag completion (`d.before` captured on pointer-down, pushed in `_onUp`
only when `d.moved`), connector create/edit, delete, duplicate, paste, arrow-key
nudge, auto-layout, revision restore. Agent runs snapshot once before starting.

## Interaction

- `Cmd/Ctrl+Z` undo, `Cmd/Ctrl+Shift+Z` redo, plus header buttons (`undo-2` /
  `redo-2` icons) that disable when their stack is empty.
- Shortcuts are ignored while typing in inputs/textareas/selects.
- All history operations are blocked while `_locked()` (agent running or
  revision preview active).

## Acceptance criteria

1. Any single mutation is reverted exactly by one undo; redo restores it.
2. A continuous slider drag coalesces into one step.
3. History never exceeds 100 entries.
4. Undo/redo is inert during agent runs and revision preview.
