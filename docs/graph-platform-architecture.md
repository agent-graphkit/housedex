# Graph platform: shared engine, ingestion layer, two profiles

Status: draft v0.1, 2026-12-21
Replaces the architecture choices in `graph-engine-spec.md` (the Life Hub spec). That spec's goals, context-first contract and acceptance tests still stand. Its implementation choices (Python inside Home Assistant, a fixed Entity/Ref/LINK schema, a hand-built store) are superseded here.

Basis: a read of the CAI repository (`benvdbergh/cai`) at its current main branch: the blueprint documents `00` to `07`, the feature specs, `engine/`, `connectors/`, `schema/` and the import rules in `.dependency-cruiser.cjs`.

## 1. Goal

One generic graph engine, with ingestion beside it, serving two products:

- **Corporate profile:** CAI, with a VS Code Studio, a Markdown vault, Git change detection and corporate platforms (Confluence, Jira, org chart).
- **Personal profile:** the Life Hub, with a Home Assistant front end and spokes such as Actual Budget, Notion, Drive, Grocy, Google Calendar, GitHub and Home Assistant itself.

## 2. What CAI already gives us

Already generic, and worth keeping as is:

| Piece | Where | Why it is reusable |
|---|---|---|
| Store port | `engine/store/types.ts`, `contract.ts` | `GraphStore` and `VectorStore` interfaces, with LadybugDB and an in-memory implementation held equal by one shared contract suite. An import rule (`ladybug-only-in-store`) keeps the database behind the port |
| Model-driven schema | `engine/model/`, `schema/model/*.schema.json`, `engine/store/schema.ts` | Domains, types and relations are YAML, and typed tables are generated from them, with generic `Node`, `Edge` and `Chunk` tables beside them. A migration never drops data |
| Engine knows three node kinds only | `blueprint/03-domain-data.md` | Entity, note, source. Everything else is workspace data, by design |
| Operation registry | `engine/api/operations.ts` | One entry per endpoint, with schemas, the MCP tool and the autonomy class. A new endpoint appears in the MCP server without more work |
| Autonomy gate and action log | `engine/autonomy/gate.ts` | 16 action classes, four levels (`auto`, `notify`, `propose`, `blocked`), overrides by profile, domain and type, and a JSON-lines action log |
| Proposals and review queue | `engine/graph/proposals.ts`, `engine/review/` | Every suggested change is a proposal. A rejected proposal is kept. An accepted one keeps the version it replaced |
| Agent write path | FEAT-073 `propose_change_set` | New nodes, changes and edges filed as one review batch, all or nothing. This is the default agent write path |
| Hybrid search | `engine/search/` | Full text and vector in parallel, fused by reciprocal rank fusion |
| Daemon design | `blueprint/04-architecture.md` | One writer (`caid`), a pool of read connections beside it, loopback only, a per-session token, a stateless MCP proxy |
| Working layer, viewpoints, backups, health checks | `engine/working/`, `viewpoints/`, `backup/`, `health/` | Generic mechanisms |

Not yet generic, and the reason the extraction is needed:

- **Ingestion is welded to the vault.** Fourteen files under `engine/` import the vault connector directly, including `engine/ingest/ingest.ts`, `plan/`, `batch/`, `writeback.ts`, `folders/` and `inbox/`, and also `engine/model/propose` and `engine/health/context.ts`. There is no connector interface in code.
- **The connector interface is only described.** `blueprint/05-interfaces.md` names it (authenticate, list changes since a cursor, fetch, map to nodes with a source link and a hash). The roadmap item "Connector interface (G3)" is still open, and the Confluence, Jira and org chart folders are empty until Phase 4.
- **Markdown concepts live inside the engine.** Front matter, note kinds, folder enforcement, and write-back of note links into front matter are all in `engine/`.
- **The action classes are a fixed list.** `DEFAULT_LEVELS` in `engine/autonomy/gate.ts` has 16 hard-coded classes, and `external.write` is `blocked` in v1.
- **Engine hygiene is unenforced.** The rule "the engine never contains a company fact" is checked by review only (decision D47).

