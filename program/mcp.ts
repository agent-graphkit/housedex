#!/usr/bin/env node
// The `lifehub-mcp` entry point: the MCP server over stdio, with the Life Hub's tools and texts for agents.
import "./assets.ts";
import { readFileSync } from "node:fs";
import { agentInstructions, GUIDE_FILE } from "@graphkit/agent-kit";
import { engineAsset } from "@graphkit/core/assets";
import { startMcp } from "@graphkit/mcp/start";
import { APP } from "./app.ts";

await startMcp(process.argv.slice(2), APP, agentInstructions(APP, readFileSync(engineAsset(`methods/${GUIDE_FILE}`), "utf8")));
