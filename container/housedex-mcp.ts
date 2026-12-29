// The `housedex-mcp` command in the container image. graphkitd is the container's main process, so this never starts one.
import { useImageFiles } from "./setup.ts";

useImageFiles(import.meta.url);
if (!process.argv.includes("--no-start")) process.argv.push("--no-start");
await import("../program/mcp.ts");
