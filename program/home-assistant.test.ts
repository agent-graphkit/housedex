// Home Assistant in Housedex (FEAT-083): the fictional household next to a fictional Home Assistant. The
// connector itself is tested in packages/connectors/home-assistant.
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FictionalHomeAssistant } from "@agent-graphkit/connector-home-assistant/testing";
import { GraphkitdClient, type ConnectorReport, operation } from "@agent-graphkit/core/api";
import { startGraphkitd } from "@agent-graphkit/core/graphkitd";
import { readWorkspaceDoc } from "@agent-graphkit/core/config";
import { DEFAULT_GRAPH_SETTINGS } from "@agent-graphkit/core/graph";
import { loadModel } from "@agent-graphkit/core/model/load";
import { IngestRuns } from "@agent-graphkit/core/runs";
import { openStore, type Store, type StoredNode } from "@agent-graphkit/core/store";
import { itemsOf, runConnectors } from "@agent-graphkit/ingest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHousehold } from "../fixtures/household.ts";
import { housedex } from "./app.ts";
import { fromEnvironment } from "./environment.ts";

const DISHWASHER = "device:4f1d0c7be2a94c0f8b6a1f0d5c3e7a21";
const TABLET = "device:c2a85e90d7134b6f9e4c7d1a0b8f3652";
// Housedex's default. With 64 MB, a context can fill the memory while it searches.
const STORE = { bufferPoolBytes: 256 * 1024 * 1024 };

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

interface Home {
  dir: string;
  ha: FictionalHomeAssistant;
  secrets: string;
}

