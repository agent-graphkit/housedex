// FEAT-095: the Claude Code plugin is what the platform builds for Housedex, its marketplace, and the release
// stamp. The platform tests what the plugin's program does.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { expectedPlugin } from "agent-graphkit/agent-kit/plugin";
import { APP } from "../../program/app.ts";
import { PLUGIN } from "./generate.ts";
import { MANIFEST, stampPlugin, stampVersion } from "./stamp-version.ts";

const ROOT = process.cwd();
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, any>;

describe("FEAT-095 Claude Code plugin", () => {
  it("the marketplace lists one plugin housedex from ./plugin, and the manifest is named housedex", () => {
    const market = readJson(join(ROOT, ".claude-plugin", "marketplace.json"));
    expect(market.name).toBe("housedex");
    expect(market.owner).toEqual({ name: "benvdbergh" });
    expect(market.plugins).toEqual([expect.objectContaining({ name: "housedex", source: "./plugin" })]);
    expect(market.plugins[0]).not.toHaveProperty("version");
    expect(readJson(MANIFEST).name).toBe("housedex");
  });

  it("AC-095.12: plugin/ holds exactly what the platform builds for Housedex (run npm run gen:plugin)", () => {
    const expected = expectedPlugin(APP, PLUGIN);
    const files = readdirSync(PLUGIN, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => relative(PLUGIN, join(f.parentPath, f.name)).split(sep).join("/"));
    expect(files.sort()).toEqual(expected.map((f) => f.path).sort());
    for (const { path, content } of expected) expect([path, readFileSync(join(PLUGIN, path), "utf8").replaceAll("\r\n", "\n")]).toEqual([path, content]);
  });

  it("FEAT-097: the plugin calls Housedex in its container, and its learning run starts at 03:00", () => {
    expect(readJson(join(PLUGIN, "scripts", "app.json"))).toEqual({ name: "Housedex", command: "housedex", container: "housedex" });
    const readme = readFileSync(join(PLUGIN, "README.md"), "utf8");
    expect(readme).toContain("0 3 * * * GRAPHKIT_LEARNING_RUN=1");
    expect(readme).toContain("/plugin install housedex@housedex");
  });

  it("the release stamps the tag's version into the manifest on main after the image is published", () => {
    const stamped = JSON.parse(stampVersion(readFileSync(MANIFEST, "utf8"), "1.2.3")) as Record<string, unknown>;
    expect(stamped.version).toBe("1.2.3");
    expect(Object.keys(stamped).slice(0, 3)).toEqual(["name", "displayName", "version"]);
    const { version: _, ...rest } = stamped;
    const { version: __, ...onMain } = readJson(MANIFEST);
    expect(rest).toEqual(onMain);
    expect(JSON.parse(stampVersion(JSON.stringify(stamped), "1.2.4")).version).toBe("1.2.4");
    expect(() => stampVersion(readFileSync(MANIFEST, "utf8"), "1.2")).toThrow(/major/);
    expect(() => stampVersion(readFileSync(MANIFEST, "utf8"), "v1.2.3")).toThrow(/major/);

    const workflow = parse(readFileSync(join(ROOT, ".github", "workflows", "release.yml"), "utf8")) as { on: unknown; jobs: Record<string, any> };
    expect(workflow.on).toEqual({ push: { tags: ["v*"] } });
    const job = workflow.jobs.plugin;
    expect(job.needs).toEqual(["version", "publish"]);
    const script = (job.steps as { run?: string }[]).map((step) => step.run ?? "").join("\n");
    expect(script).toContain('node tools/plugin/stamp-version.ts "$VERSION"');
    expect(script).toContain("git add plugin\n");
    expect(script).toContain("git push origin HEAD:main");
  });

  it("the release stamps the manifest of every agent, so plugin/ still holds what the platform builds", () => {
    const dir = mkdtempSync(join(tmpdir(), "plugin-"));
    try {
      cpSync(PLUGIN, dir, { recursive: true });
      stampPlugin(dir, "1.2.3");
      const expected = expectedPlugin(APP, dir);
      expect(expected.filter((f) => f.content.includes("1.2.3")).map((f) => f.path).sort()).toEqual([".claude-plugin/plugin.json", ".cursor-plugin/plugin.json", ".grok-plugin/plugin.json", "plugin.yaml"]);
      for (const { path, content } of expected) expect([path, readFileSync(join(dir, path), "utf8").replaceAll("\r\n", "\n")]).toEqual([path, content]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
