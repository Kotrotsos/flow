# Elements (Block Variants)

## Overview

Every canvas element is a "block" with a `variant`. Shared fields:

```json
{ "id", "variant", "x", "y", "w", "h", "icon", "color", "title", "desc" }
```

plus optional per-element typography (`font`, `weight`, `italic` — spec 08)
and variant-specific fields below. Colors come from the active brand palette.

## Variants

### `block` — standard card (default 190×62)

Rounded card: colored left icon + UPPERCASE mono title row + secondary
description line. Fill/border/radius/shadow come from the brand (tint of the
block color into the surface by default). Convention: title 1–3 words,
desc 3–6 lowercase words.

### `hub` — context pill (default 300×52)

Full-radius pill for "always present" context (e.g. system prompt · tools ·
history). Icon + small mono title in the block color + inline description.

### `text` — free label (default 180×34)

Label-only element, no border/fill by default. Extra fields:

| Field | Values | Behavior |
|---|---|---|
| `bg` | absent · `"canvas"` · `"surface"` · `"#rrggbb"` | Background fill. `canvas` uses the brand canvas color — a label placed on a connector cleanly masks the line and stays correct across brand switches. `surface` renders a chip on the block-surface color. Hex = custom fill. |
| `fontSize` | px (8–48) | Label size; default brand titleSize + 1. |
| `lineHeight` | 0.9–2.2 | Multiplier; default 1.2. Matters when the label wraps. |

Inspector adds Background (None/Canvas/Surface/Custom + color picker), Size
and Line height controls. Template edge-labels and legacy-import labels
default to `bg: "canvas"`.

### `icon` — icon only (default 52×52)

Just the icon at ~78% of the element size, in the element color. No title.

### `container`

Grouping frame — full spec in [06-containers.md](06-containers.md).

## Icon set

Lucide icons, by kebab-case name: `cpu wrench square-terminal
corner-down-left database server cloud git-branch box layers code terminal
brain message-square zap file-text check lock pin arrow-right folder globe`
(inspector grid), plus UI-only icons (frame, save, braces, …). Registry:
`client/src/icons.jsx` `ICON_MAP` / `BLOCK_ICONS`.

## Inspector

Selecting an element shows: Type segmented control (Block / Hub / Text /
Icon / Frame — converting adjusts default dimensions), Title, Description
(block/hub), icon grid (not text/container), typography controls (spec 08),
Color swatches (brand palette), variant extras, Duplicate (⌘D), Delete.

## Semantic color convention

model/LLM → coral · process → blue · tool/action → green · decision →
yellow · data/store → cyan · output/result → magenta · actor/input → gray
(mapped to the nearest entry of the active brand palette).

## Normalization

Anything writing designs through the agent (`apply_changes`) is normalized
server-side: unknown variant → `block`, missing w/h → variant defaults,
missing color → last palette entry, coordinates rounded
(`normalizeData` in `server/agent.js`). The editor renderer additionally
falls back on missing connector widths.

## Code

`client/src/pages/Editor.jsx` (`_renderBlock`, `_panelBlock`),
`client/src/brand.js` (`blockVisual`), `server/agent.js` (`normalizeData`).

## Corner radius

Blocks and hubs take an optional `radius` (px). Unset means the brand default
(`brand.radius`, 10) for blocks and a pill (`height/2`) for hubs. Inspector:
"Corner radius" slider (0-40) with an **Auto** reset that clears the override.
Rendered identically in the editor, PNG export (via computed styles), and the
public share SVG (`rx`, numeric-sanitized).

## Icon sets

Element icons come from pluggable sets — lucide (default) or full-color
server-served sets like Azure via the optional `iconSet` field. See spec 19.
