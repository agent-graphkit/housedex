# Life Hub Graph Engine: Specification

Status: draft v0.1, 2026-12-21. Partly superseded: see `claude/graph-platform-architecture.md` for the architecture (shared engine, ingestion layer, two profiles). The goals, the context-first contract (section 6) and the acceptance criteria (section 16) still stand.
Owner: you. Implementers: you plus any agent (Claude Code, Hermes, others).

## 1. Purpose

The graph engine is the memory and routing layer of the Life Hub. It stores one canonical entity per real-world thing (a dishwasher, a person, a project, an insurance policy) and, hanging off it, small reference nodes that point to every place that thing is represented (Grocy, Actual Budget, Notion, Drive, Home Assistant, GitHub, Google Calendar, and so on).

It stores pointers, never content. The data stays in the spokes.

**The first rule: every agent asks the graph first.** Before an agent reads, writes or answers anything about the user's life, it makes one call, `graph.context`, and gets back everything it needs to proceed: which entities are involved, where each lives, how to fetch it, which skill applies, what it is allowed to do and what is waiting for approval. Section 6 defines how this is made the default and how it is enforced.

## 2. Principles

1. **Context first.** One call returns a complete, size-bounded working context. Agents should rarely need a second discovery call.
2. **Pointers only.** A reference stores where something lives and how to fetch it, never the data itself. Short labels and aliases are the only text kept, for matching.
3. **Bring your own agent.** Everything is exposed through MCP and plain Home Assistant services. No agent-specific code.
4. **Swappable.** The database sits behind a `GraphStore` interface. Spokes sit behind adapters. Export is always possible.
5. **You confirm links once.** Agents and matchers propose. You confirm. Rejections are remembered.
6. **Light.** It has to run comfortably on an old laptop next to Home Assistant.

## 3. Non-goals

- Not a document store, notes app or search engine over your files. It points to them.
- Not a second source of truth for money, inventory or calendar data.
- Not a multi-user or multi-tenant system. One household, one graph.
- Not a replacement for spoke-native features. Agents use the spoke tool once the graph has said where to go.

## 4. Architecture

```
 Agents (Claude Code, Hermes, HA assist, others)
        |  MCP / HA services
        v
 +-------------------------------------------+
 | Home Assistant custom integration "lifehub"|
 |  - Context resolver   - Proposal queue     |
 |  - Query guard        - Approval + audit   |
 |  - Spoke adapters     - Entity publisher   |
 |  - GraphStore interface                    |
 |        |                                   |
 |   Ladybug (embedded, one file)             |
 +-------------------------------------------+
        |  adapters (cached or live per spoke)
        v
 Actual Budget, Notion, Drive, Grocy, GitHub, Google Calendar, ...
```

Decisions:

- **Runtime.** A Home Assistant custom integration (domain `lifehub`). Ladybug runs in-process. The database is a single file under the HA config directory, for example `/config/lifehub/graph.lbug`, included in HA backups.
- **Threading.** All database calls run in the executor, never on the event loop. One writer at a time, enforced by a lock inside the integration.
- **Single owner.** Only the integration opens the database file. Agents never open it directly. They use the services below.
- **Fallback.** If the Python package will not install on the user's Home Assistant install type, the same code runs as a standalone add-on or container exposing the same API over HTTP/MCP. The integration then becomes a thin client. Check this on day one (milestone M0).

## 5. Data model

### 5.1 Node types

| Node | Purpose | Key properties |
|---|---|---|
| `Entity` | Canonical thing the hub owns | `id` (stable, e.g. `ent_home_dishwasher`), `kind`, `name`, `aliases[]`, `domain`, `status`, `created_at`, `updated_at`, `embedding` |
| `Ref` | Pointer to one representation in one spoke | `id`, `spoke`, `external_key`, `ref_kind` (appliance, page, transaction, ...), `label`, `uri`, `fetch` (how to retrieve), `access` (read, read_write), `sync_mode` (cached, live), `last_seen`, `content_hash`, `state` (ok, stale, gone), `embedding` |
| `Spoke` | A connected app | `id`, `name`, `adapter`, `version`, `sync_mode`, `health` |
| `Skill` | A reusable procedure | `id`, `name`, `triggers[]`, `uri` |
| `Capability` | An action an agent may take | `id`, `name`, `tier` (0, 1, 2), `spoke`, `schema_uri` |
| `ProjectHub` | An Entity of kind `project_hub` | same as Entity, plus `project_kind` |
| `Proposal` | A suggested change waiting for approval | `id`, `type`, `payload`, `confidence`, `source`, `status`, `created_at`, `decided_at` |
| `ContextLog` | Record of a context request | `id`, `agent`, `intent`, `entity_ids[]`, `at` |

