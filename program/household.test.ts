// The dishwasher, end to end (FEAT-082): graphkitd serves the fictional household as Housedex does, and an agent and
// a person call it.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GraphkitdClient, operation } from "agent-graphkit/core/api";
import { startGraphkitd } from "agent-graphkit/core/graphkitd";
import { afterEach, describe, expect, it } from "vitest";
import { createHousehold } from "../fixtures/household.ts";
import { housedex } from "./app.ts";

const QUESTION = "when does my dishwasher warranty end?";
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

type Call = (id: string, args?: Record<string, unknown>) => Promise<{ status: number; body: any }>;

/** The household served by graphkitd, and calls to it as the agent and as the person. */
async function household(gate: "warn" | "require" = "warn"): Promise<{ dir: string; agent: Call; person: Call }> {
  const dir = mkdtempSync(join(tmpdir(), "housedex-household-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  await createHousehold(dir);
  const settings = join(dir, "workspace.yaml");
  writeFileSync(settings, readFileSync(settings, "utf8").replace("gate: warn", `gate: ${gate}`));
  const { app, ingestion } = housedex();
  const graphkitd = await startGraphkitd(dir, { port: 0, app, ingestion, dailyBackups: false, dailyPriority: false, store: { bufferPoolBytes: 64 * 1024 * 1024 } });
  cleanups.push(() => graphkitd.stop());
  const as = (options: { actor?: "agent"; profile?: string }): Call => {
    const client = new GraphkitdClient({ workspace: dir, ...options });
    return (id, args) => client.call(operation(id), args);
  };
  return { dir, agent: as({ actor: "agent", profile: "general" }), person: as({}) };
}

const ids = (part: { items: { id: string }[] }): string[] => part.items.map((i) => i.id);

interface Edge {
  id: string;
  valid_to: string | null;
  node: { id: string };
}

/** The dishwasher's links to a place, closed ones included. */
const placeEdges = async (call: Call): Promise<Edge[]> => (await call("node.get", { id: "APL-dishwasher", relation: "STORED_IN", include_history: true })).body.edges;

/** Where the dishwasher is now, and where it was. */
async function places(call: Call): Promise<{ now: string[]; before: string[] }> {
  const edges = await placeEdges(call);
  const at = (current: boolean): string[] => edges.filter((e) => (e.valid_to === null) === current).map((e) => e.node.id);
  return { now: at(true), before: at(false) };
}

/** The agent's change: the dishwasher moved from the kitchen to the utility room. */
async function move(agent: Call): Promise<Record<string, unknown>> {
  const [edge] = await placeEdges(agent);
  return { target: edge!.id, values: { to: "PLC-utility-room" }, evidence: ["the user said so"], rationale: "It was moved" };
}

const contextOf = async (agent: Call): Promise<string> => (await agent("context.get", { task: "the dishwasher moved to the utility room" })).body.context_id;

describe("the dishwasher", () => {
  // covers: AC-082.12
  it("AC-082.12 is the first match, with its warranty file, purchase, automation, place and skill", async () => {
    const { dir, agent } = await household();
    const { status, body } = await agent("context.get", { task: QUESTION });
    expect(status).toBe(201);
    expect(body.matched_entities.items[0]).toMatchObject({ id: "APL-dishwasher", match: "clear" });
    expect(ids(body.neighbors)).toEqual(expect.arrayContaining(["DOC-dishwasher-warranty", "PUR-dishwasher", "AUT-dishwasher-off-peak", "PLC-kitchen"]));
    expect(body.applicable_skills.items).toContainEqual(expect.objectContaining({ id: "SKL-warranty-lookup", where: "files/skill-warranty-lookup.md" }));
    const file = body.sources.items.find((s: { for: string[] }) => s.for.includes("DOC-dishwasher-warranty"));
    expect(file).toMatchObject({ where: "files/dishwasher-warranty.md", open: "file" });
    expect(readFileSync(join(dir, file.where), "utf8")).toContain("14 March 2029");
    expect(body.warnings.map((w: { code: string }) => w.code)).toContain("no-vector-search");

    // The graph points at the date and does not hold it.
    expect(JSON.stringify(body)).not.toContain("2029");
  });

  it("AC-082.12 is found by its name in the household's own language", async () => {
    const { agent } = await household();
    const { body } = await agent("context.get", { task: "wanneer loopt de garantie van mijn vaatwasser af?" });
    expect(body.matched_entities.items[0]).toMatchObject({ id: "APL-dishwasher", match: "clear" });
    expect(ids(body.neighbors)).toContain("DOC-dishwasher-warranty");
  });

  // covers: AC-082.13
  it("AC-082.13 moves only when a person accepts the agent's proposal, and the old place becomes history", async () => {
    const { agent, person } = await household();
    const context_id = await contextOf(agent);
    const proposed = await agent("proposals.change", { ...(await move(agent)), context_id });
    expect(proposed.status).toBe(201);

    const queue = (await person("review.list", { node: "APL-dishwasher" })).body.items;
    expect(queue).toHaveLength(1);
    expect((await agent("context.get", { task: QUESTION })).body.neighbors.items).toContainEqual(expect.objectContaining({ id: "PLC-kitchen", relation: "STORED_IN" }));

    expect((await person("review.decide", { id: queue[0].id, decision: "confirm" })).status).toBe(200);
    expect(await places(person)).toEqual({ now: ["PLC-utility-room"], before: ["PLC-kitchen"] });
  });

  // covers: AC-082.14
  it("AC-082.14 is not changed without a context when the gate requires one, and the answer says what to call", async () => {
    const { agent, person } = await household("require");
    const change = await move(agent);
    const refused = await agent("proposals.change", change);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(refused.body)).toContain("get_context");
    expect((await person("review.list")).body.items).toEqual([]);

    const context_id = await contextOf(agent);
    expect((await agent("proposals.change", { ...change, context_id })).status).toBe(201);
  });

  // covers: AC-082.17
  it("AC-082.17 keeps deciding with the person, and a rejected proposal does not come back", async () => {
    const { agent, person } = await household();
    const context_id = await contextOf(agent);
    const change = { ...(await move(agent)), context_id };
    await agent("proposals.change", change);
    const [item] = (await person("review.list")).body.items;
    const tries: [string, Record<string, unknown>][] = [
      ["review.decide", { id: item.id, decision: "confirm" }],
      ["review.decide", { id: item.id, decision: "reject" }],
      ["review.decide-many", { decision: "confirm", ids: [item.id] }],
      ["review.decide-many", { decision: "confirm", min_confidence: 0 }],
    ];
    for (const [id, args] of tries) {
      const refused = await agent(id, { ...args, context_id });
      expect([refused.status, refused.body.error?.code], JSON.stringify(args)).toEqual([403, "blocked"]);
    }
    expect((await person("review.list")).body.items).toHaveLength(1);

    expect((await person("review.decide", { id: item.id, decision: "reject" })).status).toBe(200);
    expect((await agent("proposals.change", change)).body.outcome).toBe("ignore");
    expect((await person("review.list")).body.items).toEqual([]);
    expect(await places(person)).toMatchObject({ now: ["PLC-kitchen"] });
  });
});
