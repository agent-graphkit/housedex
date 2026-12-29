// Puts the files of the container image in one folder: `node container/build.ts <folder>`. The
// Dockerfile's build stage runs it. The folder holds everything but Node, for the processor that runs this.
import { cpSync, globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { loadModel } from "agent-graphkit/core/model/load";
import { openStore } from "agent-graphkit/core/store";
import { bundle } from "../tools/bundle.ts";

const DATABASE = "@ladybugdb/core";
const HERE = import.meta.dirname;
const ROOT = join(HERE, "..");
const PACK = join(HERE, "..", "model-pack");

/** The first open of a database downloads its extensions. The image holds them, so that no container has to. */
async function databaseExtensions(target: string): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), "housedex-build-"));
  try {
    const store = await openStore(scratch, loadModel(PACK), { bufferPoolBytes: 64 * 1024 * 1024 });
    await store.close();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const from = join(homedir(), ".lbdb", "extension");
  const files = globSync("*/*/{fts,vector}/lib*.lbug_extension", { cwd: from });
  if (files.length !== 2) throw new Error(`Expected one fts and one vector extension under ${from}, found: ${files.join(", ") || "none"}.`);
  mkdirSync(target);
  for (const file of files) cpSync(join(from, file), join(target, basename(file)));
}

const out = resolve(process.argv[2] ?? "");
if (process.argv[2] === undefined) throw new Error("Usage: node container/build.ts <new folder>");
mkdirSync(out);
const entries = ["housedex", "housedex-mcp", "healthcheck"];
await bundle(Object.fromEntries(entries.map((name) => [name, join(HERE, `${name}.ts`)])), join(out, "dist"), [DATABASE]);
writeFileSync(join(out, "package.json"), `${JSON.stringify({ name: "housedex", private: true, type: "module" }, null, 2)}\n`);
cpSync(PACK, join(out, "model-pack"), { recursive: true });
// The agent guide comes with the platform package.
cpSync(join(ROOT, "node_modules", "agent-graphkit", "agent-kit", "methods"), join(out, "methods"), { recursive: true });
cpSync(join(ROOT, "node_modules", DATABASE), join(out, "node_modules", DATABASE), { recursive: true });
await databaseExtensions(join(out, "extensions"));
console.log(`Built ${out}`);
