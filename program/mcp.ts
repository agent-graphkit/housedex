#!/usr/bin/env node
// The `housedex-mcp` entry point: the MCP server over stdio, with Housedex's tools and texts for agents.
import "./assets.ts";
import { readFileSync } from "node:fs";
import { agentInstructions, GUIDE_FILE } from "@agent-graphkit/agent-kit";
import { engineAsset } from "@agent-graphkit/core/assets";
import { startMcp } from "@agent-graphkit/mcp/start";
import { APP } from "./app.ts";

await startMcp(process.argv.slice(2), APP, agentInstructions(APP, readFileSync(engineAsset(`methods/${GUIDE_FILE}`), "utf8")));
