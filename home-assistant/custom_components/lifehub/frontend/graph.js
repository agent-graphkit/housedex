// What the graph card shows and where (FEAT-084), without the browser, so that it can be tested on its own.

export const YOU = "you";
export const LOOSE = "loose";
export const hubId = (domain) => `hub:${domain}`;
const roomId = (area) => `room:${area}`;

/** Replaced and rejected items are history. */
const HIDDEN = new Set(["rejected", "superseded", "archived"]);
const HA_PAGE = /^\/config\/(?:areas\/area|devices\/device|automation\/edit)\/([^/?#]+)/;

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
  return page === null
    ? { href: url.href }
    : { href: url.pathname, page: url.pathname.split("/")[2], key: decodeURIComponent(page[1]) };
}

/** `DOCUMENTED_BY` reads as "documented by". */
export const relationWords = (type) => (type === "HAS_SOURCE" ? "found in" : type === "DESCRIBES" ? "describes" : type.toLowerCase().replaceAll("_", " "));

/**
 * The Life Hub's answer as a graph of items: `you`, a hub per domain, the things, and the loose sources by room.
 * `registry` is Home Assistant's own `{ areas, devices }`: it says which room a device is in.
 */
export function buildGraph({ nodes, edges, domains, truncated }, registry = {}) {
  const items = new Map();
  const add = (item) => items.set(item.id, { links: [], children: [], proposed: false, ...item });
  add({ id: YOU, kind: "you", title: "You" });

  for (const n of nodes) {
    if (HIDDEN.has(n.status)) continue;
    add({ id: n.id, kind: n.kind, title: n.title || "No name", type: n.kind === "entity" ? (n.type_label ?? undefined) : undefined, domain: n.domain ?? undefined, proposed: n.status === "proposed", link: linkOf(n.path), path: n.path ?? undefined });
  }
  const links = [];
  for (const e of edges) {
    if (HIDDEN.has(e.status) || !items.has(e.from) || !items.has(e.to) || e.from === e.to) continue;
    const link = { id: e.id, from: e.from, to: e.to, words: relationWords(e.type), proposed: e.status === "proposed" };
    links.push(link);
    items.get(e.from).links.push(link);
    items.get(e.to).links.push(link);
  }

  const things = [...items.values()].filter((i) => i.kind !== "you");
  const put = (parent, item) => {
    items.get(parent).children.push(item.id);
    item.parent = parent;
  };
  for (const d of domains) {
    const members = things.filter((i) => i.domain === d.id);
    if (members.length === 0) continue;
    add({ id: hubId(d.id), kind: "hub", title: d.title, domain: d.id });
    for (const m of members) put(hubId(d.id), m);
    put(YOU, items.get(hubId(d.id)));
  }

  const loose = things.filter((i) => i.parent === undefined && i.links.length === 0);
  if (loose.length > 0) {
    add({ id: LOOSE, kind: "hub", title: "Not linked yet", loose: true });
    const { areas = {}, devices = {} } = registry;
    const room = (area) => {
      if (!items.has(roomId(area))) {
        add({ id: roomId(area), kind: "room", title: areas[area]?.name ?? area, loose: true });
        put(LOOSE, items.get(roomId(area)));
      }
      return items.get(roomId(area));
    };
    for (const item of loose) {
      item.loose = true;
      const area = item.link?.page === "areas" ? item.link.key : item.link?.page === "devices" ? (devices[item.link.key]?.area_id ?? undefined) : undefined;
      if (area === undefined) put(LOOSE, item);
      else if (item.link.page === "areas") {
        // The room stands for its own source, so that it does not show twice.
        Object.assign(room(area), { title: item.title, link: item.link, source: item.id });
        item.parent = roomId(area);
        item.standsIn = roomId(area);
      } else put(room(area).id, item);
    }
    put(YOU, items.get(LOOSE));
  }

  for (const i of items.values()) if (i.kind === "hub" || i.kind === "room") i.count = countOf(items, i);
  return { items, links, truncated: truncated === true, total: things.length };
}

const countOf = (items, item) => item.children.reduce((n, id) => n + (items.get(id).kind === "room" ? items.get(id).children.length + (items.get(id).source ? 1 : 0) : 1), 0);

export const otherEnd = (link, id) => (link.from === id ? link.to : link.from);

/** What is next to an item: what it holds, else what it links to, most linked first. */
export function nextTo(graph, id) {
  const item = graph.items.get(id);
  const weight = (i) => (i.kind === "hub" || i.kind === "room" ? 1000 + (i.count ?? 0) : i.links.length);
  const ids = item.children.length > 0 ? item.children : [...new Set(item.links.map((l) => otherEnd(l, id)))];
  return ids.map((n) => graph.items.get(n)).sort((a, b) => Number(a.id === LOOSE) - Number(b.id === LOOSE) || weight(b) - weight(a) || a.title.localeCompare(b.title));
}

/** The items for the list: all, those of one hub or room, or those that match the words. */
export function listOf(graph, { within, words = "" } = {}) {
  const parts = words.toLowerCase().split(/\s+/).filter(Boolean);
  const inside = (i) => {
    for (let at = i.parent; at !== undefined; at = graph.items.get(at)?.parent) if (at === within) return true;
    return false;
  };
  return [...graph.items.values()]
    .filter((i) => !["you", "hub", "room"].includes(i.kind) && (within === undefined || inside(i)))
    .filter((i) => parts.every((p) => `${i.title} ${i.type ?? ""} ${placeOf(graph, i)}`.toLowerCase().includes(p)))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Where an item belongs, in words. */
export function placeOf(graph, item) {
  const parent = graph.items.get(item.parent);
  if (item.standsIn !== undefined) return "Room";
  return parent === undefined || parent.kind === "you" ? "" : parent.title;
}

// ---------------------------------------------------------------- drawing

export const PILL = { height: 36, hubHeight: 44, max: 190 };

function sizeOf(item, middle) {
  if (item.kind === "you") return { w: 84, h: 84 };
  const hub = item.kind === "hub" || item.kind === "room";
  const text = [...item.title].reduce((n, c) => n + (/[A-Z0-9mw]/.test(c) ? 9.2 : 7), 0) + (hub ? 74 : 38);
  return { w: Math.min(Math.max(text, 64), middle ? 230 : PILL.max), h: hub || middle ? PILL.hubHeight : PILL.height };
}

/**
 * The drawing around one item: the item in the middle, what is next to it around that, and what is next to those
 * outside. `width` and `height` are the space, which decides how much is drawn and the shape of the ring.
 */
export function sceneOf(graph, focus, { width, height }) {
  const small = width < 600;
  const asked = graph.items.get(focus) ?? graph.items.get(YOU);
  // With one hub there is nothing to choose from yet, so the drawing starts at that hub.
  const middle = asked.kind === "you" && asked.children.length === 1 ? graph.items.get(asked.children[0]) : asked;
  const maxRing = small ? 12 : 16;
  const shown = new Map();
  const spokes = [];
  const place = (item, x, y, level) => {
    const p = { item, x, y, homeX: x, homeY: y, level, ...sizeOf(item, level === 0) };
    shown.set(item.id, p);
    return p;
  };
  const more = (parent, n, x, y, level) => place({ id: `more:${parent.id}`, kind: "more", title: `${n} more`, of: parent.id, links: [], loose: parent.loose }, x, y, level);
  const spoke = (from, to) => {
    // Between two things the relation itself is the line.
    if (!graph.links.some((l) => (l.from === from && l.to === to) || (l.from === to && l.to === from))) spokes.push({ from, to });
  };

  place(middle, 0, 0, 0);
  const all = nextTo(graph, middle.id);
  const perRing = small ? 0 : middle.kind === "you" ? 5 : 8;
  const ring = all.length > maxRing ? all.slice(0, maxRing - 1) : all;
  const slots = ring.map((item) => ({ item, outer: [], rest: 0 }));
  if (all.length > ring.length) slots.push({ rest: all.length - ring.length });
  for (const s of slots) if (s.item) shown.set(s.item.id, undefined);
  for (const s of slots) {
    if (s.item === undefined || perRing === 0) continue;
    const outside = nextTo(graph, s.item.id).filter((i) => !shown.has(i.id));
    s.outer = outside.length > perRing ? outside.slice(0, perRing - 1) : outside;
    s.rest = outside.length - s.outer.length;
    for (const i of s.outer) shown.set(i.id, undefined);
  }

  const rx = small ? width * 0.31 : Math.max(210, width * 0.2);
  const ry = small ? Math.max(130, height * 0.36) : Math.max(170, height * 0.25);
  const weights = slots.map((s) => 1.5 + (s.outer?.length ?? 0));
  const sum = weights.reduce((a, b) => a + b, 0);
  let turn = -Math.PI / 2 - (weights[0] ?? 0) / sum * Math.PI;
  slots.forEach((s, n) => {
    const part = (weights[n] / sum) * Math.PI * 2;
    const angle = turn + part / 2;
    turn += part;
    const [x, y] = [Math.cos(angle) * rx, Math.sin(angle) * ry];
    if (s.item === undefined) {
      more(middle, s.rest, x, y, 1);
      spokes.push({ from: middle.id, to: `more:${middle.id}` });
      return;
    }
    place(s.item, x, y, 1);
    spoke(middle.id, s.item.id);
    const outer = [...s.outer, ...(s.rest > 0 ? [undefined] : [])];
    outer.forEach((item, k) => {
      const a = angle + (outer.length === 1 ? 0 : (k / (outer.length - 1) - 0.5) * Math.min(part * 0.9, 1.5));
      const far = k % 2 === 0 ? 1.75 : 2.15;
      const [ox, oy] = [Math.cos(a) * rx * far, Math.sin(a) * ry * far];
      if (item === undefined) {
        more(s.item, s.rest, ox, oy, 2);
        spokes.push({ from: s.item.id, to: `more:${s.item.id}` });
      } else {
        place(item, ox, oy, 2);
        spoke(s.item.id, item.id);
      }
    });
  });

  const places = [...shown.values()].filter((p) => p !== undefined);
  separate(places);
  const ids = new Set(places.map((p) => p.item.id));
  const links = graph.links.filter((l) => ids.has(l.from) && ids.has(l.to));
  return { focus: middle.id, places: new Map(places.map((p) => [p.item.id, p])), spokes, links };
}

/** Moves pills apart until none overlap. The middle stays. */
function separate(places, gap = 10) {
  for (let round = 0; round < 400; round++) {
    let moved = false;
    for (let i = 0; i < places.length; i++) {
      for (let j = i + 1; j < places.length; j++) {
        const [a, b] = [places[i], places[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = (a.w + b.w) / 2 + gap - Math.abs(dx);
        const oy = (a.h + b.h) / 2 + gap - Math.abs(dy);
        if (ox <= 0.01 || oy <= 0.01) continue;
        moved = true;
        const sideways = ox < oy;
        const push = (sideways ? ox * (dx < 0 ? -1 : 1) : oy * (dy < 0 ? -1 : 1)) / 2;
        const share = a.level === 0 ? [0, 2] : b.level === 0 ? [2, 0] : [1, 1];
        a[sideways ? "x" : "y"] -= push * share[0];
        b[sideways ? "x" : "y"] += push * share[1];
      }
    }
    if (!moved) return;
  }
}

/** The zoom and shift that show the whole scene in the space, never enlarged. */
export function fit(scene, { width, height }, margin = 16) {
  let [left, right, top, bottom] = [0, 0, 0, 0];
  for (const p of scene.places.values()) {
    left = Math.min(left, p.x - p.w / 2);
    right = Math.max(right, p.x + p.w / 2);
    top = Math.min(top, p.y - p.h / 2);
    bottom = Math.max(bottom, p.y + p.h / 2);
  }
  const zoom = Math.min(1, (width - margin * 2) / (right - left), (height - margin * 2) / (bottom - top));
  return { zoom, x: width / 2 - ((left + right) / 2) * zoom, y: height / 2 - ((top + bottom) / 2) * zoom };
}
