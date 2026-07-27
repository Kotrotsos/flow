# Flow

Schematic Studio: a terminal-aesthetic diagram studio for AI system diagrams,
implementing the "Schematic Studio" design from the Terminal application
design system (claude.ai/design). PostgreSQL-backed projects and designs,
JWT auth, and a REST API designed so an agent can create diagrams
programmatically. Ships with accurate starter templates for common AI
concepts (agent loop, MCP, skills, LLM inference, RAG, and the standard
workflow patterns).

## Stack

- **Frontend**: React 18 + Vite, custom schematic editor (blocks, hubs, ports,
  routed connectors, JSON studio, PNG export), Caret design tokens, lucide icons
- **Backend**: Express 5 + pg, JWT (30d) + bcrypt
- **Database**: PostgreSQL. Schema is migrated and users are seeded automatically on boot

## Local development

```bash
# 1. Postgres (Docker)
docker run -d --name flow-postgres \
  -e POSTGRES_USER=flow -e POSTGRES_PASSWORD=flow -e POSTGRES_DB=flow \
  -p 5433:5432 postgres:16

# 2. Install and run (server on :3001, Vite dev server on :5173)
npm install
npm run dev
```

Or production-style: `npm run build && npm start`, then open http://localhost:3001.

Environment variables (see `.env.example`): `DATABASE_URL`, `JWT_SECRET`,
`DATABASE_SSL`, `PORT`.

## Deploying to Railway

1. Create a project, add a **PostgreSQL** service.
2. Add a service from this repo. Railway builds with Nixpacks using
   `railway.json` (`npm ci && npm run build`, start `npm start`,
   healthcheck `/api/health`).
3. On the app service set variables:
   - `DATABASE_URL` → reference the Postgres service variable (`${{Postgres.DATABASE_URL}}`)
   - `JWT_SECRET` → a long random string
   - `DATABASE_SSL` → only set to `true` if you use the public proxy URL; leave unset for private networking
4. Deploy. Tables are created and the two users seeded on first boot.

## Users

Two accounts are seeded on first boot from environment variables (see
`.env.example`): an **admin** (`SEED_ADMIN_USER` / `SEED_ADMIN_PASS`, default
`admin@example.com` / `devadmin`) and a regular **user** (`SEED_USER_USER` /
`SEED_USER_PASS`, default `demo` / `devuser`). Set strong values in production.

Anyone can self-register from the login page (rate-limited); new accounts are
always regular users. Admins can additionally create users from the Admin page
or via `POST /api/admin/users`, manage roles, and set per-user rate limits.
Admins see all projects, designs and users; regular users see only their own.

## Data model

- **users** (id, username, password_hash, role)
- **projects** (id, user_id, name, description) — a project belongs to a user
- **designs** (id, project_id, name, template_key, data) — a project holds many
  designs; `data` is JSONB `{ blocks: [], conns: [] }` in Schematic Studio
  format (legacy `{ nodes, edges }` designs are converted on open)

## API

All endpoints are under `/api`. Authenticate with `Authorization: Bearer <token>`.

### Auth

```
POST /api/auth/login            { username, password } → { token, user }
GET  /api/auth/me               → { user }
```

### Templates (read-only library)

```
GET  /api/templates             → { templates: [{ key, name, category, description, blockCount, connCount }] }
GET  /api/templates/:key        → { template: { key, name, ..., blocks, conns } }
```

Available template keys: `agent-loop`, `mcp`, `skills`, `llm-inference`,
`rag`, `react-loop`, `prompt-chaining`, `routing`, `parallelization`,
`orchestrator-workers`, `evaluator-optimizer`.

### Brands (themes)

Brands are workspace-shared themes for the schematic canvas: fonts, palette,
canvas colors, block shape (fill/radius/border/shadow) and connector defaults
(thickness, dash, arrow scale). Five presets are seeded on first boot: Caret
Dark, Caret Light, Blueprint, Neon, Paper. Manage them in the Branding
section; anyone can create and use brands, only the creator or an admin can
edit or delete one.

```
GET    /api/brands              → { brands: [{ id, name, config, creator, design_count, ... }] }
POST   /api/brands              { name, config }
GET    /api/brands/:id
PUT    /api/brands/:id          { name?, config? }   (creator or admin)
DELETE /api/brands/:id          (creator or admin; designs fall back to studio default)
```

Designs reference a brand via `brandId` (nullable) on create/update:
`POST /api/projects/:id/designs { templateKey, brandId }` or
`PUT /api/designs/:id { brandId }`. The config shape is documented in
`server/brands.js`.

### Projects

```
GET    /api/projects            → own projects (admin: add ?all=1 for everyone's)
POST   /api/projects            { name, description? }
GET    /api/projects/:id        → { project, designs }
PUT    /api/projects/:id        { name?, description? }
DELETE /api/projects/:id
```

### Designs

```
POST   /api/projects/:id/designs   { name?, templateKey?, data? }
GET    /api/designs/:id
PUT    /api/designs/:id            { name?, data? }
DELETE /api/designs/:id
```

Creating a design: pass `templateKey` to start from a template, `data` to
supply raw diagram JSON, or neither for a blank canvas. `data` wins if both
are given. `data` must be `{ blocks: [...], conns: [...] }`.

### Admin (role: admin)

```
GET    /api/admin/users            → users with project/design counts
POST   /api/admin/users            { username, password, role? }  (registration)
DELETE /api/admin/users/:id
GET    /api/admin/overview         → { users, projects } across the workspace
```

## Design agent

