// "One thing": an item and what belongs to it as cards, drawn by React Flow and placed by ELK.js (FEAT-085).
import { ICONS } from "./icons.js";
import { relation, wordsOf } from "./graph.js";

export async function cards(host, on) {
  const F = await import("./lib/flow.js");
  const h = F.createElement, elk = new F.ELK();
  const CARD = { w: 216, h: 62 };

  function Card({ data: d }) {
    return h("div", { className: `card${d.focus ? " focus" : ""}${d.dim ? " dim" : ""}${d.lit ? " lit" : ""}${d.proposed ? " proposed" : ""}`, style: { "--c": d.color }, title: d.title },
      h(F.Handle, { type: "target", position: F.Position.Left, isConnectable: false }),
      h("i", { className: d.shape }, h("svg", { viewBox: "0 0 24 24" }, h("path", { d: ICONS[d.icon] ?? ICONS.thing }))),
      h("span", null, d.word ? h("small", null, d.word) : null, h("b", null, d.title), h("em", null, d.meta)),
      h(F.Handle, { type: "source", position: d.tree ? F.Position.Bottom : F.Position.Right, isConnectable: false, style: d.tree ? { left: 22 } : undefined }));
  }

  function Line(p) {
    const [path, x, y] = p.data.tree ? F.getSmoothStepPath({ ...p, borderRadius: 12 }) : [p.data.path, p.data.at.x, p.data.at.y];
    return h("g", null,
      h(F.BaseEdge, { path, className: `${p.data.proposed ? "dashed" : ""} ${p.data.lit ? "lit" : p.data.dim ? "dim" : ""}` }),
      p.data.word ? h(F.EdgeLabelRenderer, null, h("div", { className: `word${p.data.lit ? " lit" : p.data.dim ? " dim" : ""}`, style: { transform: `translate(-50%,-50%) translate(${x}px,${y}px)` } }, p.data.word)) : null);
  }

  const nodeTypes = { card: Card }, edgeTypes = { line: Line };
  let set = () => {}, flow = null, now = null, hover = null, drawn = null, turnNo = 0;

  let ready;
  const drawing = new Promise((resolve) => (ready = resolve));

  function Draw() {
    const [view, change] = F.useState({ nodes: [], edges: [] });
    set = change;
    flow = F.useReactFlow();
    return h(F.ReactFlow, {
      nodes: view.nodes, edges: view.edges, nodeTypes, edgeTypes,
      onInit: ready, nodesDraggable: false, nodesConnectable: false, elementsSelectable: false, deleteKeyCode: null, minZoom: 0.25, maxZoom: 1.6, zoomOnDoubleClick: false,
      onNodeClick: (_e, n) => on.select(n.id), onPaneClick: () => on.select(null),
      onNodeMouseEnter: (_e, n) => ((hover = n.id), light()), onNodeMouseLeave: () => ((hover = null), light()),
    });
  }
  const root = F.createRoot(host);
  root.render(h(F.ReactFlowProvider, null, h(Draw)));
  await drawing;

  /** Straight pieces with round corners. */
  function rounded(p) {
    let d = `M${p[0].x},${p[0].y}`;
    for (let i = 1; i < p.length - 1; i += 1) {
      const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
      const toward = (q) => { const len = Math.hypot(q.x - b.x, q.y - b.y) || 1, r = Math.min(10, len / 2); return `${b.x + ((q.x - b.x) / len) * r},${b.y + ((q.y - b.y) / len) * r}`; };
      d += `L${toward(a)}Q${b.x},${b.y} ${toward(c)}`;
    }
    return `${d}L${p.at(-1).x},${p.at(-1).y}`;
  }

  /** On a phone: one column, each card indented under the one it hangs from. */
  function tree(steps, links, focus) {
    const kids = new Map(), seen = new Set([focus]), at = new Map(), used = [];
    let queue = [focus];
    while (queue.length > 0) {
      const id = queue.shift();
      for (const l of links.filter((l) => l.from === id || l.to === id)) {
        const to = l.from === id ? l.to : l.from;
        if (seen.has(to)) continue;
        seen.add(to);
        kids.set(id, [...(kids.get(id) ?? []), { to, l }]);
        queue.push(to);
      }
    }
    let y = 0;
    const width = Math.min(host.clientWidth - 32, 420);
    const put = (id, depth, link, from) => {
      at.set(id, { x: depth * 34, y, w: width - depth * 34, word: link ? wordsOf(link, from) : null });
      y += CARD.h + 18;
      for (const { to, l } of kids.get(id) ?? []) used.push({ l, from: id, to }), put(to, depth + 1, l, id);
    };
    put(focus, 0);
    return { at, used };
  }

  async function show(next) {
    now = next;
    const key = JSON.stringify([next.focus, [...next.steps.keys()], next.links.map((l) => l.id), next.small, next.small ? host.clientWidth : 0]);
    if (drawn?.key === key) return light();
    const turn = ++turnNo;
    let at, edges;
    if (next.small) {
      const t = tree(next.steps, next.links, next.focus);
      at = t.at;
      edges = t.used.map(({ l, from, to }) => ({ link: l, source: from, target: to, word: null }));
    } else {
      // Left: where it is, how it came into the house, what it is part of. Right: what belongs to it.
      edges = next.links.map((l) => {
        const { left: flip, out: word } = relation(l.type);
        return { link: l, source: flip ? l.to : l.from, target: flip ? l.from : l.to, word };
      });
      const out = await elk.layout({
        id: "root",
        layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.spacing.nodeNode": "20", "elk.layered.spacing.nodeNodeBetweenLayers": "38", "elk.edgeRouting": "ORTHOGONAL", "elk.layered.spacing.edgeNodeBetweenLayers": "18", "elk.spacing.edgeLabel": "0", "elk.edgeLabels.inline": "true", "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX", "elk.layered.considerModelOrder.strategy": "PREFER_EDGES" },
        children: [...next.steps.keys()].map((id) => ({ id, width: CARD.w, height: CARD.h })),
        edges: edges.map((e) => ({ id: e.link.id, sources: [e.source], targets: [e.target], labels: [{ text: e.word, width: e.word.length * 7 + 18, height: 20 }] })),
      });
      if (turn !== turnNo) return;
      // ELK also routes each link around the cards and keeps a place free for its words.
      const routes = new Map(out.edges.map((e) => [e.id, e]));
      for (const e of edges) {
        const r = routes.get(e.link.id), p = r.sections[0], l = r.labels[0];
        e.path = rounded([p.startPoint, ...(p.bendPoints ?? []), p.endPoint]);
        e.at = { x: l.x + l.width / 2, y: l.y + l.height / 2 };
      }
      at = new Map(out.children.map((c) => [c.id, { x: c.x, y: c.y, w: CARD.w }]));
    }
    drawn = { key, at, edges, small: next.small };
    light();
    requestAnimationFrame(() => requestAnimationFrame(() => fit(0)));
  }

  function light() {
    if (!now || !drawn) return;
    const on = hover ?? (now.selected !== now.focus && drawn.at.has(now.selected) ? now.selected : null);
    const near = new Set([on]);
    if (on) for (const { source: a, target: b } of drawn.edges) if (a === on) near.add(b); else if (b === on) near.add(a);
    set({
      nodes: [...drawn.at].map(([id, p]) => {
        const n = now.home.byId.get(id);
        return { id, type: "card", position: { x: p.x, y: p.y }, width: p.w, height: CARD.h, style: { width: p.w, height: CARD.h }, ariaLabel: `${n.title}, ${n.label}`,
          data: { title: n.title, icon: n.icon, shape: n.shape, meta: metaOf(n), word: p.word, color: now.colorOf(n), focus: id === now.focus, lit: id === now.selected, proposed: n.proposed, dim: on !== null && !near.has(id), tree: drawn.small } };
      }),
      edges: drawn.edges.map(({ link, source, target, word, path, at }) => {
        const lit = on !== null && (source === on || target === on);
        return { id: link.id, source, target, type: "line", focusable: false, data: { word, path, at, proposed: link.proposed, lit, dim: on !== null && !lit, tree: drawn.small } };
      }),
    });
  }
  function metaOf(n) {
    const room = n.shape !== "room" && n.rooms.size === 1 ? now.home.rooms.find((r) => n.rooms.has(r.id)).title : null;
    return [n.label, room].filter(Boolean).join(" · ") + (n.proposed ? " · suggested" : "");
  }

  function fit(duration = 300) {
    if (!drawn || !flow || host.clientWidth === 0) return;
    if (drawn.small) return void flow.setViewport({ x: 16, y: now.room().top + 8, zoom: 1 }, { duration });
    const all = [...drawn.at.values()], room = now.room();
    const x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x + p.w)), y0 = Math.min(...all.map((p) => p.y)), y1 = Math.max(...all.map((p) => p.y + CARD.h));
    const w = host.clientWidth - room.left - room.right - 40, t = host.clientHeight - room.top - room.bottom - 40;
    const zoom = Math.max(0.5, Math.min(1.15, w / (x1 - x0), t / (y1 - y0)));
    // When it does not all fit, the item itself stays in sight.
    const f = drawn.at.get(now.focus), whole = (x1 - x0) * zoom <= w + 1 && (y1 - y0) * zoom <= t + 1;
    const mid = whole ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : { x: f.x + f.w / 2, y: f.y + CARD.h / 2 };
    flow.setViewport({ x: room.left + 20 + w / 2 - mid.x * zoom, y: room.top + 20 + t / 2 - mid.y * zoom, zoom }, { duration });
  }
  // Enter on a card is a click.
  host.addEventListener("keydown", (e) => {
    const id = e.key === "Enter" ? e.target.closest?.(".react-flow__node")?.dataset.id : undefined;
    if (id !== undefined) on.select(id);
  });
  return { show, fit, destroy: () => root.unmount(), zoom: (by) => (by < 1 ? flow?.zoomIn({ duration: 200 }) : flow?.zoomOut({ duration: 200 })) };
}
