# REST API

## Overview

Everything the UI does goes through `/api`; the same surface is designed for
external agents/scripts. Auth: `Authorization: Bearer <JWT>` from
`POST /api/auth/login` (30-day tokens). All bodies JSON (limit 10 MB).
Errors: `{ "error": "message" }` with 400/401/403/404/409/500.

## Endpoints

```
# health
GET    /api/health                       → { ok: true }

# auth (spec 01)
POST   /api/auth/login                   { username, password } → { token, user }
POST   /api/auth/register                { username, password } → { token, user }   public, rate-limited
GET    /api/auth/me                      → { user }

# templates (spec 03) — read-only
GET    /api/templates
GET    /api/templates/:key

# brands (spec 07)
GET    /api/brands
POST   /api/brands                       { name, config }
GET    /api/brands/:id
PUT    /api/brands/:id                   { name?, config? }        creator/admin
DELETE /api/brands/:id                                             creator/admin

# projects (spec 02)
GET    /api/projects                     (?all=1 for admin)
POST   /api/projects                     { name, description? }
GET    /api/projects/:id                 → { project, designs }
PUT    /api/projects/:id                 { name?, description? }
DELETE /api/projects/:id

# designs (specs 02, 04–06)
POST   /api/projects/:id/designs         { name?, templateKey?, data?, brandId? }
GET    /api/designs/:id                  → { design }   (checkpoint stripped)
PUT    /api/designs/:id                  { name?, data?, brandId? }
DELETE /api/designs/:id

# design agent (spec 09)
POST   /api/designs/:id/agent            { brief, model? } | { runId, answer } → NDJSON stream
POST   /api/designs/:id/agent/stop       { runId }
POST   /api/designs/:id/revert           → { design }
GET    /api/designs/:id/verify           → { ok, issues }

# layout (spec 15)
POST   /api/designs/:id/autolayout       → { design }   applies + saves + revision

# revisions (spec 16)
GET    /api/designs/:id/revisions        → [{ id, name, source, created_at, blockCount, connCount }]
GET    /api/designs/:id/revisions/:revId → { revision }  (full data)
POST   /api/designs/:id/revisions/:revId/restore → { design }

# sharing (spec 17)
POST   /api/designs/:id/share            { enable } → { shareToken, urls }

# public, no auth (spec 17)
GET    /s/:token                         read-only HTML page
GET    /s/:token.svg                     live SVG (?bg=0 transparent)
GET    /s/:token.json                    { name, updated_at, data }

# MCP (spec 18)
POST   /mcp                              streamable HTTP, JWT bearer

# admin (spec 01)
GET    /api/admin/users
POST   /api/admin/users                  { username, password, role? }
DELETE /api/admin/users/:id
GET    /api/admin/overview
```

## Access rules

- Project/design routes: owner or admin (`canAccess`).
- Brand writes: creator or admin; reads: any authenticated user.
- Admin routes: admin only.

## Agent integration recipe

```bash
TOKEN=$(curl -s -X POST $BASE/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"...","password":"..."}' | jq -r .token)

PROJECT=$(curl -s -X POST $BASE/api/projects -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"name":"My diagrams"}' | jq .project.id)

# from a template…
curl -s -X POST $BASE/api/projects/$PROJECT/designs \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"templateKey":"agent-loop"}'

# …or raw data (block/conn formats: specs 04–06), or let the design agent build it:
curl -sN -X POST $BASE/api/designs/$DESIGN/agent \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"brief":"A payment processing flow with a retry loop"}'
```

## Validation summary

- `data` must be `{ blocks: [], conns: [] }` (400 otherwise).
- `templateKey` / `brandId` must exist (400).
- Brand `config` must be a plain object (400).
- Registration password ≥ 6 chars; duplicate username → 409.
- Unknown agent `runId` → 404; resuming a non-awaiting run → 409.

## Code

`server/routes.js`, `server/agent.js`, `server/auth.js`, `server/mcp.js`,
`server/share.js`, `server/app.js` (mounting: agent router first, then API,
`/mcp`, `/s`; SPA fallback excludes `/api`, `/mcp`, `/s/`), `server/index.js`
(migrate + listen).
