# Typography

## Overview

Typography is controlled at two levels: **brand** (title/body family, size,
weight, uppercase) and **per element** (family, weight, italic — plus size
and line-height on text labels). Elements inherit the brand unless
overridden.

## Font library

Curated set in `client/src/brand.js` (`FONTS` / `FONT_GROUPS`), grouped in
pickers:

- **Sans**: System, Inter, DM Sans, Manrope, Space Grotesk, Sora, Outfit,
  Archivo, IBM Plex Sans
- **Mono**: JetBrains Mono, IBM Plex Mono, Space Mono, Fira Code, Roboto Mono
- **Handwritten**: Caveat, Shantell Sans
- **Display**: Bebas Neue

Loading: `ensureFont(name)` injects a Google Fonts stylesheet **on demand**
(once per family) with weight ranges 400–700 and italic axes where the
family provides them, so weights/italics render as real cuts. Families
without true italics (Manrope, Space Grotesk, Sora, Outfit, Fira Code,
Caveat, Bebas Neue) fall back to synthesized styles. Fonts referenced by a
loaded design, a brand, or a picker choice are ensured at load/choose time.

## Brand level (spec 07)

`fontTitle`, `fontBody` (family keys), `titleSize`, `bodySize`,
`titleWeight` (default 700), `bodyWeight` (default 400), `titleUppercase`.
Set on the Branding page (Title/Body font selects + weight segmented
controls Reg/Med/Semi/Bold + size sliders + uppercase toggle).

## Per-element level

| Field | Applies to | Values | Default |
|---|---|---|---|
| `font` | block, hub, text, container label | family key | brand family |
| `weight` | same | 400 · 500 · 600 · 700 | brand `titleWeight` |
| `italic` | same | boolean | false |
| `fontSize` | text only | 8–48 px | brand `titleSize` + 1 |
| `lineHeight` | text only | 0.9–2.2 | 1.2 |

Semantics: a per-element `font` applies to both the title and the
description of a block/hub; `weight` applies to the title/label (descriptions
use the brand `bodyWeight`); `italic` applies to all of the element's text.

Inspector: Font select (with "Brand default" option, grouped by category),
Weight segmented control, Italic toggle — on every variant except `icon`;
Size and Line height sliders on text labels.

## Rendering

`client/src/pages/Editor.jsx` `_renderBlock` resolves
`fam = fontCss(b.font) || brand family`, `w = b.weight || B.titleWeight`,
italic prefix, and builds CSS `font` shorthand per variant. `blockVisual`
in `brand.js` carries the brand-level weights so the Branding preview
matches the canvas. PNG export reads computed `fontStyle`/`fontWeight`/
`fontSize`/`fontFamily` from the DOM, so exports are exact.

## Agent interplay

The agent format spec documents `font`, `weight`, `italic`, `fontSize`,
`lineHeight`; `normalizeData` passes them through untouched.

## Code

`client/src/brand.js` (FONTS, FONT_GROUPS, WEIGHTS, ensureFont,
effectiveBrand, blockVisual), `client/src/pages/Editor.jsx` (resolution +
inspector), `client/src/pages/Brands.jsx` (brand controls).
