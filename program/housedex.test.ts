// Housedex's program, its settings and its model pack (FEAT-082).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadModel } from "agent-graphkit/core/model/load";
import { afterEach, describe, expect, it } from "vitest";
import "./assets.ts";
import { APP, housedex } from "./app.ts";
import { fromEnvironment } from "./environment.ts";
import { createWorkspace } from "./workspace.ts";

const PACK = join(import.meta.dirname, "..", "model-pack");
const TOKEN = "a-token-for-tests-of-forty-characters-xx";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const temp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "housedex-"));
  temps.push(dir);
  return dir;
};

/** Every file under `dir` with its text. */
const contents = (dir: string): Record<string, string> =>
  Object.fromEntries(readdirSync(dir, { recursive: true, encoding: "utf8", withFileTypes: true }).filter((e) => e.isFile()).map((e) => [join(e.parentPath, e.name).slice(dir.length), readFileSync(join(e.parentPath, e.name), "utf8")]));

describe("the model pack", () => {
  // covers: AC-082.4
  it("AC-082.4 is valid without errors or warnings, and every relation has a vocabulary term", () => {
    const model = loadModel(PACK);
    expect(model.findings).toEqual([]);
    expect(model.domains.map((d) => d.id)).toEqual(["finance", "legal-and-admin", "inventory", "home", "contacts", "health", "recipes", "travel", "hobbies", "projects"]);
    expect(model.relations.map((r) => r.type)).toEqual(["STORED_IN", "USES_INGREDIENT", "DOCUMENTED_BY", "PURCHASED_VIA", "AUTOMATED_BY", "HANDLED_BY_SKILL", "PART_OF_PROJECT", "RELATED_TO"]);
    expect(model.relations.filter((r) => !r.vocabulary)).toEqual([]);
  });
});

describe("a new workspace", () => {
  // covers: AC-082.5
  // covers: AC-096.4 (the files; GraphKit's tests check that an agent gets their text)
  it("AC-096.4 has a template for appliances and recipes, and guidance for their domains", () => {
    const { types } = loadModel(PACK);
    const withTemplate = types.filter((t) => t.template !== undefined);
    expect(withTemplate.map((t) => t.name)).toEqual(["Appliance", "Recipe"]);
    for (const { template, domain } of withTemplate) {
      expect(readFileSync(join(PACK, "model", template!), "utf8")).toMatch(/^# .+\n/);
      expect(readFileSync(join(PACK, "model", "domains", `${domain}.md`), "utf8")).toMatch(/^# .+\n/);
    }
  });

  it("AC-082.5 comes from the pack in an empty folder, and never changes after that", () => {
    const dir = temp();
    expect(createWorkspace(dir)).toBe("created");
    expect(contents(dir)).toEqual(contents(PACK));

    // The user changes the model, and a newer app brings another pack.
    writeFileSync(join(dir, "model", "types.yaml"), "[]\n");
    rmSync(join(dir, "model", "relations.yaml"));
    const before = contents(dir);
    const newer = temp();
    cpSync(PACK, newer, { recursive: true });
    writeFileSync(join(newer, "workspace.yaml"), "name: Newer\n");
    expect(createWorkspace(dir, newer)).toBe("exists");
    expect(contents(dir)).toEqual(before);
  });

  it("completes a first start that was cut off, and keeps a model that is already there", () => {
    const dir = temp();
    mkdirSync(join(dir, ".new-model"), { recursive: true });
    writeFileSync(join(dir, ".new-model", "half.yaml"), "");
    mkdirSync(join(dir, "model"));
    writeFileSync(join(dir, "model", "types.yaml"), "[]\n");
    expect(createWorkspace(dir)).toBe("created");
    expect(readdirSync(join(dir, "model"))).toEqual(["types.yaml"]);
    expect(existsSync(join(dir, "workspace.yaml"))).toBe(true);
  });

  it("refuses to put a new model next to a graph that lost its own", () => {
    const dir = temp();
    mkdirSync(join(dir, ".state"));
    writeFileSync(join(dir, ".state", "db"), "");
    expect(() => createWorkspace(dir)).toThrow(/holds a graph but no model/);
    expect(readdirSync(dir)).toEqual([".state"]);
  });
});

describe("the container's settings", () => {
  const secret = (text: string): string => {
    const file = join(temp(), "token");
    writeFileSync(file, text);
    return file;
  };

  it("stays on loopback, with a fixed memory limit, when nothing is set", () => {
    expect(fromEnvironment({})).toEqual({ databaseMemory: 256 * 1024 * 1024, secret: expect.any(Function) });
  });

  it("listens for the named hosts with the token from the secret file", () => {
    expect(fromEnvironment({ HOUSEDEX_HOSTS: "housedex, housedex.home", HOUSEDEX_TOKEN_FILE: secret(`${TOKEN}\n`), HOUSEDEX_DATABASE_MEMORY_MB: "128" })).toEqual({
      databaseMemory: 128 * 1024 * 1024,
      secret: expect.any(Function),
      listen: { address: "0.0.0.0", hosts: ["housedex", "housedex.home"], token: TOKEN },
    });
  });

  it("reads a connector's secret from the file with its name, and from no other folder", async () => {
    const dir = temp();
    writeFileSync(join(dir, "home_assistant_token"), `${TOKEN}\n`);
    mkdirSync(join(dir, "a-folder"));
    const secret = fromEnvironment({ HOUSEDEX_SECRETS_DIR: dir }).secret!;
    expect(await secret("home_assistant_token")).toBe(TOKEN);
    expect(await secret("other")).toBeUndefined();
    await expect(secret("a-folder")).rejects.toMatchObject({ kind: "access" });
    for (const name of ["../token", "/etc/hostname", "..", "a/b"]) await expect(secret(name), name).rejects.toMatchObject({ kind: "settings" });
  });

  it("names the variable or the file when a value cannot work", () => {
    expect(() => fromEnvironment({ HOUSEDEX_HOSTS: "housedex", HOUSEDEX_TOKEN_FILE: join(temp(), "none") })).toThrow(/needs a token.*ENOENT/);
    for (const memory of ["32", "lots", "-1"]) expect(() => fromEnvironment({ HOUSEDEX_DATABASE_MEMORY_MB: memory })).toThrow(/HOUSEDEX_DATABASE_MEMORY_MB/);
  });
});

describe("the app definition", () => {
  it("blocks deciding for agents, allows external writes to be turned on, and offers the guarded query", () => {
    expect(APP).toMatchObject({ levels: { "review.decide": "blocked" }, externalWrites: true, guardedQueries: { profiles: ["general"] } });
  });

  it("ships no connector whose default content policy keeps text of the other app", () => {
    expect(housedex().connectors.filter((c) => c().contentPolicies.default !== "none")).toEqual([]);
  });
});
