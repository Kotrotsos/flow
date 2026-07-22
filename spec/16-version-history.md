# Version history

## Overview

Server-side revision log per design with a read-only preview/restore UI in the
editor. Implementation: `server/revisions.js`, `design_revisions` table,
routes in `server/routes.js`, agent hooks in `server/agent.js`, editor panel
in `client/src/pages/Editor.jsx`.

## Storage

`design_revisions(id, design_id → designs CASCADE, name, data JSONB, source,
created_at)`, indexed by design.

- `recordRevision(designId, name, data, source)` inserts a snapshot and prunes
  beyond **100 revisions per design**.
- **Dedup**: the payload is compared against the latest revision using a
  canonical key-sorted stringify (JSONB round-trips reorder keys), so saving
  identical data twice records once.
- Sources: `save` (editor PUT), `create` (from template), `agent` (design agent
  saves), `restore`, `mcp`.

## API

- `GET /api/designs/:id/revisions` — metadata list (id, name, source,
  created_at, blockCount, connCount) — never the full data.
- `GET /api/designs/:id/revisions/:revId` — full snapshot.
- `POST /api/designs/:id/revisions/:revId/restore` — writes the snapshot back
  to the design and records a `restore` revision.

All three require auth + ownership (admin sees all).

## Editor UI

Header `history` button opens a modal listing revisions (source badges: agent
in accent, restore in warning). Clicking one enters **preview**: the canvas
renders the old snapshot read-only — all mutations, saving and agent runs are
blocked (`_locked()`), the live state is stashed in `_beforePreview`. A banner
offers **Restore** (server restore + reload) or **Exit preview** (back to the
stashed live state, untouched).

## Acceptance criteria

1. Editing → saving produces revisions; identical saves dedupe.
2. Cap holds at 100 (oldest pruned).
3. Preview cannot mutate the design; exiting preview restores the exact
   working state.
4. Restore is undoable in-editor (snapshot taken) and auditable (restore
   revision recorded).
