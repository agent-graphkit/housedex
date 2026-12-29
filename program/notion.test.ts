// Notion in Housedex (FEAT-089): the fictional household next to a fictional Notion. The connector itself is
// tested in packages/connectors/notion.
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { notionConnector } from "@agent-graphkit/connector-notion";
import { FictionalNotion } from "@agent-graphkit/connector-notion/testing";
import type { ConnectorReport } from "@agent-graphkit/core/api";
import { readWorkspaceDoc } from "@agent-graphkit/core/config";
import { DEFAULT_GRAPH_SETTINGS } from "@agent-graphkit/core/graph";
import { loadModel } from "@agent-graphkit/core/model/load";
import { IngestRuns } from "@agent-graphkit/core/runs";
import { openStore, type Store } from "@agent-graphkit/core/store";
import { itemsOf, runConnectors } from "@agent-graphkit/ingest";
import { afterEach, describe, expect, it } from "vitest";
import { createHousehold } from "../fixtures/household.ts";
import { housedex } from "./app.ts";

const { BREAD, INSURANCE, SOUP } = FictionalNotion.ids;

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

/** The household's graph with Notion set up in its settings, and runs of the connector on it. */
async function home(mapping = "") {
  const notion = await new FictionalNotion().start();
  cleanups.push(() => notion.stop());
  const root = mkdtempSync(join(tmpdir(), "housedex-notion-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "workspace");
  await createHousehold(dir);
  appendFileSync(join(dir, "workspace.yaml"), `\nconnectors:\n  notion:\n    secret: notion_token\n${mapping}`);
  const model = loadModel(dir);
  const store = await openStore(dir, model, { bufferPoolBytes: 64 * 1024 * 1024 });
  cleanups.push(() => store.close());
  let token = notion.token;
  const run = async (): Promise<ConnectorReport> => {
    const core = new IngestRuns({ store, model, settings: DEFAULT_GRAPH_SETTINGS }).open({ by: { actor: "user" }, mode: "direct" });
    const reports = await runConnectors({
      connectors: [() => notionConnector({ url: notion.url, paceMs: 0 })],
      secret: async (name) => (name === "notion_token" ? token : undefined),
      workspaceDir: dir,
      workspace: readWorkspaceDoc(dir),
      model,
      openItems: itemsOf(core),
      sleep: async () => undefined,
    });
    expect(reports).toHaveLength(1);
    return reports[0]!;
  };
  return { dir, notion, store, run, signInWith: (other: string) => void (token = other) };
}

const everything = async (store: Store) => ({
  nodes: (await store.graph.findNodes({ proposals: "include" })).map((n) => JSON.stringify(n)).sort(),
  edges: (await store.graph.findEdges({ proposals: "include" })).map((e) => JSON.stringify(e)).sort(),
});
const itemsIn = async (store: Store) => (await store.graph.findNodes({ kind: "source" })).filter((n) => n.props.source_kind === "notion");

describe("Notion in Housedex", () => {
  it("is part of the program", () => {
    expect(housedex().connectors.map((create) => create().id)).toContain("notion");
  });

  // covers: AC-089.2, AC-089.3
  it("AC-089.2, AC-089.3 has a source with a title and a link for each item, no proposal, and nothing else of Notion", async () => {
    const { store, run } = await home();
    const before = await everything(store);
    expect(await run()).toMatchObject({ status: "ok", full: true, added: 7, proposed: [], failed: [], unmapped_items: { page: 2, database: 2, Recipes: 2, Contracts: 1 } });
    const sources = await itemsIn(store);
    expect(sources.map((n) => n.title).sort()).toEqual(["Contracts", "Home insurance", "House", "Moving in", "Pea soup", "Recipes", "Rye bread"]);
    expect(sources.find((n) => n.title === "Pea soup")!.props.locator).toBe(`https://app.notion.com/p/${SOUP.replaceAll("-", "")}`);
    const after = await everything(store);
    expect(after.edges).toEqual(before.edges);
    expect(after.nodes).toHaveLength(before.nodes.length + 7);
    for (const text of ["FICT-0089", "418.25", "Fictional words", "Fictional Resident"]) expect(after.nodes.join()).not.toContain(text);

    expect(await run()).toMatchObject({ status: "ok", added: 0, updated: 0 });
    expect(await everything(store)).toEqual(after);
  });

  // covers: AC-089.4, AC-089.5
  it("AC-089.4, AC-089.5 marks only the source of a page that is really gone, and not while Notion is down", async () => {
    const { notion, store, run } = await home();
    await run();
    notion.unsearchable.add(INSURANCE);
    notion.pages.get(BREAD)!.trashed = true;
    await notion.stop();
    expect(await run()).toMatchObject({ status: "unreachable", gone: [] });
    await notion.start();
    expect(await run()).toMatchObject({ status: "ok", gone: [`page:${BREAD}`] });
    const marked = (await itemsIn(store)).filter((n) => n.props.gone_since);
    expect(marked.map((n) => [n.title, n.status])).toEqual([["Rye bread", "active"]]);
  });

  // covers: AC-089.6
  it("AC-089.6 needs sign-in with a wrong token, which is in no report and no file", async () => {
    const { dir, notion, run, signInWith } = await home();
    signInWith("an-expired-token-0089");
    const refused = await run();
    expect(refused).toMatchObject({ status: "needs-sign-in", added: 0, gone: [] });
    signInWith(notion.token);
    const signedIn = await run();
    expect(signedIn).toMatchObject({ status: "ok", added: 7 });
    for (const token of ["an-expired-token-0089", notion.token]) {
      expect(JSON.stringify([refused, signedIn])).not.toContain(token);
      for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
        if (statSync(join(dir, file)).isFile()) expect(readFileSync(join(dir, file)).includes(token), file).toBe(false);
      }
    }
  });

  // covers: AC-089.7
  it("AC-089.7 proposes entities for the rows of a database that the user maps, and their relations", async () => {
    const mapping = `    mapping:
      items:
        Contracts: { type: Document }
        page: { type: Project }
      links:
        Covers: { relation: DOCUMENTED_BY, reverse: true }
`;
    const { store, run } = await home(mapping);
    expect(await run()).toMatchObject({ status: "ok", notes: [], unmapped_items: { database: 2, Recipes: 2 } });
    const proposed = await store.graph.findNodes({ proposals: "only" });
    expect(proposed.map((n) => n.title).sort()).toEqual(["Home insurance", "House", "Moving in"]);
    expect(await store.graph.findEdges({ proposals: "only", type: "DOCUMENTED_BY" })).toHaveLength(1);
  });
});