## 3. Correction to my earlier answer

I said CAI "holds content" while my spec was pointer-only. That was too strong. CAI's own principle is that the graph never stores note bodies. A chunk keeps a sorted list of terms plus a `text_ref` pointing at the lines (FEAT-013, AC-013.3). So both products are already pointer-first. The real difference is smaller: CAI indexes searchable terms from files it reads itself, while the personal profile mostly points at records inside other apps.

## 4. Target architecture

```
 Agents (any MCP client)        Studio (VS Code)      HA component + panels
        |                              |                      |
        +---------------  MCP / HTTP operation registry  -----+
                                  |
 +--------------------------------------------------------------+
 | CORE (engine daemon, single writer)                          |
 |  store port + Ladybug | model loader + schema generator      |
 |  graph ops, proposals, review | search | context resolver*   |
 |  autonomy gate + action log (classes registrable*)           |
 |  operation registry | backup | working layer | health        |
 +--------------------------------------------------------------+
                                  ^   public client API only
                                  |   (propose_change_set, search, get_node, ...)
 +--------------------------------------------------------------+
 | INGESTION (library, runs in the daemon host or as a sidecar) |
 |  connector interface* | change sources | parsers | chunker   |
 |  classifier/extractor | scan, plan, apply | batches | inbox  |
 +--------------------------------------------------------------+
        ^                                         ^
        |                                         |
 PROFILE: corporate (CAI)                 PROFILE: personal (Life Hub)
  model pack: EA domains                   model pack: home, money, people...
  connectors: vault, Confluence,           connectors: Actual Budget, Notion,
   Jira, org chart                          Drive, Grocy, GCal, GitHub, HA
  change source: git diff                  change source: poll, webhook
  host: VS Code Studio                     host: HA add-on + thin component
  policy: no external writes               policy: gated external writes
```

`*` marks something that is new or that has to be generalized.

### 4.1 Why ingestion is a separate layer

- The core has a single writer, so ingestion cannot open the database. It has to go through the core's public API anyway. Making that the rule, enforced by an import check, turns the current tangle into a clean boundary.
- Ingestion is the part that differs most between the profiles (files and Git versus app records and polling), and the part that grows fastest (more formats, more classifiers).
- CAI already treats an ingest run by an agent as a producer of one review batch (FEAT-075). Ingestion is therefore just another client that files change sets. It gets its own agent profile (`ingest`), which decision D37 already anticipates.
- It can run in the same process as the daemon, or later as a sidecar, with no change to its code.

### 4.2 Import rules to enforce (extend `.dependency-cruiser.cjs`)

1. `core` must not import `ingestion`, `connectors` or any `profile`.
2. `ingestion` may import only the core's client surface (`api` client, operation types, model loader types), never `store`.
3. A `profile` may import `core` client surface and `ingestion`, never the reverse.
4. A hygiene rule for the core: no domain words, type names or company strings (closes D47).

## 5. The seams, as contracts

Each seam gets a TypeScript interface and a contract test suite, the way `engine/store/contract.ts` does for the store. A new implementation is trusted once it passes the suite.

| Seam | Today in CAI | Proposed contract |
|---|---|---|
| Store | Exists and is good | Keep unchanged |
| Model pack | YAML files in the workspace | Keep. A profile ships a default pack (personal ships domains such as finance, home, people, health, projects). The engine still contains none |
| Connector | Described, not built; vault is hard-wired | See 5.1 |
| Change source | Git diff or hash scan, inside the vault connector | Separate interface: `detect(since) -> changes`. Implementations: git, hash scan, poll, webhook |
| Parser and chunker | `engine/ingest/parse.ts` | Registry by file type or item kind. Markdown is the first. PDF, email and others plug in |
| Extractor and classifier | `engine/ingest/classify`, `extract`, `plan` | Keep with ingestion. Model calls go through the embedding and model providers |
| Autonomy action classes | 16 fixed | Core classes stay. Profiles and connectors register more, each with a default level |
| Embedder | Exists | Keep |
| Context resolver | Not present | New in the core, see 6 |
| Host | VS Code extension manages the daemon | Interface: start, stop, locate the workspace, hand out the token. Implementations: VS Code, Home Assistant add-on, CLI |
| Agent adapter | `cai sync-agents`, Claude Code plugin | Generalize the generator so each profile emits its own rules file and MCP registration |

