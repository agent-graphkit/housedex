// The first start on an empty data folder (FEAT-082): a workspace from the model pack. After that the files are the user's.
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { engineAsset } from "@agent-graphkit/core/assets";

export const MODEL_PACK = "model-pack";

/**
 * Create the workspace in `dir`, unless it has one. An existing file is never touched. Each part is copied next to
 * its place and then renamed, and workspace.yaml comes last, so a start that was cut off is completed by the next.
 */
export function createWorkspace(dir: string, pack = engineAsset(MODEL_PACK)): "created" | "exists" {
  const settings = join(dir, "workspace.yaml");
  if (existsSync(settings)) return "exists";
  if (!existsSync(join(dir, "model")) && existsSync(join(dir, ".state", "db"))) {
    throw new Error(`${dir} holds a graph but no model/ and no workspace.yaml. Put both back from a copy; a new model may not fit the graph.`);
  }
  mkdirSync(dir, { recursive: true });
  for (const name of ["model", "workspace.yaml"]) {
    const target = join(dir, name);
    if (existsSync(target)) continue;
    const partial = join(dir, `.new-${name}`);
    rmSync(partial, { recursive: true, force: true });
    cpSync(join(pack, name), partial, { recursive: true });
    renameSync(partial, target);
  }
  return "created";
}
