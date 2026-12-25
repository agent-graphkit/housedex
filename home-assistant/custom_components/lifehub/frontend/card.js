// The graph card (FEAT-084): fills a dashboard tab with the Life Hub's graph. It asks Home Assistant, never the
// Life Hub, and it changes nothing.
import { buildGraph, fit, listOf, LOOSE, otherEnd, placeOf, sceneOf, YOU } from "./graph.js";

/** The design's color and icon per domain of the starting model. Any other domain gets the accent. */
const DOMAINS = {
  finance: ["#B7791F", "mdi:wallet-outline"],
  "legal-and-admin": ["#4F6BC4", "mdi:file-document-outline"],
  inventory: ["#0F766E", "mdi:cube-outline"],
  home: ["#C2562E", "mdi:home-outline"],
  contacts: ["#A0489B", "mdi:account-group-outline"],
  health: ["#4C8C3A", "mdi:heart-pulse"],
  recipes: ["#2B7FA8", "mdi:silverware-fork-knife"],
  travel: ["#7A5BC7", "mdi:map-marker-outline"],
  hobbies: ["#7A7F16", "mdi:palette-outline"],
  projects: ["#8A5A3C", "mdi:source-branch"],
};
const LOOSE_COLOR = "#7C8592";
const LONGEST_LIST = 200;

const colorOf = (item) => (item.loose || item.kind === "source" || item.kind === "note" ? LOOSE_COLOR : (DOMAINS[item.domain]?.[0] ?? "var(--primary-color)"));
const iconOf = (item) => {
  if (item.kind === "room" || item.standsIn) return "mdi:floor-plan";
  if (item.id === LOOSE) return "mdi:link-variant-off";
  if (item.kind === "hub") return DOMAINS[item.domain]?.[1] ?? "mdi:shape-outline";
  if (item.link?.page === "devices") return "mdi:devices";
  if (item.link?.page === "automation") return "mdi:robot-outline";
  if (item.kind === "source" || item.kind === "note") return "mdi:file-link-outline";
  return DOMAINS[item.domain]?.[1] ?? "mdi:circle-outline";
};
const kindOf = (item) => item.type ?? (item.standsIn || item.kind === "room" ? "Room" : item.link?.page === "devices" ? "Device" : item.link?.page === "automation" ? "Automation" : item.kind === "note" ? "Note" : "File or page");

/** An element with its attributes and children. Texts become text nodes, so a name can never be markup. */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attributes)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "style") node.style.cssText = v;
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  node.append(...children.filter((c) => c !== undefined && c !== false));
  return node;
}
const icon = (name) => el("ha-icon", { icon: name, "aria-hidden": "true" });
const svg = (tag, attributes) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v));
  return node;
};

