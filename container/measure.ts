// Measures the container image on small hardware (FEAT-082): `node apps/housedex/container/measure.ts [image]`.
// It prints the times of a first and a later start and the idle memory, with the fictional household as the graph.
// The results are in apps/housedex/container/README.md.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { arch, cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { createHousehold } from "../fixtures/household.ts";

const IMAGE = process.argv[2] ?? "housedex";
const ROUNDS = 5;
const IDLE_SECONDS = 20;
/** The reference machine. The health check is off, because its own process would count as memory. */
const LIMITS = ["--cpus", "2", "--memory", "2g", "--network", "none", "--no-healthcheck"];

const docker = (...args: string[]): string => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const median = (list: number[]): number => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

/** Milliseconds from the start of the container's process until graphkitd says that it serves. */
async function startTime(container: string): Promise<number> {
  const started = Date.parse(docker("inspect", "--format", "{{.State.StartedAt}}", container));
  for (let i = 0; i < 600; i++) {
    const line = docker("logs", "--timestamps", container).split("\n").filter((l) => l.includes("graphkitd serves") && Date.parse(l.split(" ")[0]!) >= started).pop();
    if (line) return Date.parse(line.split(" ")[0]!) - started;
    await sleep(50);
  }
  throw new Error("graphkitd did not start.");
}

/** The memory in use as `docker stats` shows it, without the file cache that can be dropped, in MiB. */
function memory(container: string): number {
  const used = docker("stats", "--no-stream", "--format", "{{.MemUsage}}", container);
  const [, amount, unit] = /^([\d.]+)(MiB|GiB)/.exec(used) ?? [];
  if (amount === undefined) throw new Error(`docker stats answered ${used}.`);
  return Math.round(Number(amount) * (unit === "GiB" ? 1024 : 1));
}

const dir = mkdtempSync(join(tmpdir(), "housedex-measure-"));
const name = `housedex-measure-${process.pid}`;
try {
  const first: number[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    docker("run", "--detach", "--name", name, ...LIMITS, IMAGE);
    first.push(await startTime(name));
    docker("rm", "--force", "--volumes", name);
  }

  const { nodes, edges } = await createHousehold(join(dir, "household"));
  docker("volume", "create", name);
  docker("run", "--rm", "--network", "none", "--user", "root", "--volume", `${name}:/data`, "--volume", `${join(dir, "household")}:/from:ro`, IMAGE, "sh", "-c", "cp -r /from/. /data && chown -R node:node /data");
  docker("run", "--detach", "--name", name, ...LIMITS, "--volume", `${name}:/data`, IMAGE);
  const later = [await startTime(name)];
  while (later.length < ROUNDS) {
    docker("stop", name);
    docker("start", name);
    later.push(await startTime(name));
  }
  await sleep(IDLE_SECONDS * 1000);
  const idle = memory(name);
  const ask = `import { readFileSync } from "node:fs"; const { port, token } = JSON.parse(readFileSync("/data/.state/graphkitd.json", "utf8"));
    for (let i = 0; i < 100; i++) await (await fetch("http://127.0.0.1:" + port + "/context", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ task: "when does my dishwasher warranty end?" }) })).text();`;
  docker("exec", name, "node", "--input-type=module", "--eval", ask);
  await sleep(IDLE_SECONDS * 1000);

  console.log(`Machine: ${cpus()[0]?.model ?? "unknown processor"}, ${arch()}; container limited to 2 cores and 2 GB.`);
  console.log(`Graph: the fictional household, ${nodes} nodes and ${edges} links.`);
  console.log(`First start, empty volume: ${median(first)} ms (median of ${ROUNDS}).`);
  console.log(`Later start, database opening included: ${median(later)} ms (median of ${ROUNDS}).`);
  console.log(`Idle memory: ${idle} MiB after the start, ${memory(name)} MiB after 100 contexts.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
  for (const args of [["rm", "--force", "--volumes", name], ["volume", "rm", "--force", name]]) {
    try {
      docker(...args);
    } catch {
      // It was never created.
    }
  }
}
