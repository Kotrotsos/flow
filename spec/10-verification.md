# Design Verification

## Overview

A pure server-side function, `verifyDesign({ blocks, conns })`, that checks
a design structurally and geometrically. Returns
`{ ok, issues: [{ severity: "error"|"warning", code, message }] }` where
`ok` means zero errors. Used by the design agent's `verify_design` tool
(fix-until-clean loop) and exposed at `GET /api/designs/:id/verify`.

## Checks

### Structural (errors unless noted)

| Code | Condition |
|---|---|
| `empty` | No blocks at all (short-circuits). |
| `block-no-id` / `dup-id` | Missing or duplicate block ids. |
| `bad-variant` | Variant not in block/hub/text/icon/container. |
| `bad-geometry` | Non-finite x/y or non-positive w/h. |
| `no-title` (warn) | Block/hub without a title. |
| `conn-no-id` / `dup-conn-id` | Missing/duplicate connector ids. |
| `dangling-conn` | Endpoint references a missing block. |
| `bad-side` / `bad-port` | Side not top/right/bottom/left; port not 0/1/2. |
| `conn-to-text` (warn) | Connector attached to a text label. |
| `self-loop` (warn) | from.block === to.block. |

### Geometric

"Solid" elements = blocks/hubs/icons (text and containers are exempt —
containers are supposed to overlap).

| Code | Severity | Condition |
|---|---|---|
| `overlap` | error | Solid rects intersect (6px tolerance). |
| `crowded` | warning | Solid rects closer than 20px. |
| `text-on-block` | warning | Text label overlaps a solid block. |
| `misaligned-row` | warning | Same-variant, same-height blocks whose y differs by 1–12px (near-miss rows must share exact y). |
| `misaligned-col` | warning | Same for x / columns. |
| `port-collision` | warning | Two connectors using the identical block/side/port (arrowheads stack). |
| `conn-through-block` | warning | A connector's path passes through an unrelated solid block (4px inset). |
| `label-needs-bg` | warning | A text label without `bg` sits on a connector path — suggest `bg: "canvas"`. |
| `island` | warning | A solid non-icon block with no connectors while the design has connectors. |

### Path geometry

Connector paths are reconstructed exactly as the editor routes them:
`portPoint` (ports at 1/4, 1/2, 3/4), orthogonal "tight" waypoints with the
24px escape stub and `midT`, racetrack bezier sampled at 25 points (or
catmull-rom waypoints), straight lines. Segment-vs-rect intersection is
sampled (12 steps/segment).

## Consumers

- **Design agent**: instructed to fix every error and address warnings
  sensibly (alignment, spacing, backgrounds, rerouting), then re-verify;
  it may leave justified warnings with an explanation.
- **API clients**: `GET /api/designs/:id/verify` for external validation.

## Extending

Add checks as `err(code, message)` / `warn(code, message)` in
`verifyDesign`. Keep messages actionable (say what to change) — the agent
uses them verbatim as fix instructions. Update this spec and the agent
tool description when codes change.

## Code

`server/verify.js`; endpoint in `server/agent.js` (`agentRouter`).
