# AGENTS.md

Shared instructions for everyone who works in this repository: Claude Code, Cursor, Copilot, other agents, and people. Tool-specific files (`CLAUDE.md`) point here.

## How this repository works

This is Housedex, an app built on the GraphKit platform. The platform (engine graphkitd, store, connectors, MCP server, CLI framework, agent kit) is the npm package `agent-graphkit`, built from [`agent-graphkit/graphkit`](https://github.com/agent-graphkit/graphkit). Housedex uses only its entry points (`agent-graphkit/core/api` and so on), at the one version in `package.json`.

The product knowledge base, the blueprint, lives in `agent-graphkit/graphkit` under `blueprint/`: read `00-product-core.md` and `apps/housedex.md` before a task, then the documents that relate to it. Feature specs (`FEAT-nnn`, `AC-nnn.n`) are there too.

| Folder | What it is |
|---|---|
| `program/` | The app definition and the `housedex` and `housedex-mcp` entry points |
| `model-pack/` | The starting model, with the writing templates and the guidance per domain, that the first start copies into a workspace |
| `container/` | The container image, its entry points and its tests |
| `custom_components/housedex/`, `hacs.json` | The Home Assistant integration and card, which HACS installs from a release |
| `home-assistant/` | The build of the card's drawing libraries, and the card's tests |
| `fixtures/` | A fictional household for tests |
| `plugin/`, `.claude-plugin/` | The plugin for Claude Code, Grok Build and Hermes, which the platform generates, and the marketplace that lists it |
| `tools/` | The bundler of the container image, and the plugin generator |

## Rules

1. **The platform comes first.** A change Housedex needs from the platform is made and released in `agent-graphkit/graphkit`, then Housedex moves to that version. Don't copy platform code here, and don't import its files by path.
2. **Keep the blueprint true.** When a change here makes a blueprint statement wrong, open the matching change in `agent-graphkit/graphkit`, and link it from the PR.
3. **New behaviour starts with a spec** in the blueprint's `features/`. Small fixes and refactors don't.
4. **Use the domain's words** from the blueprint's `03-domain-data.md`.
5. **Link acceptance criteria to tests.** When a test covers `AC-nnn.n`, put the ID in the test name or a `// covers: AC-nnn.n` comment.
6. **Report drift you didn't cause** in your PR. Don't fix it in passing.

## Checks

Node.js 26 LTS (minimum 22.18). `npm ci`, then `npm run typecheck` and `npm test`. After updating `agent-graphkit`, run `npm run gen:plugin`; a test fails while the plugin is stale. The card's drawing libraries: `npm ci` and `npm run build` in `home-assistant/`. The image needs Docker: `docker build --file container/Dockerfile --tag housedex .`, then `HOUSEDEX_IMAGE=housedex npx vitest run container`.
