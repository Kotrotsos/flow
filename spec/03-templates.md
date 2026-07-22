# Templates

## Overview

Eleven curated, technically accurate starter diagrams in exact Schematic
Studio format (`{ blocks, conns }`). Code-defined in `server/templates.js` —
not stored in the database — and served read-only through the API. Used by
the "New design" gallery and by the design agent as reference patterns.

## Catalog

| Key | Name | Category | Accuracy notes |
|---|---|---|---|
| `agent-loop` | Agent loop | Agent patterns | The canonical loop: MODEL → TOOL CALL → TOOL RUNS → OBSERVATION with a racetrack feedback edge back to MODEL and an ALWAYS IN CONTEXT hub. Mirrors the Schematic Studio reference diagram verbatim. |
| `react-loop` | ReAct loop | Agent patterns | Thought → Action → Observation cycle with a solved? gate (per the ReAct paper). |
| `orchestrator-workers` | Orchestrator – workers | Agent patterns | Orchestrator LLM defines subtasks at runtime, N workers, synthesizer. Note block: subtasks are dynamic, not hardcoded. |
| `evaluator-optimizer` | Evaluator – optimizer | Agent patterns | Generator → candidate → evaluator → pass? gate; feedback loops back to the generator (racetrack). |
| `prompt-chaining` | Prompt chaining | Workflow patterns | Fixed sequential LLM calls with a programmatic gate; fail path exits. |
| `routing` | Routing | Workflow patterns | Router LLM classifies input to one of three specialists, converging on output. |
| `parallelization` | Parallelization | Workflow patterns | Split (sectioning or voting) → parallel LLM calls → aggregator. |
| `mcp` | How MCP works | Core concepts | Host app embeds one MCP client per server; JSON-RPC 2.0 over stdio/streamable HTTP; server exposes tools/resources/prompts wrapping external systems. |
| `skills` | How skills work | Core concepts | Progressive disclosure levels 1–3: metadata preloaded → SKILL.md on match → bundled files/scripts on demand. |
| `llm-inference` | How an LLM works | Core concepts | Autoregressive pipeline: tokenizer → embeddings → transformer ×N → sampling → next token appended (racetrack loop) until stop token. |
| `rag` | RAG | Core concepts | Two lanes — ingestion (offline: chunk → embed → vector store) and query (runtime: embed → k-NN → top-k → prompt assembly → LLM). |

## Conventions inside templates

- Standard blocks 190×62; hubs 300×52; x-columns step 280 starting ~150;
  rows step 180–220.
- Colors follow the semantic mapping: model=coral, process=blue, tool=green,
  decision=yellow, data=cyan, output=magenta, actor/input=gray.
- Edge labels are `text` blocks with `bg: "canvas"` (connectors have no label
  field).
- Feedback/loop edges use `route: "racetrack"`; forward flow uses `tight`.
- Helper constructors in `templates.js`: `blk()`, `hub()`, `txt()`, `conn()`.

## API

```
GET /api/templates        → { templates: [{ key, name, category, description, blockCount, connCount }] }
GET /api/templates/:key   → { template: { ..., blocks, conns } }
```

Instantiation: `POST /api/projects/:id/designs { templateKey }` copies the
template's blocks/conns into a new design (unknown key → 400).

## Consumers

- "New design" modal (`ProjectDetail.jsx`) — gallery grouped by category.
- Design agent `get_template` tool — accurate reference patterns.

## Code

`server/templates.js` (single source of truth), `server/routes.js`
(endpoints).
