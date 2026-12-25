// What the graph card shows, without the browser, so that it can be tested on its own (FEAT-084, FEAT-085).

/** The group of things in more than one room, or in none. */
export const NO_ROOM = "around";
/** The group of sources that nothing in the graph links to. */
export const NOT_LINKED = "loose";
/** More cards than this around one item are no drawing anymore. */
export const MOST_CARDS = 40;

/** Replaced and rejected items are history. */
const HIDDEN = new Set(["rejected", "superseded", "archived"]);
const HA_PAGE = /^\/config\/(?:areas\/area|devices\/device|automation\/edit)\/([^/?#]+)/;

/**
 * The relations of the starting model in household words: read from the thing, read from the other end, and as a
 * filter. `left` puts the other end before the thing in the cards: where it is, what it came from. Any other
 * relation reads as its own name.
 */
const RELATIONS = {
  STORED_IN: { out: "is in", in: "holds", chip: "Where it is", left: true },
  USES_INGREDIENT: { out: "is made with", in: "goes into", chip: "Ingredients" },
  DOCUMENTED_BY: { out: "has paper", in: "is about", chip: "Papers" },
  PURCHASED_VIA: { out: "bought in", in: "included", chip: "Bought in", left: true },
  AUTOMATED_BY: { out: "runs by itself with", in: "controls", chip: "Runs by itself" },
  HANDLED_BY_SKILL: { out: "how-to", in: "is the how-to for", chip: "How-to" },
  PART_OF_PROJECT: { out: "part of", in: "involves", chip: "Projects", left: true },
  RELATED_TO: { out: "goes with", in: "goes with", chip: "Goes with" },
  HAS_SOURCE: { out: "is found in", in: "is the source of", chip: "Sources" },
  DESCRIBES: { out: "describes", in: "described in", chip: "Notes" },
};
export function relation(type) {
  if (RELATIONS[type] !== undefined) return RELATIONS[type];
  const words = type.toLowerCase().replaceAll("_", " ");
  return { out: words, in: `${words} (from)`, chip: words[0].toUpperCase() + words.slice(1) };
}
export const wordsOf = (link, id) => relation(link.type)[link.from === id ? "out" : "in"];

const COLORS = ["#C2562E", "#0F766E", "#4F6BC4", "#A0489B", "#2B7FA8", "#B7791F", "#4C8C3A", "#8A5A3C", "#7A5BC7", "#7A7F16"];
const COLORS_DARK = ["#E67F55", "#2FB3A6", "#7E97E8", "#CF7BCA", "#5CB1DC", "#DDA244", "#7DC06A", "#BD8A68", "#A48BE8", "#ABB03C"];
const GREY = ["#6B7680", "#98A2AC"];
/** The design's color per domain of the starting model, as a place in the list above. */
const DOMAIN_COLOR = { home: 0, inventory: 1, "legal-and-admin": 2, contacts: 3, recipes: 4, finance: 5, health: 6, projects: 7, travel: 8, hobbies: 9 };

/** A web address that is safe to open. When it is a page of Home Assistant, only its path, so that it opens in the app. */
export function linkOf(path) {
  if (typeof path !== "string") return undefined;
  let url;
  try {
    url = new URL(path);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  const page = HA_PAGE.exec(url.pathname);
  return page === null ? { href: url.href } : { href: url.pathname, page: url.pathname.split("/")[2], key: decodeURIComponent(page[1]) };
}

const other = (home, link, id) => home.byId.get(link.from === id ? link.to : link.from);
export { other };

/**
 * The Life Hub's answer as a household: things with their links, their rooms and what they are drawn as.
 * `registry` is Home Assistant's own `{ areas, devices }`: it says which room a device is in.
 */
export function buildHome({ nodes, edges, domains, types = [], relations = [], truncated }, registry = {}) {
  const { areas = {}, devices = {} } = registry;
  const byId = new Map();
  for (const n of nodes) {
    if (HIDDEN.has(n.status)) continue;
    const link = linkOf(n.path);
    byId.set(n.id, { id: n.id, kind: n.kind, type: n.type, title: n.title || "No name", domain: n.domain ?? null, proposed: n.status === "proposed", link, path: n.path ?? undefined, links: [], rooms: new Set(), ...looks(n, link) });
  }
  const links = [];
  for (const e of edges) {
    if (HIDDEN.has(e.status) || !byId.has(e.from) || !byId.has(e.to) || e.from === e.to) continue;
    const link = { id: e.id, from: e.from, to: e.to, type: e.type, proposed: e.status === "proposed" };
    links.push(link);
    byId.get(e.from).links.push(link);
    byId.get(e.to).links.push(link);
  }
  const home = { nodes: [...byId.values()], byId, links, domains, types, relations, truncated: truncated === true, rooms: [] };
  for (const n of home.nodes) n.loose = n.kind === "source" && n.links.length === 0;
  findRooms(home, areas, devices);
  return home;
}

/** The app that an item is in, by the connector that brought it. */
export const APPS = { "home-assistant": "Home Assistant", "google-drive": "Google Drive", notion: "Notion", grocy: "Grocy", "firefly-iii": "Firefly III" };

function looks(n, link) {
  if (n.kind === "entity") return { label: n.type_label || n.type || "Thing", icon: n.type, shape: n.type === "Place" ? "room" : "thing" };
  if (n.kind === "note") return { label: "Note", icon: "note", shape: "thing" };
  if (link?.page === "areas") return { label: "Room in Home Assistant", icon: "Place", shape: "room" };
  if (link?.page === "devices") return { label: "Device in Home Assistant", icon: "device", shape: "thing" };
  if (link?.page === "automation") return { label: "Automation in Home Assistant", icon: "Automation", shape: "thing" };
  return { label: APPS[n.source_kind] ?? "File or page", icon: "file", shape: "file" };
}

/** A room is a Place of the graph or an area of Home Assistant. An area with a Place of its own, or of its name, is that Place. */
function findRooms(home, areas, devices) {
  const rooms = new Map(), ofArea = new Map(), byName = new Map();
  const name = (title) => title.trim().toLowerCase();
  const isPlace = (n) => n.kind === "entity" && n.type === "Place";
  for (const n of home.nodes.filter(isPlace)) {
    rooms.set(n.id, { id: n.id, title: n.title });
    byName.set(name(n.title), n.id);
    for (const l of n.links) {
      const { link } = other(home, l, n.id);
      if (link?.page === "areas") ofArea.set(link.key, n.id);
    }
  }
  const areaRoom = (area, title) => {
    if (!ofArea.has(area)) {
      const known = areas[area]?.name ?? title ?? area;
      const id = byName.get(name(known)) ?? `area:${area}`;
      ofArea.set(area, id);
      if (!rooms.has(id)) rooms.set(id, { id, title: known });
    }
    return ofArea.get(area);
  };
  const fixed = new Set();
  for (const n of home.nodes) {
    const at = n.links.find((l) => l.type === "STORED_IN" && l.from === n.id);
    const area = n.link?.page === "devices" ? devices[n.link.key]?.area_id : undefined;
    const room = isPlace(n) ? n.id : at !== undefined ? at.to : n.link?.page === "areas" ? areaRoom(n.link.key, n.title) : area ? areaRoom(area) : undefined;
    if (room === undefined || !rooms.has(room)) continue;
    n.rooms.add(room);
    // The Place already stands for the room.
    if (n.link?.page === "areas" && !room.startsWith("area:")) n.shape = "thing";
    fixed.add(n);
  }
  // A paper, an order or an automation belongs to the rooms of the things it is about. A how-to and a person do not.
  for (let round = 0; round < 2; round += 1) {
    const found = home.nodes.filter((n) => !fixed.has(n) && n.type !== "Skill" && n.type !== "Person").map((n) => [n, n.links.flatMap((l) => [...other(home, l, n.id).rooms])]);
    for (const [n, more] of found) for (const r of more) n.rooms.add(r);
  }
  home.rooms = [...rooms.values()].filter((r) => home.nodes.some((n) => n.rooms.has(r.id))).sort((a, b) => a.title.localeCompare(b.title));
}

// ---------------------------------------------------------------- filters

export const START = { domains: [], rooms: [], types: [], links: [], sources: false, proposed: true, loose: true };
const roomsOf = (n) => (n.rooms.size > 0 ? [...n.rooms] : [NO_ROOM]);
const domainOf = (n) => (n.loose ? NOT_LINKED : n.domain);
/** A source that something links to is behind that thing. It shows only when asked for. */
const behind = (n) => n.kind === "source" && !n.loose;
const typeOf = (n) => (n.kind === "entity" ? n.type : n.kind === "note" ? "note" : null);

/** What shows with these filters. An empty choice means everything; picking something narrows to it. `keep` always shows. */
export function visible(home, f, keep = new Set()) {
  const fits = (n) =>
    (!behind(n) || f.sources) && (!n.loose || f.loose) && (!n.proposed || f.proposed) &&
    (f.domains.length === 0 || (behind(n) ? n.links.some((l) => f.domains.includes(domainOf(other(home, l, n.id)))) : f.domains.includes(domainOf(n)))) &&
    (f.rooms.length === 0 || roomsOf(n).some((r) => f.rooms.includes(r))) &&
    (f.types.length === 0 || f.types.includes(typeOf(n)) || (behind(n) && n.links.some((l) => f.types.includes(typeOf(other(home, l, n.id))))));
  let nodes = home.nodes.filter((n) => keep.has(n.id) || fits(n));
  let ids = new Set(nodes.map((n) => n.id));
  const wanted = (l) => (f.links.length === 0 || f.links.includes(l.type) || l.type === "HAS_SOURCE") && (!l.proposed || f.proposed);
  let links = home.links.filter((l) => ids.has(l.from) && ids.has(l.to) && (keep.has(l.id) || wanted(l)));
  if (f.links.length > 0) {
    // Only what has a link of the chosen kind, with its sources.
    const picked = new Set([...keep, ...links.filter((l) => f.links.includes(l.type)).flatMap((l) => [l.from, l.to])]);
    ids = new Set(nodes.filter((n) => picked.has(n.id) || (behind(n) && n.links.some((l) => picked.has(other(home, l, n.id).id)))).map((n) => n.id));
    nodes = nodes.filter((n) => ids.has(n.id));
    links = links.filter((l) => ids.has(l.from) && ids.has(l.to));
  }
  return { nodes, links };
}

/** The choices that the filters offer, with how many things each holds. */
export function choices(home) {
  const things = home.nodes.filter((n) => !behind(n));
  const count = (test) => things.filter(test).length;
  const held = (list) => list.filter((x) => x.count > 0);
  const types = new Map(things.filter((n) => typeOf(n) !== null).map((n) => [typeOf(n), n.label]));
  return {
    domains: held([...home.domains.map((d) => ({ id: d.id, label: d.title, count: count((n) => domainOf(n) === d.id) })), { id: NOT_LINKED, label: "Not linked yet", count: count((n) => n.loose) }]),
    rooms: held([...home.rooms.map((r) => ({ id: r.id, label: r.title })), { id: NO_ROOM, label: "Around the house" }].map((r) => ({ ...r, count: count((n) => roomsOf(n).includes(r.id)) }))),
    types: [...types].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label)),
    links: [...new Set(home.links.map((l) => l.type))].filter((t) => t !== "HAS_SOURCE").map((id) => ({ id, label: relation(id).chip })).sort((a, b) => a.label.localeCompare(b.label)),
    loose: count((n) => n.loose),
    sources: home.nodes.length - things.length,
    proposed: home.nodes.filter((n) => n.proposed).length + home.links.filter((l) => l.proposed).length,
  };
}

/** Ready-made filters: only those that show something in this household. */
export function quickFilters(home) {
  const { rooms, links } = choices(home);
  const biggest = rooms.filter((r) => r.id !== NO_ROOM).sort((a, b) => b.count - a.count).map((r) => ({ title: r.label, filter: { ...START, rooms: [r.id] } }));
  const about = (title, type, more = {}) => (links.some((l) => l.id === type) ? [{ title, filter: { ...START, links: [type], loose: false, ...more } }] : []);
  return [
    { title: "Everything", filter: START },
    ...biggest.slice(0, home.links.length > 0 ? 1 : 5),
    ...about("Papers and warranties", "DOCUMENTED_BY", { sources: true }),
    ...about("What runs by itself", "AUTOMATED_BY"),
    ...about("Projects", "PART_OF_PROJECT"),
    ...(home.links.length > 0 && home.nodes.some((n) => n.loose) ? [{ title: "Not linked yet", filter: { ...START, domains: [NOT_LINKED] } }] : []),
  ];
}

/** The groups for the colors, the layers and the clusters: by `room` or by `domain`. */
export function groupsOf(home, by, dark) {
  const color = (i) => (dark ? COLORS_DARK : COLORS)[i % COLORS.length];
  const grey = GREY[dark ? 1 : 0];
  const list = by === "room"
    ? [...home.rooms.map((r, i) => ({ id: r.id, title: r.title, color: color(i) })), { id: NO_ROOM, title: "Around the house", color: grey }]
    : [...home.domains.map((d, i) => ({ id: d.id, title: d.title, color: color(DOMAIN_COLOR[d.id] ?? i) })), { id: NOT_LINKED, title: "Not linked yet", color: grey }];
  const known = new Map(list.map((g) => [g.id, g]));
  const of = (n) => {
    if (by === "room") return n.rooms.size === 1 ? [...n.rooms][0] : NO_ROOM;
    const domain = behind(n) ? (n.links.map((l) => other(home, l, n.id).domain).find((d) => d !== null) ?? null) : n.domain;
    return known.has(domain) ? domain : NOT_LINKED;
  };
  return { list, of, colorOf: (n) => known.get(of(n)).color };
}

// ---------------------------------------------------------------- around one item

/** What is within `depth` steps of an item: its ID and how far away it is. `left` is how many did not fit. */
export function around(home, id, depth, allowed = () => true) {
  const steps = new Map([[id, 0]]), over = new Set();
  let edge = [id];
  for (let d = 1; d <= depth; d += 1) {
    const next = [];
    for (const at of edge) {
      for (const l of home.byId.get(at).links) {
        const to = other(home, l, at);
        if (steps.has(to.id) || !allowed(to, l)) continue;
        if (steps.size >= MOST_CARDS) {
          over.add(to.id);
          continue;
        }
        steps.set(to.id, d);
        next.push(to.id);
      }
    }
    edge = next;
  }
  return { steps, left: over.size };
}

/** The shortest way between two items, or null. */
export function wayBetween(home, from, to) {
  const came = new Map([[from, null]]), queue = [from];
  while (queue.length > 0) {
    const at = queue.shift();
    if (at === to) {
      const ids = [to], links = [];
      for (let step = came.get(to); step !== null; step = came.get(step.id)) {
        ids.unshift(step.id);
        links.unshift(step.link);
      }
      return { ids, links };
    }
    for (const link of home.byId.get(at).links) {
      const next = other(home, link, at).id;
      if (came.has(next)) continue;
      came.set(next, { id: at, link });
      queue.push(next);
    }
  }
  return null;
}

/** Where to start with one thing: the one with the most links. */
export const mostLinked = (home) => home.nodes.reduce((a, b) => (b.kind === "entity" && b.links.length > (a?.links.length ?? 0) ? b : a), undefined);

/** Every item whose name, kind or room has all the words. */
export function find(home, words) {
  const parts = words.toLowerCase().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  const titles = new Map(home.rooms.map((r) => [r.id, r.title]));
  const text = (n) => `${n.title} ${n.label} ${[...n.rooms].map((r) => titles.get(r)).join(" ")}`.toLowerCase();
  const first = (n) => Number(!n.title.toLowerCase().startsWith(parts[0]));
  return home.nodes.filter((n) => parts.every((p) => text(n).includes(p))).sort((a, b) => first(a) - first(b) || a.title.localeCompare(b.title));
}
