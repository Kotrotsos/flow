import pg from 'pg'
import bcrypt from 'bcryptjs'
import { presetBrands } from './brands.js'

const { Pool } = pg

const connectionString =
  process.env.DATABASE_URL || 'postgres://flow:flow@localhost:5433/flow'

export const pool = new Pool({
  connectionString,
  ssl:
    process.env.DATABASE_SSL === 'true'
      ? { rejectUnauthorized: false }
      : undefined,
})

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS designs (
  id           SERIAL PRIMARY KEY,
  project_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  template_key TEXT,
  data         JSONB NOT NULL DEFAULT '{"blocks": [], "conns": []}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS brands (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  config     JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE designs ADD COLUMN IF NOT EXISTS brand_id INTEGER REFERENCES brands(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS design_revisions (
  id         SERIAL PRIMARY KEY,
  design_id  INTEGER NOT NULL REFERENCES designs(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  data       JSONB NOT NULL,
  source     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_revisions_design ON design_revisions(design_id, id DESC);

ALTER TABLE designs ADD COLUMN IF NOT EXISTS share_token TEXT UNIQUE;
ALTER TABLE designs ADD COLUMN IF NOT EXISTS checkpoint JSONB;
ALTER TABLE designs ADD COLUMN IF NOT EXISTS checkpoint_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_designs_project_id ON designs(project_id);

-- Usage log powering rate limits + per-user admin stats. kind: 'agent' | 'mcp'.
CREATE TABLE IF NOT EXISTS usage_events (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  meta       JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_usage_user_kind_time ON usage_events(user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_kind_time ON usage_events(kind, created_at DESC);

-- Per-user rate-limit overrides (NULL column = fall back to the code default).
CREATE TABLE IF NOT EXISTS user_limits (
  user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  agent_per_min  INTEGER,
  agent_per_day  INTEGER,
  mcp_per_window INTEGER,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
`

// Seed accounts are configured via env so no real credentials live in the
// repo. The dev fallbacks are obvious placeholders — set SEED_ADMIN_PASS /
// SEED_USER_PASS (and optionally the usernames) in production.
const SEED_ADMIN_USER = process.env.SEED_ADMIN_USER || 'admin@example.com'
const SEED_ADMIN_PASS = process.env.SEED_ADMIN_PASS || 'devadmin'
const SEED_USER_USER = process.env.SEED_USER_USER || 'demo'
const SEED_USER_PASS = process.env.SEED_USER_PASS || 'devuser'

const SEED_USERS = [
  { username: SEED_ADMIN_USER, password: SEED_ADMIN_PASS, role: 'admin' },
  { username: SEED_USER_USER, password: SEED_USER_PASS, role: 'user' },
]

export async function migrate() {
  await pool.query(SCHEMA)
  for (const u of SEED_USERS) {
    const existing = await pool.query(
      'SELECT id FROM users WHERE username = $1',
      [u.username]
    )
    if (existing.rowCount === 0) {
      const hash = await bcrypt.hash(u.password, 10)
      await pool.query(
        'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3)',
        [u.username, hash, u.role]
      )
      console.log(`Seeded user ${u.username} (${u.role})`)
    }
  }

  // Safeguard: the primary account is always an admin, even if its role drifted.
  await pool.query("UPDATE users SET role = 'admin' WHERE username = $1", [SEED_ADMIN_USER])

  const { rowCount: brandCount } = await pool.query('SELECT 1 FROM brands LIMIT 1')
  if (brandCount === 0) {
    const { rows } = await pool.query(
      "SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1"
    )
    const ownerId = rows[0]?.id
    if (ownerId) {
      for (const b of presetBrands) {
        await pool.query(
          'INSERT INTO brands (user_id, name, config) VALUES ($1, $2, $3)',
          [ownerId, b.name, JSON.stringify(b.config)]
        )
      }
      console.log(`Seeded ${presetBrands.length} preset brands`)
    }
  }
}