The built-in design agent (bottom bar in the editor) takes a brief, generates
the schematic, and verifies it — geometry, alignment, overlaps, dangling
connectors, labels needing backgrounds — fixing issues until clean. It runs a
Claude tool-use loop server-side (Sonnet 5 by default, Opus 4.8 selectable)
and streams progress as NDJSON, so the canvas updates live while it works.
Requires `ANTHROPIC_API_KEY` on the server.

- A checkpoint of the design is saved before every run; **Revert** always
  restores the last good design. **Stop** aborts a run at any point.
- If the brief is ambiguous the agent asks clarifying questions once and
  pauses; answering resumes the same run.
- Editing is locked while a run is active (pan/zoom stay available).

```
POST /api/designs/:id/agent          { brief, model? }          → NDJSON stream
POST /api/designs/:id/agent          { runId, answer }          → resume after a question
POST /api/designs/:id/agent/stop     { runId }
POST /api/designs/:id/revert                                    → restore checkpoint
GET  /api/designs/:id/verify                                    → { ok, issues } verification report
```

Stream events: `run` (carries runId), `status`, `text`, `design` (full
blocks/conns after each change), `verify` (report), `name`, `question`
(pauses the run), `done`, `error`, `stopped`.

## Use Flow from your coding agent

`skills/flow-diagrams/` is an Agent Skill for Claude Code and compatible
agents: it teaches a local agent to read your
codebase, author a diagram in your Flow workspace (via the MCP server at
`/mcp` or the REST API), verify it until clean, and keep iterating alongside
you — open editors pick up external saves live, so the diagram appears on
the canvas as the agent works. Install by copying the folder into
`~/.claude/skills/` (or a project's `.claude/skills/`), then ask your agent
for e.g. "diagram this repo's architecture in Flow". Connection setup lives
in the editor: with nothing selected, the right-hand panel shows
"Agent access" → "Connect Claude via MCP".

By default the skill stamps the workspace logo (the `brand` icon set, see
`spec/19`) in the top-right corner of new designs — it's an ordinary block
you can move or delete.

## Agent integration

An agent creates diagrams with three calls:

```bash
TOKEN=$(curl -s -X POST $BASE/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"nxtphase","password":"..."}' | jq -r .token)

PROJECT=$(curl -s -X POST $BASE/api/projects \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"My architecture"}' | jq .project.id)

curl -s -X POST $BASE/api/projects/$PROJECT/designs \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"templateKey":"agent-loop","name":"Our agent"}'
```

Or send full custom diagrams as `data`. Block format:

```json
{
  "id": "b1",
  "variant": "block",
  "x": 150, "y": 170, "w": 190, "h": 62,
  "icon": "cpu",
  "color": "#db6d5a",
  "title": "MODEL",
  "desc": "reads context, decides"
}
```

- `variant`: `block` (190×62 card), `hub` (300×52 pill), `text` (label only),
  `icon` (52×52 icon only), `container` (grouping frame, see below)
- `container` variant: a large transparent frame drawn behind everything to
  visually group elements. Fields: `shape` (`rect | circle`), `title` (group
  label), `labelPos` (`tl | tr | bl | br` for rect, `top | bottom` for circle),
  `labelInside` (bool), `dash` (`solid | dashed | dotted`), `lineWidth` (1–4),
  `tint` (bool, faint fill), and for circles `spin` (`none | cw | ccw`) which
  draws a turn-direction arrow on the stroke. Only its outline and label are
  clickable, so grouped blocks stay interactive.
- `bg` (text variant only): `"canvas"` fills the label with the brand canvas
  color so it masks connector lines underneath, `"surface"` renders a chip on
  the block surface color, a `"#rrggbb"` value sets a custom fill; omit for
  transparent
- `font` (block/hub/text): per-element font family overriding the brand — one
  of `System, Inter, DM Sans, Manrope, Space Grotesk, Sora, Outfit, Archivo,
  IBM Plex Sans, JetBrains Mono, IBM Plex Mono, Space Mono, Fira Code,
  Roboto Mono, Caveat, Shantell Sans, Bebas Neue`; omit for brand default
- `fontSize` and `lineHeight` (text variant only): px size and line-height
  multiplier for the label; omit for brand defaults
- `weight` (block/hub/text): font weight `400 | 500 | 600 | 700` for the
  title/label, overriding the brand's title weight
- `italic` (block/hub/text): `true` renders the element's text in italic

Brands additionally define `titleWeight` and `bodyWeight` in their config
(set on the Branding page), which every element inherits unless overridden.
- `color`: pick from the studio palette — `#4f97df` blue, `#3fb950` green,
  `#e3b341` yellow, `#db6d5a` coral, `#d08bf0` magenta, `#5fd0d8` cyan,
  `#8b93a1` gray
- `icon`: lucide name, one of `cpu wrench square-terminal corner-down-left
  database server cloud git-branch box layers code terminal brain
  message-square zap file-text check lock pin arrow-right folder globe`;
  or set `iconSet` to `"azure"` (636 full-color Azure service icons) or
  `"brand"` (workspace logos) with `icon` as a slug from that set's
  manifest (`/iconsets/<set>/manifest.json`, see `spec/19`)

Connector format (sides: `top|right|bottom|left`; ports `0..2` sit at 1/4,
1/2, 3/4 of the side):

```json
{
  "id": "c1",
  "from": { "block": "b1", "side": "right", "port": 1 },
  "to": { "block": "b2", "side": "left", "port": 1 },
  "route": "tight",
  "radius": 12,
  "arrow": "end",
  "color": "#8b93a1",
  "width": 2,
  "dash": "dashed"
}
```

- `route`: `tight` (orthogonal, rounded corners), `racetrack` (curve — good
  for feedback loops), `straight`
- `arrow`: `none | end | both`; `dash`: `solid | dashed | dotted`
- Edge labels are separate `text` variant blocks placed near the connector.
