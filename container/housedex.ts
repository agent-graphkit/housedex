// The `housedex` command in the container image.
import { useImageFiles } from "./setup.ts";

useImageFiles(import.meta.url);
await import("../program/cli.ts");
