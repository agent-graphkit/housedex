// The graph card (FEAT-084, FEAT-085): fills a dashboard tab with Housedex's graph. It asks Home Assistant,
// never Housedex. An administrator can also change the graph and decide what waits (FEAT-091). The drawing
// libraries load when the card first shows.
import { canBeIn, hasThing, linkable, nameFrom, roomsFor, together, twin, typeFor, waiting, waysToLink } from "./edit.js";
import { around, buildHome, choices, find, groupsOf, mostLinked, NOT_LINKED, other, quickFilters, START, visible, wayBetween, wordsOf } from "./graph.js";
import { ICONS } from "./icons.js";
import { STYLE } from "./style.js";

const NARROW = 760;
const LONGEST_LIST = 200;
const MOST_HITS = 8;
const LOOSE_NOTE = "By room, as in Home Assistant. These are not links in Housedex.";

/** Names come from outside, so every text goes through this before it joins the page. */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const svg = (icon) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon] ?? ICONS.thing}"/></svg>`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

const seg = (id, label, soft, buttons) => `<div class="seg ${soft ? "soft" : ""}" id="${id}" role="group" aria-label="${label}">${buttons.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join("")}</div>`;
const FRAME = `
<div class="all">
  <header>
    ${seg("view", "View", false, [["home", "Whole home"], ["one", "One thing"], ["list", "List"], ["review", "To approve"]])}
    ${seg("mode", "Layout", true, [["space", "3D"], ["layers", "Layers"], ["flat", "Flat"]])}
    ${seg("depth", "How far to look", true, [["1", "1 step"], ["2", "2 steps"], ["3", "3 steps"]])}
    ${seg("by", "Group by", true, [["domain", "By domain"], ["room", "By room"]])}
    <button id="add" class="main" data-do="add" aria-label="Add a thing">${svg("plus")}<span>Add</span></button>
  </header>
  <main id="stage">
    <div id="space" role="img" aria-label="The whole home as a graph. The list shows the same things as text."></div>
    <div id="labels" aria-hidden="true"></div>
    <div id="cards"></div>
    <div id="list"></div>
    <div id="review"></div>
    <p id="note"></p>
    <div id="wait" role="status">Reading the graph</div>
    <div id="empty" hidden><p>Nothing matches these filters.</p><button class="main" data-do="reset">Show everything</button></div>
    <nav id="quick" aria-label="Quick views"></nav>
    <aside id="filters" aria-label="Filters">
      <div class="top"><b>Filters</b><button class="icon" data-do="filters" aria-label="Close the filters">${svg("close")}</button></div>
      <div class="find"><input id="search" type="search" placeholder="Find anything" aria-label="Find anything" autocomplete="off"><ul id="hits" hidden></ul></div>
      <div id="choices"></div>
    </aside>
    <aside id="panel" aria-label="Details" hidden></aside>
    <div id="banner" role="status" hidden></div>
    <footer><button id="open" data-do="filters"></button><p id="count" role="status"></p><ul id="legend"></ul></footer>
    <div id="tools" role="toolbar" aria-label="Camera"></div>
    <div id="tip" role="tooltip" hidden></div>
    <div id="toast" role="status" hidden></div>
  </main>
</div>`;

class HousedexGraphCard extends HTMLElement {
  #hass;
  #home;
  #review;
  #waiting = { groups: [], count: 0 };
  #loading;
  #busy = false;
  #toasting;
  #started = false;
  #small;
  #dark;
  #colors;
  #groups;
  #seen;
  #space;
  #cards;
  #cardsLoading;
  #turning = false;
  #hit = 0;
  #state = { view: "home", mode: undefined, by: "room", depth: "1", filter: START, selected: null, focus: null, trail: [], open: undefined, picking: null, way: null, form: null, sure: null };
  #sized = new ResizeObserver(() => this.#resized());
  #onVisible = () => document.visibilityState === "visible" && this.#load();

  setConfig() {
    if (this.shadowRoot === null) this.attachShadow({ mode: "open" });
  }

