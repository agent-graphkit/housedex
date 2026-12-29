// Bundles Housedex's entry points as ES modules, for the container image (container/build.ts).
// What `keep` names, and Node's built-ins, stay imports, so they must be installed next to the bundle.
import { builtinModules } from "node:module";
import { build, type BuildOptions } from "rolldown";

const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);

/** The bundler's options for `input`, which maps a file name to its entry point. */
export function bundleOptions(input: Record<string, string>, outDir: string, keep: readonly string[]): BuildOptions {
  return {
    input,
    platform: "node",
    external: (id) => builtins.has(id) || id.startsWith("node:") || keep.some((d) => id === d || id.startsWith(`${d}/`)),
    output: {
      dir: outDir,
      format: "es",
      entryFileNames: "[name].js",
      chunkFileNames: "chunks/[name]-[hash].js",
      banner: (chunk) => (chunk.isEntry ? "#!/usr/bin/env node" : ""),
    },
  };
}

export async function bundle(input: Record<string, string>, outDir: string, keep: readonly string[]): Promise<void> {
  await build(bundleOptions(input, outDir, keep));
}
