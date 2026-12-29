// Bundles the drawing libraries into ../custom_components/housedex/frontend/lib/ (FEAT-085). The card's own code is not
// built: Home Assistant serves it as it is. Run it with `npm ci` and `npm run build` in this folder.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { rolldown } from "rolldown";

const here = import.meta.dirname;
const out = join(here, "..", "custom_components", "housedex", "frontend", "lib");

/** What the card uses of each library. */
const BUNDLES: Record<string, string> = {
  force: `
    export { default as ForceGraph3D } from "3d-force-graph";
    export { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, EdgesGeometry, Group, Line, LineBasicMaterial, LineDashedMaterial, LineSegments, Mesh, MeshBasicMaterial, PlaneGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from "three";`,
  flow: `
    export { createElement, useState } from "react";
    export { createRoot } from "react-dom/client";
    export { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
    export { default as ELK } from "elkjs/lib/elk.bundled.js";`,
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const [name, code] of Object.entries(BUNDLES)) {
  const entry = join(here, `${name}.entry.js`);
  const bundle = await rolldown({
    input: entry,
    platform: "browser",
    transform: { define: { "process.env.NODE_ENV": '"production"' } },
    plugins: [{ name: "entry", resolveId: (id) => (id === entry ? id : null), load: (id) => (id === entry ? code : null) }],
    onLog: (level, log, handler) => (log.code === "MODULE_LEVEL_DIRECTIVE" ? undefined : handler(level, log)),
  });
  await bundle.write({ file: join(out, `${name}.js`), format: "esm", minify: true, codeSplitting: false });
  await bundle.close();
}
copyFileSync(join(here, "node_modules", "@xyflow", "react", "dist", "base.css"), join(out, "flow.css"));
copyFileSync(join(here, "THIRD-PARTY-NOTICES.md"), join(out, "THIRD-PARTY-NOTICES.md"));
for (const file of readdirSync(out).filter((f) => !f.endsWith(".md"))) {
  const bytes = readFileSync(join(out, file));
  // Home Assistant sends the compressed copy when the browser takes it.
  const small = gzipSync(bytes, { level: 9 });
  writeFileSync(join(out, `${file}.gz`), small);
  console.log(`${file}: ${Math.round(bytes.length / 1024)} KB, ${Math.round(small.length / 1024)} KB compressed`);
}
