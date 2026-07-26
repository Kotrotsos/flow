# Flow — Feature Specifications

One spec per feature, describing behavior as implemented. Update the relevant
spec whenever a feature changes; specs are the contract between the editor,
the API, and the design agent.

| Spec | Feature |
|---|---|
| [01-authentication.md](01-authentication.md) | Users, roles, login, admin-only registration |
| [02-projects-and-designs.md](02-projects-and-designs.md) | Projects, designs, design data, checkpoints |
| [03-templates.md](03-templates.md) | Built-in starter diagram templates |
| [04-editor.md](04-editor.md) | Schematic Studio editor: canvas, connectors, interactions |
| [05-elements.md](05-elements.md) | Element variants: block, hub, text, icon (+ text backgrounds) |
| [06-containers.md](06-containers.md) | Container grouping frames |
| [07-branding.md](07-branding.md) | Brands (themes): config, presets, Branding page |
| [08-typography.md](08-typography.md) | Font library, brand typography, per-element overrides |
| [09-design-agent.md](09-design-agent.md) | The design agent: brief in, verified diagram out |
| [10-verification.md](10-verification.md) | Geometric and structural design verification |
| [11-api.md](11-api.md) | REST API for external clients and agents |
| [12-deployment.md](12-deployment.md) | Infrastructure: Railway, Postgres, environment |
| [13-undo-redo.md](13-undo-redo.md) | Snapshot history: undo/redo with coalescing |
| [14-multi-select.md](14-multi-select.md) | Marquee, group drag, smart guides, align/distribute |
| [15-auto-layout.md](15-auto-layout.md) | Auto-align: snap near-misses into rows/columns (editor, API, agent, MCP) |
| [16-version-history.md](16-version-history.md) | Revisions: record, dedup, preview, restore |
| [17-share-links.md](17-share-links.md) | Public read-only links + live embeddable SVG |
| [18-mcp-server.md](18-mcp-server.md) | Model Context Protocol server at /mcp |
| [19-iconsets.md](19-iconsets.md) | Pluggable icon sets (lucide default, Azure, brand logos) |
| [20-admin.md](20-admin.md) | Admin dashboard + per-user rate limits |
| [21-local-agent-skill.md](21-local-agent-skill.md) | flow-diagrams skill for local coding agents + editor live-pickup of external saves |

Testing: `npm test` runs the node:test suite in `test/` against a local
Postgres (docker `flow-postgres`, port 5433). Features land red/green: failing
tests first, then the implementation.

Conventions used throughout:

- A **design** is `{ blocks: [], conns: [] }` (JSONB in Postgres).
- **Sides** are `top | right | bottom | left`; **ports** are `0 | 1 | 2` at
  1/4, 1/2, 3/4 along a side.
- The **studio palette** (default brand): `#4f97df` blue, `#3fb950` green,
  `#e3b341` yellow, `#db6d5a` coral, `#d08bf0` magenta, `#5fd0d8` cyan,
  `#8b93a1` gray.
- The UI implements the "Schematic Studio" design from the Caret terminal
  design system (claude.ai/design project "Terminal application design
  system").
