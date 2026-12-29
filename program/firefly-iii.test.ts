// Firefly III in Housedex (FEAT-087): the fictional household next to a fictional Firefly III. The connector
// itself is tested in packages/connectors/firefly-iii.
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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

// covers: AC-087.8, AC-087.9
it("AC-087.8, AC-087.9 proposes a purchase for a tagged payment, which a person links to the dishwasher, and holds no amount", async () => {
  const firefly = await new FictionalFirefly().start();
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
  let running = true;
  const stop = async () => {
    if (running) await graphkitd.stop();
    running = false;
  };
  cleanups.push(stop);
  const as = (options: { actor?: "agent"; profile?: string }) => {
    const client = new GraphkitdClient({ workspace: dir, ...options });
    return async (id: string, args: Record<string, unknown> = {}): Promise<any> => (await client.call(operation(id), args)).body;
  };
  const [person, agent] = [as({}), as({ actor: "agent", profile: "general" })];

  const { ingest } = await person("ingest.run");
  expect(ingest.connectors).toMatchObject([{ id: "firefly-iii", status: "ok", added: 6, unmapped_items: { account: 2, budget: 1, category: 1, subscription: 1 } }]);
  const [purchase] = ingest.connectors[0].proposed as [string];
  const { items } = await person("review.list");
  expect(items.map((i: { kind: string }) => i.kind).sort()).toEqual(["edge", "node"]);
  for (const kind of ["node", "edge"]) await person("review.decide", { id: items.find((i: { kind: string }) => i.kind === kind).id, decision: "confirm" });
  const linked = await person("edges.set", { id: "APL-dishwasher", edges: [{ type: "PURCHASED_VIA", to: purchase, evidence: ["The same machine"] }] });
  // An appliance has one purchase, and the household's dishwasher already had one.
  expect(linked.results[0].outcome).toBe("supersede");
  const about = await agent("context.get", { task: "when was the Dishwasher bought?" });
  expect(about.neighbors.items).toContainEqual(expect.objectContaining({ id: purchase, relation: "PURCHASED_VIA", from: "APL-dishwasher" }));
  const payment = await agent("context.get", { task: purchase });
  expect(payment.sources.items).toMatchObject([{ where: `${firefly.url}/transactions/show/4`, open: "link", freshness: "current", for: [purchase] }]);

  await stop();
  // Neither the token nor anything about the untagged payment. The amounts are only in Firefly III.
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const path = join(dir, file);
    if (!statSync(path).isFile()) continue;
    const content = readFileSync(path);
    for (const text of [firefly.token, "private note", "749.87", "4182.50", "9000.13"]) expect(content.includes(text), `${text} in ${file}`).toBe(false);
  }
});
