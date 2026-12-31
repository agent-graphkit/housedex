// Google Drive in Housedex (FEAT-088): the fictional household next to a fictional Google Drive. The connector
// itself is tested in packages/connectors/google-drive.
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FictionalGoogleDrive } from "agent-graphkit/connector-google-drive/testing";
import { GraphkitdClient, operation } from "agent-graphkit/core/api";
import { startGraphkitd } from "agent-graphkit/core/graphkitd";
import { afterEach, expect, it } from "vitest";
import { createHousehold } from "../fixtures/household.ts";
import { housedex } from "./app.ts";
import { fromEnvironment } from "./environment.ts";

const WARRANTY = "1Dishwasher-Warranty_00000000004";
const LINK = `https://drive.google.com/file/d/${WARRANTY}/view`;

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

/** A running Housedex with Google Drive set up in its settings, and the key in a secret file. */
async function home(mapping = "") {
  const drive = new FictionalGoogleDrive().start();
  cleanups.push(() => drive.stop());
  const root = mkdtempSync(join(tmpdir(), "housedex-google-drive-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const [dir, secrets] = [join(root, "workspace"), join(root, "secrets")];
  await createHousehold(dir);
  mkdirSync(secrets);
  writeFileSync(join(secrets, "google_drive_key"), drive.secret);
  appendFileSync(join(dir, "workspace.yaml"), `\nconnectors:\n  google-drive:\n    owners: [${drive.owner}]\n    secret: google_drive_key\n${mapping}`);

  const { app, ingestion } = housedex(fromEnvironment({ HOUSEDEX_SECRETS_DIR: secrets }));
  const graphkitd = await startGraphkitd(dir, { port: 0, app, ingestion, dailyBackups: false, dailyPriority: false, ingestOnStart: false, store: { bufferPoolBytes: 64 * 1024 * 1024 } });
  let stopped = false;
  const stop = async () => {
    if (!stopped) await graphkitd.stop();
    stopped = true;
  };
  cleanups.push(stop);
  const as = (options: { actor?: "agent"; profile?: string }) => {
    const client = new GraphkitdClient({ workspace: dir, ...options });
    return async (id: string, args: Record<string, unknown> = {}): Promise<any> => (await client.call(operation(id), args)).body;
  };
  const person = as({});
  const ingest = async () => (await person("ingest.run")).ingest.connectors[0];
  return { drive, dir, person, agent: as({ actor: "agent", profile: "general" }), ingest, stop };
}

const SOURCES = "MATCH (n) WHERE n.kind = 'source' AND n.source_kind = 'google-drive' RETURN n.id AS id, n.title AS title, n.locator AS locator ORDER BY title";

// covers: AC-088.2, AC-088.4, AC-088.5, AC-088.8
it("AC-088.8 suggests the paper for the dishwasher and shows it once a person agrees, and AC-088.4 warns when it is gone", async () => {
  const { drive, dir, person, agent, ingest, stop } = await home();
  const first = (await person("ingest.run")).ingest;
  expect(first.suggested_links).toHaveLength(1);
  expect(first.connectors[0]).toMatchObject({ id: "google-drive", status: "ok", added: 5, proposed: [], unmapped_items: { folder: 2, file: 3 } });
  const { items: rows } = await agent("graph.cypher", { query: SOURCES });
  expect(rows.map((r: { title: string }) => r.title)).toEqual(["Dishwasher warranty.pdf", "Home insurance", "House", "Paint colors", "Warranties"]);
  const source = rows[0] as { id: string; locator: string };
  expect(source.locator).toBe(LINK);
  expect(await ingest()).toMatchObject({ status: "ok", added: 0, updated: 0 });

  const { items } = await person("review.list");
  const suggested = items.find((i: { proposed_by: string }) => i.proposed_by === "suggested-links");
  expect(suggested.proposal).toMatchObject({ type: "HAS_SOURCE", from: "APL-dishwasher", to: source.id });
  await person("review.decide", { id: suggested.id, decision: "confirm" });
  const ask = () => agent("context.get", { task: "when does the dishwasher warranty end?" });
  const found = (body: any) => body.sources.items.find((s: { id: string }) => s.id === source.id);
  expect(found(await ask())).toMatchObject({ where: LINK, open: "link", freshness: "current" });

  drive.remove(WARRANTY);
  expect(await ingest()).toMatchObject({ gone: [] });
  expect(await ingest()).toMatchObject({ gone: [WARRANTY] });
  expect(found(await ask())).toMatchObject({ freshness: "gone", for: ["APL-dishwasher"] });

  await stop();
  // Neither the key nor what the fictional Google knows besides names is in any file of the graph.
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const path = join(dir, file);
    if (!statSync(path).isFile()) continue;
    const bytes = readFileSync(path);
    for (const text of ["PRIVATE KEY", "fictional-token", "NV-4711", "Fictional Resident", "You have won a prize"]) expect(bytes.includes(text), `${text} in ${file}`).toBe(false);
  }
});

it("uses a source that a person made earlier for the same file", async () => {
  const { person, agent, ingest } = await home();
  const made = await person("sources.create", { title: "The warranty", source_kind: "web", locator: LINK });
  expect(await ingest()).toMatchObject({ status: "ok", added: 4, updated: 1 });
  const { items: rows } = await agent("graph.cypher", { query: SOURCES });
  expect(rows).toHaveLength(5);
  expect(rows.find((r: { locator: string }) => r.locator === LINK).id).toBe(made.node_id);
});

it("proposes documents when the user adds a mapping", async () => {
  const { ingest } = await home("    mapping:\n      items:\n        file: { type: Document }\n");
  const report = await ingest();
  expect(report).toMatchObject({ status: "ok", unmapped_items: { folder: 2 }, notes: [] });
  expect(report.proposed).toHaveLength(6);
});
