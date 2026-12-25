// The graph card (FEAT-084, FEAT-085): fills a dashboard tab with the Life Hub's graph. It asks Home Assistant,
// never the Life Hub, and it changes nothing. The drawing libraries load when the card first shows.
import { around, buildHome, choices, find, groupsOf, mostLinked, NOT_LINKED, other, quickFilters, START, visible, wayBetween, wordsOf } from "./graph.js";
import { ICONS } from "./icons.js";
import { STYLE } from "./style.js";

const NARROW = 760;
const LONGEST_LIST = 200;
const MOST_HITS = 8;
const LOOSE_NOTE = "By room, as in Home Assistant. These are not links in the Life Hub.";

/** Names come from outside, so every text goes through this before it joins the page. */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const svg = (icon) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon] ?? ICONS.thing}"/></svg>`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

const seg = (id, label, soft, buttons) => `<div class="seg ${soft ? "soft" : ""}" id="${id}" role="group" aria-label="${label}">${buttons.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join("")}</div>`;
const FRAME = `
<div class="all">
  <header>
    ${seg("view", "View", false, [["home", "Whole home"], ["one", "One thing"], ["list", "List"]])}
    ${seg("mode", "Layout", true, [["space", "3D"], ["layers", "Layers"], ["flat", "Flat"]])}
    ${seg("depth", "How far to look", true, [["1", "1 step"], ["2", "2 steps"], ["3", "3 steps"]])}
    ${seg("by", "Group by", true, [["domain", "By domain"], ["room", "By room"]])}
  </header>
  <main id="stage">
    <div id="space" role="img" aria-label="The whole home as a graph. The list shows the same things as text."></div>
    <div id="labels" aria-hidden="true"></div>
    <div id="cards"></div>
    <div id="list"></div>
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
  </main>
</div>`;

class LifeHubGraphCard extends HTMLElement {
  #hass;
  #home;
  #loading = false;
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
  #state = { view: "home", mode: undefined, by: "room", depth: "1", filter: START, selected: null, focus: null, trail: [], open: undefined, picking: null, way: null };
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

