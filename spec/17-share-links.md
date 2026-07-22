# Share links and live SVG

## Overview

Opt-in public, read-only sharing of a design via an unguessable token, with a
server-rendered SVG that is always current — embeddable in GitHub READMEs and
docs. Implementation: `server/share.js` (public routes), `server/svg.js`
(renderer), share endpoint in `server/routes.js`, Share modal in the editor.

## Enabling

`POST /api/designs/:id/share { enable: boolean }` (auth + ownership):

- Enable: sets `designs.share_token` to `crypto.randomBytes(16)` base64url
  (~128 bits); re-enabling reuses the existing token so links stay stable.
- Disable: token set to `NULL`; all public URLs 404 immediately.
- Response: `{ shareToken, urls: { page, svg, json } }`.

Also exposed as the MCP tool `share_design`.

## Public routes (`/s`, no auth)

- `GET /s/:token` — dark, read-only HTML page: design name, last-updated
  stamp, inline SVG, links to the raw representations. All interpolated
  strings are HTML-escaped.
- `GET /s/:token.svg` — `image/svg+xml`, `Cache-Control: no-cache` so embeds
  track the live design. `?bg=0` renders without the background rect.
- `GET /s/:token.json` — `{ name, updated_at, data }` only (no user, brand
  internals or checkpoint).

## SVG renderer (`renderSVG(data, brandConfig, { background })`)

- Standalone document, **GitHub-safe**: no CSS custom properties, no
  `color-mix()` — brand tints are precomputed to literal hex (`mixHex`).
- Mirrors editor geometry exactly: port points, tight orth routing with escape
  stubs and rounded corners, racetrack beziers, waypoints, dash patterns,
  arrowheads scaled by width.
- Renders all variants: blocks, hubs, text (with optional background), icons
  (lucide via `react-dom/server`), containers (rect/circle, dash, label
  positions, spin arrows) behind everything.
- Honors brand config: canvas color, block base/text/subtext, fill mode,
  uppercase titles, per-element font/weight/italic (`FONT_CSS` map).
- viewBox fits content bounds + 44px padding.

## Editor UI

Header `link` button opens the Share modal: toggle to enable/disable, copyable
page/svg/json URLs, and a ready-made markdown embed snippet.

## Acceptance criteria

1. Wrong or revoked tokens 404 on all three routes.
2. The share endpoint rejects other users' designs.
3. The SVG contains no `var(--` and no `color-mix` anywhere.
4. Design/block names are escaped in the HTML page and SVG.