### 5.2 Relationships

- `HAS_REF` : Entity to Ref. Every Ref hangs off exactly one Entity.
- `LINK` : Entity to Entity, with a `type` property. Types: `STORED_IN`, `DOCUMENTED_BY`, `PURCHASED_VIA`, `AUTOMATED_BY`, `RELATED_TO`, `HANDLED_BY_SKILL`, `PART_OF_PROJECT`. Also `confidence`, `origin` (user, agent, matcher), `confirmed_at`.
- `IN_SPOKE` : Ref to Spoke.
- `ALLOWS` : Spoke to Capability.
- `USES` : Skill to Capability.
- `ABOUT` : Proposal to Entity or Ref.

One generic `LINK` table with a `type` property keeps the schema small and lets new edge types be added without migrations. Edge types are validated against an allow-list table, so typos are rejected.

### 5.3 Indexes

- Full text index on `Entity.name`, `Entity.aliases`, `Ref.label`.
- Vector index on `Entity.embedding` and `Ref.embedding`.
- Exact lookups on `Entity.id` and on (`Ref.spoke`, `Ref.external_key`).

The exact DDL syntax follows the Ladybug documentation at build time. The model above is what matters.

## 6. The context-first contract

### 6.1 The call

`graph.context` is the single entry point for any agent task.

Input:

- `query`: free text, or ids. Example: "when does the dishwasher warranty end?"
- `intent` (optional): `read`, `write`, `plan`, `answer`. Default `answer`.
- `hops`: default 2, max 3.
- `budget_tokens`: default 1500. The response is trimmed to fit.
- `agent`: a name, for the log.

Output, in this fixed order so agents can rely on it:

1. `resolved`: matched entities, each with `id`, `name`, `kind`, `confidence`, `why_matched`.
2. `refs`: for each entity, its pointers, with `spoke`, `ref_kind`, `label`, `fetch`, `access`, `sync_mode`, `freshness`.
3. `neighbors`: entities within `hops`, with the edge type that connects them.
4. `skills`: skills that handle this kind of task, with their triggers.
5. `capabilities`: what the agent may do here, with tier (0 free, 1 logged, 2 needs approval) and the exact tool name.
6. `pending`: proposals and approvals that touch these entities.
7. `warnings`: stale or missing refs, unhealthy spokes, ambiguity.
8. `context_id`: opaque id, valid for 15 minutes, used by write tools.
9. `next`: a short suggested sequence of tool calls.

If the match is ambiguous, `resolved` returns up to 5 candidates with scores and `warnings` says so. The agent asks the user or picks by context. If nothing matches, the response says so and includes `graph.propose_entity` as the next step.

### 6.2 How matching works

In order, stopping when confident:

1. Exact id, or exact alias.
2. Full text match on names, aliases and labels.
3. Vector similarity on the query embedding.
4. Graph expansion from the best hits, ranked by edge type and confirmation.

Scores combine into one `confidence` between 0 and 1. Above 0.85 is a confident match. Between 0.5 and 0.85 returns candidates. Below 0.5 is a miss. Thresholds are settings.

If no embedding provider is configured, steps 1, 2 and 4 still work. Vector search is an upgrade, not a dependency.

### 6.3 Making agents call it first

An agent can only be nudged, not forced. So there are five layers, from soft to hard.

1. **Server instructions.** The MCP server's `instructions` field says: "Call `graph.context` before any other tool for any task about the user's home, money, people, projects, health or plans."
2. **Tool descriptions.** Every tool description starts with "Requires a `context_id` from `graph.context`", and `graph.context` is the first tool listed.
3. **Agent rules file.** A small snippet for `CLAUDE.md`, `AGENTS.md` or Hermes config, kept in the repo and generated by the integration so it never drifts. See Appendix A.
4. **Write gate (the hard part).** Every write service and every spoke tool exposed through the hub rejects calls without a valid, unexpired `context_id` that covers the target entity. The error message tells the agent to call `graph.context` and retry. Reads of spoke data through hub tools use the same rule.
5. **Audit.** Every request is logged in `ContextLog`. A "context miss" metric counts tool calls that arrived without one. It is shown on the Governance screen so you can see which agents behave.

What this does not cover: an agent that goes around the hub and talks to a spoke directly. The mitigation is to give agents only the hub's MCP endpoint, and to keep spoke credentials inside the integration.

## 7. API surface

Exposed as Home Assistant services and as MCP tools through the same names.

