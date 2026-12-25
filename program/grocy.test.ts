// Grocy in the Life Hub (FEAT-086): the fictional household next to a fictional Grocy. The connector itself is tested
// in packages/connectors/grocy.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FictionalGrocy } from "@graphkit/connector-grocy/testing";
import { CaidClient, operation } from "@graphkit/core/api";
import { startCaid } from "@graphkit/core/caid";
import { afterEach, describe, expect, it } from "vitest";
import { createHousehold } from "../fixtures/household.ts";
import { lifeHub } from "./app.ts";
import { fromEnvironment } from "./environment.ts";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

/** The mapping that a new workspace has as an example in its settings. */
const EXAMPLE = readFileSync(join(import.meta.dirname, "..", "model-pack", "workspace.yaml"), "utf8")
  .match(/^#     mapping: .*\n(?:# {7,}.*\n)+/m)![0]
  .replace(/^# /gm, "");

type Call = (id: string, args?: Record<string, unknown>) => Promise<any>;

/** The household with Grocy set up, served by caid as the Life Hub does. */
async function home(mapping = ""): Promise<{ grocy: FictionalGrocy; person: Call; agent: Call }> {
  const grocy = await new FictionalGrocy().start();
  cleanups.push(() => grocy.stop());
  const root = mkdtempSync(join(tmpdir(), "lifehub-grocy-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const [dir, secrets] = [join(root, "workspace"), join(root, "secrets")];
  await createHousehold(dir);
  mkdirSync(secrets);
  writeFileSync(join(secrets, "grocy_api_key"), `${grocy.key}\n`);
  appendFileSync(join(dir, "workspace.yaml"), `\nconnectors:\n  grocy:\n    url: ${grocy.url}\n    secret: grocy_api_key\n${mapping}`);
  const { app, ingestion } = lifeHub(fromEnvironment({ LIFEHUB_SECRETS_DIR: secrets }));
  const caid = await startCaid(dir, { port: 0, app, ingestion, dailyBackups: false, dailyPriority: false, ingestOnStart: false, store: { bufferPoolBytes: 256 * 1024 * 1024 } });
  cleanups.push(() => caid.stop());
  const as = (options: { actor?: "agent"; profile?: string }): Call => {
    const client = new CaidClient({ workspace: dir, ...options });
    return async (id, args = {}) => {
      const { status, body } = await client.call(operation(id), args);
      expect(status, JSON.stringify(body)).toBeLessThan(300);
      return body;
    };
  };
  return { grocy, person: as({}), agent: as({ actor: "agent", profile: "general" }) };
}

const run = async (person: Call) => (await person("ingest.run")).ingest.connectors[0];
const open = async (person: Call): Promise<{ id: string; kind: string; title?: string }[]> => (await person("review.list")).items;
/** What the connector proposed and nobody decided. */
const waiting = async (person: Call): Promise<{ id: string; kind: string; title?: string }[]> => (await person("review.list", { proposer: "connector:grocy" })).items;
const decide = async (person: Call, decision: "confirm" | "reject", ids: string[]) => person("review.decide", { id: "bulk", decision, ids });

describe("Grocy without a mapping", () => {
  // covers: AC-086.2, AC-086.4
  it("AC-086.2, AC-086.4 becomes sources with a title and a link, no proposal, and nothing else of Grocy", async () => {
    const { grocy, person, agent } = await home();
    const before = await open(person);
    expect(await run(person)).toMatchObject({ status: "ok", added: 8, proposed: [], unmapped_items: { recipe: 2, product: 3, location: 1, store: 1, equipment: 1 } });
    expect(await open(person)).toEqual(before);
    const { rows } = await agent("graph.cypher", { query: "MATCH (n) WHERE n.kind = 'source' AND n.source_kind = 'grocy' RETURN n.title AS title, n.locator AS link" });
    expect(Object.fromEntries(rows.map((r: { title: string; link: string }) => [r.title, r.link]))).toEqual({
      "Tomato soup": `${grocy.url}/recipes?recipe=1`,
      "Vegetable stock": `${grocy.url}/recipes?recipe=2`,
      Tomatoes: `${grocy.url}/product/1`,
      Carrots: `${grocy.url}/product/2`,
      Vegetables: `${grocy.url}/product/3`,
      Fridge: `${grocy.url}/location/1`,
      "Corner Shop": `${grocy.url}/shoppinglocation/1`,
      Dishwasher: `${grocy.url}/equipment/1`,
    });
    const all = JSON.stringify((await agent("graph.cypher", { query: "MATCH (n) WHERE n.source_kind = 'grocy' RETURN n" })).rows);
    for (const text of ["4711", "Boil", "ripe ones", "fictional garden", "2026-04-06"]) expect(all).not.toContain(text);

    expect(await run(person)).toMatchObject({ status: "ok", added: 0, updated: 0, proposed: [] });
  });
});

describe("Grocy with the example mapping", () => {
  // covers: AC-086.5
  it("AC-086.5 proposes recipes, products and places as one batch, and answers what a product is used in once a person accepted it", async () => {
    const { grocy, person, agent } = await home(EXAMPLE);
    expect(await run(person)).toMatchObject({ status: "ok", added: 8, notes: [], unmapped_items: { store: 1, equipment: 1 }, unmapped_links: { store: 1, parent_product: 1 } });
    const proposed = await waiting(person);
    // Six things with a source each, three ingredients (one is a recipe) and three products in the fridge.
    expect(proposed).toHaveLength(6 + 6 + 3 + 3);

    const { skipped = [] } = await decide(person, "confirm", proposed.map((i) => i.id));
    expect(skipped).toEqual([]);
    const { rows } = await agent("graph.cypher", { query: "MATCH (r)-[e:USES_INGREDIENT]->(p) RETURN r.title AS recipe, p.title AS uses" });
    expect(rows.map((r: { recipe: string; uses: string }) => `${r.recipe} uses ${r.uses}`).sort()).toEqual(["Tomato soup uses Tomatoes", "Tomato soup uses Vegetable stock", "Vegetable stock uses Carrots"]);

    const body = await agent("context.get", { task: "what can I cook with the tomatoes?" });
    expect(body.matched_entities.items.map((e: { title: string }) => e.title)).toContain("Tomatoes");
    expect(body.neighbors.items.map((e: { title: string }) => e.title)).toEqual(expect.arrayContaining(["Tomato soup", "Fridge"]));
    expect(body.sources.items.map((s: { where: string }) => s.where)).toContain(`${grocy.url}/product/1`);
  });

  // covers: AC-086.6
  it("AC-086.6 proposes only what changed in Grocy, and nothing that a person rejected", async () => {
    const { grocy, person } = await home(EXAMPLE);
    await run(person);
    const first = await waiting(person);
    const carrots = first.find((i) => i.title === "Carrots")!;
    await decide(person, "reject", [carrots.id]);
    await decide(person, "confirm", (await waiting(person)).map((i) => i.id));
    expect(await waiting(person)).toEqual([]);
    expect(await run(person)).toMatchObject({ added: 0, updated: 0, proposed: [] });

    // Carrots stay rejected, and so does what names them.
    grocy.rename("product:2", "Winter carrots");
    grocy.lists.recipes_pos!.push({ id: 9, recipe_id: 1, product_id: 2 }, { id: 10, recipe_id: 1, product_id: 3 });
    expect(await run(person)).toMatchObject({ updated: 2 });
    expect((await waiting(person)).map((i) => i.kind)).toHaveLength(1);
  });

  // covers: AC-086.9
  it("AC-086.9 marks a product that was removed as gone, after two runs, and keeps what a person accepted", async () => {
    const { grocy, person, agent } = await home(EXAMPLE);
    await run(person);
    await decide(person, "confirm", (await waiting(person)).map((i) => i.id));
    grocy.remove("product:1");
    expect(await run(person)).toMatchObject({ gone: [] });
    expect(await run(person)).toMatchObject({ gone: ["product:1"] });
    const body = await agent("context.get", { task: "are there tomatoes?" });
    expect(body.matched_entities.items.map((e: { title: string }) => e.title)).toContain("Tomatoes");
    expect(body.warnings.map((w: { code: string }) => w.code)).toContain("source-gone");
  });
});