const STYLE = `
:host { display: block; --line: var(--divider-color, #E3E0D8); --quiet: var(--secondary-text-color, #5A6270); --text: var(--primary-text-color, #1E2227); --surface: var(--card-background-color, #fff); --accent: var(--primary-color, #0F766E); --mark: var(--warning-color, #B45309); }
* { box-sizing: border-box; }
.card { position: relative; display: flex; flex-direction: column; height: calc(100vh - var(--header-height, 56px) - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))); height: calc(100dvh - var(--header-height, 56px) - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))); min-height: 320px; overflow: hidden; color: var(--text); background: var(--primary-background-color, #F6F5F1); font-family: "Plus Jakarta Sans", var(--ha-font-family-body, Inter), system-ui, sans-serif; font-size: 14px; }
button, a.button, input { font: inherit; color: inherit; min-height: 44px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
button, a.button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 0 14px; cursor: pointer; text-decoration: none; }
button:hover, a.button:hover { border-color: var(--quiet); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
button[aria-pressed="true"] { background: var(--text); border-color: var(--text); color: var(--surface); }
ha-icon { --mdc-icon-size: 18px; flex: none; }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px; }
.bar h2 { flex: 1 1 auto; min-width: 0; margin: 0; font-size: 18px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar input { flex: 0 1 260px; min-width: 0; padding: 0 12px; font-size: 16px; }
.toggle { display: flex; } .toggle button:first-child { border-radius: 10px 0 0 10px; } .toggle button:last-child { border-radius: 0 10px 10px 0; border-left: 0; }
.icon { width: 44px; padding: 0; }
.body { position: relative; flex: 1; min-height: 0; display: flex; }
.space { position: relative; flex: 1; min-width: 0; overflow: hidden; touch-action: none; cursor: grab; user-select: none; -webkit-user-select: none; }
.world { position: absolute; left: 0; top: 0; width: 0; height: 0; transform-origin: 0 0; }
.world svg { position: absolute; overflow: visible; width: 1px; height: 1px; pointer-events: none; }
.pill { position: absolute; justify-content: flex-start; min-height: 0; padding: 0 10px; border-radius: 8px; border-color: color-mix(in srgb, var(--c) 45%, var(--line)); font-size: 13px; }
.pill::after { content: ""; position: absolute; inset: -6px; }
.pill span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pill ha-icon { color: var(--c); }
.pill .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--c); flex: none; }
.pill .dot.file { border-radius: 2px; }
.pill.hub { background: color-mix(in srgb, var(--c) 14%, var(--surface)); border-color: var(--c); font-weight: 600; }
.pill .count { margin-left: auto; font-weight: 400; color: var(--quiet); }
.pill.you { justify-content: center; border-radius: 50%; background: var(--text); color: var(--surface); font-size: 17px; font-weight: 600; }
.pill.more { color: var(--quiet); border-style: dashed; }
.pill.proposed { border-style: dashed; }
.pill.selected { border: 2px solid var(--mark); }
.dim { opacity: 0.35; }
line { stroke: var(--quiet); stroke-opacity: 0.45; stroke-width: 1.2; }
line.link { stroke-opacity: 0.6; } line.loose, line.proposed { stroke-dasharray: 5 4; } line.on { stroke: var(--mark); stroke-opacity: 1; stroke-width: 2.2; }
.words { position: absolute; transform: translate(-50%, -50%); padding: 1px 7px; border: 1px solid var(--mark); border-radius: 5px; background: var(--surface); font-size: 11.5px; white-space: nowrap; pointer-events: none; }
.zoom { position: absolute; right: 16px; bottom: 16px; display: flex; flex-direction: column; gap: 8px; }
.note { position: absolute; left: 16px; bottom: 16px; max-width: calc(100% - 100px); color: var(--quiet); font-size: 12.5px; pointer-events: none; }
.panel { width: 320px; flex: none; margin: 0 16px 16px 0; padding: 16px; overflow-y: auto; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
.panel header { display: flex; align-items: flex-start; gap: 10px; } .panel h3 { flex: 1; min-width: 0; margin: 0; font-size: 17px; overflow-wrap: anywhere; }
.panel header ha-icon { color: var(--c); margin-top: 2px; }
.panel p { margin: 6px 0 14px; color: var(--quiet); } .panel h4 { margin: 16px 0 4px; font-size: 13px; }
.panel .actions { display: flex; flex-wrap: wrap; gap: 8px; }
.close { margin: -10px -10px 0 0; border: 0; background: none; }
.primary { background: var(--accent) !important; border-color: var(--accent) !important; color: var(--text-primary-color, #fff) !important; }
ul { list-style: none; margin: 0; padding: 0; } li + li { border-top: 1px solid var(--line); }
.row { width: 100%; min-height: 52px; padding: 6px 4px; justify-content: flex-start; border: 0; border-radius: 6px; background: none; text-align: left; }
.row ha-icon { color: var(--c); } .row div { min-width: 0; } .row small { display: block; color: var(--quiet); font-size: 12.5px; } .row b { display: block; font-weight: 500; overflow-wrap: anywhere; }
.list { flex: 1; min-width: 0; overflow-y: auto; margin: 0 16px 16px; padding: 4px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
.message { margin: auto; padding: 24px; max-width: 420px; text-align: center; } .message p { color: var(--quiet); }
@media (max-width: 700px) {
  .bar { padding: 8px 12px; } .bar h2 { flex-basis: 40%; } .bar input { order: 3; flex: 1 1 100%; } .toggle span { display: none; } .toggle button { width: 48px; padding: 0; }
  .panel { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; width: auto; max-height: 45%; margin: 0; border-radius: 16px 16px 0 0; border-width: 1px 0 0; box-shadow: 0 -6px 24px rgb(0 0 0 / 14%); }
  .list { margin: 0 12px 12px; }
  .zoom button:not(.fit) { display: none; }
}`;

