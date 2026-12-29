// Writes the fictional household into a new workspace: `node apps/housedex/fixtures/household.ts <folder>`.
// The end-to-end tests, the container test and the check with a real agent all start from it.
import { cpSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadModel } from "@agent-graphkit/core/model/load";
import { openStore } from "@agent-graphkit/core/store";
import { parse } from "yaml";
import "../program/assets.ts";
import { createWorkspace } from "../program/workspace.ts";

const HOUSEHOLD = join(import.meta.dirname, "household");

interface Graph {
  nodes: { id: string; type: string; title: string; aliases?: string[]; summary?: string; props?: Record<string, unknown> }[];
  sources: { id: string; title: string; source_kind: string; locator: string }[];
  edges: [from: string, type: string, to: string][];
}

/** The model pack's workspace with the household's graph and files. `dir` must not hold a workspace yet. */
export async function createHousehold(dir: string): Promise<{ nodes: number; edges: number }> {
  if (createWorkspace(dir) === "exists") throw new Error(`${dir} already holds a workspace.`);
  cpSync(join(HOUSEHOLD, "files"), join(dir, "files"), { recursive: true });
  const { nodes, sources, edges } = parse(readFileSync(join(HOUSEHOLD, "graph.yaml"), "utf8")) as Graph;
  const store = await openStore(dir, loadModel(dir), { bufferPoolBytes: 256 * 1024 * 1024 });
  const at = "2026-04-01T09:00:00.000Z";
  try {
    await store.graph.atomic(async () => {
      // Through the store, because no operation sets an alias yet.
      for (const n of nodes) await store.graph.writeNode({ ...n, kind: "entity", layer: "core", state: "baseline", status: "active", created_by: "user", created_at: at, last_modified: at });
      for (const { source_kind, locator, ...s } of sources) await store.graph.writeNode({ ...s, kind: "source", layer: "core", created_by: "user", created_at: at, last_modified: at, source: { source_kind, locator } });
      for (const [i, [from, type, to]] of edges.entries()) {
        await store.graph.writeEdge({ id: `EDG-household-${i + 1}`, type, from, to, layer: "core", state: "baseline", evidence: [], created_by: "user", valid_from: at, recorded_at: at });
      }
    });
  } finally {
    await store.close();
  }
  return { nodes: nodes.length + sources.length, edges: edges.length };
}

if (import.meta.main ?? false) {
  const dir = process.argv[2];
  if (dir === undefined) {
    console.error("Usage: node apps/housedex/fixtures/household.ts <new folder>");
    process.exitCode = 2;
  } else {
    const { nodes, edges } = await createHousehold(resolve(dir));
    console.log(`The fictional household is in ${resolve(dir)}: ${nodes} nodes, ${edges} links.`);
  }
}