| Tool | Tier | Purpose |
|---|---|---|
| `graph.context` | 0 | Entry point described above |
| `graph.schema` | 0 | Node types, edge types, example queries, so agents can write Cypher |
| `graph.get` | 0 | One entity or ref by id, with its edges |
| `graph.neighbors` | 0 | Walk from an entity by edge type and depth |
| `graph.query` | 0 | Read-only Cypher, guarded (6.4) |
| `graph.propose_entity` | 1 | Suggest a new canonical entity |
| `graph.propose_link` | 1 | Suggest a ref or an edge |
| `graph.add_note_ref` | 1 | Attach a pointer you were handed, already confirmed by the user in chat |
| `graph.decide` | 2 | Confirm or reject a proposal. Callable from the UI only, never by agents |
| `graph.merge_entities` | 2 | Merge duplicates. Approval required |
| `graph.delete` | 2 | Delete an entity or edge. Approval required |
| `graph.export` | 0 | Dump nodes and edges as JSON lines |

Tier meanings follow the existing write boundary: Tier 0 reads, Tier 1 writes that are logged and undoable, Tier 2 writes that wait for your approval.

### 6.4 Query guard for `graph.query`

- Reject any statement containing `CREATE`, `MERGE`, `SET`, `DELETE`, `REMOVE`, `DROP`, `ALTER`, `COPY`, `LOAD`, `INSTALL` or `CALL` of anything outside an allow-list (full text and vector search procedures).
- Parse, do not just string-match, once the parser is available. Until then, run read queries on a read-only connection.
- Row limit 200. Time limit 2 seconds. Memory limit per query.
- Errors return the schema hint so an agent can fix its own query.

## 8. Matching and proposals

When a spoke reports something new (a payment, a note, an inventory item), the matcher tries to link it:

1. Build a short text from the item's label and key fields.
2. Look for exact alias hits, then vector neighbours among entities.
3. Above 0.85: create a proposal marked `auto-suggest`. Between 0.5 and 0.85: create a proposal with the candidates listed. Below 0.5: do nothing, or propose a new entity if the item looks like a thing worth tracking.

Rules:

- The matcher never creates edges on its own. It only creates proposals.
- A confirmed proposal creates the `Ref` and the `LINK`, with `origin` and `confirmed_at`.
- A rejected proposal is stored, so the same suggestion is not shown again.
- Confirmed links teach the matcher: the label text is added as an alias of the entity.
- Proposals appear in the dashboard approvals card and as a Home Assistant to-do list, so they can be cleared in one tap.

## 9. Spoke adapters and sync

Each adapter implements:

```
describe()            -> name, version, kinds it exposes, read/write
list_changes(since)   -> new, changed and removed items (poll or webhook)
fetch(ref)            -> the item's current data, live
health()              -> ok, degraded, down
```

Per spoke settings:

- `sync_mode`: `cached` or `live`. Cached spokes (Actual Budget, Notion) are refreshed on an interval, default 5 minutes. Live spokes are fetched at call time.
- Cached data lives in Home Assistant sensors and entities for dashboards. It is never copied into the graph.
- When an item disappears upstream, its ref goes to `state = gone` after two missed syncs and shows up as a warning. It is never deleted automatically.
- When an item changes, only `last_seen` and `content_hash` update. The graph does not keep the content.

## 10. Home Assistant integration

- **Config flow.** Choose the data path, embedding provider, thresholds. Add spokes one by one.
- **Entities published.** Counts (entities, refs, pending proposals), spoke health, a to-do list for proposals, calendar and to-do entities for Horizon and Daily items, and sensors for the numbers the dashboards show.
- **Services.** The tool table above, plus `lifehub.rebuild_index` and `lifehub.backup_now`.
- **Events.** `lifehub_proposal_created`, `lifehub_proposal_decided`, `lifehub_context_miss` for automations.
- **MCP.** Tools are exposed through the Home Assistant MCP server, so agents see one endpoint.
- **Dashboards.** Every screen in the design maps to dashboards that read these entities. The graph explorer is an embedded panel that calls `graph.neighbors` and `graph.get`.

## 11. Embeddings

- Provider interface: `embed(texts) -> vectors`, with a dimension and a model name stored in settings.
- Embed only short strings: entity names, aliases and ref labels. Never document bodies, never account numbers.
- Options: a small local model if the laptop can take it, or a hosted API. Both are optional (see 6.2).
- Changing the model marks all vectors stale and re-embeds in the background, a few at a time. Queries keep working on full text meanwhile.

## 12. Security and privacy

- Pointer-only storage keeps the sensitive data in the spokes where it already has access control.
- Spoke credentials live in Home Assistant's config entries, not in the graph.
- Agents see only the hub endpoint. Tier 2 actions are approved in the UI, outside the agent's reach.
- The database file is readable only by the Home Assistant user.
- Every write, every approval and every context request is logged and viewable on the Governance screen.
- `graph.export` and backups are the user's. No telemetry.

