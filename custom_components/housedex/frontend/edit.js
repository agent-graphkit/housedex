// What a person can change from the graph card, and what waits for them, without the browser, so that it can be
// tested on its own (FEAT-091). Home Assistant's server passes the changes on to Housedex.
import { APPS, find, relation } from "./graph.js";
import { compareWords } from "./words.js";

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The kind as the model's relations name it: the type of a thing, or a source. A note changes in its own file. */
const kindOf = (n) => (n.kind === "entity" ? n.type : n.kind === "source" ? "Source" : undefined);

/** A file name as the name of a thing: "dishwasher_manual.pdf" is "dishwasher manual". */
export const nameFrom = (title) => title.replace(/\.[a-z][a-z0-9]{1,4}$/i, "").replaceAll("_", " ").replace(/\s+/g, " ").trim();

/** The type to start with when an imported item becomes a thing. */
export function typeFor(home, n) {
  const guess = { areas: "Place", devices: "Appliance", automation: "Automation" }[n?.link?.page] ?? "Item";
  return (home.types.find((t) => t.name === guess) ?? home.types[0]).name;
}

/** The thing that is there already under this name. */
export const twin = (home, type, title) => home.nodes.find((n) => n.kind === "entity" && !n.proposed && n.type === type && same(n.title, title));

/** Whether a thing of this type can be in a room. */
export const canBeIn = (home, type) => home.relations.some((r) => r.type === "STORED_IN" && r.from.includes(type) && r.to.includes("Place"));

/**
 * The rooms to choose from. A room that is only an area of Home Assistant has `area`, the item to make its Place from.
 */
export function roomsFor(home) {
  return home.rooms.flatMap((r) => {
    const place = home.byId.get(r.id);
    if (place !== undefined) return place.proposed ? [] : [{ id: r.id, title: r.title }];
    const area = home.nodes.find((n) => n.link?.page === "areas" && n.rooms.has(r.id));
    return area === undefined ? [] : [{ id: r.id, title: r.title, area: area.id }];
  });
}

/** The ways in which the model lets two items be linked, read from `a`. `replaces` is what `one` of a kind now points to. */
export function waysToLink(home, a, b) {
  if (a.id === b.id || a.proposed || b.proposed) return [];
  const [ka, kb] = [kindOf(a), kindOf(b)];
  if (ka === undefined || kb === undefined || (ka === "Source" && kb === "Source")) return [];
  // The link from a thing to where it appears is not in the model's own list.
  const source = { type: "HAS_SOURCE", from: home.types.map((t) => t.name), to: ["Source"], cardinality: "many" };
  const ways = [];
  const add = (r, from, to) => {
    if (a.links.some((l) => !l.proposed && l.type === r.type && l.from === from.id && l.to === to.id)) return;
    const old = r.cardinality === "one" ? from.links.find((l) => !l.proposed && l.type === r.type && l.from === from.id) : undefined;
    ways.push({ type: r.type, from: from.id, to: to.id, words: relation(r.type)[from === a ? "out" : "in"], ...(old ? { replaces: home.byId.get(old.to).title } : {}) });
  };
  for (const r of [...home.relations, source]) {
    const there = r.from.includes(ka) && r.to.includes(kb), back = r.from.includes(kb) && r.to.includes(ka);
    if (there) add(r, a, b);
    // The same words from both ends say the same thing twice.
    if (back && !(there && relation(r.type).out === relation(r.type).in)) add(r, b, a);
  }
  // "Goes with" says the least, so it comes last.
  return ways.sort((x, y) => Number(x.type === "RELATED_TO") - Number(y.type === "RELATED_TO"));
}

/** What an item can be linked to: what matches the words, or first what has the item's name in its own, or the other way around. */
export function linkable(home, a, words) {
  const fits = (n) => waysToLink(home, a, n).length > 0;
  if (words.trim() !== "") return find(home, words).filter(fits);
  const has = (x, y) => ` ${nameFrom(x).toLowerCase()} `.includes(` ${nameFrom(y).toLowerCase()} `);
  const near = (n) => Number(has(n.title, a.title) || has(a.title, n.title));
  return home.nodes.filter((n) => (n.kind === "entity" || near(n)) && fits(n)).sort((x, y) => near(y) - near(x) || y.links.length - x.links.length || x.title.localeCompare(y.title));
}

/** Whether the item is behind a thing that was made from it or that names it. */
export const hasThing = (home, n) => n.links.some((l) => l.type === "HAS_SOURCE" && !l.proposed && l.to === n.id);

// ---------------------------------------------------------------- what waits