/** The household with Home Assistant set up in its settings, and the access token in a secret file. */
async function home(mapping = ""): Promise<Home> {
  const ha = await new FictionalHomeAssistant().start();
  cleanups.push(() => ha.stop());
  const root = mkdtempSync(join(tmpdir(), "housedex-home-assistant-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const [dir, secrets] = [join(root, "workspace"), join(root, "secrets")];
  await createHousehold(dir);
  mkdirSync(secrets);
  writeFileSync(join(secrets, "home_assistant_token"), `${ha.token}\n`);
  appendFileSync(join(dir, "workspace.yaml"), `\nconnectors:\n  home-assistant:\n    url: ${ha.url}\n    secret: home_assistant_token\n${mapping}`);
  return { dir, ha, secrets };
}

const optionsOf = ({ secrets }: Home) => fromEnvironment({ HOUSEDEX_SECRETS_DIR: secrets });

/** The household's graph, and runs of Housedex's connectors on it. */
async function graph(h: Home): Promise<{ store: Store; run(full?: boolean): Promise<ConnectorReport> }> {
  const model = loadModel(h.dir);
  const store = await openStore(h.dir, model, STORE);
  cleanups.push(() => store.close());
  const options = optionsOf(h);
  const run = async (full = false) => {
    const core = new IngestRuns({ store, model, settings: DEFAULT_GRAPH_SETTINGS }).open({ by: { actor: "user" }, mode: "direct" });
    const reports = await runConnectors({ connectors: housedex(options).connectors, secret: options.secret!, workspaceDir: h.dir, workspace: readWorkspaceDoc(h.dir), model, openItems: itemsOf(core), full, sleep: async () => undefined });
    expect(reports).toHaveLength(1);
    return reports[0]!;
  };
  return { store, run };
}

const everything = async (store: Store) => ({
  nodes: new Map((await store.graph.findNodes({ proposals: "include" })).map((n) => [n.id, n])),
  edges: (await store.graph.findEdges({ proposals: "include" })).map((e) => JSON.stringify(e)).sort(),
  passages: await store.graph.readQuery("MATCH (c:Chunk) RETURN count(c) AS n"),
});
const itemsIn = async (store: Store) => (await store.graph.findNodes({ kind: "source" })).filter((n) => n.props.source_kind === "home-assistant");
const byKey = async (store: Store, key: string): Promise<StoredNode> => (await itemsIn(store)).find((n) => n.props.item_key === key)!;

describe("the graph after a run", () => {
  // covers: AC-083.3, AC-083.8
  it("AC-083.3, AC-083.8 has a source with a title and a link for each item, no proposal, and nothing else of Home Assistant", async () => {
    const h = await home();
    const { store, run } = await graph(h);
    const before = await everything(store);
    expect(await run()).toMatchObject({ status: "ok", full: true, added: 6, proposed: [], unmapped_items: { area: 2, device: 3, automation: 1 } });

    const sources = await itemsIn(store);
    expect(Object.fromEntries(sources.map((n) => [n.title, n.props.locator]))).toEqual({
      Kitchen: `${h.ha.url}/config/areas/area/kitchen`,
      "Utility room": `${h.ha.url}/config/areas/area/utility_room`,
      Dishwasher: `${h.ha.url}/config/devices/device/${DISHWASHER.slice(7)}`,
      "Dishwasher door": `${h.ha.url}/config/devices/device/9b7e2d41c6f84f5aa3d0e8b1f2c49d63`,
      "Hall tablet": `${h.ha.url}/config/devices/device/${TABLET.slice(7)}`,
      "Start at the low tariff": `${h.ha.url}/config/automation/show/automation.start_at_the_low_tariff`,
    });
    const after = await everything(store);
    expect(after.nodes.size).toBe(before.nodes.size + 6);
    expect({ edges: after.edges, passages: after.passages }).toEqual({ edges: before.edges, passages: before.passages });
    // The recorded answers also hold a serial number, a network address, a sensor and a person.
    const stored = JSON.stringify([...after.nodes.values()]);
    for (const text of ["NV-4711", "192.0.2.17", "1.8.2", "sensor.", "person.", "Fictional Resident"]) expect(stored).not.toContain(text);
  });

  // covers: AC-083.4
  it("AC-083.4 is the same after a second run, and only the source of a renamed device differs", async () => {
    const h = await home();
    const { store, run } = await graph(h);
    await run();
    const first = await everything(store);
    expect(await run()).toMatchObject({ status: "ok", added: 0, updated: 0 });
    expect(await everything(store)).toEqual(first);

    h.ha.rename(DISHWASHER, "Kitchen dishwasher");
    expect(await run()).toMatchObject({ status: "ok", added: 0, updated: 1, unchanged: 0 });
    const renamed = await everything(store);
    const source = await byKey(store, DISHWASHER);
    expect(source.title).toBe("Kitchen dishwasher");
    renamed.nodes.set(source.id, first.nodes.get(source.id)!);
    expect(renamed).toEqual(first);
  });

  // covers: AC-083.5
  it.each([false, true])("AC-083.5 marks the source of a removed device after two runs, and only that, until it returns (full: %s)", async (full) => {
    const h = await home();
    const { store, run } = await graph(h);
    await run();
    const first = await everything(store);
    const device = h.ha.remove(TABLET);
    expect(await run(full)).toMatchObject({ status: "ok", gone: [] });
    expect((await byKey(store, TABLET)).props.gone_since ?? null).toBeNull();
    expect(await run(full)).toMatchObject({ status: "ok", gone: [TABLET] });

    const source = await byKey(store, TABLET);
    expect(source).toMatchObject({ status: "active", props: { gone_since: expect.any(String) } });
    const marked = await everything(store);
    expect([...marked.nodes.keys()].sort()).toEqual([...first.nodes.keys()].sort());
    expect(marked.edges).toEqual(first.edges);
    // It keeps the day it was first marked.
    await run(true);
    expect((await byKey(store, TABLET)).props.gone_since).toBe(source.props.gone_since);

    h.ha.restore(TABLET, device);
    expect(await run()).toMatchObject({ status: "ok", gone: [] });
    const back = await byKey(store, TABLET);
    expect([back.id, back.props.gone_since ?? null]).toEqual([source.id, null]);
  });

  // covers: AC-083.7
  it("AC-083.7 does not count a run while Home Assistant is down", async () => {
    const h = await home();
    const { store, run } = await graph(h);
    await run();
    h.ha.remove(TABLET);
    await run();
    const before = await everything(store);
    await h.ha.stop();
    for (const full of [false, true, false]) expect(await run(full)).toMatchObject({ status: "unreachable", gone: [], failed: [], reason: expect.stringContaining("cannot be reached") });
    expect(await everything(store)).toEqual(before);
    await h.ha.start();
    expect(await run()).toMatchObject({ status: "ok", gone: [TABLET] });
  });

  it("proposes entities and their places when the user adds a mapping", async () => {
    const mapping = "    mapping:\n      items:\n        area: { type: Place }\n        device: { type: Appliance }\n      links:\n        area: { relation: STORED_IN }\n";
    const { store, run } = await graph(await home(mapping));
    expect(await run()).toMatchObject({ status: "ok", unmapped_items: { automation: 1 }, unmapped_links: {}, notes: [] });
    const proposed = await store.graph.findEdges({ proposals: "only", type: "STORED_IN" });
    expect(proposed).toHaveLength(2);
  });
});

describe("in Housedex", () => {
  async function serve(h: Home) {
    const { app, ingestion } = housedex(optionsOf(h));
    const graphkitd = await startGraphkitd(h.dir, { port: 0, app, ingestion, dailyBackups: false, dailyPriority: false, ingestOnStart: false, store: STORE });
    let stopped = false;
    const stop = async () => {
      if (!stopped) await graphkitd.stop();
      stopped = true;
    };
    cleanups.push(stop);
    const as = (options: { actor?: "agent"; profile?: string }) => {
      const client = new GraphkitdClient({ workspace: h.dir, ...options });
      return async (id: string, args: Record<string, unknown> = {}): Promise<any> => (await client.call(operation(id), args)).body;
    };
    return { person: as({}), agent: as({ actor: "agent", profile: "general" }), stop };
  }

  // covers: AC-083.5, AC-083.9
  it("AC-083.9 shows the device page that a person linked to the dishwasher, and AC-083.5 warns when it is gone", async () => {
    const h = await home();
    const { person, agent } = await serve(h);
    await person("ingest.run");
    const { rows } = await agent("graph.cypher", { query: "MATCH (n) WHERE n.kind = 'source' AND n.title = 'Dishwasher' RETURN n.id AS id" });
    const source = rows[0] as { id: string };
    const linked = await person("edges.set", { id: "APL-dishwasher", edges: [{ type: "HAS_SOURCE", to: source.id, evidence: ["It is the same machine"] }] });
    // The run had suggested this link already (FEAT-090), so the person's own write accepts it.
    expect(linked.results[0].outcome).toBe("update");

    const ask = () => agent("context.get", { task: "is the dishwasher running?" });
    const found = (body: any) => body.sources.items.find((s: { id: string }) => s.id === source.id);
    const before = await ask();
    expect(found(before)).toMatchObject({ where: `${h.ha.url}/config/devices/device/${DISHWASHER.slice(7)}`, open: "link", freshness: "current", for: ["APL-dishwasher"] });
    expect(before.warnings.map((w: { code: string }) => w.code)).not.toContain("source-gone");

    h.ha.remove(DISHWASHER);
    await person("ingest.run");
    expect(found(await ask()).freshness).toBe("current");
    await person("ingest.run");
    const after = await ask();
    expect(found(after)).toMatchObject({ freshness: "gone", for: ["APL-dishwasher"] });
    expect(after.warnings.find((w: { code: string }) => w.code === "source-gone").message).toContain(source.id);
  });

  // covers: AC-083.6
  it("AC-083.6 says that Home Assistant needs sign-in, goes on with the rest, and keeps the token to itself", async () => {
    const h = await home("  vault:\n    root: vault\n");
    mkdirSync(join(h.dir, "vault"));
    writeFileSync(join(h.dir, "vault", "log.md"), "---\ntitle: Meter log\nnote_kind: note\nstatus: active\nsummary: Readings\n---\n\nText.\n");
    const wrong = "an-expired-token-0083";
    writeFileSync(join(h.secrets, "home_assistant_token"), wrong);
    const logged = (["log", "warn", "error"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    cleanups.push(() => logged.forEach((spy) => spy.mockRestore()));

    const { person, stop } = await serve(h);
    const { ingest } = await person("ingest.run");
    expect(ingest.added).toEqual(["log.md"]);
    expect(ingest.connectors).toMatchObject([{ id: "home-assistant", status: "needs-sign-in", added: 0, gone: [] }]);
    const notifications = await person("notifications.list");
    expect(JSON.stringify(notifications)).toContain("Connector home-assistant needs sign-in");

    // A new token in the file works without a restart.
    writeFileSync(join(h.secrets, "home_assistant_token"), h.ha.token);
    const signedIn = await person("ingest.run");
    expect(signedIn.ingest.connectors).toMatchObject([{ status: "ok", added: 6 }]);
    await stop();

    const said = JSON.stringify([ingest, notifications, signedIn, logged.map((spy) => spy.mock.calls)]);
    for (const token of [wrong, h.ha.token]) {
      expect(said).not.toContain(token);
      for (const file of readdirSync(h.dir, { recursive: true, encoding: "utf8" })) {
        const path = join(h.dir, file);
        if (statSync(path).isFile()) expect(readFileSync(path).includes(token), file).toBe(false);
      }
    }
  });
});