  async #load() {
    if (this.#loading) return;
    this.#loading = true;
    let home;
    try {
      home = buildHome(await this.#hass.callWS({ type: "lifehub/graph" }), { areas: this.#hass.areas, devices: this.#hass.devices });
    } catch (e) {
      const why = e?.code === "unknown_command" ? "Home Assistant has not loaded the Life Hub component." : (e?.message ?? "The graph could not be read.");
      this.#home = undefined;
      this.#say(`<h3>The graph can't be shown</h3>${esc(why)}<br><button class="main" data-do="retry">Try again</button>`);
      return;
    } finally {
      this.#loading = false;
    }
    if (!this.#started) return;
    const s = this.#state, was = this.#home;
    // Nothing new, such as after a look at another browser tab: the drawing stays as it is.
    if (was !== undefined && same([home.nodes.map((n) => [n.id, n.title, n.proposed, [...n.rooms]]), home.links], [was.nodes.map((n) => [n.id, n.title, n.proposed, [...n.rooms]]), was.links])) return;
    this.#home = home;
    if (home.nodes.length === 0) return void this.#say("<h3>Nothing here yet</h3>The Life Hub holds no items.");
    this.#say(this.#space === undefined ? "Loading the drawing" : "");
    if (!home.byId.has(s.selected)) s.selected = null;
    if (!home.byId.has(s.focus)) s.focus = mostLinked(home)?.id ?? null;
    s.trail = s.trail.filter((id) => home.byId.has(id));
    s.way = s.picking = null;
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
      console.error("Life Hub graph:", e);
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
    const $ = (id) => this.#$(id), whole = s.view === "home", one = s.view === "one", list = s.view === "list";
    for (const id of ["view", "mode", "by", "depth"]) for (const b of $(id).children) b.setAttribute("aria-pressed", String(b.dataset.v === s[id]));
    $("mode").hidden = !whole;
    $("depth").hidden = !one;
    $("by").hidden = list;
    $("space").hidden = $("labels").hidden = $("quick").hidden = !whole;
    $("cards").hidden = !one;
    $("list").hidden = !list;
    $("tools").hidden = list;
    $("stage").className = [s.open ? "" : "closed", s.selected ? "panel" : "", s.view].join(" ");
    $("quick").innerHTML = quickFilters(home).map((q, i) => `<button data-quick="${i}" aria-pressed="${same(q.filter, s.filter)}">${esc(q.title)}</button>`).join("");
    $("note").textContent = !whole ? "" : home.truncated ? "The graph is larger than the Life Hub sends at once. The best-linked items are shown." : s.by === "room" && (home.links.length === 0 || same(s.filter.domains, [NOT_LINKED])) ? LOOSE_NOTE : "";
    $("empty").hidden = this.#seen.nodes.length > 0 || one;
    this.#drawFilters();
    this.#drawPanel();
    this.#drawBanner();
    this.#drawTools();
    if (whole) this.#drawSpace();
    else if (one) this.#drawCards();
    else this.#drawList();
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
      return this.#say("<h3>Nothing is linked yet</h3>Once things in the Life Hub are linked, this shows one of them with everything that belongs to it.");
    }
    const nodes = new Set(this.#seen.nodes.map((n) => n.id)), links = new Set(this.#seen.links.map((l) => l.id));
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
        .catch((e) => (console.error("Life Hub graph:", e), this.#started && this.#noDrawing()));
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
    p.hidden = !n || (this.#small && s.picking !== null);
    if (!n) return;
    const by = Map.groupBy ? Map.groupBy(n.links, (l) => wordsOf(l, n.id)) : n.links.reduce((m, l) => m.set(wordsOf(l, n.id), [...(m.get(wordsOf(l, n.id)) ?? []), l]), new Map());
    const domain = home.domains.find((d) => d.id === n.domain)?.title ?? "";
    // Settings pages of Home Assistant open for administrators only.
    const open = n.link === undefined || (n.link.page !== undefined && this.#hass.user?.is_admin !== true) ? "" : n.link.page === undefined ? `<a class="main" href="${esc(n.link.href)}" target="_blank" rel="noopener noreferrer">${svg("open")}Open</a>` : `<button class="main" data-do="page">${svg("open")}Open in Home Assistant</button>`;
    const middle = s.view === "one" && s.focus === n.id && !s.way;
    const linked = n.links.length === 0 ? "" : `${middle ? `<button class="plain" data-do="inspace">${svg("turn")}In the whole home</button>` : `<button class="${open ? "plain" : "main"}" data-do="cards">${svg("cards")}Show as cards</button>`}<button class="plain" data-do="pick">${svg("path")}How is it linked to…</button>`;
    p.innerHTML = `<div class="top"><button class="icon" data-do="back" aria-label="Back" ${s.trail.length === 0 ? "hidden" : ""}>${svg("back")}</button><span></span><button class="icon" data-do="close" aria-label="Close the details">${svg("close")}</button></div>
      <div class="who" style="--c:${this.#groups.colorOf(n)}"><i class="${n.shape}">${svg(n.icon)}</i><div><h3>${esc(n.title)}</h3><p>${[n.label, this.#roomOf(n), domain].filter((x, i, a) => x && a.indexOf(x) === i).map(esc).join(", ")}</p></div></div>
      ${n.proposed ? `<p class="note">The assistant suggested this. It is not in effect until you approve it in the Life Hub.</p>` : ""}
      ${n.links.length === 0 ? `<p class="about">Nothing in the Life Hub is linked to this yet.</p>` : ""}
      ${n.link === undefined && n.path !== undefined ? `<p class="about">Kept at ${esc(n.path)}</p>` : ""}
      ${open ? `<div class="acts">${open}</div>` : ""}${linked ? `<div class="acts">${linked}</div>` : ""}
      ${[...by].map(([words, links]) => `<h2>${esc(words[0].toUpperCase() + words.slice(1))}</h2>${links.map((l) => { const x = other(home, l, n.id); return this.#row(x, x.label + (l.proposed || x.proposed ? ", suggested" : ""), "go"); }).join("")}`).join("")}`;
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
    if (id === s.selected || (s.way && id === null)) return;
    if (!back) s.trail = id && s.selected ? [...s.trail, s.selected] : [];
    s.selected = id;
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
    Object.assign(s, { view: "one", focus: id, way: null, trail: s.selected && s.selected !== id ? [...s.trail, s.selected] : s.trail, selected: this.#small ? null : id });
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
      if (this.#small) s.selected = null;
      this.#update();
      if (!this.#small) this.#refit();
    },
    reset: () => this.#filter(START),
    close: () => this.#select(null),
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

  #filter(filter) {
    this.#state.filter = filter;
    this.#update(true);
  }

  #setView(key, value) {
    const s = this.#state;
    if (key === "view") {
      if (value === "one" && s.selected && this.#home.byId.get(s.selected).links.length > 0) s.focus = s.selected;
      s.picking = null;
      if (value !== "one") s.way = null;
      if (this.#small) s.selected = null;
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
      if (b === null) return;
      const d = b.dataset, f = this.#state.filter;
      if (d.do === "retry") this.#acts.retry();
      else if (this.#home === undefined) return;
      else if (d.do) this.#acts[d.do]();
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
    const search = this.#$("search");
    search.addEventListener("input", () => {
      this.#hit = 0;
      if (this.#home !== undefined) this.#drawHits();
    });
    all.addEventListener("keydown", (e) => {
      if (this.#home === undefined) return;
      if (e.target !== search) {
        if (e.key === "Escape") this.#state.picking !== null || this.#state.way ? this.#acts.done() : this.#select(null);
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

if (customElements.get("lifehub-graph-card") === undefined) {
  customElements.define("lifehub-graph-card", LifeHubGraphCard);
  window.customCards ??= [];
  window.customCards.push({ type: "lifehub-graph-card", name: "Life Hub graph", description: "The Life Hub's graph, for a tab of its own" });
}
