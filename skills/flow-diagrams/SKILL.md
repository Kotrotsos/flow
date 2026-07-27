---
name: flow-diagrams
description: >
  Create and edit architecture diagrams in a Flow (Schematic Studio) workspace
  from a local coding agent. Use when the user asks to diagram a system,
  architecture, codebase, pipeline, or AI workflow "in Flow", or to update an
  existing Flow design. Reads the local codebase for context, authors the
  diagram via Flow's MCP tools or REST API, verifies it, and hands off to the
  visual editor where the user can keep tweaking — while you keep editing
  alongside them.
---

# Flow diagrams

Flow is a schematic diagram studio. You author diagrams as JSON
(`{ blocks: [], conns: [] }`), Flow renders, verifies, and hosts them, and the
user refines them in a visual editor. The editor picks up your saves live
(open tabs poll for external changes), so the user watches the diagram appear
as you work.

You are better placed than Flow's built-in generator for anything grounded in
a codebase: you can read the actual code and use real names. Author diagram
JSON yourself; don't delegate to `generate_design` unless the user wants a
generic concept diagram with no local context.

## Connect

Prefer the **`flow` MCP server** if configured (tools: `list_projects`,
`create_project`, `list_designs`, `get_design`, `create_design`,
`update_design`, `delete_design`, `list_templates`, `get_template`,
`list_brands`, `list_icons`, `verify_design`, `auto_layout`, `share_design`,
`generate_design`).

Otherwise use the REST API with env vars `FLOW_BASE_URL` and `FLOW_TOKEN`
(same endpoints, `Authorization: Bearer $FLOW_TOKEN` — see
`references/format.md` for the endpoint list). If neither is available, ask
the user to click "Agent access" in Flow's top header (any page) — the
dialog produces a ready-made `claude mcp add` command.

Tokens live 30 days; a 401 means log in again via `POST /api/auth/login`.

## Workflow

1. **Read before you draw.** For codebase diagrams, skim the README,
   entrypoints, route/service definitions, docker-compose / IaC, and env
   examples first. Use real component names from the code. See
   `references/codebase-to-diagram.md` for the reading order and the
   code→block mapping conventions.
2. **Confirm scope in one question** if the brief is ambiguous — which view
   does the user want (system overview, request flow, deployment, data
   model)? One question, then commit.
3. **Author the JSON.** Full format in `references/format.md`, layout recipes
   in `references/patterns.md`. Design the layout on a grid before writing
   coordinates; don't place blocks ad hoc.
4. **Brand watermark (default on).** Search `list_icons` for set `brand`. If
   the workspace has one, place its logo mark as an `icon` block in the top
   corner (see `references/patterns.md` § Watermark). Tell the user it's a
   default they can move or delete like any block.
5. **Create, then verify.** Designs live in projects: `list_projects` and
   reuse the obvious match (e.g. a project named after this repo), else
   `create_project` (repo name, one-line description) — don't ask the user
   which project unless several plausibly match. Then `create_design` with a
   `projectId`, your `data`, a descriptive `name`, and a `brandId` from
   `list_brands` if the user has a house theme. Run `verify_design`, fix
   every issue you agree with, re-verify until clean. Fix errors always;
   fix warnings unless they're intentional (a deliberate self-loop, say).
   `references/troubleshooting.md` maps every verifier code to its fix.
   To *edit* an existing diagram instead, find it with `list_designs` and
   skip to step 7.
6. **Hand off.** Give the user the editor URL (`$BASE/designs/<designId>`)
   and offer a public link via `share_design`.
7. **Iterate politely.** The user edits visually while talking to you, so
   **always `get_design` immediately before every edit** and apply your
   change to what you fetched — never to your last-known copy, and never
   regenerate from scratch unless asked. Batch related changes into one
   `update_design` call: mutating calls are rate-limited (60 per 30 min by
   default), and every save writes a revision the user may want to step
   through. Anything you overwrite stays recoverable via version history.

## Icons

Never guess icon slugs — resolve them with `list_icons` (sets: `lucide`
line icons, `azure` full-color service icons, `brand` workspace logos).
For Azure architecture diagrams parsed from IaC, use `azure` set icons with
an icon-plus-text-label pattern rather than generic boxes.

## Templates

`list_templates` has accurate starter diagrams for AI concepts (agent-loop,
mcp, rag, react-loop, the workflow patterns...). Starting from a template and
editing beats drawing a well-known concept from zero.
