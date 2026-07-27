# Codebase → diagram

The point of drawing from a local agent: the diagram reflects the *actual*
system, with real names. Read first, draw second.

## Reading order

Stop as soon as you can name every box and arrow — this is a skim, not an
audit.

1. `README` — the system's own story of itself.
2. Package manifests (`package.json`, `pyproject.toml`, `go.mod`...) —
   runtime, frameworks, notable clients (Anthropic SDK, pg, redis, kafka...).
3. Entrypoints and route/service definitions — the real component inventory
   and its wiring.
4. `docker-compose.yml`, k8s manifests, **Terraform / Bicep / ARM** — the
   deployment truth: services, stores, queues, networks. For a deployment
   diagram, IaC outranks the code.
5. `.env.example`, CI configs — external dependencies the code only implies.

## Mapping code to blocks

| component | variant | color | icon |
| --- | --- | --- | --- |
| user / client / browser | `icon` | gray | `globe`, `message-square` |
| frontend app | `block` | coral | `layers`, `code` |
| API / backend service | `block` | blue | `server`, `terminal` |
| LLM / model call | `block` | coral | `brain`, `cpu` |
| agent / orchestrator | `block` | magenta | `cpu`, `git-branch` |
| tool / job / worker | `block` | green | `wrench`, `zap` |
| database / storage | `block` | green or cyan | `database`, `folder` |
| queue / scheduler / async | `block` | yellow | `zap`, `corner-down-left` |
| external third-party API | `block` | cyan | `cloud`, `globe` |
| shared bus / gateway / router | `hub` | blue | `git-branch` |
| infra / config / auth | `block` | gray | `lock`, `file-text` |

Pick one meaning per color per diagram and keep it consistent; the exact
assignment matters less than the consistency.

- **Titles**: the real name, shortened — `AUTH SERVICE`, `POSTGRES`,
  `STRIPE`. Uppercase short titles read best on cards.
- **Desc**: one clause of behavior from the code ("JWT login, 30d tokens"),
  not a restatement of the title. Real table/queue/route names beat generic
  words.
- **Azure resources from IaC**: use `azure`-set icons named by the actual
  resource type, title from the resource name in the template. Resolve slugs
  with `list_icons` (e.g. "app service", "front door", "sql database").

## Scope

- One diagram = one question answered (how is it deployed? what happens on a
  request? how do services relate?). Offer follow-up designs in the same
  project rather than one mega-diagram.
- Leave out: test infra, linters, build tooling, dotfiles — unless the
  diagram is *about* them.
- When the code and its README disagree, draw the code, and tell the user
  about the drift.
