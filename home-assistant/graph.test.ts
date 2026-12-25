// The graph card's own logic, on the fictional household and on what an import from Home Assistant adds (FEAT-084).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const COMPONENT = join(import.meta.dirname, "custom_components", "lifehub");
// Plain JavaScript that Home Assistant serves as it is, so it has no types.
const { buildGraph, fit, linkOf, listOf, LOOSE, nextTo, sceneOf, YOU }: any = await import(new URL("custom_components/lifehub/frontend/graph.js", import.meta.url).href);

const PACK = join(import.meta.dirname, "..", "model-pack", "model");
const yaml = (path: string): any => parse(readFileSync(path, "utf8"));
const domains = yaml(join(PACK, "domains.yaml"));
const domainOf = new Map<string, string>(yaml(join(PACK, "types.yaml")).map((t: any) => [t.name, t.domain]));
const household = yaml(join(import.meta.dirname, "..", "fixtures", "household", "graph.yaml"));

const HA = "http://homeassistant.local:8123/config";
const source = (id: string, title: string, path: string) => ({ id, kind: "source", type: "Source", type_label: "Source", domain: null, title, status: null, path });

/** What the component sends for the household, plus an import of `devices` devices in two rooms. */
function answer(devices = 0): any {
  return {
    nodes: [
      ...household.nodes.map((n: any) => ({ id: n.id, kind: "entity", type: n.type, type_label: n.type, domain: domainOf.get(n.type), title: n.title, status: "active", path: null })),
      ...household.sources.map((s: any) => source(s.id, s.title, s.locator)),
      ...(devices > 0 ? [source("SRC-a1", "Kitchen", `${HA}/areas/area/kitchen`), source("SRC-a2", "Hall", `${HA}/areas/area/hall`)] : []),
      ...Array.from({ length: devices }, (_, i) => source(`SRC-d${i}`, `Device ${i}`, `${HA}/devices/device/d${i}`)),
    ],
    edges: household.edges.map(([from, type, to]: string[], i: number) => ({ id: `E${i}`, type, from, to, status: null })),
    domains,
    truncated: false,
  };
}
const registry = { areas: { kitchen: { name: "Kitchen" }, hall: { name: "Hall" } }, devices: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`d${i}`, { area_id: i === 0 ? null : i % 2 ? "kitchen" : "hall" }])) };
const titles = (items: { title: string }[]) => items.map((i) => i.title);

describe("the graph card", () => {
  it("starts at the only group when there is one, as after a first import", () => {
    const a = answer(5);
    a.nodes = a.nodes.filter((n: any) => /^SRC-[ad]\d/.test(n.id));
    a.edges = [];
    const scene = sceneOf(buildGraph(a, registry), YOU, { width: 390, height: 640 });
    expect(scene.focus).toBe(LOOSE);
    expect(scene.places.size).toBe(4);
  });

  // covers: AC-084.2
  it("AC-084.2 shows each domain that holds something, with its number of items", () => {
    const graph = buildGraph(answer());
    expect(nextTo(graph, YOU).map((h: any) => [h.title, h.count]).sort()).toEqual([["Contacts", 1], ["Finance", 1], ["Home", 5], ["Inventory", 5], ["Legal and admin", 3], ["Projects", 1]]);
  });

  // covers: AC-084.3
  it("AC-084.3 gives a thing its links in plain words", () => {
    const { links } = buildGraph(answer()).items.get("APL-dishwasher");
    expect(links.map((l: any) => [l.words, l.to])).toContainEqual(["documented by", "DOC-dishwasher-warranty"]);
    expect(links.map((l: any) => [l.words, l.to])).toContainEqual(["found in", "SRC-dishwasher-manual"]);
    expect(links).toHaveLength(7);
  });

  it("opens only web addresses, and a page of Home Assistant by its path", () => {
    expect(linkOf("https://shop.example/orders/1")).toEqual({ href: "https://shop.example/orders/1" });
    expect(linkOf(`${HA}/devices/device/abc`)).toEqual({ href: "/config/devices/device/abc", page: "devices", key: "abc" });
    for (const path of ["javascript:alert(1)", "files/manual.md", "file:///etc/passwd", null]) expect(linkOf(path)).toBeUndefined();
  });

  // covers: AC-084.4
  it("AC-084.4 keeps sources without a link apart, by room, and never as links", () => {
    const graph = buildGraph(answer(5), registry);
    expect(graph.links).toHaveLength(household.edges.length);
    expect(graph.items.get(LOOSE).count).toBe(7);
    const rooms = nextTo(graph, LOOSE);
    expect(titles(rooms)).toEqual(["Hall", "Kitchen", "Device 0"]);
    expect(titles(nextTo(graph, rooms[1].id))).toEqual(["Device 1", "Device 3"]);
    // Without Home Assistant's lists the items still show.
    expect(buildGraph(answer(5)).items.get(LOOSE).count).toBe(7);
  });

  // covers: AC-084.6
  it("AC-084.6 lists and finds every item", () => {
    const graph = buildGraph(answer(5), registry);
    expect(listOf(graph)).toHaveLength(graph.total);
    expect(titles(listOf(graph, { words: "warranty nordvik" }))).toEqual(["Nordvik DW60 warranty certificate", "Nordvik WM8 warranty certificate"]);
    expect(titles(listOf(graph, { within: LOOSE }))).toHaveLength(7);
    expect(titles(listOf(graph, { words: "hall device" }))).toEqual(["Device 2", "Device 4"]);
  });

  // covers: AC-084.8
  it("AC-084.8 has one command, which only reads", () => {
    const code = readFileSync(join(COMPONENT, "__init__.py"), "utf8");
    expect([...code.matchAll(/self\._call\("(\w+)", "([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["POST /graph/query", "GET /model"]);
    expect(code.match(/vol\.Required\("type"\)/g)).toHaveLength(1);
  });

  // covers: AC-084.10
  it("AC-084.10 marks proposals, and leaves out what was rejected or replaced", () => {
    const a = answer();
    a.nodes[0].status = "proposed";
    a.nodes[1].status = "rejected";
    a.edges[0].status = "proposed";
    a.edges[1].status = "superseded";
    const graph = buildGraph(a);
    expect(graph.items.get(a.nodes[0].id).proposed).toBe(true);
    expect(graph.items.has(a.nodes[1].id)).toBe(false);
    expect(graph.links.find((l: any) => l.id === "E0").proposed).toBe(true);
    expect(graph.links.find((l: any) => l.id === "E1")).toBeUndefined();
  });

  // covers: AC-084.11
  it.each([["a computer", { width: 1180, height: 770 }], ["a phone", { width: 390, height: 640 }]])("AC-084.11 says on %s how many items it leaves out, and nothing overlaps", (_, space) => {
    const graph = buildGraph(answer(60), registry);
    for (const focus of [YOU, LOOSE, "APL-dishwasher", "room:kitchen"]) {
      const scene = sceneOf(graph, focus, space);
      const places: any[] = [...scene.places.values()];
      for (const [i, a] of places.entries()) for (const b of places.slice(i + 1)) expect(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2, `${a.item.title} on ${b.item.title}`).toBe(true);
      const { zoom } = fit(scene, space);
      expect(zoom).toBeGreaterThan(0.4);
    }
    const scene = sceneOf(graph, "room:kitchen", space);
    const more = scene.places.get("more:room:kitchen").item;
    const drawn = [...scene.places.values()].filter((p: any) => p.item.kind === "source").length;
    expect(more.title).toBe(`${30 - drawn} more`);
  });
});