  set hass(hass) {
    const first = this.#hass === undefined, dark = hass.themes?.darkMode === true, theme = hass.themes?.theme;
    this.#hass = hass;
    if (this.#dark !== undefined && this.#dark !== `${dark}${theme}`) setTimeout(() => this.#paint());
    this.#dark = `${dark}${theme}`;
    if (first && this.isConnected) this.#start();
  }

  connectedCallback() {
    if (this.#hass !== undefined) this.#start();
  }

  disconnectedCallback() {
    // Home Assistant moves a card by taking it out and putting it back.
    setTimeout(() => !this.isConnected && this.#stop());
  }

  getCardSize() {
    return 12;
  }

  #$(id) {
    return this.shadowRoot.getElementById(id);
  }

  #start() {
    if (this.#started) return;
    this.#started = true;
    this.shadowRoot.innerHTML = `<link rel="stylesheet" href="${new URL("lib/flow.css", import.meta.url).href}"><style>${STYLE}</style>${FRAME}`;
    this.#listen(this.shadowRoot.querySelector(".all"));
    this.#small = undefined;
    this.#resized();
    this.#sized.observe(this);
    document.addEventListener("visibilitychange", this.#onVisible);
    this.#load();
  }

  #stop() {
    if (!this.#started) return;
    this.#started = false;
    document.removeEventListener("visibilitychange", this.#onVisible);
    this.#sized.disconnect();
    this.#space?.destroy();
    this.#cards?.destroy();
    this.#space = this.#cards = this.#cardsLoading = this.#home = this.#seen = undefined;
    this.#turning = false;
  }

  /** Only an administrator can change the graph. Home Assistant's server checks it too. */
  get #canEdit() {
    return this.#hass.user?.is_admin === true;
  }

  #load() {
    this.#loading ??= this.#read().finally(() => (this.#loading = undefined));
    return this.#loading;
  }

  async #read() {
    let home, review;
    try {
      const [graph, open] = await Promise.all([this.#hass.callWS({ type: "housedex/graph" }), this.#canEdit ? this.#hass.callWS({ type: "housedex/review" }) : undefined]);
      home = buildHome(graph, { areas: this.#hass.areas, devices: this.#hass.devices });
      review = open;
    } catch (e) {
      const why = e?.code === "unknown_command" ? "Home Assistant has not loaded the Housedex component." : (e?.message ?? "The graph could not be read.");
      this.#home = undefined;
      this.#say(`<h3>The graph can't be shown</h3>${esc(why)}<br><button class="main" data-do="retry">Try again</button>`);
      return;
    }
    if (!this.#started) return;
    const s = this.#state, was = this.#home, before = this.#review;
    this.#review = review;
    this.#waiting = waiting(home, review);
    // Nothing new, such as after a look at another browser tab: the drawing stays as it is.
    if (was !== undefined && same(review, before) && same([home.nodes.map((n) => [n.id, n.title, n.proposed, [...n.rooms]]), home.links], [was.nodes.map((n) => [n.id, n.title, n.proposed, [...n.rooms]]), was.links])) return;
    this.#home = home;
    if (home.nodes.length === 0 && !this.#canEdit) return void this.#say("<h3>Nothing here yet</h3>Housedex holds no items.");
    this.#say(this.#space === undefined ? "Loading the drawing" : "");
    if (!home.byId.has(s.selected)) s.selected = null;
    if (!home.byId.has(s.focus)) s.focus = mostLinked(home)?.id ?? null;
    s.trail = s.trail.filter((id) => home.byId.has(id));
    s.way = s.picking = s.sure = null;
    if (s.form !== null && ([s.form.id, s.form.to].some((id) => id && !home.byId.has(id)) || (s.form.link && !home.links.some((l) => l.id === s.form.link)))) s.form = null;
    this.#paint();
    if (this.#space === undefined) await this.#loadSpace();
  }

  async #loadSpace() {
    try {
      const { space } = await import("./space.js");
      if (!this.#started) return;
      const made = await space(this.#$("space"), this.#$("labels"), { select: (id) => this.#select(id), hover: (id, at) => this.#hover(id, at) });
      if (!this.#started) return made.destroy();
      this.#space = made;
      this.#say("");
      this.#update();
    } catch (e) {
      console.error("Housedex graph:", e);
      this.#noDrawing();
    }
  }

  /** Without the drawing the list still has everything. */
  #noDrawing() {
    this.#say("");
    this.#state.view = "list";
    this.#$("view").querySelectorAll('[data-v="home"],[data-v="one"]').forEach((b) => (b.disabled = true));
    this.#update();
    this.#$("list").insertAdjacentHTML("afterbegin", "<p role='alert'>The drawing can't start here, so this is the list. The browser may have no 3D support, or the component was copied without its libraries.</p>");
  }

  #say(html) {
    const wait = this.#$("wait");
    wait.hidden = html === "";
    wait.innerHTML = html;
    this.shadowRoot.querySelector(".all").classList.toggle("quiet", this.#home === undefined);
  }

  #resized() {
    const small = this.clientWidth > 0 && this.clientWidth <= NARROW;
    if (small === this.#small) return;
    const s = this.#state;
    this.#small = small;
    s.mode ??= small ? "flat" : "space";
    s.open = !small;
    this.shadowRoot.querySelector(".all").classList.toggle("small", small);
    if (this.#home !== undefined) this.#update(), this.#refit();
  }

  /** Reads the colors of the theme: a canvas cannot use CSS variables. */
  #paint() {
    if (this.#home === undefined || !this.#started) return;
    const probe = document.createElement("i");
    this.shadowRoot.querySelector(".all").append(probe);
    const css = (name) => ((probe.style.color = `var(${name})`), getComputedStyle(probe).color);
    this.#colors = { dark: this.#hass.themes?.darkMode === true, accent: css("--accent"), line: css("--edge"), page: css("--page"), font: getComputedStyle(probe).fontFamily };
    probe.remove();
    this.#update(true);
  }

  /** The space that the panels leave free, so that the drawing is never under them. */
  #room() {
    const panel = this.#$("panel"), top = this.#state.view === "home" || this.#state.way ? 60 : 8;
    if (this.#small) return { left: 0, right: 0, top, bottom: panel.hidden ? 76 : panel.offsetHeight };
    return { left: this.#state.open ? 296 : 0, right: panel.hidden ? 0 : 364, top, bottom: 66 };
  }

  // -------------------------------------------------------------- drawing all of it

  #update(refilter = false) {
    const s = this.#state, home = this.#home;
    if (refilter || this.#seen === undefined) {
      this.#seen = visible(home, s.filter, new Set([...(s.way ? [...s.way.ids, ...s.way.links.map((l) => l.id)] : []), ...(s.selected ? [s.selected] : [])]));
    }
    this.#groups = groupsOf(home, s.by, this.#colors.dark);
    const $ = (id) => this.#$(id), whole = s.view === "home", one = s.view === "one", list = s.view === "list", review = s.view === "review";
    for (const id of ["view", "mode", "by", "depth"]) for (const b of $(id).children) b.setAttribute("aria-pressed", String(b.dataset.v === s[id]));
    $("mode").hidden = !whole;
    $("depth").hidden = !one;
    $("by").hidden = list || review;
    $("add").hidden = !this.#canEdit || review;
    const tab = $("view").querySelector('[data-v="review"]');
    tab.hidden = !this.#canEdit;
    tab.innerHTML = `To approve${this.#waiting.count > 0 ? ` <span class="badge">${this.#waiting.count}</span>` : ""}`;
    $("space").hidden = $("labels").hidden = $("quick").hidden = !whole;
    $("cards").hidden = !one;
    $("list").hidden = !list;
    $("review").hidden = !review;
    $("filters").hidden = review;
    $("tools").hidden = list || review;
    $("stage").className = [s.open && !review ? "" : "closed", s.selected || s.form ? "panel" : "", s.view].join(" ");
    $("quick").innerHTML = quickFilters(home).map((q, i) => `<button data-quick="${i}" aria-pressed="${same(q.filter, s.filter)}">${esc(q.title)}</button>`).join("");
    $("note").textContent = !whole ? "" : home.truncated ? "The graph is larger than Housedex sends at once. The best-linked items are shown." : s.by === "room" && (home.links.length === 0 || same(s.filter.domains, [NOT_LINKED])) ? LOOSE_NOTE : "";
    $("empty").hidden = this.#seen.nodes.length > 0 || one || review;
    this.#drawFilters();
    this.#drawPanel();
    this.#drawBanner();
    this.#drawTools();
    if (whole) this.#drawSpace();
    else if (one) this.#drawCards();
    else if (list) this.#drawList();
    else this.#drawReview();
  }

  #lit() {
    const { way, selected } = this.#state;
    if (way) return { nodes: new Set(way.ids), links: new Set(way.links.map((l) => l.id)) };
    if (!selected) return null;
    const { links } = this.#home.byId.get(selected);
    return { nodes: new Set([selected, ...links.flatMap((l) => [l.from, l.to])]), links: new Set(links.map((l) => l.id)) };
  }

  #drawSpace() {
    const s = this.#state, { nodes, links } = this.#seen, hidden = this.#home.nodes.length - nodes.length;
    this.#$("count").textContent = `${plural(nodes.length, "item")}, ${plural(links.length, "link")}${hidden > 0 ? `, ${hidden} hidden` : ""}`;
    this.#drawLegend(nodes);
    this.#space?.show({ graph: this.#seen, mode: s.mode, by: s.by, selected: s.selected, lit: this.#lit(), colors: this.#colors, colorOf: this.#groups.colorOf, groups: this.#groups.list, groupOf: this.#groups.of, room: () => this.#room() });
  }

  #drawCards() {
    const s = this.#state, home = this.#home, focus = home.byId.get(s.focus);
    if (focus === undefined) {
      this.#$("cards").hidden = true;
      this.#$("count").textContent = "";
      this.#drawLegend([]);
      return this.#say("<h3>Nothing is linked yet</h3>Once things in Housedex are linked, this shows one of them with everything that belongs to it.");
    }
    // One thing always shows the files and pages behind it: they are what belongs to it (FEAT-091).
    const seen = visible(home, { ...s.filter, sources: true }, new Set([s.focus]));
    const nodes = new Set(seen.nodes.map((n) => n.id)), links = new Set(seen.links.map((l) => l.id));
    const { steps, left } = s.way ? { steps: new Map(s.way.ids.map((id, i) => [id, i])), left: 0 } : around(home, s.focus, Number(s.depth), (n, l) => nodes.has(n.id) && links.has(l.id));
    // One step away: only the links of the item itself, so that the drawing stays calm.
    const shown = s.way ? s.way.links : home.links.filter((l) => steps.has(l.from) && steps.has(l.to) && links.has(l.id) && (s.depth !== "1" || l.from === s.focus || l.to === s.focus));
    const n = steps.size - 1;
    this.#$("count").textContent = s.way ? `${plural(steps.size, "item")} on the way` : n === 0 ? `Nothing shows around ${focus.title} with these filters` : `${focus.title} and ${plural(n, "item")} around it${left > 0 ? `, ${left} more in its details or the list` : ""}`;
    this.#drawLegend([...steps.keys()].map((id) => home.byId.get(id)));
    if (this.#cards === undefined) {
      this.#say("Loading the drawing");
      this.#cardsLoading ??= import("./cards.js")
        .then(({ cards }) => cards(this.#$("cards"), { select: (id) => this.#select(id) }))
        .then((made) => {
          if (!this.#started) return made.destroy();
          this.#cards = made;
          this.#say("");
          this.#update();
        })
        .catch((e) => (console.error("Housedex graph:", e), this.#started && this.#noDrawing()));
      return;
    }
    this.#cards.show({ home, focus: s.way ? s.way.ids[0] : s.focus, steps, links: shown, selected: s.selected, small: this.#small, colorOf: this.#groups.colorOf, room: () => this.#room() });
  }

  #row(n, about, attribute) {
    return `<button class="link" data-${attribute}="${esc(n.id)}" style="--c:${this.#groups.colorOf(n)}"><i class="${n.shape}">${svg(n.icon)}</i><span><b>${esc(n.title)}</b><small>${esc(about)}</small></span></button>`;
  }

  #roomOf(n) {
    return n.shape !== "room" && n.rooms.size === 1 ? this.#home.rooms.find((r) => n.rooms.has(r.id)).title : "";
  }

  #drawList() {
    const all = [...this.#seen.nodes].sort((a, b) => a.title.localeCompare(b.title)), rest = all.length - LONGEST_LIST;
    this.#$("list").innerHTML = all.slice(0, LONGEST_LIST).map((n) => this.#row(n, [n.label, this.#roomOf(n), n.links.length > 0 ? plural(n.links.length, "link") : "not linked yet", n.proposed ? "suggested" : ""].filter(Boolean).join(", "), "item")).join("") + (rest > 0 ? `<p>${rest} more. Filter or search to find them.</p>` : "");
  }

  #drawLegend(nodes) {
    const used = new Set(nodes.map(this.#groups.of));
    this.#$("legend").innerHTML = this.#groups.list.filter((g) => used.has(g.id)).map((g) => `<li><i style="--c:${g.color}"></i>${esc(g.title)}</li>`).join("") + (nodes.some((n) => n.proposed) ? `<li><i class="dash"></i>Suggested</li>` : "");
  }

  #drawFilters() {
    const o = choices(this.#home), s = this.#state, f = s.filter, box = this.#$("choices");
    const colors = new Map(this.#groups.list.map((g) => [g.id, g.color]));
    const rows = (key) => o[key].map((x) => `<button class="row${f[key].length > 0 && !f[key].includes(x.id) ? " off" : ""}" style="--c:${colors.get(x.id) ?? "var(--edge)"}" data-pick="${key}" data-id="${esc(x.id)}" aria-pressed="${f[key].includes(x.id)}"><i class="dot"></i><span>${esc(x.label)}</span><small>${x.count}</small></button>`).join("");
    const chips = (key) => `<div class="chips">${o[key].map((x) => `<button data-pick="${key}" data-id="${esc(x.id)}" aria-pressed="${f[key].includes(x.id)}">${esc(x.label)}</button>`).join("")}</div>`;
    const flip = (key, label, n) => (n === 0 ? "" : `<button class="row switch" role="switch" aria-checked="${f[key]}" data-flip="${key}"><span>${label}</span><small>${n}</small><i></i></button>`);
    const part = (title, key, draw) => (o[key].length < 2 && f[key].length === 0 ? "" : `<h2>${title}${f[key].length > 0 ? `<button data-all="${key}">All</button>` : ""}</h2>${draw(key)}`);
    const domains = part("Domain", "domains", rows), rooms = part("Room", "rooms", s.by === "room" ? rows : chips);
    const more = flip("proposed", "Suggested by the assistant", o.proposed) + flip("sources", "Files and pages behind things", o.sources) + (o.domains.length > 1 ? flip("loose", "Not linked yet", o.loose) : "");
    // The choices are drawn again after each pick, so the keyboard goes back to where it was.
    const at = this.shadowRoot.activeElement?.closest?.("[data-pick],[data-flip]");
    const mark = at && (at.dataset.flip ? `[data-flip="${at.dataset.flip}"]` : `[data-pick="${at.dataset.pick}"][data-id="${CSS.escape(at.dataset.id)}"]`);
    box.innerHTML = (s.by === "room" ? rooms + domains : domains + rooms) + part("Kind of thing", "types", chips) + part("Kind of link", "links", chips) + (more ? `<h2>Also show</h2>${more}` : "") + `<button class="plain reset" data-do="reset" ${same(f, START) ? "disabled" : ""}>Show everything</button>`;
    if (mark) box.querySelector(mark)?.focus();
    const n = f.domains.length + f.rooms.length + f.types.length + f.links.length;
    this.#$("open").innerHTML = svg("filter") + (n > 0 ? `Filters (${n})` : "Filters");
  }

  #drawPanel() {
    const s = this.#state, home = this.#home, p = this.#$("panel"), n = s.selected && home.byId.get(s.selected);
    p.hidden = (!n && s.form === null) || (this.#small && s.picking !== null);
    if (p.hidden) return;
    if (s.form !== null) return this.#drawForm(p);
    const by = new Map();
    for (const l of n.links) by.set(wordsOf(l, n.id), [...(by.get(wordsOf(l, n.id)) ?? []), l]);
    const domain = home.domains.find((d) => d.id === n.domain)?.title ?? "", edit = this.#canEdit && !n.proposed;
    // Settings pages of Home Assistant open for administrators only.
    const open = n.link === undefined || (n.link.page !== undefined && this.#hass.user?.is_admin !== true) ? "" : n.link.page === undefined ? `<a class="main" href="${esc(n.link.href)}" target="_blank" rel="noopener noreferrer">${svg("open")}Open</a>` : `<button class="main" data-do="page">${svg("open")}Open in Home Assistant</button>`;
    const middle = s.view === "one" && s.focus === n.id && !s.way;
    const linked = n.links.length === 0 ? "" : `${middle ? `<button class="plain" data-do="inspace">${svg("turn")}In the whole home</button>` : `<button class="${open ? "plain" : "main"}" data-do="cards">${svg("cards")}Show as cards</button>`}<button class="plain" data-do="pick">${svg("path")}How is it linked to…</button>`;
    const make = edit && n.kind === "source" && !hasThing(home, n) ? `<button class="${open ? "plain" : "main"}" data-do="make">${svg("plus")}Make this a thing</button>` : "";
    const change = edit && n.kind !== "note" ? `${make}<button class="plain" data-do="link">${svg("path")}Link to…</button>${n.kind === "entity" ? `<button class="plain" data-do="rename">${svg("rename")}Rename</button><button class="plain" data-do="remove">${svg("remove")}Remove</button>` : ""}` : "";
    const decide = (id, what) => (this.#item(id) === undefined ? "" : `<button class="icon yes" data-yes="${esc(id)}" aria-label="Accept ${esc(what)}">${svg("check")}</button><button class="icon" data-no="${esc(id)}" aria-label="Reject ${esc(what)}">${svg("close")}</button>`);
    const row = (l) => {
      const x = other(home, l, n.id), off = l.proposed ? decide(`edge:${l.id}`, `the link to ${x.title}`) : edit && l.type !== "DESCRIBES" ? `<button class="icon" data-unlink="${esc(l.id)}" aria-label="Remove the link to ${esc(x.title)}">${svg("close")}</button>` : "";
      return `<div class="line">${this.#row(x, x.label + (l.proposed || x.proposed ? ", suggested" : ""), "go")}${off}</div>`;
    };
    const node = n.proposed ? decide(`node:${n.id}`, n.title) : "";
    p.innerHTML = `<div class="top"><button class="icon" data-do="back" aria-label="Back" ${s.trail.length === 0 ? "hidden" : ""}>${svg("back")}</button><span></span><button class="icon" data-do="close" aria-label="Close the details">${svg("close")}</button></div>
      <div class="who" style="--c:${this.#groups.colorOf(n)}"><i class="${n.shape}">${svg(n.icon)}</i><div><h3>${esc(n.title)}</h3><p>${[n.label, this.#roomOf(n), domain].filter((x, i, a) => x && a.indexOf(x) === i).map(esc).join(", ")}</p></div></div>
      ${n.proposed ? `<div class="note"><span>This is a suggestion. It does not count until ${this.#canEdit ? "you accept it" : "an administrator accepts it"}.</span>${node}</div>` : ""}
      ${n.links.length === 0 ? `<p class="about">Nothing in Housedex is linked to this yet.</p>` : ""}
      ${n.link === undefined && n.path !== undefined ? `<p class="about">Kept at ${esc(n.path)}</p>` : ""}
      ${open || make ? `<div class="acts">${open}${make}</div>` : ""}${linked ? `<div class="acts">${linked}</div>` : ""}
      ${[...by].map(([words, links]) => `<h2>${esc(words[0].toUpperCase() + words.slice(1))}</h2>${links.map(row).join("")}`).join("")}
      ${change ? `<div class="acts change">${change.replace(make, "")}</div>` : ""}`;
  }

  // -------------------------------------------------------------- changing it (FEAT-091)

  #drawForm(p) {
    const f = this.#state.form, home = this.#home, n = f.id && home.byId.get(f.id), t = (x) => `<b>${esc(x)}</b>`;
    const chips = (key, list) => `<div class="chips">${list.map(([v, label]) => `<button type="button" data-set="${key}" data-value="${esc(v)}" aria-pressed="${String(f[key]) === String(v)}">${esc(label)}</button>`).join("")}</div>`;
    const field = `<label>Name<input data-field="title" value="${esc(f.title ?? "")}" maxlength="200" autocomplete="off" required></label>`;
    let head, body, go;
    if (f.kind === "thing") {
      const same = f.title.trim() && twin(home, f.type, f.title), rooms = canBeIn(home, f.type) ? roomsFor(home) : [];
      head = n ? "Make this a thing" : "Add a thing";
      body = `${n ? `<p class="about">It gets a link to ${t(n.title)}.</p>` : ""}${field}<h2>What is it?</h2>${chips("type", home.types.map((x) => [x.name, x.label]))}
        ${rooms.length > 0 ? `<label>Where is it?<select data-field="place"><option value="">I'll say later</option>${rooms.map((r) => `<option value="${esc(r.id)}" ${r.id === f.place ? "selected" : ""}>${esc(r.title)}</option>`).join("")}</select></label>` : ""}
        <div id="twin">${same ? this.#twin(same, n) : ""}</div>`;
      go = "Add";
    } else if (f.kind === "link" && !f.to) {
      head = `Link ${t(n.title)} to…`;
      body = `<input type="search" data-field="find" value="${esc(f.find)}" placeholder="Find a thing, file or page" aria-label="Find a thing, file or page" autocomplete="off"><div id="found">${this.#found()}</div>`;
    } else if (f.kind === "link") {
      const to = home.byId.get(f.to), ways = waysToLink(home, n, to), way = ways[f.way];
      head = "How are they linked?";
      body = `<p class="about">${t(n.title)} ${ways.length > 1 ? "…" : esc(ways[0]?.words ?? "")} ${t(to.title)}</p>${ways.length > 1 ? chips("way", ways.map((w, i) => [i, w.words])) : ""}${way?.replaces ? `<p class="note">This replaces the link to ${t(way.replaces)}.</p>` : ""}`;
      go = "Link";
    } else if (f.kind === "rename") {
      head = "Rename";
      body = field;
      go = "Save";
    } else if (f.kind === "remove") {
      head = `Remove ${t(n.title)}?`;
      body = `<p class="about">It goes out of the graph${n.links.length > 0 ? `, with its ${plural(n.links.length, "link")}` : ""}. The files, pages and devices themselves stay where they are.</p>`;
      go = "Remove";
    } else {
      const l = home.links.find((x) => x.id === f.link), x = other(home, l, n.id);
      head = "Remove this link?";
      body = `<p class="about">${t(n.title)} ${esc(wordsOf(l, n.id))} ${t(x.title)}. Both stay in the graph.</p>`;
      go = "Remove link";
    }
    p.innerHTML = `<form><div class="top"><h3>${head}</h3><button type="button" class="icon" data-do="cancel" aria-label="Cancel">${svg("close")}</button></div>${body}
      ${f.error ? `<p class="note bad" role="alert">${esc(f.error)}</p>` : ""}
      <div class="acts"><button type="button" class="plain" data-do="cancel">Cancel</button>${go ? `<button class="main">${go}</button>` : ""}</div></form>`;
  }

  #twin(same, n) {
    return `<div class="note"><span>${esc(same.title)} is there already.</span>${n && waysToLink(this.#home, n, same).length > 0 ? `<button type="button" class="plain" data-to="${esc(same.id)}">Link to it</button>` : ""}</div>`;
  }

  #found() {
    const f = this.#state.form, hits = linkable(this.#home, this.#home.byId.get(f.id), f.find);
    if (hits.length === 0) return `<p class="about">${f.find.trim() ? "Nothing that it can be linked to has this name." : "There is nothing to link it to yet. Add a thing first."}</p>`;
    return hits.slice(0, MOST_HITS).map((n) => this.#row(n, [n.label, this.#roomOf(n)].filter(Boolean).join(", "), "to")).join("") + (hits.length > MOST_HITS ? `<p class="about">${hits.length - MOST_HITS} more. Type to narrow it down.</p>` : "");
  }

  #form(form) {
    Object.assign(this.#state, { form, picking: null, way: null });
    if (this.#small) this.#state.open = false;
    this.#update();
    this.#$("panel").scrollTop = 0;
    // On a phone the keyboard would cover half of the form at once.
    if (!this.#small) this.#$("panel").querySelector("input")?.focus();
  }

  /** The other end of a new link. The first way that fits is chosen. */
  #to(id) {
    this.#form({ ...this.#state.form, kind: "link", to: id, way: 0, error: undefined });
  }

  /** Asks Home Assistant for one or more changes, reads the graph again and says what was done. */
  async #change(work, done) {
    if (this.#busy) return;
    const s = this.#state, all = this.shadowRoot.querySelector(".all");
    this.#busy = true;
    all.classList.add("busy");
    let select, error;
    try {
      select = await work((type, message) => this.#hass.callWS({ type: `housedex/${type}`, ...message }));
    } catch (e) {
      error = e?.message ?? "That did not work.";
    }
    // A read that began before the change does not have it.
    await this.#loading;
    await this.#load();
    this.#busy = false;
    all.classList.remove("busy");
    if (!this.#started || this.#home === undefined) return;
    s.sure = null;
    if (error !== undefined) {
      if (s.form) s.form.error = error;
      else this.#toast(error);
    } else {
      s.form = null;
      if (select !== undefined && this.#home.byId.has(select)) Object.assign(s, { selected: select, trail: [] });
      this.#toast(typeof done === "function" ? done() : done);
    }
    this.#update(true);
    if (error === undefined) this.#$("panel").scrollTop = 0;
    if (select !== undefined && s.view === "home") setTimeout(() => this.#space?.goTo(select), 500);
  }

  #submit() {
    const f = this.#state.form, home = this.#home;
    if (f.kind === "thing") {
      const title = f.title.trim();
      if (title === "") return;
      const room = canBeIn(home, f.type) ? roomsFor(home).find((r) => r.id === f.place) : undefined;
      return this.#change(async (send) => {
        // A room that only Home Assistant knows becomes a place of the graph first.
        const place = room?.area ? (await send("add", { thing_type: "Place", title: room.title, source: room.area })).id : room?.id;
        return (await send("add", { thing_type: f.type, title, ...(f.id ? { source: f.id } : {}), ...(place ? { place } : {}) })).id;
      }, `${title} is added`);
    }
    if (f.kind === "link" && f.to) {
      const way = waysToLink(home, home.byId.get(f.id), home.byId.get(f.to))[f.way];
      return way && this.#change((send) => send("link", { from: way.from, relation: way.type, to: way.to }).then(() => undefined), "Linked");
    }
    if (f.kind === "rename" && f.title.trim() !== "") return this.#change((send) => send("rename", { thing: f.id, title: f.title.trim() }).then(() => undefined), "Renamed");
    if (f.kind === "remove") return this.#change((send) => send("remove", { thing: f.id }).then(() => undefined), "Removed");
    if (f.kind === "unlink") return this.#change((send) => send("unlink", { link: f.link }).then(() => undefined), "The link is removed");
  }

  #item(id) {
    return this.#waiting.groups.flatMap((g) => g.items).find((i) => i.id === id);
  }

  #decide(items, accept) {
    if (accept && items[0].kind === "text") return this.#acceptText(items[0]);
    const ids = together(items, accept);
    this.#change(async (send) => {
      const { skipped } = await send("decide", { accept, ids });
      if (skipped > 0) throw new Error(`${plural(skipped, "suggestion")} had already changed. Look at the list again.`);
    }, `${plural(ids.length, "suggestion")} ${accept ? "accepted" : "rejected"}`);
  }

  #acceptText({ id }) {
    let done = "The text is changed";
    this.#change(async (send) => {
      const { status, reason } = await send("accept_text", { text: id });
      if (status === "rework") throw new Error(`Nothing was written. ${reason ?? "The text changed after this was suggested."}`);
      if (status === "accepted") done = "Accepted. An agent still has to change the page";
    }, () => done);
  }

  /** A change to a text: what it says now and what it would say, with the changed words marked. */
  #textChange(x, part) {
    const words = (spans, mark) => spans.map((s) => (s.changed ? `<${mark}>${esc(s.text)}</${mark}>` : esc(s.text))).join("");
    const passage = (label, spans, mark) => (spans === undefined ? "" : `<div><h4>${label}</h4><p class="passage">${words(spans, mark)}</p></div>`);
    const day = (at) => new Date(at).toLocaleDateString(this.#hass.locale?.language, { dateStyle: "medium" });
    const place = x.href ? `<a href="${esc(x.href)}" target="_blank" rel="noopener noreferrer">${esc(x.about)}</a>` : esc(x.about);
    return `<article class="text"><p>${esc(x.does)} ${x.parts.map(part).join(" ")}</p><small>${[place, esc(x.why)].filter(Boolean).join(". ")}</small>
      <div class="passages">${passage("Text now", x.before, "del")}${passage("New text", x.after, "ins")}</div>
      ${x.behind.length > 0 ? `<h4>Because of</h4><ul>${x.behind.map((b) => `<li>${esc(b.text)}${b.at ? ` <small>${esc(day(b.at))}</small>` : ""}</li>`).join("")}</ul>` : ""}
      <div class="end"><small>${esc(x.says)}</small><div class="acts">${x.canAccept ? `<button class="plain yes" data-yes="${esc(x.id)}">${svg("check")}Accept</button>` : ""}<button class="plain" data-no="${esc(x.id)}">${svg("close")}Reject</button></div></div></article>`;
  }

  #drawReview() {
    const { groups } = this.#waiting, { sure } = this.#state, box = this.#$("review"), part = (x) => (typeof x === "string" ? esc(x) : x.id && this.#home.byId.has(x.id) ? `<button class="name" data-item="${esc(x.id)}">${esc(x.title)}</button>` : `<b>${esc(x.title)}</b>`);
    let room = LONGEST_LIST;
    const at = box.scrollTop;
    box.innerHTML = groups.length === 0 ? `<div class="none"><h3>Nothing to approve</h3><p>Suggestions from your assistant and your connected apps show up here.</p></div>` : `<p class="about">Nothing here counts until you accept it. What you reject is not suggested again.</p>${groups.map((g, i) => {
      const shown = g.items.slice(0, Math.max(room, 0)), n = g.items.length;
      room -= shown.length;
      const all = sure?.group === i
        ? `<span class="ask">${sure.accept ? "Accept" : "Reject"} all ${n}?</span><button class="main" data-sure="${i}">Yes, ${sure.accept ? "accept" : "reject"}</button><button class="plain" data-do="unsure">No</button>`
        : `<button class="plain" data-all-yes="${i}">Accept all</button><button class="plain" data-all-no="${i}">Reject all</button>`;
      return `<section><div class="group"><div><h3>${esc(g.title)}</h3><p>${esc([plural(n, "suggestion"), g.why].filter(Boolean).join(". "))}</p></div>${n > 1 && !g.single ? `<div class="acts">${all}</div>` : ""}</div>${shown.map((x) => x.kind === "text" ? this.#textChange(x, part) : `<div class="wait"><div><p>${x.does ? `${esc(x.does)} ` : ""}${x.parts.map(part).join(" ")}</p><small>${esc([x.about, x.why, x.needs.length > 0 ? `Accepting it also adds ${x.parts.filter((y) => x.needs.includes(`node:${y.id}`)).map((y) => y.title).join(" and ")}` : ""].filter(Boolean).join(". "))}</small></div><div class="acts"><button class="plain yes" data-yes="${esc(x.id)}">${svg("check")}Accept</button><button class="plain" data-no="${esc(x.id)}">${svg("close")}Reject</button></div></div>`).join("")}${shown.length < n ? `<p class="about">${n - shown.length} more show here once you have decided these.</p>` : ""}</section>`;
    }).join("")}`;
    box.scrollTop = at;
    this.#$("count").textContent = "";
    this.#drawLegend([]);
  }

  #toast(text) {
    const box = this.#$("toast");
    box.textContent = text;
    box.hidden = false;
    clearTimeout(this.#toasting);
    this.#toasting = setTimeout(() => (box.hidden = true), 4000);
  }

  #drawBanner() {
    const { picking, way, view } = this.#state, b = this.#$("banner"), t = (id) => esc(this.#home.byId.get(id).title);
    b.hidden = picking === null && way === null;
    if (picking !== null) b.innerHTML = `<span>Pick another thing to see how ${t(picking)} is linked to it</span><button data-do="done">Stop</button>`;
    else if (way) b.innerHTML = `<span>${t(way.ids[0])} to ${t(way.ids.at(-1))}: ${plural(way.links.length, "step")}</span>${view === "home" ? `<button data-do="waycards">As cards</button>` : ""}<button data-do="done">Done</button>`;
  }

  #drawTools() {
    const { view, mode } = this.#state, t = (act, icon, label, extra = "") => `<button data-do="${act}" aria-label="${label}" title="${label}" ${extra}>${svg(icon)}</button>`;
    this.#$("tools").innerHTML = (view === "home" && mode !== "flat" ? t("turn", "turn", "Turn slowly", `aria-pressed="${this.#turning}"`) : "") + t("out", "minus", "Zoom out") + t("in", "plus", "Zoom in") + t("fit", "fit", "Fit everything");
  }

  // -------------------------------------------------------------- what the user does

  get #drawing() {
    return this.#state.view === "one" ? this.#cards : this.#space;
  }
  #refit() {
    setTimeout(() => this.#drawing?.fit(), 20);
  }

  #hover(id, [x, y]) {
    const tip = this.#$("tip"), n = id && this.#home?.byId.get(id);
    this.#$("space").style.cursor = n ? "pointer" : "";
    tip.hidden = !n || this.#small;
    if (!n) return;
    const box = this.#$("stage").getBoundingClientRect();
    tip.innerHTML = `${esc(n.title)}<small>${esc(n.label)}${n.links.length > 0 ? `, ${plural(n.links.length, "link")}` : ""}</small>`;
    tip.style.left = `${Math.min(x - box.left + 14, box.width - 200)}px`;
    tip.style.top = `${y - box.top + 14}px`;
  }

  #select(id, { back = false, fly = false } = {}) {
    const s = this.#state;
    this.#$("tip").hidden = true;
    if (s.picking !== null) {
      if (!id || id === s.picking) return;
      const way = wayBetween(this.#home, s.picking, id);
      if (way === null) return void (this.#$("banner").firstElementChild.textContent = `Nothing links ${this.#home.byId.get(s.picking).title} to ${this.#home.byId.get(id).title}. Pick another`);
      Object.assign(s, { picking: null, way, selected: this.#small ? null : s.selected });
      return this.#update(true);
    }
    if ((id === s.selected && s.form === null) || (s.way && id === null)) return;
    if (!back) s.trail = id && s.selected ? [...s.trail, s.selected] : [];
    s.selected = id;
    s.form = null;
    if (this.#small) s.open = false;
    const hidden = id !== null && !this.#seen.nodes.some((n) => n.id === id);
    this.#update(hidden || s.way !== null);
    if (id === null || s.view !== "home") return;
    // Bring it in sight when it was chosen from a list, or when a panel covers it.
    const x = this.#space?.at(id)?.x, under = x > this.clientWidth - 390 || x < this.#room().left + 20;
    if (fly || hidden || under || this.#small) setTimeout(() => this.#space?.goTo(id), hidden ? 500 : 0);
  }

  #focus(id) {
    const s = this.#state;
    Object.assign(s, { view: "one", focus: id, way: null, form: null, trail: s.selected && s.selected !== id ? [...s.trail, s.selected] : s.trail, selected: this.#small ? null : id });
    // The filters and the details together leave too little room for the cards on a laptop.
    if (this.clientWidth < 1300) s.open = false;
    this.#update(true);
    this.#refit();
  }

  #acts = {
    retry: () => this.#load(),
    filters: () => {
      const s = this.#state;
      s.open = !s.open;
      if (this.#small) s.selected = s.form = null;
      this.#update();
      if (!this.#small) this.#refit();
    },
    reset: () => this.#filter(START),
    close: () => this.#select(null),
    cancel: () => this.#form(this.#state.form.to ? { ...this.#state.form, to: undefined, error: undefined } : null),
    add: () => this.#thing(undefined),
    make: () => this.#thing(this.#home.byId.get(this.#state.selected)),
    link: () => this.#form({ kind: "link", id: this.#state.selected, find: "" }),
    rename: () => this.#form({ kind: "rename", id: this.#state.selected, title: this.#home.byId.get(this.#state.selected).title }),
    remove: () => this.#form({ kind: "remove", id: this.#state.selected }),
    unsure: () => this.#sure(null),
    back: () => {
      const id = this.#state.trail.pop();
      if (this.#state.view === "one" && !this.#state.way) this.#state.focus = id;
      this.#select(id, { back: true, fly: true });
    },
    page: () => {
      // A page of Home Assistant opens in place, as its own links do.
      history.pushState(null, "", this.#home.byId.get(this.#state.selected).link.href);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    },
    cards: () => this.#focus(this.#state.selected),
    inspace: () => {
      this.#state.view = "home";
      this.#update();
      setTimeout(() => this.#space?.goTo(this.#state.selected), 100);
    },
    pick: () => {
      Object.assign(this.#state, { picking: this.#state.selected, way: null, view: "home" });
      this.#update(true);
    },
    waycards: () => {
      Object.assign(this.#state, { view: "one", selected: null });
      this.#update(true);
    },
    done: () => {
      Object.assign(this.#state, { picking: null, way: null });
      this.#update(true);
    },
    turn: () => {
      this.#turning = this.#space?.turn() ?? false;
      this.#drawTools();
    },
    in: () => this.#drawing?.zoom(0.75),
    out: () => this.#drawing?.zoom(1.33),
    fit: () => this.#drawing?.fit(),
  };

  #sure(sure) {
    this.#state.sure = sure;
    this.#update();
  }

  #thing(n) {
    const type = typeFor(this.#home, n), rooms = n ? [...n.rooms] : this.#state.filter.rooms;
    this.#form({ kind: "thing", id: n?.id, title: n ? nameFrom(n.title) : "", type, place: rooms.length === 1 ? rooms[0] : "" });
  }

  #filter(filter) {
    this.#state.filter = filter;
    this.#update(true);
  }

  #setView(key, value) {
    const s = this.#state;
    if (key === "view") {
      if (value === "one" && s.selected && this.#home.byId.get(s.selected).links.length > 0) s.focus = s.selected;
      s.picking = s.form = s.sure = null;
      if (value !== "one") s.way = null;
      if (this.#small || value === "review") s.selected = null;
      if (this.#space !== undefined) this.#say("");
    }
    if (this.#turning && (key === "view" || value === "flat")) this.#turning = this.#space.turn();
    s[key] = value;
    this.#update(key === "view");
    if (key === "view") this.#refit();
  }

  #take(id) {
    this.#$("search").value = "";
    this.#drawHits();
    const { view, picking } = this.#state;
    if (view === "one" && picking === null && this.#home.byId.get(id).links.length > 0) this.#focus(id);
    else this.#select(id, { fly: true });
  }

  #drawHits() {
    const words = this.#$("search").value, box = this.#$("hits"), hits = find(this.#home, words);
    box.hidden = words.trim() === "";
    box.innerHTML = hits.length === 0 ? "<li><small>Nothing found</small></li>" : hits.slice(0, MOST_HITS).map((n, i) => `<li aria-selected="${i === this.#hit}"><button data-hit="${esc(n.id)}">${esc(n.title)}<small>${esc([n.label, this.#roomOf(n)].filter(Boolean).join(", "))}</small></button></li>`).join("") + (hits.length > MOST_HITS ? `<li><small>${hits.length - MOST_HITS} more. Type more to narrow it down.</small></li>` : "");
  }

  #listen(all) {
    all.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b === null || this.#busy) return;
      const d = b.dataset, f = this.#state.filter;
      if (d.do === "retry") this.#acts.retry();
      else if (this.#home === undefined) return;
      else if (d.do) this.#acts[d.do]();
      else if (d.set) this.#form({ ...this.#state.form, [d.set]: d.set === "way" ? Number(d.value) : d.value, error: undefined });
      else if (d.to) this.#to(d.to);
      else if (d.unlink) this.#form({ kind: "unlink", id: this.#state.selected, link: d.unlink });
      else if (d.yes) this.#decide([this.#item(d.yes)], true);
      else if (d.no) this.#decide([this.#item(d.no)], false);
      else if (d.allYes || d.allNo) this.#sure({ group: Number(d.allYes ?? d.allNo), accept: d.allYes !== undefined });
      else if (d.sure) this.#decide(this.#waiting.groups[d.sure].items, this.#state.sure.accept);
      else if (d.v) this.#setView(b.parentElement.id, d.v);
      else if (d.quick) {
        Object.assign(this.#state, { way: null, selected: null });
        this.#filter(quickFilters(this.#home)[d.quick].filter);
      } else if (d.pick) this.#filter({ ...f, [d.pick]: f[d.pick].includes(d.id) ? f[d.pick].filter((x) => x !== d.id) : [...f[d.pick], d.id] });
      else if (d.all) this.#filter({ ...f, [d.all]: [] });
      else if (d.flip) this.#filter({ ...f, [d.flip]: !f[d.flip] });
      else if (d.hit) this.#take(d.hit);
      else if (d.item) this.#select(d.item);
      else if (d.go) {
        if (this.#state.view === "one" && !this.#state.way && !this.#small) this.#focus(d.go);
        else this.#select(d.go, { fly: true });
      }
    });
    const panel = this.#$("panel");
    panel.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!this.#busy) this.#submit();
    });
    panel.addEventListener("input", (e) => {
      const f = this.#state.form, { field } = e.target.dataset;
      if (f === null || !field) return;
      f[field] = e.target.value;
      if (field === "find") this.#$("found").innerHTML = this.#found();
      if (field === "title" && f.kind === "thing") {
        const same = f.title.trim() && twin(this.#home, f.type, f.title);
        this.#$("twin").innerHTML = same ? this.#twin(same, f.id && this.#home.byId.get(f.id)) : "";
      }
    });
    const search = this.#$("search");
    search.addEventListener("input", () => {
      this.#hit = 0;
      if (this.#home !== undefined) this.#drawHits();
    });
    all.addEventListener("keydown", (e) => {
      if (this.#home === undefined) return;
      if (e.target !== search) {
        if (e.target.dataset.field) e.stopPropagation();
        if (e.key === "Escape" && this.#state.form !== null) this.#acts.cancel();
        else if (e.key === "Escape") this.#state.picking !== null || this.#state.way ? this.#acts.done() : this.#select(null);
        return;
      }
      // Home Assistant has shortcuts of its own on single letters.
      e.stopPropagation();
      const hits = find(this.#home, search.value).slice(0, MOST_HITS), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (e.key === "Enter" && hits[this.#hit]) this.#take(hits[this.#hit].id);
      else if (e.key === "Escape") search.value = "";
      else if (step && hits.length > 0) {
        e.preventDefault();
        this.#hit = (this.#hit + step + hits.length) % hits.length;
      } else return;
      this.#drawHits();
    });
  }
}

if (customElements.get("housedex-graph-card") === undefined) {
  customElements.define("housedex-graph-card", HousedexGraphCard);
  window.customCards ??= [];
  window.customCards.push({ type: "housedex-graph-card", name: "Housedex graph", description: "Housedex's graph, for a tab of its own" });
}
