# Icon sets

## Overview

Blocks, hubs and icon elements can draw their icon from pluggable icon sets.
The default set is the built-in lucide line icons (stroke, tinted by the
element color). Additional sets are full-color SVG collections served by the
server — currently **Azure** (Microsoft's official Azure Public Service
Icons, ~636 icons) and **Brand** (the workspace's own logos); more sets can
be added the same way.

## Data model

Blocks gain an optional `iconSet` field: absent/null means lucide (`icon` is
a lucide name); `"azure"` / `"brand"` means `icon` is a slug in that set
(e.g. `app-services`, `nxtphase-mark`). `normalizeData` passes the field
through untouched.

## Pipeline

`scripts/build-iconsets.mjs` reads the raw drop in
`asset/Azure_Public_Service_Icons/Icons/**` (category folders), slugs each
filename (numeric prefix and `icon-service` boilerplate stripped, lowercase,
dashes), dedupes, and writes `server/iconsets/azure/<slug>.svg` plus
`manifest.json` (`[{ name, title, category }]`, title-sorted). The built
folder is committed; the source zip is gitignored.

The **brand** set has no build pipeline: its SVGs and `manifest.json` are
hand-maintained directly in `server/iconsets/brand/`. Current entries:
`nxtphase-mark` (square Signal Green mark — the watermark default) and
`nxtphase-wordmark` (wide black wordmark). To add a logo, drop a
`[a-z0-9-]`-slugged `.svg` in the folder and append its
`{ name, title, category }` to the manifest.

## Serving

`GET /iconsets/<set>/manifest.json` and `GET /iconsets/<set>/<slug>.svg` —
public, `express.static` with 1-day cache, followed by a 404 backstop so
misses never fall through to the SPA (the SPA fallback also excludes
`/iconsets/`).

## Rendering

- **Editor** (`client/src/icons.jsx`): `Icon` takes a `set` prop; non-lucide
  sets render an `<img src="/iconsets/<set>/<name>.svg">` (full-color, so
  the element color does not tint it).
- **Icon picker** (inspector): a Default/Azure/Brand segmented control above
  the grid. Non-default modes share one grid component (`_svgIconGrid`) with
  a search box (title + category match, first 72 hits) over the set's
  manifest, loaded lazily on first open. Choosing a default icon clears
  `iconSet`.
- **Server SVG** (`server/svg.js`): for `iconSet` blocks the file content is
  inlined as a nested `<svg>` with injected x/y/size (root width/height
  stripped). Set and name are `[a-z0-9-]` allowlisted — stored design data
  can never address arbitrary files.
- **PNG export**: `.dcic` spans containing an `<img>` are drawn via
  `drawImage` (same-origin, canvas stays clean).

## Agent & MCP awareness

The design agent's system prompt documents `iconSet`, the azure and brand
catalogs, and the icon-plus-text-label pattern for cloud architecture briefs;
its `find_icons` tool searches all catalogs so slugs are resolved, never
guessed. MCP clients get the same via the `list_icons` tool. Both are backed
by `searchIcons` in `server/icons.js` (manifests cached, 40-result cap).

## Acceptance criteria

1. Azure manifest serves 500+ entries, brand manifest 2+, each
   `{ name, title, category }`.
2. Icon misses and traversal attempts 404 (never the SPA page).
3. `renderSVG` inlines azure/brand icons in public share SVGs; hostile names
   render nothing and leak nothing.
4. Default set behaves exactly as before (`iconSet` absent).
