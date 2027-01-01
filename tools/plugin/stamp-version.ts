// Sets the version in the plugin's manifest for each agent (FEAT-095). The release runs `node tools/plugin/stamp-version.ts <version>`
// and commits the result to main, so installed plugins update at a release and not at every commit.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "plugin");
export const MANIFEST = join(PLUGIN, ".claude-plugin", "plugin.json");
/** Claude Code, Grok Build's Agents Window, and Grok Build in the terminal. Hermes reads plugin.yaml. */
const JSON_MANIFESTS = [".claude-plugin/plugin.json", ".cursor-plugin/plugin.json", ".grok-plugin/plugin.json"];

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

/** Stamps every manifest of the plugin in `dir`. This needs no installed packages, so the release job installs none. */
export function stampPlugin(dir: string, version: string): void {
  const stamped = JSON_MANIFESTS.map((path) => [path, stampVersion(readFileSync(join(dir, path), "utf8"), version)] as const);
  const hermes = readFileSync(join(dir, "plugin.yaml"), "utf8").replace(/^version: .*\n/m, "").replace(/^name: .*\n/m, (name) => `${name}version: ${version}\n`);
  for (const [path, text] of [...stamped, ["plugin.yaml", hermes] as const]) writeFileSync(join(dir, path), text);
}

const entry = process.argv[1];
if (entry && fileURLToPath(import.meta.url).toLowerCase() === resolve(entry).toLowerCase()) {
  const version = process.argv[2] ?? "";
  try {
    stampPlugin(PLUGIN, version);
    console.log(`Stamped ${version} into the manifests in ${PLUGIN}`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
