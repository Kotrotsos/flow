# Design Agent

## Overview

The design agent turns a written brief into a complete, **verified**
schematic. It runs a Claude tool-use loop server-side (manual loop, not
Managed Agents — its tools mutate our own database) and streams progress as
NDJSON so the canvas updates live while it works. The user can stop a run at
any point and always revert to the last good design.

- Models: `claude-sonnet-5` (default) or `claude-opus-4-8`, selectable in
  the UI. Adaptive thinking; `max_tokens` 16000; iteration cap 40.
- Requires `ANTHROPIC_API_KEY` on the server (missing → 500 with a clear
  message; the SDK client is constructed lazily).

## Flow

1. **Checkpoint**: at run start the design's current `data` is copied to
   `designs.checkpoint` (+`checkpoint_at`). Revert restores it — always.
2. **Context**: the first user message carries the brief, design name, brand
   name + palette (colors the agent must use), and the full current design.
3. **Clarify or assume**: if the brief is materially ambiguous the agent
   calls `ask_user` once (all questions batched); the run pauses and the
   stream ends with a `question` event. Answering resumes the same run.
   Otherwise it states an assumption and proceeds.
4. **Build**: `apply_changes` in 2–3 passes (blocks first, then connectors
   and labels) so progress is visible. Each apply saves to the DB and emits
   a `design` event.
5. **Verify loop**: `verify_design` (spec 10) → fix errors and addressable
   warnings → re-verify until `ok` or only justified warnings remain.
6. **Finish**: one-sentence summary, `done` event.

## Tools (server-executed)

| Tool | Purpose |
|---|---|
| `find_icons { query, set? }` | Search the icon catalogs (spec 19): lucide names and azure slugs with titles/categories. The prompt requires resolving azure slugs through this tool — never guessing — and teaches the icon-plus-text-label pattern for cloud architecture briefs. |
| `get_template { key }` | Fetch a built-in reference diagram (spec 03) as an accurate starting pattern. |
| `apply_changes { replace? \| addBlocks/updateBlocks/removeBlockIds/addConns/updateConns/removeConnIds, name? }` | Mutate the design. Updates merge by id. Output is normalized (`normalizeData`): defaults for omitted fields, palette fallback color, rounded coordinates. Saves + emits `design` (and `name`). |
| `verify_design {}` | Run the verifier on the current state; emits `verify`; returns the report to the model. |
| `ask_user { questions: [] }` | Pause for user input. Pending tool results are held on the run; the answer becomes the ask_user tool_result on resume. In **headless** runs (MCP `generate_design`) it never pauses — it is auto-answered with "make a reasonable assumption". |
| `auto_layout {}` | Square up the current state (spec 15): near-aligned blocks snap to exact rows/columns, nothing restructures; the prompt steers the model to place blocks deliberately and finish with one align call. |

Agent saves record `design_revisions` entries with source `agent`; reverting
to the checkpoint records a `restore` revision (spec 16).

The loop lives in `agentLoop(run, send)` with run construction in
`createAgentRun(design, brief, model, { headless })` — shared by the NDJSON
streaming route and the MCP `generate_design` tool (spec 18).

## Streaming protocol

`POST /api/designs/:id/agent` responds `application/x-ndjson`, one JSON
object per line:

| Event | Payload | Meaning |
|---|---|---|
| `run` | `runId`, `model` | Always first; runId is needed for stop/resume. |
| `status` | `text` | thinking / tool name. |
| `text` | `text` | Assistant commentary (brief). |
| `design` | `data` | Full `{blocks, conns}` after each apply — client re-renders + refits. |
| `name` | `name` | Design renamed. |
| `verify` | `report` | `{ ok, issues }`. |
| `question` | `runId`, `questions[]` | Run paused awaiting an answer; stream ends. |
| `done` / `error` / `stopped` | — / `error` / — | Terminal for this stream. |

Request body: `{ brief, model? }` to start; `{ runId, answer }` to resume
after a question. Runs live in an in-memory registry (20-min TTL); a resumed
run must belong to the same design and be in `awaiting` state.

## Stop & revert

- `POST /api/designs/:id/agent/stop { runId }` — sets the stop flag and
  aborts the in-flight Anthropic request (AbortController). Stream emits
  `stopped`. The client also aborts its fetch.
- `POST /api/designs/:id/revert` — restores `data` from `checkpoint`
  (400 if none), stopping any active run on the design first. Returns the
  design (checkpoint stripped).

## Editor UI

Bottom agent bar: ❯ brief input, model select (persisted in localStorage),
Run agent / Stop, Revert (visible once a checkpoint exists). Activity log
overlay (bottom-left of canvas): status/text/verify lines, question form
with answer input, working indicator, dismissable when idle. While a run is
active: canvas element interaction is disabled (`pointerEvents: none` on the
content layer; delete/duplicate keys guarded) but pan/zoom stay live; every
`design` event re-fits the view so the user "sees the interface moving".

## Rate limits

Starting a run is rate limited per user: **2 per minute** and **10 per rolling
day** (defaults; admin-overridable per user, spec 20). Resuming an awaiting run
is free. Over-limit → HTTP 429 with a `Retry-After` header. The MCP
`generate_design` tool shares the same agent counter. Enforcement is on unless
`FLOW_RATELIMIT=off` (the test harness).

## Failure handling

`refusal` stop reason → error event; `max_tokens` → error suggesting a
smaller brief; iteration cap → error; API/network errors → error with
message. All leave the checkpoint intact for revert.

## Code

`server/agent.js` (loop, tools, routes, run registry, system prompt,
normalization), `server/verify.js`, `client/src/pages/Editor.jsx`
(`_agentStream`, `_onAgentEvent`, `_renderAgentBar`, `_renderAgentLog`).
