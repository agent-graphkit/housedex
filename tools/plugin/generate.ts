// Writes the Claude Code plugin in plugin/ (FEAT-095). The platform builds it from Housedex's app definition.
// Run `npm run gen:plugin` after updating agent-graphkit; a test fails while a file in plugin/ is stale.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writePlugin } from "agent-graphkit/agent-kit/plugin";
import { APP } from "../../program/app.ts";

export const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "plugin");

const entry = process.argv[1];
if (entry && fileURLToPath(import.meta.url).toLowerCase() === resolve(entry).toLowerCase()) {
  for (const file of writePlugin(APP, PLUGIN)) console.log(file);
}