### 5.1 Connector contract

```ts
interface Connector {
  id: string;
  capabilities: { read: boolean; write: boolean; live: boolean };
  configSchema: JsonSchema;              // validated at load
  authenticate(secrets): Promise<void>;  // secrets come from the host's keychain
  listChanges(cursor?: string): AsyncIterable<Change>;  // new, changed, removed, with a new cursor
  fetch(key: string): Promise<Item>;     // current data, on demand
  map(item: Item): Mapped;               // title, summary, source locator, content hash,
                                         // declared links, optional text for chunking
  health(): Promise<Health>;
  write?(op: WriteOp): Promise<WriteResult>;  // only reachable through the autonomy gate
}
```

- `map` output feeds `propose_change_set`. A connector never writes to the store.
- A connector declares what it fills in `workspace.yaml` (CAI already plans this: "a connector's mapping names the model types and relations it fills").
- Content policy per connector: `none` (pointer only), `terms` (searchable terms, as CAI does today), or `excerpt`. The personal profile defaults to `none`.
- `write` is how the personal profile does things like "add this event to Google Calendar". It exists only for connectors that declare `capabilities.write`, and every call goes through the gate as the class `external.write:<connector>`. CAI's default for that class stays `blocked`.
- The vault becomes the first implementation, with its present behavior and tests unchanged.

## 6. What the Life Hub brings back into the core

These two ideas from my spec are not in CAI as far as I found, and they help both profiles.

1. **Context resolver.** One call, `get_context`, that takes a task in plain words and returns matched entities, their sources, neighbours, applicable skills, allowed actions, pending proposals and warnings. It composes what exists (search, `get_node`, review, autonomy) into a single answer sized by a token budget.
2. **Context gate.** Write operations and connector reads require a `context_id` returned by `get_context`, valid for a short time. A missing one is rejected with a message that names the fix. A "context miss" count is added to the action log and the health overview.

Limits to state plainly: CAI notes that its actor header is trusted rather than proven, since an agent running as the same OS user could bypass it. The context gate has the same limit. It steers well-behaved agents and makes misses visible. It is not a security boundary.

Other differences to settle:

- **Queries.** CAI deliberately offers only named, read-only Cypher templates. My spec allowed guarded free Cypher. Proposal: the catalog stays the default for every profile, and raw read-only Cypher is an opt-in setting, off in corporate and on in personal, with a parser-based guard, row, time and memory limits.
- **Hosting.** CAI's daemon is a Node process on loopback with a token. For Home Assistant it runs as an add-on container. A thin Python custom component talks to it over HTTP, publishes entities, services and the approval to-do list, and exposes the operations through Home Assistant's MCP server. This replaces my earlier plan of loading Ladybug into Home Assistant's own Python. Ladybug has a Node package, and the container isolates its dependencies.
- **Mapping my terms to CAI's:**

| Life Hub spec | CAI equivalent |
|---|---|
| Entity | Entity node |
| Ref | Source node, linked by `HAS_SOURCE` (with the pulled or link-only flag) |
| Proposal | Review item |
| Tier 0, 1, 2 | `auto`, `notify`, `propose` |
| `ContextLog` | Action log, extended |
| Spoke adapter | Connector |
| Edge types (`PURCHASED_VIA` and others) | Relations in the personal model pack |
| Export as JSON lines | New, alongside the existing backups |

## 7. Extraction plan

Do not design the abstraction first. Extract in steps, each one small, shippable, and covered by CAI's existing tests.

