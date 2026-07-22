# Deployment & Infrastructure

## Overview

Single Node service (Express 5 serves both the API and the built Vite
client) plus PostgreSQL. Production runs on Railway (project `flow`,
services `flow` + `Postgres`), live at
https://flow-production-8d54.up.railway.app.

## Runtime

- Node 20 (ESM). `server/env.js` is imported first and loads `.env` via
  `process.loadEnvFile()` (no-op when absent — Railway injects real env
  vars). The Anthropic client is constructed lazily so a missing key can't
  crash boot.
- Boot sequence: migrate (idempotent DDL + seed users + seed preset brands
  when the brands table is empty) → listen on `PORT` (default 3001).
- Static serving: `client/dist` with SPA fallback for all non-`/api` routes.

## Environment variables

| Var | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes (prod) | Railway: reference `${{Postgres.DATABASE_URL}}`. Dev fallback `postgres://flow:flow@localhost:5433/flow`. |
| `JWT_SECRET` | yes (prod) | Random string; dev fallback exists. |
| `ANTHROPIC_API_KEY` | for the design agent | Agent endpoint returns 500 without it; everything else works. |
| `DATABASE_SSL` | only for public proxy URLs | `true` → `ssl: { rejectUnauthorized: false }`. Leave unset for Railway private networking. |
| `PORT` | no | Railway injects it. |

## Railway configuration (`railway.json`)

- Builder NIXPACKS, `buildCommand: "npm run build"` — **do not** put
  `npm ci` in the buildCommand: Nixpacks installs dependencies itself and a
  second `npm ci` fails with EBUSY on the mounted `node_modules/.cache`.
- `startCommand: "npm start"`, healthcheck `/api/health`, restart on
  failure.
- Deploys are pushed with `railway up` from the repo (no GitHub integration
  configured).

## Local development

```bash
docker run -d --name flow-postgres \
  -e POSTGRES_USER=flow -e POSTGRES_PASSWORD=flow -e POSTGRES_DB=flow \
  -p 5433:5432 postgres:16
npm install
npm run dev        # server :3001 (--watch) + Vite :5173 (proxying /api)
# or production-style: npm run build && npm start → http://localhost:3001
```

`.env` (gitignored) holds `ANTHROPIC_API_KEY` and optional overrides; see
`.env.example`.

## Testing

`npm test` runs the `node:test` suite in `test/` against the local docker
Postgres (5433). Each test file boots the real app (`createApp()` from
`server/app.js`) on an ephemeral port via `test/helpers.js`; scratch projects
are cleaned up afterwards. Features land red/green: failing tests are written
and confirmed failing before the implementation.

## Database lifecycle

- All schema changes are additive and idempotent, executed on every boot
  (`server/db.js`). No separate migration tool.
- Seeds: two users (spec 01) and five preset brands (spec 07) — both
  insert-if-absent, so existing data is never overwritten.

## Operational notes

- The design agent's run registry is **in-memory** (single instance
  assumption); a restart mid-run loses resumability but never the
  checkpoint — Revert still works because checkpoints are in Postgres.
- Keep the repo private: seed passwords live in `server/db.js`.

## Code

`railway.json`, `server/env.js`, `server/db.js`, `server/index.js`,
`.env.example`.
