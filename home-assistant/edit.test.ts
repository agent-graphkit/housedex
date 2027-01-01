// What a person can change from the graph card, and what waits for them (FEAT-091), on the fictional household.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Plain JavaScript that Home Assistant serves as it is, so it has no types.
const frontend = async (name: string): Promise<any> => import(new URL(`../custom_components/housedex/frontend/${name}`, import.meta.url).href);
const { buildHome } = await frontend("graph.js");
const { canBeIn, linkable, nameFrom, roomsFor, together, twin, typeFor, waiting, waysToLink } = await frontend("edit.js");

const yaml = (...path: string[]): any => parse(readFileSync(join(import.meta.dirname, "..", ...path), "utf8"));
const types = yaml("model-pack", "model", "types.yaml"), relations = yaml("model-pack", "model", "relations.yaml"), domains = yaml("model-pack", "model", "domains.yaml");
const household = yaml("fixtures", "household", "graph.yaml");

const source = (id: string, title: string, source_kind: string, path: string) => ({ id, kind: "source", type: "Source", domain: null, title, status: null, path, source_kind });
const thing = (id: string, type: string, title: string, status = "active") => ({ id, kind: "entity", type, type_label: type, domain: "home", title, status, path: null });
const home = (more: any[] = []) =>
  buildHome(
    {
      nodes: [
        ...household.nodes.map((n: any) => thing(n.id, n.type, n.title)),
        ...household.sources.map((s: any) => source(s.id, s.title, s.source_kind, s.locator)),
        source("SRC-drive", "Dishwasher manual.pdf", "google-drive", "https://drive.google.com/file/d/1"),
        source("SRC-notion", "Research", "notion", "https://app.notion.com/p/2"),
        source("SRC-garage", "Garage", "home-assistant", "http://ha.local/config/areas/area/garage"),
        source("SRC-lamp", "Lamp", "home-assistant", "http://ha.local/config/devices/device/lamp"),
        ...more,
      ],
      edges: household.edges.map(([from, type, to]: string[], i: number) => ({ id: `E${i}`, type, from, to, status: null })),
      domains, types, relations,
    },
    { areas: { garage: { name: "Garage" } }, devices: { lamp: { area_id: "garage" } } },
  );
const at = (h: any, id: string) => h.byId.get(id);

describe("adding a thing", () => {
  // covers: AC-091.2
  it("AC-091.2 starts from the imported item: its name, a likely type and its room", () => {
    const h = home();
    expect(["Dishwasher manual.pdf", "vacuum_guide_v2.PDF", "Room 2.5"].map(nameFrom)).toEqual(["Dishwasher manual", "vacuum guide v2", "Room 2.5"]);
    expect(["SRC-drive", "SRC-garage", "SRC-lamp"].map((id) => typeFor(h, at(h, id)))).toEqual(["Item", "Place", "Appliance"]);
    expect([...at(h, "SRC-lamp").rooms]).toEqual(["area:garage"]);
    // A room that only Home Assistant knows can be chosen: `area` is what its Place is made from.
    expect(roomsFor(h)).toContainEqual({ id: "area:garage", title: "Garage", area: "SRC-garage" });
    expect(roomsFor(h)).toContainEqual({ id: "PLC-kitchen", title: "Kitchen" });
    expect([canBeIn(h, "Appliance"), canBeIn(h, "Person")]).toEqual([true, false]);
  });

  // covers: AC-091.3
  it("AC-091.3 finds the thing that is there already, but not a suggestion", () => {
    expect(twin(home(), "Appliance", " dishwasher ")?.id).toBe("APL-dishwasher");
    expect(twin(home(), "Item", "Dishwasher")).toBeUndefined();
    expect(twin(home([thing("ITM-x", "Item", "Rack", "proposed")]), "Item", "Rack")).toBeUndefined();
  });
});

describe("linking", () => {
  // covers: AC-091.4
  it("AC-091.4 offers only links that the model allows, in words, and says what one replaces", () => {
    const h = home(), ways = (a: string, b: string) => waysToLink(h, at(h, a), at(h, b));
    expect(ways("APL-dishwasher", "SRC-notion")).toEqual([{ type: "HAS_SOURCE", from: "APL-dishwasher", to: "SRC-notion", words: "is found in" }]);
    // From the other end it is the same link.
    expect(ways("SRC-notion", "APL-dishwasher")).toEqual([{ type: "HAS_SOURCE", from: "APL-dishwasher", to: "SRC-notion", words: "is the source of" }]);
    expect(ways("SRC-notion", "SRC-drive")).toEqual([]);
    const shed = household.nodes.find((n: any) => n.type === "Place" && n.title === "Garden shed").id;
    expect(ways("APL-dishwasher", shed)).toEqual([expect.objectContaining({ type: "STORED_IN", replaces: "Kitchen" }), expect.objectContaining({ type: "RELATED_TO" })]);
    // That it is in the kitchen is known already.
    expect(ways("APL-dishwasher", "PLC-kitchen").map((w: any) => w.type)).toEqual(["RELATED_TO"]);
  });

  it("puts what has the same name first, and leaves suggestions out", () => {
    const h = home([thing("ITM-x", "Item", "Rack", "proposed")]);
    expect(linkable(h, at(h, "SRC-drive"), "")[0].id).toBe("APL-dishwasher");
    expect(linkable(h, at(h, "APL-dishwasher"), "")[0].id).toBe("SRC-drive");
    expect(linkable(h, at(h, "APL-dishwasher"), "rack")).toEqual([]);
  });
});

