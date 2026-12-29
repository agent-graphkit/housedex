// Where the image keeps the app's files. Every entry point imports this before anything else.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setEngineAssetRoot, setEngineCliEntry } from "@agent-graphkit/core/assets";

/** Call it from a file in `dist/`. */
export function useImageFiles(entryUrl: string): void {
  const root = join(dirname(fileURLToPath(entryUrl)), "..");
  setEngineAssetRoot(root);
  setEngineCliEntry(join(root, "dist", "housedex.js"));
}
