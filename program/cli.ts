#!/usr/bin/env node
// The `housedex` entry point: the platform's commands with Housedex's app definition. `housedex serve` starts
// graphkitd, and creates the workspace first when the folder is empty.
import "./assets.ts";
import { parseArgs, run } from "@agent-graphkit/cli/commands";
import { findWorkspace } from "@agent-graphkit/core/api";
import { housedex } from "./app.ts";
import { fromEnvironment } from "./environment.ts";
import { createWorkspace } from "./workspace.ts";

async function main(argv: string[]): Promise<number> {
  try {
    const program = housedex(fromEnvironment(process.env));
    const { command, positionals, flags, error } = parseArgs(argv);
    if (command === "serve" && error === undefined && flags.help !== true && flags.workspace !== true) {
      const dir = findWorkspace(flags.workspace ?? positionals[0]);
      if (dir !== undefined && createWorkspace(dir) === "created") console.log(`Created a new Housedex workspace in ${dir}.`);
    }
    return await run(argv, { out: (l) => console.log(l), err: (l) => console.error(l) }, program);
  } catch (e) {
    console.error(`housedex: ${(e as Error).message}`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
