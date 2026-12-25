// Actual Budget in the Life Hub (FEAT-087): the fictional household next to a fictional Actual Budget. The connector
// itself is tested in packages/connectors/actual-budget.
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FictionalActual } from "@graphkit/connector-actual-budget/testing";
import { CaidClient, operation } from "@graphkit/core/api";
import { startCaid } from "@graphkit/core/caid";
import { afterEach, expect, it } from "vitest";
import { createHousehold } from "../fixtures/household.ts";
import { lifeHub } from "./app.ts";
import { fromEnvironment } from "./environment.ts";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

// covers: AC-087.8, AC-087.9
it("AC-087.8, AC-087.9 proposes a purchase for a tagged payment, which a person links to the dishwasher, and holds no amount", async () => {
  const actual = await new FictionalActual().start();
  cleanups.push(() => actual.stop());
  const root = mkdtempSync(join(tmpdir(), "lifehub-actual-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const [dir, secrets] = [join(root, "workspace"), join(root, "secrets")];
  await createHousehold(dir);
  mkdirSync(secrets);
  writeFileSync(join(secrets, "actual_budget_key"), `${actual.key}\n`);
  appendFileSync(join(dir, "workspace.yaml"), `\nconnectors:\n  actual-budget:\n    url: ${actual.url}\n    secret: actual_budget_key\n    mapping:\n      items:\n        payment: { type: Purchase }\n`);
  const { app, ingestion } = lifeHub(fromEnvironment({ LIFEHUB_SECRETS_DIR: secrets }));
  const caid = await startCaid(dir, { port: 0, app, ingestion, dailyBackups: false, dailyPriority: false, ingestOnStart: false, store: { bufferPoolBytes: 64 * 1024 * 1024 } });
  let running = true;
  const stop = async () => {
    if (running) await caid.stop();
    running = false;
  };
  cleanups.push(stop);
  const as = (options: { actor?: "agent"; profile?: string }) => {
    const client = new CaidClient({ workspace: dir, ...options });
    return async (id: string, args: Record<string, unknown> = {}): Promise<any> => (await client.call(operation(id), args)).body;
  };
  const [person, agent] = [as({}), as({ actor: "agent", profile: "general" })];

  const { ingest } = await person("ingest.run");
  expect(ingest.connectors).toMatchObject([{ id: "actual-budget", status: "ok", added: 4, unmapped_items: { account: 1, category: 1, schedule: 1 } }]);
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
  expect(payment.sources.items).toMatchObject([{ where: `${actual.url}/accounts/joint#dishwasher`, open: "link", freshness: "current", for: [purchase] }]);

  await stop();
  // Neither the key nor anything about the untagged payment. The amounts are only in the budget.
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const path = join(dir, file);
    if (!statSync(path).isFile()) continue;
    const content = readFileSync(path);
    for (const text of [actual.key, "private note", "74987", "418250", "Forgotten account"]) expect(content.includes(text), `${text} in ${file}`).toBe(false);
  }
});