describe("what waits", () => {
  const edge = (id: string, proposal: object, more: object = {}) => ({ id: `edge:${id}`, kind: "edge", title: null, proposal, original: null, replaces: null, evidence: [], batch: "R.1", nodes: [], ...more });
  const review = {
    batches: [{ id: "R.1", title: "Connector run: google-drive", rationale: "" }, { id: "R.2", title: "Connector run: google-drive", rationale: "" }, { id: "S", title: "Hall", rationale: "From a photo" }],
    items: [
      edge("1", { type: "HAS_SOURCE", from: "APL-dishwasher", to: "SRC-drive" }, { evidence: ["https://drive.google.com/file/d/1", '"Dishwasher" is in the name'] }),
      edge("2", { type: "STORED_IN", from: "ITM-x", to: "PLC-kitchen" }, { batch: "S", nodes: [{ id: "ITM-x", title: "Rack" }] }),
      edge("3", { type: "STORED_IN", from: "APL-dishwasher", to: "PLC-kitchen", retire: true }, { batch: "R.2" }),
      { id: "node:ITM-x", kind: "node", title: "Rack", proposal: { type: "Item", title: "Rack" }, original: null, evidence: [], batch: "S", nodes: [] },
      { id: "node:APL-y", kind: "node", title: "Big dishwasher", proposal: { type: "Appliance", title: "Big dishwasher", proposes: "APL-dishwasher" }, original: { id: "APL-dishwasher", title: "Dishwasher" }, evidence: [], batch: "S", nodes: [] },
      { id: "note:N", kind: "unlinked_note", title: "A note", proposal: null, evidence: [], batch: null, nodes: [] },
    ],
  };
  const text = (i: any) => [i.does, ...i.parts.map((p: any) => p.title ?? p)].filter(Boolean).join(" ");

  // covers: AC-091.5
  it("AC-091.5 says in household words what is suggested, where it comes from and why", () => {
    const { groups, count } = waiting(home(), review);
    expect(count).toBe(5);
    // The parts of one import are one group.
    expect(groups.map((g: any) => [g.title, g.why, g.items.map(text)])).toEqual([
      ["From Google Drive", "", ["Dishwasher is found in Dishwasher manual.pdf", "Remove the link Dishwasher is in Kitchen"]],
      ["Hall", "From a photo", ["Rename Dishwasher to Big dishwasher", "Add Rack", "Rack is in Kitchen"]],
    ]);
    expect(groups[0].items[0].why).toBe('"Dishwasher" is in the name');
    expect(waiting(home(), undefined)).toEqual({ groups: [], count: 0 });
  });

  // covers: AC-091.6
  it("AC-091.6 accepts a new thing along with a link to it, and rejects only what was asked", () => {
    const link = waiting(home(), review).groups[1].items[2];
    expect(together([link], true)).toEqual(["node:ITM-x", "edge:2"]);
    expect(together([link], false)).toEqual(["edge:2"]);
  });

  describe("a change to a text (FEAT-096)", () => {
    const text = (content: object = {}, proposal: object = {}) => ({
      id: "content:MEM-1", kind: "content", title: "Dishwasher", evidence: [], batch: "S", nodes: [],
      proposal: { about: "APL-dishwasher", home: "SRC-notion", status: "waiting", rationale: "The filter was replaced.", ...proposal },
      content: {
        home: { id: "SRC-notion", kind: "source", title: "Dishwasher page", where: "https://notion.so/dishwasher", app: "notion" },
        current: "Clean the filter each month.", proposed: "Clean the filter each week.", reason: null, can_accept: true, on_accept: "agent_writes",
        memories: [{ id: "MEM-2", statement: "The filter clogs within two weeks", detail: null, at: "2026-12-30T10:00:00Z" }], ...content,
      },
    });
    const shown = (item: object) => {
      const { groups, count } = waiting(home(), { batches: review.batches, items: [item] });
      return { count, group: groups[0], item: groups[0].items[0] };
    };

    it("shows the thing, where its text lives, the changed words and what is behind it, and never accepts it with others", () => {
      const { count, group, item } = shown(text());
      expect([count, group.title, group.single]).toEqual([1, "Changes to texts", true]);
      expect(item).toMatchObject({ parts: [{ id: "APL-dishwasher", title: "Dishwasher" }], about: "In Notion: Dishwasher page", href: "https://notion.so/dishwasher", canAccept: true, says: "If you accept: an agent changes the page in Notion." });
      expect(item.before.filter((s: any) => s.changed)).toEqual([{ text: "month", changed: true }]);
      expect(item.after.filter((s: any) => s.changed)).toEqual([{ text: "week", changed: true }]);
      expect(item.behind).toEqual([{ text: "The filter clogs within two weeks", at: "2026-12-30T10:00:00Z" }]);
      expect(together([item], false)).toEqual(["content:MEM-1"]);
    });

    it("AC-096.8 shows an accepted one as not yet written, and no longer counts it", () => {
      const { count, item } = shown(text({ can_accept: false }, { status: "accepted" }));
      expect([count, item.canAccept, item.says]).toEqual([0, false, "Accepted, not yet written. An agent changes the page in Notion."]);
    });

    it("AC-096.13 does not offer to accept a text that cannot be read, and shows the new one", () => {
      const { item } = shown(text({ current: null, can_accept: false, reason: "The note cannot be read." }));
      expect([item.canAccept, item.says, item.before]).toEqual([false, "The note cannot be read.", undefined]);
      expect(item.after).toEqual([{ text: "Clean the filter each week.", changed: false }]);
      expect(item.behind).toHaveLength(1);
    });
  });
});
