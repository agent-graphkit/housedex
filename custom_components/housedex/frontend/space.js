// "Whole home": the graph in space, drawn by 3d-force-graph (FEAT-085).
import { ICONS } from "./icons.js";

const iconOf = (n) => ICONS[n.icon] ?? ICONS.thing;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const MOVE = still ? 0 : 600;
const GAP = 54;

export async function space(host, labels, on) {
  const T = await import("./lib/force.js");
  const graph = new T.ForceGraph3D(host, { controlType: "orbit", rendererConfig: { antialias: true, alpha: true } });
  const parts = new Map(), lines = new Map(), kept = new Map(), textures = new Map();
  let now = null, planes = [], fitNext = true, turning = false;

  /** A flat shape with the icon of the kind: round, a square for a room, a diamond for a file. Dashed around it: suggested. */
  function texture({ shape: form, proposed, ...n }, color) {
    const key = `${form} ${n.icon} ${color} ${proposed} ${now.colors.page}`;
    if (textures.has(key)) return textures.get(key);
    const c = document.createElement("canvas");
    c.width = c.height = 160;
    const x = c.getContext("2d");
    x.translate(80, 80);
    const shape = (r) => {
      x.beginPath();
      if (form === "room") x.roundRect(-r * 0.92, -r * 0.92, r * 1.84, r * 1.84, r * 0.42);
      else if (form === "file") x.moveTo(0, -r * 1.12), x.lineTo(r * 1.12, 0), x.lineTo(0, r * 1.12), x.lineTo(-r * 1.12, 0), x.closePath();
      else x.arc(0, 0, r, 0, 7);
    };
    if (proposed) {
      shape(73);
      x.setLineDash([17, 12]);
      x.lineWidth = 6;
      x.strokeStyle = color;
      x.stroke();
      x.setLineDash([]);
    }
    const r = proposed ? 60 : 68;
    shape(r);
    x.fillStyle = color;
    x.fill();
    // A thin edge in the color of the page keeps shapes apart where they overlap.
    x.lineWidth = 5;
    x.strokeStyle = now.colors.page;
    x.stroke();
    x.fillStyle = "#fff";
    x.scale(3.1, 3.1);
    x.translate(-12, -12);
    x.fill(new Path2D(iconOf(n)));
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    textures.set(key, t);
    return t;
  }

  const size = (n) => (n.shape === "room" ? 7.5 : n.kind === "source" ? 4 : 4.6) + Math.min(Math.sqrt(n.links.length) * 1.1, 6);

  function ring(color) {
    const c = document.createElement("canvas");
    c.width = c.height = 160;
    const x = c.getContext("2d");
    x.arc(80, 80, 74, 0, 7);
    x.lineWidth = 8;
    x.strokeStyle = color;
    x.stroke();
    const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }));
    s.raycast = () => {};
    return s;
  }

  graph
    .backgroundColor("rgba(0,0,0,0)")
    .showNavInfo(false)
    .nodeLabel(() => "")
    .enableNodeDrag(false)
    .warmupTicks(60)
    .cooldownTicks(still ? 0 : 140)
    .enablePointerInteraction(false)
    .nodeThreeObject((sim) => {
      const g = new T.Group(), n = sim.data, r = size(n);
      const disc = new T.Sprite(new T.SpriteMaterial({ transparent: true, alphaTest: 0.08 }));
      disc.scale.set(r * 2, r * 2, 1);
      const sel = ring(now.colors.accent);
      sel.scale.set(r * 2.9, r * 2.9, 1);
      g.add(disc, sel);
      parts.set(n.id, { disc, sel, r, sim });
      paint(n);
      return g;
    })
    .linkThreeObject((sim) => {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.BufferAttribute(new Float32Array(6), 3));
      const line = new T.Line(geo, sim.data.proposed ? new T.LineDashedMaterial({ dashSize: 3, gapSize: 2.4 }) : new T.LineBasicMaterial());
      line.material.transparent = true;
      line.raycast = () => {};
      lines.set(sim.data.id, line);
      paintLine(sim.data);
      return line;
    })
    .linkPositionUpdate((line, { start, end }) => {
      const p = line.geometry.getAttribute("position");
      p.setXYZ(0, start.x, start.y, start.z || 0);
      p.setXYZ(1, end.x, end.y, end.z || 0);
      p.needsUpdate = true;
      line.geometry.computeBoundingSphere();
      line.computeLineDistances();
      // The library hides a new line until it places it, and here the card places it.
      line.visible = true;
      return true;
    })
    .onEngineTick(movePlanes)
    .onEngineStop(() => {
      moving = false;
      wake();
      movePlanes();
      if (fitNext) fitNext = false, fit();
    });
  graph.renderer().setPixelRatio(Math.min(devicePixelRatio, 2));
  graph.d3Force("center", null);
  graph.d3Force("group", pull);

  /** Items of one group sit together, and the whole stays in the middle. */
  let sims = [];
  function pull(alpha) {
    const at = new Map();
    for (const s of sims) {
      const c = at.get(s.group) ?? { x: 0, y: 0, z: 0, n: 0 };
      c.x += s.x ?? 0, c.y += s.y ?? 0, c.z += s.z ?? 0, c.n += 1;
      at.set(s.group, c);
    }
    const layers = now?.mode === "layers", k = alpha * (layers ? 0.05 : 0.3), home = alpha * (layers ? 0.16 : 0.13);
    for (const s of sims) {
      const c = at.get(s.group);
      for (const [axis, v] of [["x", "vx"], ["y", "vy"], ["z", "vz"]]) {
        if (!Number.isFinite(s[axis]) || !Number.isFinite(s[v])) continue;
        s[v] += (c[axis] / c.n - s[axis]) * k - s[axis] * home;
      }
    }
  }
  pull.initialize = () => {};

  const opacity = (id) => (now.lit && !now.lit.nodes.has(id) ? 0.13 : 1);
  function paint(n) {
    const p = parts.get(n.id);
    if (!p) return;
    p.disc.material.map = texture(n, now.colorOf(n));
    p.disc.material.opacity = opacity(n.id);
    p.disc.material.depthWrite = opacity(n.id) === 1;
    p.disc.material.alphaTest = opacity(n.id) === 1 ? 0.08 : 0;
    p.disc.material.needsUpdate = true;
    p.sel.visible = n.id === now.selected;
  }
  function paintLine(l) {
    const line = lines.get(l.id);
    if (!line) return;
    const lit = now.lit?.links.has(l.id);
    line.material.color.set(lit ? now.colors.accent : now.colors.line);
    line.material.opacity = lit ? 1 : now.lit ? 0.08 : now.colors.dark ? 0.42 : 0.55;
  }

  function movePlanes() {
    if (planes.length === 0) return;
    let half = 55;
    for (const s of sims) half = Math.max(half, Math.abs(s.x ?? 0) + 14, Math.abs(s.z ?? 0) + 14);
    for (const p of planes) p.mesh.scale.set(half, 1, half), (p.half = half);
  }

  function setPlanes(list) {
    for (const p of planes) graph.scene().remove(p.mesh);
    planes = list.map(({ y, color, title }) => {
      const flat = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
      const mesh = new T.Group();
      const fill = new T.Mesh(flat, new T.MeshBasicMaterial({ color, transparent: true, opacity: now.colors.dark ? 0.12 : 0.1, side: T.DoubleSide, depthWrite: false }));
      const rim = new T.LineSegments(new T.EdgesGeometry(flat), new T.LineBasicMaterial({ color, transparent: true, opacity: 0.6 }));
      mesh.add(fill, rim);
      mesh.position.y = y;
      graph.scene().add(mesh);
      return { mesh, y, color, title, half: 1 };
    });
  }

  function camera(flat) {
    // Layers read best with little perspective, as a stack seen from far away.
    graph.camera().fov = now.mode === "layers" ? 24 : 45;
    graph.camera().updateProjectionMatrix();
    const c = graph.controls();
    c.enableRotate = !flat;
    c.mouseButtons.LEFT = flat ? 2 : 0;
    c.touches.ONE = flat ? 1 : 0;
    if (flat && c.autoRotate) turn(false);
  }

  function fit(ms = MOVE) {
    wake();
    if (sims.length === 0) return;
    const { clientWidth: w, clientHeight: h } = host;
    const box = { x: [1e9, -1e9], y: [1e9, -1e9], z: [1e9, -1e9] };
    for (const s of sims) for (const a of ["x", "y", "z"]) (box[a][0] = Math.min(box[a][0], s[a] ?? 0)), (box[a][1] = Math.max(box[a][1], s[a] ?? 0));
    if (planes.length > 0) for (const a of ["x", "z"]) box[a] = [-planes[0].half, planes[0].half];
    const mid = { x: (box.x[0] + box.x[1]) / 2, y: (box.y[0] + box.y[1]) / 2, z: (box.z[0] + box.z[1]) / 2 };
    const half = (a) => (box[a][1] - box[a][0]) / 2 + 14;
    const room = now.room(), tan = Math.tan((graph.camera().fov * Math.PI) / 360);
    const free = { w: w - room.left - room.right, h: h - room.top - room.bottom };
    const wide = now.mode === "flat" ? half("x") : Math.hypot(half("x"), half("z")) * (now.mode === "layers" ? 0.86 : 0.82);
    const tall = now.mode === "flat" ? half("y") : half("y") + half("z") * (now.mode === "layers" ? 0.55 : 0.25);
    // How far away it all fits in the space that the panels leave free.
    const d = Math.max((wide * h) / (free.w * tan), (tall * h) / (free.h * tan), 190) + (now.mode === "flat" ? 0 : half("z") * 0.3);
    const px = (2 * d * tan) / h;
    const right = ((room.right - room.left) / 2) * px, up = ((room.top - room.bottom) / 2) * px;
    const look = { x: mid.x + (now.mode === "layers" ? right * 0.9 : right), y: mid.y + up, z: mid.z };
    const from = now.mode === "flat" ? { x: look.x, y: look.y, z: d } : now.mode === "layers" ? { x: look.x + d * 0.34, y: look.y + d * 0.34, z: look.z + d * 0.87 } : { x: look.x, y: look.y + d * 0.2, z: look.z + d * 0.98 };
    graph.cameraPosition(from, look, ms);
  }

  function zoom(by) {
    wake();
    const p = graph.cameraPosition(), at = graph.controls().target;
    graph.cameraPosition({ x: at.x + (p.x - at.x) * by, y: at.y + (p.y - at.y) * by, z: at.z + (p.z - at.z) * by }, { x: at.x, y: at.y, z: at.z }, MOVE / 2);
  }
  function turn(yes) {
    wake();
    turning = yes;
    graph.controls().autoRotate = yes;
    graph.controls().autoRotateSpeed = 0.7;
  }

  /** Bring one item to the middle of the free space. */
  function goTo(id) {
    wake();
    const s = parts.get(id)?.sim;
    if (!s) return;
    const p = graph.cameraPosition(), at = graph.controls().target, room = now.room();
    const v = { x: p.x - at.x, y: p.y - at.y, z: p.z - at.z }, d = Math.hypot(v.x, v.y, v.z);
    const px = (2 * d * Math.tan((graph.camera().fov * Math.PI) / 360)) / host.clientHeight;
    const right = new T.Vector3().setFromMatrixColumn(graph.camera().matrix, 0).multiplyScalar(((room.right - room.left) / 2) * px);
    const up = new T.Vector3().setFromMatrixColumn(graph.camera().matrix, 1).multiplyScalar(((room.top - room.bottom) / 2) * px);
    const look = { x: s.x + right.x + up.x, y: (s.y ?? 0) + right.y + up.y, z: (s.z ?? 0) + right.z + up.z };
    graph.cameraPosition({ x: look.x + v.x, y: look.y + v.y, z: look.z + v.z }, look, MOVE);
  }

  function show(next) {
    wake();
    const last = now;
    now = next;
    const flat = next.mode === "flat";
    const same = last && last.graph === next.graph && last.mode === next.mode && last.by === next.by && last.colors === next.colors;
    if (!same) {
      const ids = new Set(next.graph.nodes.map((n) => n.id));
      for (const id of kept.keys()) if (!ids.has(id)) kept.delete(id);
      sims = next.graph.nodes.map((n) => {
        const s = kept.get(n.id) ?? { id: n.id };
        s.data = n;
        s.group = next.groupOf(n);
        kept.set(n.id, s);
        return s;
      });
      const used = next.groups.filter((g) => sims.some((s) => s.group === g.id));
      const list = next.mode === "layers" ? used.map((g, i) => ({ y: ((used.length - 1) / 2 - i) * GAP, color: g.color, title: g.title, id: g.id })) : [];
      for (const s of sims) {
        const at = list.find((p) => p.id === s.group);
        if (at) s.fy = s.y = at.y;
        else delete s.fy;
        if (last?.mode === "flat" && !flat) s.z = (Math.random() - 0.5) * 60;
      }
      for (const id of parts.keys()) if (!ids.has(id)) parts.delete(id);
      lines.clear();
      moving = sims.length > 0;
      setPlanes(list);
      camera(flat);
      graph.numDimensions(flat ? 2 : 3);
      graph.d3Force("link").distance((l) => (l.source.group === l.target.group ? 24 : 46)).strength(next.mode === "layers" ? 0.12 : 0.28);
      graph.d3Force("charge").strength(next.mode === "layers" ? -210 : flat ? -130 : -95).distanceMax(260);
      graph.graphData({ nodes: sims, links: next.graph.links.map((l) => ({ source: l.from, target: l.to, data: l })) });
      if (last && last.colors !== next.colors) graph.refresh();
      for (const n of next.graph.nodes) paint(n);
      if (last && last.colors !== next.colors && last.graph === next.graph && last.mode === next.mode) return;
      fitNext = true;
      setTimeout(() => { movePlanes(); fit(last ? MOVE : 0); }, 30);
    } else {
      for (const n of next.graph.nodes) paint(n);
      for (const l of next.graph.links) paintLine(l);
    }
  }

  // Names are ordinary text over the drawing: always sharp, the same size far and near, and never on top of each other.
  let discs = [];
  const pool = [];
  const measure = document.createElement("canvas").getContext("2d");
  const widths = new Map();
  function widthOf(text, font) {
    const key = font + text;
    if (!widths.has(key)) (measure.font = font), widths.set(key, measure.measureText(text).width);
    return widths.get(key);
  }
  /** Draws only while something moves or the user is at it, to spare the battery of a phone or a wall tablet. */
  let until = 0, asleep = true, moving = false, gone = false;
  function wake(ms = 1500) {
    until = Math.max(until, performance.now() + ms);
    if (!asleep || gone) return;
    asleep = false;
    graph.resumeAnimation();
    requestAnimationFrame(names);
  }
  function names() {
    if (gone) return;
    if (!moving && !turning && performance.now() > until) {
      asleep = true;
      graph.pauseAnimation();
      return;
    }
    requestAnimationFrame(names);
    if (!now || host.clientWidth === 0) return;
    const w = host.clientWidth, h = host.clientHeight, room = now.room();
    const cam = graph.camera(), tan = Math.tan((cam.fov * Math.PI) / 360);
    const taken = [], out = [];
    discs = [];
    const put = (text, x, y, cls, color, must, own) => {
      const big = cls === "group", tw = widthOf(text, `${big ? 700 : 600} ${big ? 14 : 12.5}px ${now.colors.font}`) + 6, th = big ? 20 : 17;
      const box = [x - tw / 2, y, x + tw / 2, y + th];
      if (box[0] < 2 || box[2] > w - 2 || box[3] < 0 || box[1] > h) return;
      if (!must && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return;
      if (!must && cls !== "place" && inWay.some((t) => t.id !== own && box[0] < t.x + t.r && box[2] > t.x - t.r && box[1] < t.y + t.r && box[3] > t.y - t.r)) return;
      taken.push(box);
      out.push([text, x, y, cls, color]);
    };
    const order = [...sims].sort((a, b) => rank(b) - rank(a));
    for (const p of planes) {
      const at = graph.graph2ScreenCoords(-p.half, p.y, p.half);
      put(p.title, Math.max(at.x + widthOf(p.title, `700 14px ${now.colors.font}`) / 2 + 8, 60), at.y - 24, "group", p.color, true);
    }
    let left = now.lit ? 60 : w < 600 ? 16 : 40;
    for (const s of order) {
      const p = parts.get(s.id);
      if (!p) continue;
      const v = new T.Vector3(s.x ?? 0, s.y ?? 0, s.z ?? 0), at = graph.graph2ScreenCoords(v.x, v.y, v.z);
      discs.push({ id: s.id, x: at.x, y: at.y, r: ((p.r * h) / (2 * tan * cam.position.distanceTo(v))) * 0.75, far: cam.position.distanceTo(v), lit: !now.lit || now.lit.nodes.has(s.id) });
    }
    const inWay = discs.filter((d) => d.lit);
    for (const s of order) {
      const p = parts.get(s.id);
      if (!p || left === 0) continue;
      if (now.lit && !now.lit.nodes.has(s.id)) continue;
      const at = graph.graph2ScreenCoords(s.x ?? 0, s.y ?? 0, s.z ?? 0);
      const d = cam.position.distanceTo(new T.Vector3(s.x ?? 0, s.y ?? 0, s.z ?? 0));
      const r = (p.r * h) / (2 * tan * d), before = out.length;
      if (r < 4 && !now.lit) continue;
      put(s.data.title, at.x, at.y + r + 2, s.id === now.selected ? "on" : s.data.shape === "room" ? "place" : "", null, s.id === now.selected, s.id);
      if (out.length > before) left -= 1;
    }
    out.forEach(([text, x, y, cls, color], i) => {
      const el = (pool[i] ??= labels.appendChild(document.createElement("span")));
      if (el.textContent !== text) el.textContent = text;
      if (el.className !== cls) el.className = cls;
      el.style.color = color ?? "";
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translateX(-50%)`;
      el.hidden = false;
    });
    for (let i = out.length; i < pool.length; i += 1) pool[i].hidden = true;
  }
  const rank = (s) => (s.id === now.selected ? 1000 : 0) + (s.data.shape === "room" ? 100 : 0) + s.data.links.length - (s.data.shape === "file" ? 2 : 0);

  const sized = new ResizeObserver(() => {
    if (host.clientWidth === 0) return;
    wake();
    graph.width(host.clientWidth).height(host.clientHeight);
  });
  sized.observe(host);
  /** The item under the pointer. A finger gets more room than a mouse. */
  function pick(atX, atY, sort) {
    const box = host.getBoundingClientRect(), x = atX - box.left, y = atY - box.top, slack = sort === "mouse" ? 3 : 16;
    let best = null, score = 1e9;
    for (const d of discs) {
      const away = Math.hypot(d.x - x, d.y - y) - d.r / 0.75;
      // On top of each other: the nearest to the viewer. Beside it: the nearest to the pointer.
      const value = away <= 0 ? d.far - 1e6 : away;
      if (away <= slack && value < score) (best = d.id), (score = value);
    }
    return best;
  }
  const down = new Map();
  let start = [0, 0], tap = false, sort = "mouse";
  for (const kind of ["pointerdown", "pointerup", "wheel"]) host.addEventListener(kind, () => wake(), { capture: true, passive: true });
  host.addEventListener("pointerdown", (e) => {
    tap = down.size === 0;
    start = [e.clientX, e.clientY];
    sort = e.pointerType;
    down.set(e.pointerId, true);
    on.hover(null, [0, 0]);
  }, true);
  host.addEventListener("pointermove", (e) => {
    if (down.size > 0) {
      wake();
      if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 7) tap = false;
    } else if (e.pointerType === "mouse") on.hover(pick(e.clientX, e.clientY, "mouse"), [e.clientX, e.clientY]);
  }, true);
  for (const kind of ["pointerup", "pointercancel"]) window.addEventListener(kind, lift);
  function lift(e) {
    down.delete(e.pointerId);
  }
  // On the click and not on lifting the finger: the click would land on the details that just opened there.
  host.addEventListener("click", (e) => tap && on.select(pick(e.clientX, e.clientY, sort)));
  host.addEventListener("pointerleave", () => on.hover(null, [0, 0]));
  wake();

  function destroy() {
    gone = true;
    sized.disconnect();
    for (const kind of ["pointerup", "pointercancel"]) window.removeEventListener(kind, lift);
    graph.pauseAnimation();
    for (const t of textures.values()) t.dispose();
    const renderer = graph.renderer();
    graph._destructor();
    // A browser allows only a few of these at a time.
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return {
    show, fit, zoom, goTo, destroy,
    turn: () => (turn(!turning), turning),
    /** Where an item is on the screen, from the corner of the drawing. */
    at: (id) => {
      const s = parts.get(id)?.sim;
      return s && graph.graph2ScreenCoords(s.x ?? 0, s.y ?? 0, s.z ?? 0);
    },
  };
}