class LifeHubGraphCard extends HTMLElement {
  #hass;
  #graph;
  #problem;
  #loading = false;
  #trail = [YOU];
  #selected;
  #list = false;
  #within;
  #words = "";
  #view = { zoom: 1, x: 0, y: 0 };
  #parts;
  #fingers = new Map();
  #dragged = false;
  #size;
  #scene;
  #watch = new ResizeObserver(() => this.#resized());
  #onVisible = () => document.visibilityState === "visible" && this.#load();

  setConfig() {
    if (this.shadowRoot === null) this.attachShadow({ mode: "open" });
  }

  set hass(hass) {
    const first = this.#hass === undefined;
    this.#hass = hass;
    if (first && this.isConnected) this.#load();
  }

  connectedCallback() {
    this.#frame();
    document.addEventListener("visibilitychange", this.#onVisible);
    if (this.#hass !== undefined) this.#load();
  }

  disconnectedCallback() {
    document.removeEventListener("visibilitychange", this.#onVisible);
    this.#watch.disconnect();
  }

  getCardSize() {
    return 12;
  }

  async #load() {
    if (this.#loading) return;
    this.#loading = true;
    try {
      const answer = await this.#hass.callWS({ type: "lifehub/graph" });
      this.#graph = buildGraph(answer, { areas: this.#hass.areas, devices: this.#hass.devices });
      this.#problem = undefined;
      this.#trail = this.#trail.filter((id) => this.#graph.items.has(id));
      if (this.#trail.length === 0) this.#trail = [YOU];
      if (!this.#graph.items.has(this.#selected)) this.#selected = undefined;
      if (!this.#graph.items.has(this.#within)) this.#within = undefined;
    } catch (e) {
      this.#problem = e?.code === "unknown_command" ? "Home Assistant has not loaded the Life Hub component." : (e?.message ?? "The graph could not be read.");
    } finally {
      this.#loading = false;
    }
    this.#draw();
  }

  /** The parts that stay: only their contents change, so that the search keeps the keyboard. */
  #frame() {
    if (this.#parts !== undefined) {
      this.#watch.observe(this.#parts.body);
      return;
    }
    const search = el("input", { type: "search", placeholder: "Find anything", "aria-label": "Find anything in the graph", oninput: () => this.#find(search.value) });
    const p = {
      search,
      title: el("h2"),
      back: el("button", { class: "icon", "aria-label": "Back", onclick: () => this.#back() }, icon("mdi:arrow-left")),
      graphButton: el("button", { "aria-label": "Graph", onclick: () => this.#show(false) }, icon("mdi:graph-outline"), el("span", {}, "Graph")),
      listButton: el("button", { "aria-label": "List", onclick: () => this.#show(true) }, icon("mdi:format-list-bulleted"), el("span", {}, "List")),
      body: el("div", { class: "body" }),
    };
    this.#parts = p;
    this.shadowRoot.append(el("style", {}, STYLE), el("div", { class: "card" }, el("div", { class: "bar" }, p.back, p.title, p.search, el("div", { class: "toggle" }, p.graphButton, p.listButton)), p.body));
    this.#watch.observe(p.body);
    this.#draw();
  }

  get #small() {
    return (this.#size?.width ?? 0) <= 700;
  }

  get #focus() {
    return this.#trail.at(-1);
  }

  #go(id) {
    if (id !== this.#focus) this.#trail.push(id);
    const { kind } = this.#graph.items.get(id);
    this.#selected = ["you", "hub", "room"].includes(kind) ? undefined : id;
    this.#leaveList();
    this.#draw();
  }

  #leaveList() {
    this.#list = false;
    this.#within = undefined;
    this.#words = this.#parts.search.value = "";
  }

  #back() {
    if (this.#list) this.#leaveList();
    else if (this.#trail.length > 1) this.#trail.pop();
    this.#selected = undefined;
    this.#draw();
  }

  #show(list) {
    if (list) this.#list = true;
    else this.#leaveList();
    this.#draw();
  }

  #find(words) {
    this.#words = words;
    this.#list = words.trim() !== "" || this.#list;
    this.#draw();
  }

  #select(id) {
    this.#selected = id;
    const place = this.#scene?.places.get(id);
    // On a phone the details cover the lower part, so the selected thing moves above them.
    if (place !== undefined && this.#small) this.#view = { ...this.#view, x: this.#size.width / 2 - place.x * this.#view.zoom, y: this.#size.height * 0.27 - place.y * this.#view.zoom };
    this.#draw(false);
  }

  #open(link) {
    // A page of Home Assistant opens in place, as its own links do.
    history.pushState(null, "", link.href);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }

  #resized() {
    const { width, height } = this.#parts.body.getBoundingClientRect();
    const was = this.#size;
    this.#size = { width, height };
    if (was === undefined || Math.abs(was.width - width) > 2 || Math.abs(was.height - height) > 2) this.#draw();
  }

  /** `refit` is false when only the selection changed, so that the drawing stays where the user put it. */
  #draw(refit = true) {
    const p = this.#parts;
    if (p === undefined) return;
    const graph = this.#graph;
    const here = graph?.items.get(this.#list ? (this.#within ?? YOU) : this.#focus);
    p.title.textContent = here === undefined || here.id === YOU ? "Graph" : here.title;
    p.back.hidden = !this.#list && this.#trail.length === 1;
    p.back.style.display = p.back.hidden ? "none" : "";
    p.graphButton.setAttribute("aria-pressed", String(!this.#list));
    p.listButton.setAttribute("aria-pressed", String(this.#list));

    if (graph === undefined || this.#problem !== undefined) {
      p.body.replaceChildren(
        this.#problem === undefined
          ? el("div", { class: "message", role: "status" }, "Reading the graph…")
          : el("div", { class: "message", role: "alert" }, el("h3", {}, "The graph can't be shown"), el("p", {}, this.#problem), el("button", { onclick: () => this.#load() }, "Try again")),
      );
      return;
    }
    if (graph.total === 0) {
      p.body.replaceChildren(el("div", { class: "message" }, el("h3", {}, "Nothing here yet"), el("p", {}, "The Life Hub holds no items.")));
      return;
    }
    const main = this.#list ? this.#listing() : this.#drawing(refit);
    p.body.replaceChildren(main, ...(this.#selected === undefined ? [] : [this.#panel()]));
  }

  // -------------------------------------------------------------- list

  #row(item, sub, open) {
    return el("li", {}, el("button", { class: "row", style: `--c:${colorOf(item)}`, onclick: open }, icon(iconOf(item)), el("div", {}, el("b", {}, item.title), el("small", {}, sub))));
  }

  #listing() {
    const all = listOf(this.#graph, { within: this.#within, words: this.#words });
    const rows = all.slice(0, LONGEST_LIST).map((i) => {
      const place = placeOf(this.#graph, i);
      const n = i.links.length;
      const sub = [kindOf(i), place === kindOf(i) ? "" : place, i.proposed ? "proposed" : "", n > 0 ? `${n} ${n === 1 ? "link" : "links"}` : ""].filter(Boolean).join(" · ");
      return this.#row(i, sub, () => this.#go(i.standsIn ?? i.id));
    });
    const rest = all.length - rows.length;
    return el("div", { class: "list" }, all.length === 0 ? el("p", { role: "status" }, "Nothing found.") : el("ul", {}, ...rows), rest > 0 && el("p", {}, `${rest} more. Search to find them.`));
  }

  // -------------------------------------------------------------- details

  #panel() {
    const item = this.#graph.items.get(this.#selected);
    const place = item.kind === "room" ? "" : placeOf(this.#graph, item);
    const admin = this.#hass.user?.is_admin === true;
    const { link } = item;
    const open =
      link === undefined || (link.page !== undefined && !admin)
        ? undefined
        : link.page === undefined
          ? el("a", { class: "button primary", href: link.href, target: "_blank", rel: "noopener noreferrer" }, "Open", icon("mdi:open-in-new"))
          : el("button", { class: "primary", onclick: () => this.#open(link) }, "Open in Home Assistant");
    const around = item.id !== this.#focus && item.links.length > 0 && el("button", { onclick: () => this.#go(item.id) }, "Show around this");
    const rows = item.links.map((l) => {
      const other = this.#graph.items.get(otherEnd(l, item.id));
      return this.#row(other, `${l.from === item.id ? l.words : `${l.words} this`}${l.proposed ? " · proposed" : ""}`, () => this.#go(other.id));
    });
    return el(
      "section",
      { class: "panel", style: `--c:${colorOf(item)}`, "aria-label": item.title },
      el("header", {}, icon(iconOf(item)), el("h3", {}, item.title), el("button", { class: "icon close", "aria-label": "Close details", onclick: () => this.#select(undefined) }, icon("mdi:close"))),
      el("p", {}, [kindOf(item), place, item.proposed ? "Proposed, not in effect yet" : ""].filter(Boolean).join(" · ")),
      item.links.length === 0 && el("p", {}, "Not linked to anything in the Life Hub yet."),
      link === undefined && item.path !== undefined && el("p", {}, `Kept at ${item.path}`),
      (open || around) && el("div", { class: "actions" }, open, around),
      rows.length > 0 && el("h4", {}, "Links"),
      rows.length > 0 && el("ul", {}, ...rows),
    );
  }

  // -------------------------------------------------------------- drawing

  #drawing(refit) {
    const box = this.#parts.body.getBoundingClientRect();
    const small = this.#small;
    // Beside the panel on a wide screen, behind it on a phone.
    const size = { width: Math.max(280, box.width - (this.#selected !== undefined && !small ? 336 : 0)), height: Math.max(240, box.height) };
    // A thing opens with its details, so on a phone its drawing is made for the part above them.
    const above = small && this.#graph.items.get(this.#focus).links.length > 0 ? size.height * 0.55 : size.height;
    const scene = sceneOf(this.#graph, this.#focus, { width: box.width, height: above });
    this.#scene = scene;
    if (refit) {
      const room = this.#selected !== undefined && small ? { width: size.width, height: size.height * 0.55 } : size;
      this.#view = fit(scene, room);
    }

    const on = (l) => l.from === this.#selected || l.to === this.#selected;
    const picked = this.#selected !== undefined && scene.links.some(on);
    const near = new Set([this.#selected, ...scene.links.filter(on).flatMap((l) => [l.from, l.to])]);
    const lines = svg("svg", { "aria-hidden": "true" });
    const line = (from, to, name) => {
      const [a, b] = [scene.places.get(from), scene.places.get(to)];
      lines.append(svg("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: name }));
    };
    for (const s of scene.spokes) line(s.from, s.to, `${scene.places.get(s.to).item.loose ? "loose" : ""} ${picked ? "dim" : ""}`);
    for (const l of scene.links) line(l.from, l.to, `link ${l.proposed ? "proposed" : ""} ${picked ? (on(l) ? "on" : "dim") : ""}`);

    const pills = [...scene.places.values()].map((p) => this.#pill(p, picked && !near.has(p.item.id)));
    // A phone has no room for them; there the details name each relation.
    const words = (small ? [] : scene.links.filter(on)).map((l) => {
      const [a, b] = [scene.places.get(l.from), scene.places.get(l.to)];
      return el("div", { class: "words", style: `left:${(a.x + b.x) / 2}px;top:${(a.y + b.y) / 2}px` }, l.words);
    });
    const world = el("div", { class: "world" }, lines, ...pills, ...words);
    const move = () => {
      world.style.transform = `translate(${this.#view.x}px, ${this.#view.y}px) scale(${this.#view.zoom})`;
    };
    move();

    const zoom = (by, x = size.width / 2, y = size.height / 2) => {
      const next = Math.min(2.5, Math.max(0.25, this.#view.zoom * by));
      const real = next / this.#view.zoom;
      this.#view = { zoom: next, x: x - (x - this.#view.x) * real, y: y - (y - this.#view.y) * real };
      move();
    };
    const middle = this.#graph.items.get(scene.focus);
    const note = this.#graph.truncated
      ? "The graph is larger than the Life Hub sends at once. The best-linked items are shown."
      : middle.loose && middle.kind !== "you"
        ? middle.children.length === 0
          ? "No devices here."
          : "By room, as in Home Assistant. These are not links in the Life Hub."
        : "";
    const space = el(
      "div",
      { class: "space" },
      world,
      note !== "" && el("div", { class: "note" }, note),
      el(
        "div",
        { class: "zoom" },
        el("button", { class: "icon", "aria-label": "Zoom in", onclick: () => zoom(1.25) }, icon("mdi:plus")),
        el("button", { class: "icon", "aria-label": "Zoom out", onclick: () => zoom(0.8) }, icon("mdi:minus")),
        el("button", { class: "icon fit", "aria-label": "Show everything", onclick: () => this.#draw() }, icon("mdi:fit-to-screen-outline")),
      ),
    );
    this.#gestures(space, zoom, move);
    return space;
  }

  #pill({ item, x, y, w, h }, dim) {
    const hub = item.kind === "hub" || item.kind === "room";
    const names = ["pill", item.kind === "you" && "you", hub && "hub", item.kind === "more" && "more", item.proposed && "proposed", item.id === this.#selected && "selected", dim && "dim"].filter(Boolean).join(" ");
    const act = () => {
      if (this.#dragged) return;
      if (item.kind === "more") {
        this.#list = true;
        const { kind } = this.#graph.items.get(item.of);
        if (kind === "you" || kind === "hub" || kind === "room") {
          this.#within = kind === "you" ? undefined : item.of;
          this.#draw();
        } else {
          // What a thing links to is listed in its details.
          this.#leaveList();
          this.#select(item.of);
        }
      } else if (item.kind === "room" && item.id === this.#focus) this.#select(item.id);
      else if (hub) this.#go(item.id);
      else if (item.kind === "you") this.#select(undefined);
      else this.#select(item.id);
    };
    const mark = hub ? icon(iconOf(item)) : ["you", "more"].includes(item.kind) ? undefined : el("i", { class: `dot ${item.kind === "source" || item.kind === "note" ? "file" : ""}` });
    return el(
      "button",
      { class: names, style: `--c:${colorOf(item)};left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px`, title: item.title, "aria-label": hub ? `${item.title}, ${item.count} items` : item.title, onclick: act },
      mark,
      el("span", {}, item.title),
      hub && el("span", { class: "count" }, String(item.count)),
    );
  }

  /** One finger or the mouse moves the drawing, two fingers or the wheel zoom it. */
  #gestures(space, zoom, move) {
    const fingers = this.#fingers;
    fingers.clear();
    let travelled = 0;
    const at = (e) => {
      const r = space.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const spread = ([a, b]) => ({ d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    space.addEventListener("pointerdown", (e) => {
      if (fingers.size === 0) {
        travelled = 0;
        this.#dragged = false;
      }
      fingers.set(e.pointerId, at(e));
    });
    space.addEventListener("pointermove", (e) => {
      const was = fingers.get(e.pointerId);
      if (was === undefined) return;
      const before = fingers.size === 2 ? spread([...fingers.values()]) : undefined;
      const now = at(e);
      fingers.set(e.pointerId, now);
      travelled += Math.hypot(now.x - was.x, now.y - was.y);
      if (travelled < 8) return;
      // Only a real drag takes the pointer, so that a tap still reaches its button.
      if (!this.#dragged) space.setPointerCapture(e.pointerId);
      this.#dragged = true;
      const after = before && spread([...fingers.values()]);
      const [dx, dy] = after ? [after.x - before.x, after.y - before.y] : [now.x - was.x, now.y - was.y];
      this.#view = { ...this.#view, x: this.#view.x + dx, y: this.#view.y + dy };
      if (after && before.d > 0) zoom(after.d / before.d, after.x, after.y);
      else move();
    });
    const lift = (e) => fingers.delete(e.pointerId);
    space.addEventListener("pointerup", lift);
    space.addEventListener("pointercancel", lift);
    space.addEventListener("pointerleave", (e) => !space.hasPointerCapture(e.pointerId) && lift(e));
    space.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const { x, y } = at(e);
        zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004), x, y);
      },
      { passive: false },
    );
  }
}

if (customElements.get("lifehub-graph-card") === undefined) {
  customElements.define("lifehub-graph-card", LifeHubGraphCard);
  window.customCards ??= [];
  window.customCards.push({ type: "lifehub-graph-card", name: "Life Hub graph", description: "The Life Hub's graph, for a tab of its own" });
}
