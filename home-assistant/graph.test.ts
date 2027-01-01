// The graph card's own logic, on the fictional household and on what an import from Home Assistant adds (FEAT-084, FEAT-085).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const COMPONENT = join(import.meta.dirname, "..", "custom_components", "housedex");
// Plain JavaScript that Home Assistant serves as it is, so it has no types.
const { around, buildHome, choices, find, groupsOf, linkOf, MOST_CARDS, mostLinked, NO_ROOM, NOT_LINKED, quickFilters, relation, START, visible, wayBetween, wordsOf }: any = await import(new URL("../custom_components/housedex/frontend/graph.js", import.meta.url).href);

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
const titles = (items: { title: string }[]) => items.map((i) => i.title).sort();
const show = (home: any, filter: object, keep?: Set<string>) => visible(home, { ...START, ...filter }, keep);

describe("the graph card", () => {
  // covers: AC-084.2
  it("AC-084.2 offers each domain that holds something, with its number of items", () => {
    expect(choices(buildHome(answer(5), registry)).domains.map((d: any) => [d.label, d.count])).toEqual([["Finance", 1], ["Legal and admin", 3], ["Inventory", 5], ["Home", 5], ["Contacts", 1], ["Projects", 1], ["Not linked yet", 7]]);
  });

  // covers: AC-084.3
  it("AC-084.3 gives a thing its links in household words, from both ends", () => {
    const { links } = buildHome(answer()).byId.get("APL-dishwasher");
    expect(links.map((l: any) => [wordsOf(l, "APL-dishwasher"), l.to])).toContainEqual(["has paper", "DOC-dishwasher-warranty"]);
    expect(links.map((l: any) => wordsOf(l, l.to))).toContain("holds");
    expect(links).toHaveLength(7);
    // A relation that the household added reads as its own name.
    expect(relation("SERVICED_BY").out).toBe("serviced by");
  });

  it("opens only web addresses, and a page of Home Assistant by its path", () => {
    expect(linkOf("https://shop.example/orders/1")).toEqual({ href: "https://shop.example/orders/1" });
    expect(linkOf(`${HA}/devices/device/abc`)).toEqual({ href: "/config/devices/device/abc", page: "devices", key: "abc" });
    for (const path of ["javascript:alert(1)", "files/manual.md", "file:///etc/passwd", null]) expect(linkOf(path)).toBeUndefined();
  });

  // covers: AC-084.4
  it("AC-084.4 keeps sources without a link apart, in their room, and never as links", () => {
    const home = buildHome(answer(5), registry);
    expect(home.links).toHaveLength(household.edges.length);
    expect(show(home, { domains: [NOT_LINKED] }).nodes).toHaveLength(7);
    const { of } = groupsOf(home, "room", false);
    const room = (id: string) => of(home.byId.get(id));
    expect([room("SRC-d2"), room("SRC-a2"), room("SRC-d0")]).toEqual(["area:hall", "area:hall", NO_ROOM]);
    // Without Home Assistant's lists the items still show.
    expect(show(buildHome(answer(5)), { domains: [NOT_LINKED] }).nodes).toHaveLength(7);
  });

  // covers: AC-084.6
  it("AC-084.6 finds every item by its name, kind or room", () => {
    const home = buildHome(answer(5), registry);
    for (const n of home.nodes) expect(find(home, n.title)).toContain(n);
    expect(titles(find(home, "warranty nordvik"))).toEqual(["Nordvik DW60 warranty certificate", "Nordvik WM8 warranty certificate"]);
    expect(titles(find(home, "hall device"))).toEqual(["Device 2", "Device 4"]);
  });

  // covers: AC-091.1
  it("AC-091.1 reads for everyone, and passes a fixed list of changes on for a signed-in administrator only", () => {
    const code = readFileSync(join(COMPONENT, "__init__.py"), "utf8");
    expect([...code.matchAll(/self\._call\("(\w+)", f?"([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual([
      "GET /graph?include_notes=true&include_proposals=true", "GET /model", "GET /proposals", "POST /nodes", "POST /proposals/decide", "POST /proposals/{quote(msg['text'], safe='')}/decide",
      "POST /nodes/{quote(start, safe='')}/edges", "POST /nodes/{quote(thing, safe='')}/retire", "POST /proposals", "POST /proposals/{item}/decide", "POST /proposals/{item}/decide",
    ]);
    // One command for everyone. Every other one comes from the one place that checks who asks.
    expect(code.match(/vol\.Required\("type"\)/g)).toHaveLength(2);
    expect(code.match(/@websocket_api\.require_admin/g)).toHaveLength(1);
    expect(code.match(/if not _signed_in\(hass, connection\)/g)).toHaveLength(1);
    expect(code).not.toMatch(/services\.(async_)?register|async_fire/);
  });

  // covers: AC-084.10
  it("AC-084.10 marks proposals, and leaves out what was rejected or replaced", () => {
    const a = answer();
    a.nodes[0].status = "proposed";
    a.nodes[1].status = "rejected";
    a.edges[0].status = "proposed";
    a.edges[1].status = "superseded";
    const home = buildHome(a);
    expect(home.byId.get(a.nodes[0].id).proposed).toBe(true);
    expect(home.byId.has(a.nodes[1].id)).toBe(false);
    expect(home.links.find((l: any) => l.id === "E0").proposed).toBe(true);
    expect(home.links.find((l: any) => l.id === "E1")).toBeUndefined();
    expect(show(home, { proposed: false }).nodes.map((n: any) => n.id)).not.toContain(a.nodes[0].id);
  });

  // covers: AC-085.3
  it("AC-085.3 takes a Place and the Home Assistant area with its name as one room", () => {
    const home = buildHome(answer(5), registry);
    expect(titles(home.rooms)).toEqual(["Garden shed", "Hall", "Kitchen", "Utility room"]);
    expect([...home.byId.get("SRC-d1").rooms]).toEqual(["PLC-kitchen"]);
    // Also under another name, when the Place says which area it is.
    const a = answer(5);
    a.nodes.find((n: any) => n.id === "PLC-utility-room").title = "Bijkeuken";
    a.edges.push({ id: "X", type: "HAS_SOURCE", from: "PLC-utility-room", to: "SRC-a2", status: null });
    expect([...buildHome(a, registry).byId.get("SRC-d2").rooms]).toEqual(["PLC-utility-room"]);
  });

  // covers: AC-085.3
  it("AC-085.3 puts a paper in the room of its thing, and what is in more rooms around the house", () => {
    const home = buildHome(answer());
    const { of } = groupsOf(home, "room", false);
    expect(of(home.byId.get("DOC-washing-machine-warranty"))).toBe("PLC-utility-room");
    expect(of(home.byId.get("SKL-warranty-lookup"))).toBe(NO_ROOM);
  });

  // covers: AC-085.4
  it("AC-085.4 narrows to what is picked, and to everything when nothing is", () => {
    const home = buildHome(answer(5), registry);
    expect(show(home, {}).nodes).toHaveLength(home.nodes.length - household.sources.length);
    expect(show(home, { sources: true }).nodes).toHaveLength(home.nodes.length);
    expect(titles(show(home, { rooms: ["PLC-shed"] }).nodes)).toEqual(["Cordless drill", "Family tent", "Garden shed"]);
    expect(titles(show(home, { types: ["Appliance"], rooms: ["PLC-kitchen", "PLC-utility-room"] }).nodes)).toEqual(["Dishwasher", "Fridge", "Washing machine"]);
    const papers = show(home, { links: ["DOCUMENTED_BY"], sources: true });
    expect(titles(papers.nodes)).toEqual(["Dishwasher", "Dishwasher manual", "Nordvik DW60 warranty certificate", "Nordvik WM8 warranty certificate", "Warranty certificate file", "Washing machine"]);
    expect(new Set(papers.links.map((l: any) => l.type))).toEqual(new Set(["DOCUMENTED_BY", "HAS_SOURCE"]));
    expect(show(home, { rooms: ["PLC-shed"] }, new Set(["APL-fridge"])).nodes.map((n: any) => n.id)).toContain("APL-fridge");
  });

  // covers: AC-085.4
  it("AC-085.4 offers only ready-made filters that show something", () => {
    for (const home of [buildHome(answer(5), registry), buildHome({ ...answer(20), nodes: answer(20).nodes.filter((n: any) => /^SRC-[ad]\d/.test(n.id)), edges: [] }, registry)]) {
      const quick = quickFilters(home);
      expect(quick.length).toBeGreaterThan(1);
      for (const q of quick) expect(visible(home, q.filter).nodes.length, q.title).toBeGreaterThan(0);
    }
  });

  // covers: AC-085.5, AC-084.11
  it("AC-085.5 AC-084.11 shows what is around one thing, and says how many cards it leaves out", () => {
    const home = buildHome(answer());
    expect(mostLinked(home).id).toBe("APL-dishwasher");
    expect(around(home, "APL-dishwasher", 1).steps.size).toBe(8);
    expect(around(home, "APL-dishwasher", 2).steps.get("APL-washing-machine")).toBe(2);
    const a = answer(60);
    a.edges.push(...Array.from({ length: 60 }, (_, i) => ({ id: `M${i}`, type: "HAS_SOURCE", from: "PLC-shed", to: `SRC-d${i}`, status: null })));
    const { steps, left } = around(buildHome(a, registry), "PLC-shed", 1);
    expect(steps.size).toBe(MOST_CARDS);
    // The shed itself is one of the cards; it holds 60 devices, the drill and the tent.
    expect(left).toBe(63 - MOST_CARDS);
  });

  // covers: AC-085.6
  it("AC-085.6 finds the shortest way between two things", () => {
    const home = buildHome(answer(1), registry);
    const way = wayBetween(home, "APL-fridge", "PER-installer");
    expect(way.ids[0]).toBe("APL-fridge");
    expect(way.ids.at(-1)).toBe("PER-installer");
    expect(way.links).toHaveLength(way.ids.length - 1);
    for (const [i, l] of way.links.entries()) expect([l.from, l.to].sort()).toEqual([way.ids[i], way.ids[i + 1]].sort());
    expect(wayBetween(home, "APL-fridge", "SRC-d0")).toBeNull();
  });
});