/** One waiting item in household words: `parts` are texts, and things as `{ id, title }`. */
function said(home, item) {
  const names = new Map((item.nodes ?? []).map((n) => [n.id, n.title]));
  const thing = (id) => ({ id, title: names.get(id) ?? home.byId.get(id)?.title ?? "something" });
  const link = (e) => [thing(e.from), relation(e.type).out, thing(e.to)];
  const p = item.proposal ?? {}, old = item.original;
  if (item.kind === "node") {
    const label = home.types.find((t) => t.name === p.type)?.label ?? p.type;
    if (!old) return { does: "Add", parts: [{ id: item.id.slice(5), title: item.title }], about: label };
    if (old.title !== p.title) return { does: "Rename", parts: [thing(old.id), "to", { title: p.title }], about: label };
    return { does: "Change", parts: [thing(old.id)], about: p.summary && p.summary !== old.summary ? p.summary : "Its details" };
  }
  if (p.retire) return { does: "Remove the link", parts: link(p), about: "" };
  if (item.replaces) return { does: "Change the link", parts: link(p), about: `Instead of: ${link(item.replaces).map((x) => x.title ?? x).join(" ")}` };
  return { does: old ? "Change the link" : "", parts: link(p), about: "" };
}

/** A change to the text of a thing (FEAT-096): where the text lives, the old and the new passage, and what is behind it. */
function textChange(home, item) {
  const p = item.proposal ?? {}, c = item.content ?? {}, place = c.home ?? undefined, app = APPS[place?.app];
  const title = (item.nodes ?? []).find((n) => n.id === p.about)?.title ?? home.byId.get(p.about)?.title ?? item.title;
  const both = typeof c.current === "string" && typeof c.proposed === "string";
  const next = c.on_accept === "agent_writes" ? `An agent changes the page${app ? ` in ${app}` : ""}` : "Writes this to the note";
  return {
    id: item.id,
    kind: "text",
    needs: [],
    does: "Change the text of",
    parts: [{ id: p.about, title }],
    about: place === undefined ? "" : place.kind === "note" ? `In the note ${place.where ?? place.title}` : `${app ? `In ${app}` : "On the page"}: ${place.title}`,
    href: /^https?:\/\//.test(place?.where ?? "") ? place.where : undefined,
    why: p.rationale ?? "",
    // Accepted, and an agent still has to write it. Nobody has to decide it again.
    accepted: p.status === "accepted",
    canAccept: c.can_accept === true,
    says: p.status === "accepted" ? `Accepted, not yet written. ${next}.` : c.can_accept === true ? `If you accept: ${next.charAt(0).toLowerCase()}${next.slice(1)}.` : (c.reason ?? "The current text cannot be read."),
    ...(both ? compareWords(c.current, c.proposed) : { before: undefined, after: typeof c.proposed === "string" ? [{ text: c.proposed, changed: false }] : undefined }),
    behind: (c.memories ?? []).map((m) => ({ text: m.statement, at: m.at ?? undefined })),
  };
}

/** A reason in words. An address or an ID says nothing here. */
const reason = (evidence) => (evidence ?? []).find((e) => /\s/.test(e.trim()) && !/^https?:/.test(e)) ?? "";

/**
 * What waits, in the groups in which it was proposed. A thing comes with the links that need it first: a link
 * to a thing that is not accepted cannot be accepted by itself, so `needs` names what has to come along.
 */
export function waiting(home, review) {
  if (!review) return { groups: [], count: 0 };
  const open = new Set(review.items.map((i) => i.id)), groups = new Map();
  const items = review.items.filter((i) => i.kind === "node" || i.kind === "edge");
  for (const i of items) {
    const needs = i.kind === "edge" ? [i.proposal.from, i.proposal.to].map((id) => `node:${id}`).filter((id) => open.has(id)) : [];
    const batch = (review.batches ?? []).find((b) => b.id === i.batch), key = batch?.title ?? "";
    // A large import comes in many parts with one name.
    const group = groups.get(key) ?? { id: key, title: titleOf(key), why: batch?.rationale ?? "", items: [] };
    group.items.push({ id: i.id, kind: i.kind, needs, why: reason(i.evidence), ...said(home, i) });
    groups.set(key, group);
  }
  for (const g of groups.values()) g.items.sort((a, b) => Number(a.kind === "edge") - Number(b.kind === "edge") || nameOf(a).localeCompare(nameOf(b)));
  // Each text is read and decided on its own, so these have a group without "Accept all".
  const texts = review.items.filter((i) => i.kind === "content").map((i) => textChange(home, i));
  const all = [...groups.values(), ...(texts.length > 0 ? [{ id: "texts", title: "Changes to texts", why: "", single: true, items: texts }] : [])];
  return { groups: all, count: items.length + texts.filter((t) => t.canAccept).length };
}
const nameOf = (i) => i.parts[0].title ?? "";

function titleOf(title) {
  const connector = /^Connector run: (.+)$/.exec(title)?.[1];
  return connector === undefined ? title || "Suggested" : `From ${APPS[connector] ?? connector}`;
}

/** Everything that has to be decided together: accepting a link accepts the new things it names. */
export function together(items, accept) {
  return [...new Set(items.flatMap((i) => (accept ? [...i.needs, i.id] : [i.id])))];
}
