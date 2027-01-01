// The container image (FEAT-082). These tests need Docker and a built image, so they run only when HOUSEDEX_IMAGE
// names one: `HOUSEDEX_IMAGE=housedex npx vitest run container`. CI does so on both processor types.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { createHousehold } from "../fixtures/household.ts";

const IMAGE = process.env.HOUSEDEX_IMAGE ?? "";
const exec = promisify(execFile);
const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0).reverse()) await done();
});

const docker = async (...args: string[]): Promise<string> => (await exec("docker", args, { maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
const unique = (): string => `housedex-test-${randomBytes(4).toString("hex")}`;

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "housedex-container-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function volume(): Promise<string> {
  const name = unique();
  await docker("volume", "create", name);
  cleanups.push(() => docker("volume", "rm", "--force", name));
  return name;
}

/** Start Housedex and wait until its own health check passes. */
async function start(...options: string[]): Promise<string> {
  const name = unique();
  await docker("run", "--detach", "--name", name, ...options, IMAGE);
  cleanups.push(() => docker("rm", "--force", "--volumes", name));
  await healthy(name);
  return name;
}

async function healthy(name: string): Promise<void> {
  for (let i = 0; i < 120; i++) {
    const [state, health] = (await docker("inspect", "--format", "{{.State.Status}} {{.State.Health.Status}}", name)).split(" ");
    if (health === "healthy") return;
    if (state !== "running") break;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  const { stdout, stderr } = await exec("docker", ["logs", name]);
  throw new Error(`${name} is not healthy.\n${stdout}${stderr}`);
}

/** A volume with the fictional household. */
async function householdVolume(): Promise<string> {
  const dir = join(temp(), "household");
  await createHousehold(dir);
  const name = await volume();
  await docker("run", "--rm", "--network", "none", "--user", "root", "--volume", `${name}:/data`, "--volume", `${dir}:/from:ro`, IMAGE, "sh", "-c", "cp -r /from/. /data && chown -R node:node /data");
  return name;
}

/** An agent: the MCP server inside the container, over stdio. */
async function agent(container: string): Promise<(tool: string, args: Record<string, unknown>) => Promise<any>> {
  const child = spawn("docker", ["exec", "--interactive", container, "housedex-mcp", "--profile", "general"], { stdio: ["pipe", "pipe", "inherit"] });
  cleanups.push(() => void child.stdin.end());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const send = async (method: string, params: Record<string, unknown>): Promise<any> => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`);
    const { value, done } = await lines.next();
    if (done) throw new Error("housedex-mcp stopped.");
    const reply = JSON.parse(value) as { result?: unknown; error?: { message: string } };
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  };
  await send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  return async (name, args) => {
    const result = await send("tools/call", { name, arguments: args });
    const text = result.content[0].text as string;
    if (result.isError) throw new Error(text);
    return JSON.parse(text);
  };
}

/** Run a script with Node in a new container, and return what it prints. */
const nodeIn = (script: string, ...options: string[]): Promise<string> => docker("run", "--rm", ...options, IMAGE, "node", "--input-type=module", "--eval", script);

/** Decide a review item as the person: a call to graphkitd without the header that marks an agent. */
const decide = (container: string, id: string, decision: string): Promise<string> =>
  docker("exec", container, "node", "--input-type=module", "--eval", `
    import { readFileSync } from "node:fs";
    const { port, token } = JSON.parse(readFileSync("/data/.state/graphkitd.json", "utf8"));
    const reply = await fetch("http://127.0.0.1:" + port + "/proposals/${id}/decide", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ decision: "${decision}" }) });
    if (!reply.ok) throw new Error(await reply.text());`);

/** Every node and edge, proposals included, and the model files. */
async function everything(container: string): Promise<{ nodes: string[]; edges: string[]; review: unknown[]; files: string }> {
  const call = await agent(container);
  const rows = async (query: string): Promise<string[]> => {
    const answer = await call("query_graph", { query });
    expect(answer.truncated ?? false).toBe(false);
    return answer.items.map((r: unknown) => JSON.stringify(r)).sort();
  };
  return {
    nodes: await rows("MATCH (n) RETURN n.id AS id, n.type AS type, n.title AS title, n.status AS status"),
    edges: await rows("MATCH (a)-[e]->(b) RETURN e.id AS id, e.type AS type, a.id AS a, b.id AS b, e.status AS status"),
    review: (await call("list_review_items", {})).items,
    files: await docker("exec", container, "sh", "-c", "find workspace.yaml model files -type f -exec sha256sum {} + | sort"),
  };
}

describe.skipIf(IMAGE === "")("the container image", { timeout: 120_000 }, () => {
  // covers: AC-082.5, AC-082.6
  it("AC-082.5, AC-082.6 starts on an empty volume without any network, and search, context and a proposal work", async () => {
    const name = await start("--network", "none");
    const files = (await docker("exec", name, "sh", "-c", "cd /data/model && find . -type f")).split("\n").map((f) => f.replace("./", ""));
    expect(files.sort()).toEqual(["domains.yaml", "domains/inventory.md", "domains/recipes.md", "relations.yaml", "templates/appliance.md", "templates/recipe.md", "types.yaml"]);
    const call = await agent(name);
    const created = await call("create_node", { type: "Appliance", title: "Dishwasher", evidence: ["the user said so"] });
    expect(JSON.stringify(created)).toContain("APL-");
    const { items } = await call("list_review_items", {});
    expect(items).toHaveLength(1);
    await decide(name, items[0].id, "confirm");
    expect((await call("search_context", { text: "dishwasher" })).nodes).toHaveLength(1);
    expect((await call("get_context", { task: "where is the dishwasher?" })).matched_entities.items).toHaveLength(1);
  });

  // covers: AC-082.5, AC-082.7
  it("AC-082.5, AC-082.7 keeps every node, edge, proposal and model file when it is killed, and when it is replaced", async () => {
    const data = await householdVolume();
    const first = await start("--network", "none", "--volume", `${data}:/data`);
    const call = await agent(first);
    const { matched_entities, neighbors } = await call("get_context", { task: "when does my dishwasher warranty end?" });
    expect(matched_entities.items[0].id).toBe("APL-dishwasher");
    expect(neighbors.items.map((n: { id: string }) => n.id)).toContain("DOC-dishwasher-warranty");
    await call("create_node", { type: "Place", title: "Attic", evidence: ["the user said so"] });
    await docker("exec", first, "sh", "-c", "echo '# my own note' >> model/types.yaml");
    const before = await everything(first);
    expect(before.nodes.length).toBeGreaterThanOrEqual(20);
    expect(before.edges.length).toBeGreaterThanOrEqual(17);
    expect(before.review).toHaveLength(1);

    await docker("kill", first);
    await docker("start", first);
    await healthy(first);
    expect(await everything(first)).toEqual(before);

    await docker("rm", "--force", first);
    expect(await everything(await start("--network", "none", "--volume", `${data}:/data`))).toEqual(before);
  });

  // covers: AC-082.8, AC-082.10
  it("AC-082.8, AC-082.10 answers another container with the token and a listed name, and keeps the token out of the logs and the image", async () => {
    const token = randomBytes(32).toString("hex");
    const file = join(temp(), "token");
    writeFileSync(file, `${token}\n`, { mode: 0o644 });
    const network = unique();
    await docker("network", "create", "--internal", network);
    cleanups.push(() => docker("network", "rm", network));
    const name = await start("--network", network, "--network-alias", "housedex", "--network-alias", "other", "--env", "HOUSEDEX_HOSTS=housedex", "--volume", `${file}:/run/secrets/housedex_token:ro`);

    const script = `
      const status = async (host, headers) => (await fetch("http://" + host + ":7421/workspace", { headers })).status;
      const auth = { authorization: "Bearer " + process.env.TOKEN };
      console.log(JSON.stringify([await status("housedex", auth), await status("housedex", {}), await status("housedex", { authorization: "Bearer wrong" }), await status("other", auth)]));`;
    expect(JSON.parse(await nodeIn(script, "--network", network, "--env", `TOKEN=${token}`))).toEqual([200, 401, 401, 403]);

    const { stdout, stderr } = await exec("docker", ["logs", name]);
    expect(stdout).toContain("graphkitd serves");
    expect(stdout + stderr + (await docker("inspect", name)) + (await docker("history", "--no-trunc", IMAGE))).not.toContain(token);
    // In the running container it is in the secret file and in graphkitd's session file on the volume, and nowhere else.
    const found = await docker("exec", name, "sh", "-c", `grep -rl "$(cat /run/secrets/housedex_token)" /app /data /home /tmp /run /etc 2>/dev/null || true`);
    expect(found.split("\n").sort()).toEqual(["/data/.state/graphkitd.json", "/run/secrets/housedex_token"]);
  });

  it("AC-082.8 cannot be reached by another container when no host name is listed", async () => {
    const network = unique();
    await docker("network", "create", "--internal", network);
    cleanups.push(() => docker("network", "rm", network));
    await start("--network", network, "--network-alias", "housedex");
    expect(await nodeIn(`await fetch("http://housedex:7421/workspace").then((r) => console.log(r.status), (e) => console.log(e.cause.code));`, "--network", network)).toBe("ECONNREFUSED");
  });
});
