# Branding (Themes)

## Overview

A **brand** is a stored, named theme for the schematic canvas: fonts,
palette, canvas colors, block shape, connector defaults. Brands are
workspace-shared objects in Postgres; a design references one via
`brand_id` (nullable — null means "Studio default", which follows the app's
Dark/Light chrome theme). The Branding page manages them with a live
preview; the editor applies them per design.

## Data model

```
brands
  id, user_id → users (CASCADE), name, config JSONB, created_at, updated_at
```

Permissions: everyone can list/read/use every brand; only the **creator or
an admin** can update or delete. Anyone can duplicate (client-side copy →
POST). Deleting a brand sets referencing designs' `brand_id` to NULL.

## Config schema (all keys optional; resolver fills defaults)

| Key | Default | Meaning |
|---|---|---|
| `fontTitle`, `fontBody` | JetBrains Mono / System | Family keys into the font library (spec 08) |
| `titleSize`, `bodySize` | 11 / 11.5 | px |
| `titleWeight`, `bodyWeight` | 700 / 400 | 400–700 |
| `titleUppercase` | true | uppercase block titles |
| `canvasBg`, `canvasDot` | theme-dependent | canvas fill + dot-grid color (rgba) |
| `palette` | studio 7 | exactly the swatches offered in the inspector |
| `blockBase` | surface | base color blocks are built on |
| `blockText`, `blockSubText` | theme text colors | title / description colors |
| `fill` | `tint` | `tint | solid | transparent` block fill mode |
| `tintPct` | 10 | % of block color mixed into blockBase (tint mode) |
| `radius` | 10 | block corner radius (hubs stay pills) |
| `border`, `borderWidth` | true / 1 | outline in the block color |
| `shadow`, `shadowColor`, `shadowBlur` | false / rgba / 14 | `shadowColor: "auto"` = glow in each block's own color |
| `connWidth`, `connDash`, `connColor` | 2 / dashed / gray | defaults for **new** connectors |
| `arrowScale` | 1 | scales every arrowhead (0.5–2) |

Resolution: `effectiveBrand(config, dark)` in `client/src/brand.js` — null
config returns the Caret studio defaults keyed to the current chrome theme.
`blockVisual(B, block)` computes fill/border/shadow/text styles and is
shared by the editor canvas and the Branding preview so they cannot drift.

## Presets

Seeded once (when the brands table is empty) from `server/brands.js`, owned
by the admin: **Caret Dark** (studio look), **Caret Light**, **Blueprint**
(deep blue, square transparent blocks, thin solid lines, Space Mono),
**Neon** (near-black, vivid palette, per-block-color glow, Space Grotesk),
**Paper** (warm light, solid white cards, subtle shadows, Inter).

## Branding page (`/brands`)

- Left: brand cards (name, canvas+palette chips, fonts, design usage count,
  creator). Read-only state for non-owners (controls disabled, pill shown).
- Right: live mini-schematic preview (two blocks, hub, text label, tight +
  racetrack connectors with arrows) that re-renders on every change, name
  field, Save/Delete/Duplicate/New brand, and control sections: Typography,
  Canvas (bg, dot color + opacity), Palette (7 pickers), Blocks (fill mode,
  tint %, radius, border, shadow incl. glow-in-block-color, surface/text
  colors), Connectors (width, dash incl. dotted, arrow scale, default color).

## Editor integration

- Brand dropdown in the editor header ("Studio default" + all brands).
  Switching restyles the canvas immediately, marks the design dirty, and is
  persisted with the design (`brandId` in PUT).
- Inspector swatches become the brand palette; new elements/connectors take
  brand defaults; Google Fonts load on demand (`ensureBrandFonts`).
- PNG export inherits the brand automatically (computed styles).

## API

```
GET    /api/brands           → { brands: [{ ..., creator, design_count }] }
POST   /api/brands           { name, config }
GET    /api/brands/:id
PUT    /api/brands/:id       { name?, config? }   (creator or admin)
DELETE /api/brands/:id       (creator or admin)
```

## Code

`server/brands.js` (presets), `server/routes.js` (CRUD), `server/db.js`
(seeding), `client/src/brand.js` (resolver), `client/src/pages/Brands.jsx`
(page + preview), `client/src/pages/Editor.jsx` (application).
