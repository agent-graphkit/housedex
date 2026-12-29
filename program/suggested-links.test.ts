// Suggested links in Housedex (FEAT-090): the fictional household, with items of a fictional Firefly III that name its things.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FictionalFirefly } from "@agent-graphkit/connector-firefly-iii/testing";
import { GraphkitdClient, operation } from "@agent-graphkit/core/api";
import { startGraphkitd } from "@agent-graphkit/core/graphkitd";
import { afterEach, expect, it } from "vitest";
import { createHousehold } from "../fixtures/household.ts";
import { housedex } from "./app.ts";
import { fromEnvironment } from "./environment.ts";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

// covers: AC-090.8
it("AC-090.8 links a payment and an account to the things that they name, once a person agrees", async () => {
  const firefly = await new FictionalFirefly().start();
  Object.assign(firefly.part("5"), { description: "Boormachine with spare battery", tags: ["hub"] });
  firefly.rename("account:1", "Savings for the family tent");
  cleanups.push(() => firefly.stop());
  const root = mkdtempSync(join(tmpdir(), "housedex-firefly-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const [dir, secrets] = [join(root, "workspace"), join(root, "secrets")];
  await createHousehold(dir);
  mkdirSync(secrets);
  writeFileSync(join(secrets, "firefly_token"), `${firefly.token}\n`);
  appendFileSync(join(dir, "workspace.yaml"), `\nconnectors:\n  firefly-iii:\n    url: ${firefly.url}\n    secret: firefly_token\n    mapping:\n      items:\n        payment: { type: Purchase }\n`);
  const { app, ingestion } = housedex(fromEnvironment({ HOUSEDEX_SECRETS_DIR: secrets }));
  const graphkitd = await startGraphkitd(dir, { port: 0, app, ingestion, dailyBackups: false, dailyPriority: false, ingestOnStart: false, store: { bufferPoolBytes: 64 * 1024 * 1024 } });
  cleanups.push(() => graphkitd.stop());
  const as = (options: { actor?: "agent"; profile?: string }) => {
    const client = new GraphkitdClient({ workspace: dir, ...options });
    return async (id: string, args: Record<string, unknown> = {}): Promise<any> => (await client.call(operation(id), args)).body;
  };
  const [person, agent] = [as({}), as({ actor: "agent", profile: "general" })];

  const { ingest } = await person("ingest.run");
  expect(ingest.suggested_links).toHaveLength(2);
  const { items } = await person("review.list");
  const suggested = items.filter((i: { proposed_by: string }) => i.proposed_by === "suggested-links");
  const purchase = items.find((i: { kind: string; proposal: { title?: string } }) => i.kind === "node" && i.proposal.title?.startsWith("Boormachine"));
  expect(suggested.map((i: { proposal: { type: string; from: string } }) => `${i.proposal.from} ${i.proposal.type}`).sort()).toEqual(["ITM-drill PURCHASED_VIA", "ITM-tent HAS_SOURCE"]);

  // Only a person decides (the product core, principle 3).
  expect((await agent("review.decide", { id: suggested[0].id, decision: "confirm" })).error.code).toBe("blocked");
  await person("review.decide", { id: purchase.id, decision: "confirm" });
  for (const { id } of suggested) await person("review.decide", { id, decision: "confirm" });
  expect((await person("ingest.run")).ingest.suggested_links).toBeUndefined();

  const tent = await agent("context.get", { task: "how much did we save for the family tent?" });
  expect(tent.sources.items).toContainEqual(expect.objectContaining({ where: `${firefly.url}/accounts/show/1`, for: ["ITM-tent"] }));
  const drill = await agent("context.get", { task: "when did we buy the Cordless drill?" });
  expect(drill.neighbors.items).toContainEqual(expect.objectContaining({ id: purchase.target_id, relation: "PURCHASED_VIA", from: "ITM-drill" }));
});
