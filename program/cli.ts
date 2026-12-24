#!/usr/bin/env node
// The `lifehub` entry point: the platform's commands with the Life Hub's app definition. `lifehub serve` starts
// caid, and creates the workspace first when the folder is empty.
import "./assets.ts";
import { parseArgs, run } from "@graphkit/cli/commands";
import { findWorkspace } from "@graphkit/core/api";
import { lifeHub } from "./app.ts";
import { fromEnvironment } from "./environment.ts";
import { createWorkspace } from "./workspace.ts";

async function main(argv: string[]): Promise<number> {
  try {
    const program = lifeHub(fromEnvironment(process.env));
    const { command, positionals, flags, error } = parseArgs(argv);
    if (command === "serve" && error === undefined && flags.help !== true && flags.workspace !== true) {
      const dir = findWorkspace(flags.workspace ?? positionals[0]);
      if (dir !== undefined && createWorkspace(dir) === "created") console.log(`Created a new Life Hub workspace in ${dir}.`);
    }
    return await run(argv, { out: (l) => console.log(l), err: (l) => console.error(l) }, program);
  } catch (e) {
    console.error(`lifehub: ${(e as Error).message}`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
