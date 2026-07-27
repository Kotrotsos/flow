# Flow MCP server

## Overview

A Model Context Protocol server at `/mcp` (streamable HTTP) so agent clients —
Claude Code, Claude Desktop, custom agents — can drive Flow directly.
Implementation: `server/mcp.js`, mounted in `server/app.js`.

## Transport and auth

- `POST /mcp` with a **stateless** `StreamableHTTPServerTransport` per request
  (`sessionIdGenerator: undefined`, JSON responses). GET/DELETE return 405.
- Authentication: the same JWT bearer tokens as the REST API (`requireAuth`).
  Get a token from `POST /api/auth/login`. Unauthenticated connections are
  rejected at initialize.
- Every tool enforces ownership (admin sees all), identical to REST semantics.

In-app help: an "Agent access" button in the global header (every page) and
an "Agent access" section in the editor inspector's empty state both open
the shared "Connect Claude via MCP" dialog (`client/src/McpConnect.jsx`)
with a copyable `claude mcp add` one-liner and a Claude Desktop config
snippet, both pre-filled with the server origin and the signed-in user's
token (30-day TTL noted in the dialog).

Client config example:

```json
{
  "mcpServers": {
    "flow": {
      "type": "http",
      "url": "https://flow-production-8d54.up.railway.app/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

## Tools (15)

| Tool | Purpose |
| --- | --- |
| `list_projects` | Projects with design counts |
| `create_project` | New project |
| `list_designs` | Designs in a project (counts, share status) |
| `get_design` | Full design incl. diagram data |
| `create_design` | Blank, from `templateKey`, or with explicit data |
| `update_design` | Rename / set brand / replace data (validated + palette-normalized) |
| `delete_design` | Permanent delete (revisions cascade) |
| `list_templates` / `get_template` | Built-in template catalog |
| `list_brands` | Available brands/themes |
| `list_icons` | Search icon catalogs (lucide + azure) for exact slugs |
| `verify_design` | Structural verifier report |
| `auto_layout` | Align near-misses + save + revision |
| `share_design` | Enable/disable the public link, returns URLs |
| `generate_design` | Run the design agent on a brief, headless |

`generate_design` runs the same agent loop as the editor
(`createAgentRun` + `agentLoop` in `server/agent.js`) but **headless**: the
`ask_user` tool is auto-answered with "make a reasonable assumption", the
design is checkpointed first, and the result reports status, summary, verifier
report and final block/conn counts. Tool failures return `isError` content,
never protocol errors.

## Rate limits

Mutating tools (`create_project`, `create_design`, `update_design`,
`delete_design`, `auto_layout`, `share_design`) are limited to **60 per rolling
30 minutes** per user — generous enough for an interactive agent editing
session (see spec 21), still a hard stop for a runaway loop; read-only tools
are unlimited. `generate_design` instead
counts against the agent limit (2/min, 10/day). Over-limit returns an `isError`
result with the reason. Defaults are admin-overridable per user (spec 20).

## Acceptance criteria

1. `tools/list` exposes exactly the 15 tools above.
2. A full round-trip (template → create → verify → auto_layout → share →
   public SVG fetch) succeeds over MCP and is visible through the REST API.
3. Invalid `update_design` data is rejected with a clear error.
4. No tool returns another user's rows.
