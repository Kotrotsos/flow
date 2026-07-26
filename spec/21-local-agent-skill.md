# Local agent skill (flow-diagrams)

## Overview

`skills/flow-diagrams/` packages Flow for local coding agents (Claude Code
and other Agent Skills-compatible clients): an agent that can read a codebase
authors diagrams in the user's Flow workspace, the open editor picks up the
saves live, and the user iterates by talking to the agent or editing
visually. The skill is instruction-only — no scripts; Flow's MCP server
(spec 18) and REST API (spec 11) are the execution engine.

## Contents

```
skills/flow-diagrams/
├── SKILL.md                        # trigger + core workflow
└── references/
    ├── format.md                   # blocks/conns contract, palette, REST fallback
    ├── patterns.md                 # grid, connectors, containers, watermark, recipes
    ├── codebase-to-diagram.md      # reading order, code→block mapping
    └── troubleshooting.md          # verifier codes, API errors, editor sync
```

Install: copy `skills/flow-diagrams/` into `~/.claude/skills/` (global) or a
project's `.claude/skills/`. The README's "Use Flow from your coding agent"
section documents this.

## Workflow contract

The skill instructs the agent to:

1. Prefer MCP (`flow` server, spec 18), fall back to REST with
   `FLOW_BASE_URL`/`FLOW_TOKEN`, and point users at the editor's "Agent
   access" dialog when neither is set up.
2. Read the codebase before drawing; use real component names; map code to
   blocks/colors/icons per `codebase-to-diagram.md`.
3. Author `{ blocks, conns }` JSON directly. `generate_design` (server-side
   agent, spends the server's Anthropic budget) is reserved for briefs with
   no local context.
4. Place the workspace logo (brand iconset, spec 19) as an `icon` block in
   the top-right corner of every new design — an ordinary, deletable block;
   never re-added once the user removes it.
5. Verify → fix → re-verify until clean (spec 10 codes mapped to fixes in
   `troubleshooting.md`), then hand off the editor URL.
6. Re-`get_design` immediately before every edit (the user edits visually in
   parallel; last write wins), batch changes into few `update_design` calls,
   and rely on revisions (spec 16) as the safety net.

## Editor: external-change pickup

`client/src/pages/Editor.jsx` polls `GET /api/designs/:id` every 4s
(`_pollRemote`), comparing `updated_at` against the last stamp it saw
(refreshed on load and after every save):

- Skipped while the tab is hidden, a drag is active, the built-in agent is
  running, a revision preview is open, or a save is in flight.
- Remote change + clean canvas (`saveState === 'saved'`): applied like an
  agent design event — reseed, snapshot to undo history (`external`), fit
  view. Name, brand and checkpoint state follow.
- Remote change + unsaved local edits: a warning banner ("design changed
  outside this editor") offers **Load newest** (applies remote; local state
  remains one undo away) or **Keep mine** (dismisses that stamp; the next
  local save overwrites it — recoverable via version history). Saving while
  the banner shows also dismisses it.

## Rate limits

The `mcp` bucket default is 60 mutating calls per rolling 30 minutes
(spec 18, spec 20) — sized for an interactive skill session, still a
backstop against runaway loops. `generate_design` stays on the stricter
`agent` bucket.

## Acceptance criteria

1. An external `update_design` appears in an open, idle editor within ~5s
   without a manual refresh.
2. With unsaved local edits, an external save shows the banner instead of
   clobbering; both banner paths behave as specified and the losing side
   stays recoverable (undo or revisions).
3. The editor's own saves never trigger the banner or a reload.
4. A fresh agent following only `SKILL.md` + references produces a design
   that passes `verify_design` with zero errors, watermark included.
