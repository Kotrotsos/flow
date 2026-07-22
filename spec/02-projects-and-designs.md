# Projects & Designs

## Overview

A **project** groups related designs. A **design** is one schematic: a named
JSONB document `{ blocks: [], conns: [] }` plus an optional brand reference
and an agent checkpoint.

## Data model

```
projects
  id, user_id → users (CASCADE), name, description, created_at, updated_at

designs
  id, project_id → projects (CASCADE), name, template_key (nullable),
  data JSONB  DEFAULT '{"blocks": [], "conns": []}',
  brand_id → brands (SET NULL on delete),
  checkpoint JSONB (nullable), checkpoint_at (nullable),
  created_at, updated_at
```

Schema is created/migrated automatically on boot (`CREATE TABLE IF NOT
EXISTS` + `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`).

## Behavior

- Ownership: a design belongs to its project's owner. All access checks go
  through the project owner (`canAccess`: admin or owner).
- Creating a design (`POST /api/projects/:id/designs`):
  - `templateKey` → instantiate that template's blocks/conns.
  - `data` → use the supplied `{ blocks, conns }` (wins over templateKey).
  - neither → blank canvas.
  - `brandId` optional; must reference an existing brand (else 400).
  - Name defaults to the template name, else "Untitled design".
- Updating (`PUT /api/designs/:id`): partial — `name`, `data`, `brandId`
  each optional. `data` must be `{ blocks: [], conns: [] }` (else 400).
- `checkpoint` / `checkpoint_at`: written by the design agent at run start
  (see spec 09). The `checkpoint` blob is **stripped from every design API
  response** (`publicDesign`); only `checkpoint_at` is exposed.
- Legacy compatibility: designs stored in the pre-Studio React Flow format
  (`{ nodes, edges }`) are converted client-side on open (`fromLegacy` in the
  editor) — nodes→blocks by kind mapping, edge labels→text blocks with
  `bg: "canvas"`.
- Deleting a project cascades to its designs. Deleting a brand nulls
  `brand_id` (design falls back to studio default).

## UI

- `/` Projects: card grid, create modal (name + description), delete with
  confirm. Admin has a "Show all users" toggle (`?all=1`).
- `/projects/:id`: design card grid (block count, template origin, updated
  date), "New design" modal with the template gallery (blank canvas +
  templates grouped by category), delete with confirm.
- Design cards navigate to `/designs/:id` (the editor).

## Code

`server/routes.js` (projects + designs sections), `server/db.js` (schema),
`client/src/pages/Projects.jsx`, `client/src/pages/ProjectDetail.jsx`.
