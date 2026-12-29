// Where Housedex's own files are in a checkout. The container image keeps them under one root instead.
import { addEngineAssets } from "@agent-graphkit/core/assets";

addEngineAssets("cli/main.ts", "apps/housedex/program/cli.ts");
addEngineAssets("model-pack", "apps/housedex/model-pack");
