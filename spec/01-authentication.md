# Authentication & Users

## Overview

JWT-based auth with exactly two roles. There is **no public registration** —
the admin creates accounts. Seed users are created automatically on first
boot.

## Users

| Field | Notes |
|---|---|
| `id` | serial PK |
| `username` | unique; may be an email or a plain handle |
| `password_hash` | bcrypt, cost 10 |
| `role` | `admin` or `user` (CHECK constraint) |

Seeded on first boot (`server/db.js` `migrate()`), only when the username
does not already exist:

- `SEED_ADMIN_USER` (default `admin@example.com`) — role `admin`
- `SEED_USER_USER` (default `demo`) — role `user`

Passwords come from `SEED_ADMIN_PASS` / `SEED_USER_PASS`; set strong values in
production (no credentials live in the repo).

## Behavior

- **Login**: `POST /api/auth/login { username, password }` →
  `{ token, user: { id, username, role } }`. Invalid credentials → 401.
- **Token**: JWT signed with `JWT_SECRET` (env; dev fallback
  `flow-dev-secret`), 30-day expiry, payload `{ sub, username, role }`.
- **Auth middleware** (`requireAuth`): `Authorization: Bearer <token>`.
  Missing/invalid token → 401. Client clears the session and redirects to
  `/login` on any 401.
- **Admin middleware** (`requireAdmin`): non-admin → 403.

## Roles

- `user`: full CRUD on **own** projects/designs; can list and use all brands;
  can create brands; can edit/delete only brands they created.
- `admin`: everything a user can, plus access to **any** project/design/brand
  (the `canAccess` check is `role === 'admin' || owner === user`), the Admin
  page, user registration, and user deletion.

## Admin operations

- `GET /api/admin/users` — users with project/design counts.
- `POST /api/admin/users { username, password, role? }` — register a user.
  Password minimum 6 chars; duplicate username → 409; role defaults `user`.
- `DELETE /api/admin/users/:id` — deletes the user and (via FK cascade) all
  their projects and designs. Self-deletion is rejected (400).
- `GET /api/admin/overview` — all users + all projects with counts.

## UI

- `/login`: terminal-styled card (❯ prompt, traffic-light dots). Only public
  route; all others redirect to it when signed out.
- Topbar shows `username` + role pill; Sign out clears localStorage
  (`flow.token`, `flow.user`).
- `/admin` (admin only): users table with delete, registration form, and the
  all-projects overview.

## Self-registration

`POST /api/auth/register { username, password }` — public. Username
`[a-zA-Z0-9][a-zA-Z0-9._@-]{2,63}`, password >= 6 chars; duplicate username
409; the role is always `user` (no mass-assignment). Returns `{ token, user }`
so the client signs in immediately. Rate limited to 10 registrations per IP
per hour (in-memory, single-instance). The login page has a "Create an
account" toggle with password confirmation. Admin user management
(`/api/admin/users`) is unchanged.

## Code

`server/auth.js`, `server/db.js` (seeding), `server/routes.js` (admin
routes), `client/src/pages/Login.jsx`, `client/src/pages/Admin.jsx`,
`client/src/api.js` (token storage + 401 handling).
