// Sets the plugin manifest's version (FEAT-095). The release runs `node tools/plugin/stamp-version.ts <version>`
// and commits the result to main, so installed plugins update at a release and not at every commit.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MANIFEST = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "plugin", ".claude-plugin", "plugin.json");

/** The manifest text with `version` set after the name fields. Refuses anything but major.minor.patch. */
export function stampVersion(manifest: string, version: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Version ${version} is not <major>.<minor>.<patch>.`);
  const data = JSON.parse(manifest) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === "version") continue;
    out[key] = value;
    if (key === "displayName" || (key === "name" && !("displayName" in data))) out.version = version;
  }
  if (!("version" in out)) out.version = version;
  return `${JSON.stringify(out, null, 2)}\n`;
}

const entry = process.argv[1];
if (entry && fileURLToPath(import.meta.url).toLowerCase() === resolve(entry).toLowerCase()) {
  const version = process.argv[2] ?? "";
  try {
    writeFileSync(MANIFEST, stampVersion(readFileSync(MANIFEST, "utf8"), version));
    console.log(`Stamped ${version} into ${MANIFEST}`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