1. **Decide the repository shape.** Recommended: npm workspaces inside the CAI repository (`packages/core`, `packages/ingestion`, `profiles/cai`, `profiles/lifehub`). It keeps the 22,000-plus lines of engine and its tests running while the moves happen, and avoids a split-brain between two repos. A separate repository can come later.
2. **Write the specs first.** CAI's own rule is that new behavior gets a feature spec in `blueprint/features/` before building. Draft FEAT specs for the connector interface and the ingestion boundary, and update `blueprint/04` and `05` in the same change.
3. **Invert the vault dependency.** Introduce the `Connector` and `ChangeSource` interfaces and wrap the vault as the first implementation. No behavior change. The existing acceptance tests (FEAT-007, FEAT-013 and the others) must stay green.
4. **Move `engine/ingest` out.** Route it through the client API and `propose_change_set`, add the import rules from 4.2, and fix `model/propose` and `health/context.ts`.
5. **Make action classes and kinds registrable.** CAI's 16 classes become the corporate profile's registration. The core keeps a small base set.
6. **Add the context resolver and gate**, with tests (the dishwasher example becomes a fixture in the personal profile).
7. **Prove it with a second connector.** First a link-only connector for the personal profile (for example Actual Budget or Home Assistant), then run the engine in a container next to Home Assistant on the old laptop. Measure memory and the first-open cost.
8. **Add a connector contract suite**, and run both the vault and the second connector through it.

## 8. Risks and things to check

- **Extension download on first open.** CAI's AGENTS.md says the store downloads Ladybug's vector and full-text extensions from the vendor's server on first open, and offers `CAI_LBUG_EXTENSION_DIR` to load local builds. The Home Assistant container needs the local copy baked in, or network access at first start.
- **Node on the old laptop.** CAI needs Node 22.18 or newer, and the daemon runs next to Home Assistant. Measure idle memory early.
- **Editor-host constraint.** CAI keeps its code within the Node 22 API so it also runs inside the VS Code extension host. Keep that for the core.
- **Pre-release status.** The package is at `0.0.0`, the API at version 1, and the project is early (`0.x`). Expect moving parts, and pin versions.
- **Single writer.** Ingestion in a sidecar still has to go through the daemon. Never let it open the database file.
- **Blueprint discipline.** CAI requires the blueprint to stay true in the same change as the code. Extraction touches many documents.
- **I did not read everything.** I read the blueprint, the feature specs that matter here, the store contract, the operation registry, the autonomy gate and the import rules. I did not read the Studio source, the classifier internals or the benchmarks.

## 9. Decisions for you

1. Repository shape: workspaces inside CAI, or a new shared repository that CAI depends on?
2. A name for the generic engine and the ingestion package.
3. Node kinds: keep entity, note and source, or generalize "note" to "document" so the personal profile's files fit naturally?
4. Raw read-only Cypher: opt-in per profile, as proposed?
5. Should the personal profile reuse the vault connector for Markdown exports from Notion and Drive, so file ingestion works the same way in both products?
6. External writes: confirm that write capabilities live in connectors and pass through the autonomy gate, with CAI's default staying `blocked`.

## 10. What changes in the Life Hub spec

| Section in `graph-engine-spec.md` | Change |
|---|---|
| 4 Architecture | Replaced by section 4 here: Node daemon in an add-on, thin HA component |
| 5 Data model | Replaced by a personal model pack on CAI's typed-table model. `Ref` becomes a Source node |
| 6 Context-first contract | Kept. Becomes a core feature (section 6 here) |
| 7 API surface | Operations come from the registry. `graph.context` becomes `get_context` |
| 8 Matching and proposals | Reuses the review queue and `propose_change_set` |
| 9 Spoke adapters | Replaced by the connector contract (5.1) |
| 10 Home Assistant integration | Becomes the thin component |
| 11 Embeddings | Reuses CAI's embedding provider |
| 12 to 14 | Mostly covered by existing CAI mechanisms. Export stays as new work |
| 15 to 17 | Kept. Milestones are replaced by the extraction plan |
