// Where the Life Hub's own files are in a checkout. The container image keeps them under one root instead.
import { addEngineAssets } from "@graphkit/core/assets";

addEngineAssets("cli/main.ts", "apps/lifehub/program/cli.ts");
addEngineAssets("model-pack", "apps/lifehub/model-pack");