## 13. Performance targets (old laptop)

- Size: up to 50,000 nodes and 250,000 edges.
- `graph.context` without embedding: under 300 ms at the 95th percentile. With a hosted embedding call: under 1.2 s.
- Idle memory for the engine: under 300 MB.
- Startup: database open under 2 s.
- Nightly backup copy and consistency check.

## 14. Swappability

- All database access goes through `GraphStore` (`upsert_node`, `upsert_edge`, `neighbors`, `search`, `query_readonly`, `export`, `import`).
- Stay within the common Cypher subset so the queries port to other embedded graph engines.
- The export format is JSON lines, one object per node or edge, with the schema version. Rebuilding from export must reproduce the graph exactly.
- Because the data is pointers, the worst-case recovery is to rebuild refs from the spokes and re-confirm links. Keep exports anyway.

## 15. Worked example: the dishwasher

Entity:
`ent_home_dishwasher`, kind `appliance`, name "Dishwasher", aliases "Bosch dishwasher", "vaatwasser".

Refs:
- Grocy: appliance, key `inv-042`
- Actual Budget: transaction "Bosch 749", key `txn_749`
- Notion: page "Dishwasher notes"
- Drive: file `Warranty.pdf`
- Home Assistant: switch `switch.dishwasher_plug`

Edges: `DOCUMENTED_BY` to the warranty entity, `PURCHASED_VIA` to the transaction entity, `AUTOMATED_BY` to the plug automation, `HANDLED_BY_SKILL` to "warranty-lookup".

Agent asks: "When does my dishwasher warranty end?"

1. Agent calls `graph.context("dishwasher warranty end")`.
2. Response resolves `ent_home_dishwasher` (confidence 0.97, matched on alias), lists the Drive file and the Actual Budget transaction as refs, lists the warranty skill, lists `legal.read_document` as a Tier 0 capability, and returns `context_id`.
3. Agent follows `next`: reads the Drive file through the hub, and reads the purchase date from the transaction.
4. Agent answers, and optionally calls `graph.propose_link` if it noticed something unlinked.

Example read query an agent might write after `graph.schema`:

```
MATCH (e:Entity {id: 'ent_home_dishwasher'})-[l:LINK*1..2]-(n:Entity)
RETURN n.name, n.kind, l[0].type
```

## 16. Acceptance criteria

1. A fresh agent given only the hub endpoint answers the dishwasher question correctly, and its first tool call is `graph.context`.
2. A write call with no `context_id` is rejected with a message that names the fix.
3. A new payment that mentions "Bosch" produces a proposal linked to the dishwasher, and confirming it once creates the ref and the edge.
4. Rejecting a proposal means it does not reappear.
5. With no embedding provider, `graph.context` still resolves by name and alias.
6. `graph.query` rejects every write statement in a test suite.
7. Export then import into an empty database reproduces the same node and edge counts.
8. The Governance screen shows context requests, context misses and pending proposals.

## 17. Milestones

- **M0, spike (1 to 2 days).** Install Ladybug inside the user's Home Assistant, create the schema, load the dishwasher example, run the example query. Decide integration versus add-on.
- **M1, core.** `GraphStore`, schema, `graph.context` without vectors, `graph.schema`, `graph.get`, `graph.neighbors`, guarded `graph.query`, export and import.
- **M2, gate and audit.** `context_id`, write gate, `ContextLog`, MCP instructions, generated agent rules snippet.
- **M3, proposals.** Proposal queue, approvals in the UI, to-do list entity, rejected-memory.
- **M4, spokes.** First adapters: Actual Budget, Notion, Home Assistant itself. Cached and live modes.
- **M5, vectors.** Embedding provider, vector index, matcher.
- **M6, dashboards.** Entities for all screens, graph explorer panel.

## 18. Open questions

1. Does the Ladybug Python package install on your Home Assistant install type? M0 answers this.
2. Embeddings: local model or hosted API? This depends on what the laptop can run.
3. Which spokes are live and which are cached? Left open for now.
4. Should `graph.add_note_ref` exist at all, or should every new pointer go through a proposal?
5. Retention: how long to keep `ContextLog` rows. A default of 180 days is proposed.

## Appendix A: agent rules snippet

```
# Life Hub rules
- For any task about my home, money, people, projects, health, travel or plans,
  your FIRST tool call must be `graph.context` with the task in plain words.
- Use the `refs` and `capabilities` it returns. Do not look for data elsewhere first.
- Pass the returned `context_id` to every write or spoke tool.
- If `graph.context` says the match is ambiguous or missing, ask me, or call
  `graph.propose_entity`. Never invent an entity id.
- Tier 2 actions need my approval in the hub. Do not try to work around it.
```
