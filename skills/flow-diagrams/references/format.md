# Flow diagram format

A design's `data` is `{ "blocks": [...], "conns": [...] }`. Coordinates are
canvas pixels, origin top-left, +x right, +y down.

## Blocks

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

`variant`:

| variant | default size | use |
| --- | --- | --- |
| `block` | 190×62 | standard card: icon + title + desc |
| `hub` | 300×52 | wide pill — buses, routers, shared layers |
| `text` | auto | free label; also used as edge labels |
| `icon` | 52×52 | icon only — actors, logos, small symbols |
| `container` | any | grouping frame drawn behind everything |

Container extras: `shape` (`rect|circle`), `title`, `labelPos`
(`tl|tr|bl|br` rect, `top|bottom` circle), `labelInside` (bool), `dash`
(`solid|dashed|dotted`), `lineWidth` (1–4), `tint` (bool faint fill), and for
circles `spin` (`none|cw|ccw` — draws a turn-direction arrow). Only the
outline and label are clickable, so contained blocks stay interactive.

Text extras: `bg` — `"canvas"` (fills with the canvas color, masks connector
lines underneath), `"surface"` (chip), `"#rrggbb"`, or omit for transparent.
`fontSize` (px) and `lineHeight` (multiplier).

Typography (block/hub/text): `font` (one of `System, Inter, DM Sans, Manrope,
Space Grotesk, Sora, Outfit, Archivo, IBM Plex Sans, JetBrains Mono, IBM Plex
Mono, Space Mono, Fira Code, Roboto Mono, Caveat, Shantell Sans, Bebas Neue`),
`weight` (`400|500|600|700`), `italic` (bool). Omit all three to inherit the
design's brand.

`color` — always one of the studio palette (other values are normalized to
the nearest entry):

| hex | name | conventional meaning |
| --- | --- | --- |
| `#4f97df` | blue | processes, app services |
| `#3fb950` | green | tools, actions, data stores |
| `#e3b341` | yellow | decisions, queues, async |
| `#db6d5a` | coral | models/LLMs, user-facing entry points |
| `#d08bf0` | magenta | outputs, AI components |
| `#5fd0d8` | cyan | data, external APIs |
| `#8b93a1` | gray | actors, infra, supporting cast |

`icon` + `iconSet`:

- `iconSet` absent → `icon` is a lucide name: `cpu wrench square-terminal
  corner-down-left database server cloud git-branch box layers code terminal
  brain message-square zap file-text check lock pin arrow-right folder globe`
- `iconSet: "azure"` → `icon` is an azure slug (~636 official service icons)
- `iconSet: "brand"` → `icon` is a workspace logo slug
- Resolve non-lucide slugs with `list_icons` — never guess.

## Connectors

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

- `side`: `top|right|bottom|left`; `port`: `0|1|2` at 1/4, 1/2, 3/4 of the
  side. Two connectors must not share a block-side-port.
- `route`: `tight` (orthogonal, rounded) — the default choice; `racetrack`
  (curve — feedback loops); `straight`.
- `arrow`: `none|end|both`; `dash`: `solid|dashed|dotted`.
- Connectors have no label field — place a `text` block with `bg: "canvas"`
  near the midpoint instead.

## REST endpoints (fallback when MCP is absent)

All under `$FLOW_BASE_URL/api`, JSON bodies,
`Authorization: Bearer $FLOW_TOKEN`.

```
POST /auth/login                    { username, password } → { token }
GET  /projects                      → { projects }
POST /projects                      { name, description? }
GET  /projects/:id                  → { project, designs }
POST /projects/:id/designs          { name?, templateKey?, data?, brandId? }
GET  /designs/:id                   → { design }        (design.data holds blocks/conns)
PUT  /designs/:id                   { name?, data?, brandId? }
GET  /designs/:id/verify            → { ok, issues }
POST /designs/:id/autolayout        → snaps near-misses to alignment
GET  /templates  ·  GET /templates/:key
GET  /brands
```

Icon slugs over REST: fetch the public manifest
`$FLOW_BASE_URL/iconsets/<set>/manifest.json` (sets `azure`, `brand`; entries
`{ name, title, category }`) and match locally. Lucide names are the fixed
list above.

Editor URL for handoff: `$FLOW_BASE_URL/designs/<designId>`.
