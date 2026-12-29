// Where Housedex's own files are in a checkout, by absolute path. The container image keeps them under one root
// instead (container/setup.ts).
import { fileURLToPath } from "node:url";
import { addEngineAssets } from "agent-graphkit/core/assets";

addEngineAssets("cli/main.ts", fileURLToPath(new URL("./cli.ts", import.meta.url)));
addEngineAssets("model-pack", fileURLToPath(new URL("../model-pack", import.meta.url)));
