"use strict";
// ---------------------------------------------------------------------------
// Bridges & broccoli: genus-1 real tropical curves through thin and fat points.
//
// Choose a degree Delta and s; place |Delta| - 2s - 1 thin points and s fat
// points; Find curves lists every rigid plane tropical curve of genus 1 with a
// conjugation (an involution of the abstract curve compatible with the map)
// through them -- thin points fixed by it, fat points on vertices or on
// conjugate edges -- sorted into bridges, real cycles and flat cycles (and,
// for comparison, the genus-0 ones).
//
// The search (search.js) runs in a Web Worker, in floating point, one run at
// a time: the tree run first (the curves whose quotient is a tree: bridges,
// flat cycles, genus 0), then one run per point for real cycles through the
// points. Each batch of flows goes to Python (tropcurves/bridges.py), which
// rebuilds it exactly, labels it and classifies the curves.
//
// web/app.js is loaded first, in library mode, for Python, zoom, export and help.
// ---------------------------------------------------------------------------
const BB_KEY = "tropcurves.bridges.v1";
const BB_COL = { conj: "#d9822b", bridge: "#d62728", cycle: "#1f77b4", fat: "#d9822b" };
const BB_KINDS = [
  ["bridge", "Bridges", "the cycle is a conjugate pair of paths between two fixed points"],
  ["real_cycle", "Real cycles", "the quotient has a cycle through the points, all of it real"],
  ["flat_cycle", "Flat cycles", "two parallel real edges with the same ends"],
  ["genus0", "Genus 0", "for comparison: no cycle (not part of the answer)"],
];
const BB_KIND_NAME = { bridge: "bridge", real_cycle: "real cycle", flat_cycle: "flat cycle", genus0: "genus 0" };

const BB = {
  kind: "p2", d: 3, a: 2, b: 2, custom: "(-1,0)*3, (0,-1)*3, (1,1)*3",
  s: 1,
  points: [],          // [{ kind: "thin" | "fat", x: "1.25", y: "-3.5" }] -- thin ones first
  win: { x0: -10, x1: 10, y0: -7, y1: 7 },
  cycles: true, auto: false,
  show: { bridge: true, real_cycle: true, flat_cycle: true, genus0: false },
  res: null,           // { delta, points, curves: Map key -> curve, done, error, ms, runs, of }
  sel: null,           // key of the curve shown
};

// --- boot ----------------------------------------------------------------------------
async function bbBoot() {
  document.getElementById("app-version").textContent = "v" + APP_VERSION;
  applyBackgroundTheme(loadSettings().bgColor);
  await bootCore(document.getElementById("boot-msg"));
  document.getElementById("boot").hidden = true;
  document.getElementById("bb").hidden = false;
  wireMenu();
  trackTopbarHeight();
  bbRestore();
  bbWire();
  bbFormFromState();
  bbDegreeChanged(false);
}

function bbGuard(f) { try { return f(); } catch (e) { reportError(e); } }

// --- the degree ------------------------------------------------------------------------
function bbParseEnds(text) {
  const out = [];
  const re = /\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)(?:\s*[*x×]\s*(\d+))?/g;
  let m;
  while ((m = re.exec(text))) {
    const k = m[3] ? +m[3] : 1;
    for (let i = 0; i < k; i++) out.push([+m[1], +m[2]]);
  }
  if (!out.length) throw new Error("write the ends as vectors, e.g. (-1,0)*3, (0,-1)*3, (1,1)*3");
  return out;
}
function bbDelta() {
  const rep = (v, k) => Array.from({ length: k }, () => v.slice());
  if (BB.kind === "p2") {
    const d = Math.max(1, Math.round(BB.d));
    return [...rep([-1, 0], d), ...rep([0, -1], d), ...rep([1, 1], d)];
  }
  if (BB.kind === "p1p1") {
    const a = Math.max(1, Math.round(BB.a)), b = Math.max(1, Math.round(BB.b));
    return [...rep([0, -1], a), ...rep([0, 1], a), ...rep([-1, 0], b), ...rep([1, 0], b)];
  }
  return bbParseEnds(BB.custom);
}
// the degree checked by Python: its ends, polygon, and how many points of each kind
function bbDegreeInfo() {
  const info = api("bridges_degree", bbDelta());
  info.thin = info.ends - 2 * BB.s - 1;
  return info;
}

function bbDegreeChanged(clearResults = true) {
  const count = document.getElementById("bb-count");
  let info;
  try { info = bbDegreeInfo(); }
  catch (e) {
    count.innerHTML = `<span class="err">${escapeHtml(e.message)}</span>`;
    document.getElementById("bb-find").disabled = true;
    bbDrawNewton(null);
    return;
  }
  bbDrawNewton(info);
  const maxS = Math.floor((info.ends - 1) / 2);
  const sIn = document.getElementById("bb-s");
  sIn.max = maxS;
  if (BB.s > maxS) { BB.s = maxS; sIn.value = maxS; info.thin = info.ends - 2 * BB.s - 1; }
  bbEnsurePoints(info.thin, BB.s);
  count.innerHTML = `|Δ| = ${info.ends} ends · twice the Newton polygon's area ${info.area2} · ` +
    `<b>${info.thin}</b> thin point${info.thin === 1 ? "" : "s"} and <b>${BB.s}</b> fat point${BB.s === 1 ? "" : "s"}` +
    (info.ends > 12 ? ` · <span class="muted">a large degree: the search may be too large</span>` : "");
  document.getElementById("bb-find").disabled = false;
  if (clearResults) bbClearResults();
  bbDrawPlane();
  bbCoords();
  bbSave();
}

function bbDrawNewton(info) {
  const svg = document.getElementById("bb-newton");
  svg.innerHTML = "";
  if (!info) return;
  const P = info.polygon;
  const mx = Math.max(1, ...P.map(p => p[0])), my = Math.max(1, ...P.map(p => p[1]));
  const s = 52 / Math.max(mx, my);
  const T = p => [4 + p[0] * s + (52 - mx * s) / 2, 56 - p[1] * s - (52 - my * s) / 2];
  svg.appendChild(svgEl("polygon", { points: P.map(p => T(p).join(",")).join(" "),
    fill: "var(--accent-soft, rgba(80,120,200,.15))", stroke: "var(--ink)", "stroke-width": 1.2 }));
  for (let x = 0; x <= mx; x++) for (let y = 0; y <= my; y++) {
    if (bbInPolygon([x, y], P)) {
      const q = T([x, y]);
      svg.appendChild(svgEl("circle", { cx: q[0], cy: q[1], r: 1.4, fill: "var(--ink)" }));
    }
  }
}
function bbInPolygon(p, P) {
  // convex, counterclockwise: on the left of every side (or on it)
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0) return false;
  }
  return true;
}

// --- the points -------------------------------------------------------------------------
const bbFmt = x => (Math.round(x * 100) / 100).toFixed(2).replace(/\.?0+$/, "") || "0";
function bbRandomCoord(lo, hi) { return bbFmt(lo + Math.random() * (hi - lo)); }
function bbRandomPoint(kind) {
  const W = BB.win, mx = (W.x1 - W.x0) * 0.4, my = (W.y1 - W.y0) * 0.4;
  const cx = (W.x0 + W.x1) / 2, cy = (W.y0 + W.y1) / 2;
  for (;;) {
    const p = { kind, x: bbRandomCoord(cx - mx, cx + mx), y: bbRandomCoord(cy - my, cy + my) };
    if (!BB.points.some(q => q.x === p.x || q.y === p.y)) return p;
  }
}
// keep the points there are, adding or dropping some to have thin and s fat
function bbEnsurePoints(thin, fat) {
  const t = BB.points.filter(p => p.kind === "thin"), f = BB.points.filter(p => p.kind === "fat");
  // a fat point too many becomes thin when thin ones are short, and back
  while (t.length < thin && f.length > fat) t.push({ ...f.pop(), kind: "thin" });
  while (f.length < fat && t.length > thin) f.push({ ...t.pop(), kind: "fat" });
  t.length = Math.min(t.length, Math.max(0, thin));
  f.length = Math.min(f.length, fat);
  BB.points = [...t, ...f];
  while (BB.points.filter(p => p.kind === "thin").length < thin) BB.points.splice(
    BB.points.filter(p => p.kind === "thin").length, 0, bbRandomPoint("thin"));
  while (BB.points.filter(p => p.kind === "fat").length < fat) BB.points.push(bbRandomPoint("fat"));
}
const bbName = i => {
  const p = BB.points[i];
  const k = BB.points.slice(0, i + 1).filter(q => q.kind === p.kind).length;
  return (p.kind === "thin" ? "p" : "q") + k;
};

// the plane: a fixed window, kept while dragging
function bbPlaneT() {
  const W = BB.win, pad = 24;
  const s = Math.min((VBW - 2 * pad) / (W.x1 - W.x0), (VBH - 2 * pad) / (W.y1 - W.y0));
  const ox = VBW / 2 - s * (W.x0 + W.x1) / 2, oy = VBH / 2 + s * (W.y0 + W.y1) / 2;
  const T = p => [ox + s * p[0], oy - s * p[1]];
  T.inv = q => [(q[0] - ox) / s, (oy - q[1]) / s];
  T.s = s;
  return T;
}
function bbFitPlane() {
  const xs = BB.points.map(p => bridgesNum(p.x)), ys = BB.points.map(p => bridgesNum(p.y));
  if (!xs.length) return;
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const mx = Math.max(1, (x1 - x0) * 0.15), my = Math.max(1, (y1 - y0) * 0.15);
  BB.win = { x0: x0 - mx, x1: x1 + mx, y0: y0 - my, y1: y1 + my };
}

function bbGrid(svg, T, x0, x1, y0, y1) {
  const span = Math.max(x1 - x0, y1 - y0);
  const step = span <= 30 ? 1 : span <= 150 ? 5 : 10 ** Math.ceil(Math.log10(span / 30));
  const g = svgEl("g", { class: "bb-grid" });
  for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
    const a = T([x, y0]), b = T([x, y1]);
    g.appendChild(svgEl("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: "var(--line)",
      "stroke-width": x === 0 ? 1.4 : 0.5 }));
  }
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
    const a = T([x0, y]), b = T([x1, y]);
    g.appendChild(svgEl("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: "var(--line)",
      "stroke-width": y === 0 ? 1.4 : 0.5 }));
  }
  svg.appendChild(g);
}

let bbPlaneTNow = null;
function bbDrawPlane(keepT) {
  const svg = document.getElementById("bb-plane");
  svg.innerHTML = "";
  const T = keepT || bbPlaneT();
  bbPlaneTNow = T;
  const lo = T.inv([0, VBH]), hi = T.inv([VBW, 0]);
  bbGrid(svg, T, lo[0], hi[0], lo[1], hi[1]);
  // the shown curve, faintly, when it was found for these very points
  const cur = bbCurrent();
  if (cur && bbResultsFresh()) bbCurveShapes(svg, cur, T, { faint: true });
  BB.points.forEach((p, i) => {
    const q = T([bridgesNum(p.x), bridgesNum(p.y)]);
    const g = svgEl("g", { class: "pc-handle bb-handle", "data-point": i, tabindex: -1 });
    g.appendChild(svgEl("circle", { cx: q[0], cy: q[1], r: 16, fill: "transparent" }));
    bbDrawPoint(g, p.kind, q, false);
    const lab = svgEl("text", { x: q[0] + 10, y: q[1] - 9, "font-size": 12, fill: "var(--muted)" });
    lab.textContent = bbName(i);
    g.appendChild(lab);
    svg.appendChild(g);
  });
  if (svg._zoom) svg._zoom.apply();
}

function bbDrawPoint(parent, kind, q, thumb) {
  if (kind === "thin") {
    parent.appendChild(keepSize(svgEl("circle", { cx: q[0], cy: q[1], r: thumb ? 9 : 4.5, fill: "var(--ink)",
      stroke: "var(--panel)", "stroke-width": thumb ? 2.5 : 1.2 }), { r: thumb ? 9 : 4.5 }));
  } else {
    parent.appendChild(keepSize(svgEl("circle", { cx: q[0], cy: q[1], r: thumb ? 15 : 8, fill: BB_COL.fat,
      stroke: "var(--ink)", "stroke-width": thumb ? 3.5 : 1.8 }), { r: thumb ? 15 : 8 }));
  }
}

function bbWirePlane(svg) {
  let drag = null, pending = null, raf = 0, swallow = false;
  svg.addEventListener("click", ev => {
    if (swallow) { swallow = false; ev.stopImmediatePropagation(); }
  }, true);
  svg.addEventListener("pointerdown", ev => {
    const h = ev.target.closest && ev.target.closest(".bb-handle");
    if (!h || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    drag = { i: +h.getAttribute("data-point"), T: bbPlaneTNow, at: [ev.clientX, ev.clientY], moved: false };
    try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic */ }
  });
  svg.addEventListener("pointermove", ev => {
    if (!drag) return;
    ev.stopImmediatePropagation();
    if (!drag.moved && Math.hypot(ev.clientX - drag.at[0], ev.clientY - drag.at[1]) < 4) return;
    drag.moved = true;
    pending = drag.T.inv(svgPoint(svg, ev.clientX, ev.clientY));
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!pending || !drag) return;
      const p = BB.points[drag.i];
      let x = bbFmt(pending[0]), y = bbFmt(pending[1]);
      // never exactly on another point's line x = c or y = c: no special position for free
      if (BB.points.some((q, j) => j !== drag.i && q.x === x)) x = bbFmt(+x + 0.01);
      if (BB.points.some((q, j) => j !== drag.i && q.y === y)) y = bbFmt(+y + 0.01);
      p.x = x; p.y = y;
      pending = null;
      bbGuard(() => bbDrawPlane(drag.T));
      bbStaleNote();
    });
  });
  const end = ev => {
    if (!drag) return;
    ev.stopImmediatePropagation();
    const d = drag;
    drag = null;
    swallow = true;
    setTimeout(() => { swallow = false; }, 400);
    if (d.moved) {
      bbCoords();
      bbSave();
      if (BB.auto) bbFind();
    }
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
}

// the points' exact coordinates, typed
function bbCoords() {
  const box = document.getElementById("bb-coords");
  box.innerHTML = "";
  BB.points.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "bb-coord-row";
    const name = document.createElement("span");
    name.className = "bb-coord-name";
    name.innerHTML = `<span class="bb-key ${p.kind === "thin" ? "bb-key-thin" : "bb-key-fat"}"></span>${bbName(i)}`;
    row.appendChild(name);
    ["x", "y"].forEach(c => {
      const lab = document.createElement("label");
      lab.textContent = c + " ";
      const inp = document.createElement("input");
      inp.type = "text"; inp.value = p[c]; inp.size = 7; inp.spellcheck = false;
      inp.setAttribute("aria-label", `${bbName(i)} ${c}`);
      inp.onchange = () => {
        const v = inp.value.trim();
        try { bridgesNum(v); } catch (e) { inp.value = p[c]; return; }
        p[c] = v;
        bbDrawPlane();
        bbStaleNote();
        bbSave();
      };
      lab.appendChild(inp);
      row.appendChild(lab);
    });
    box.appendChild(row);
  });
}

// --- the search ---------------------------------------------------------------------------
let bbWorker = null, bbJob = 0, bbWorkerFailed = false;
function bbMakeWorker() {
  if (bbWorker || bbWorkerFailed) return bbWorker;
  try {
    if (!window.BB_SEARCH_SOURCE || typeof Worker === "undefined") throw new Error("no worker");
    const src = window.BB_SEARCH_SOURCE + `
self.onmessage = e => {
  const m = e.data;
  try {
    const out = bridgesSearch(m.delta, m.points, { runs: m.runs, timeLimit: m.timeLimit });
    self.postMessage({ id: m.id, run: m.runs[0], ok: true, flows: out.flows, stats: out.stats });
  } catch (err) {
    self.postMessage({ id: m.id, run: m.runs[0], ok: false, error: String((err && err.message) || err) });
  }
};`;
    bbWorker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
  } catch (e) {
    bbWorkerFailed = true;
    bbWorker = null;
  }
  return bbWorker;
}

function bbFind() {
  bbGuard(() => {
    const info = bbDegreeInfo();
    if (info.thin < 0) throw new Error("too many fat points for this degree");
    bbStop(true);
    const job = ++bbJob;
    const delta = info.delta, points = BB.points.map(p => ({ ...p }));
    const runs = [null].concat(BB.cycles ? points.map((_, c) => c) : []);
    BB.res = { delta, points, curves: new Map(), flowKeys: new Set(), done: false, error: null,
               t0: performance.now(), ms: 0, runs: 0, of: runs.length, cycles: BB.cycles };
    document.getElementById("bb-stop").hidden = false;
    document.getElementById("bb-find").disabled = true;
    bbStatus();
    const step = k => {
      if (job !== bbJob) return;
      if (k >= runs.length) { bbFinish(); return; }
      const msg = { id: job, delta, points, runs: [runs[k]], timeLimit: 180000 };
      const w = bbMakeWorker();
      if (w) {
        w.onmessage = e => {
          if (e.data.id !== job) return;
          bbGuard(() => bbTake(e.data, k));
          if (BB.res && !BB.res.error) step(k + 1); else bbFinish();
        };
        w.onerror = e => { e.preventDefault(); bbWorkerFailed = true; bbWorker = null; step(k); };
        w.postMessage(msg);
      } else {
        // no worker (a file: page): on the main thread, a run at a time
        setTimeout(() => {
          let data;
          try {
            const out = bridgesSearch(delta, points, { runs: msg.runs, timeLimit: msg.timeLimit });
            data = { id: job, ok: true, flows: out.flows, stats: out.stats };
          } catch (err) { data = { id: job, ok: false, error: String(err.message || err) }; }
          bbGuard(() => bbTake(data, k));
          if (BB.res && !BB.res.error) step(k + 1); else bbFinish();
        }, 30);
      }
    };
    step(0);
  });
}

// a run's flows: the new ones to Python, its curves merged in
function bbTake(data, k) {
  const R = BB.res;
  if (!R) return;
  R.runs = k + 1;
  if (!data.ok) { R.error = data.error; bbStatus(); return; }
  const fresh = data.flows.filter(f => !R.flowKeys.has(f.key));
  fresh.forEach(f => R.flowKeys.add(f.key));
  if (fresh.length) {
    const out = api("bridges_curves", R.delta, R.points, fresh.map(f => ({ pieces: f.pieces, rays: f.rays })), true);
    for (const c of out.curves) if (!R.curves.has(c.key)) R.curves.set(c.key, c);
    if (out.rejected) R.rejected = (R.rejected || 0) + out.rejected;
  }
  R.ms = performance.now() - R.t0;
  bbStatus();
  bbShowResults();
}

function bbFinish() {
  if (BB.res) {
    BB.res.done = true;
    BB.res.ms = performance.now() - BB.res.t0;
  }
  document.getElementById("bb-stop").hidden = true;
  document.getElementById("bb-find").disabled = false;
  bbStatus();
  bbShowResults();
}

function bbStop(silent) {
  bbJob++;
  if (bbWorker) { bbWorker.terminate(); bbWorker = null; }
  document.getElementById("bb-stop").hidden = true;
  document.getElementById("bb-find").disabled = false;
  if (!silent && BB.res && !BB.res.done) {
    BB.res.error = "stopped";
    bbFinish();
  }
}

function bbClearResults() {
  bbStop(true);
  BB.res = null;
  BB.sel = null;
  bbStatus();
  bbShowResults();
}

function bbCounts() {
  const n = { bridge: 0, real_cycle: 0, flat_cycle: 0, genus0: 0 };
  if (BB.res) for (const c of BB.res.curves.values()) n[c.kind]++;
  return n;
}

function bbStatus() {
  const el = document.getElementById("bb-status");
  const R = BB.res;
  if (!R) { el.textContent = ""; return; }
  const n = bbCounts();
  const sec = (R.ms / 1000).toFixed(R.ms < 10000 ? 1 : 0) + " s";
  const found = `${n.bridge} bridge${n.bridge === 1 ? "" : "s"}, ${n.real_cycle} real cycle${n.real_cycle === 1 ? "" : "s"}, ` +
    `${n.flat_cycle} flat cycle${n.flat_cycle === 1 ? "" : "s"}`;
  let text;
  if (!R.done) {
    text = R.runs === 0 ? "Searching…" :
      `Searching… ${found} so far (${sec}; ` + (R.runs < R.of ? `real cycles: ${R.runs - 1} of ${R.of - 1} points done)` : "finishing)");
  } else if (R.error) {
    text = (R.error === "stopped" ? "Stopped" : "Not finished: " + R.error) + ` — ${found} found so far (${sec}).`;
  } else {
    text = `Done in ${sec}: ${found}` + (R.cycles ? "." : " (real cycles not searched).");
  }
  if (R.rejected) text += ` ${R.rejected} proposal${R.rejected === 1 ? "" : "s"} failed the exact check.`;
  el.textContent = text;
  el.classList.toggle("err", !!(R.done && R.error && R.error !== "stopped"));
}

// the points moved since the curves were found
function bbResultsFresh() {
  const R = BB.res;
  return !!R && R.points.length === BB.points.length &&
    R.points.every((p, i) => p.x === BB.points[i].x && p.y === BB.points[i].y && p.kind === BB.points[i].kind);
}
function bbStaleNote() {
  const none = document.getElementById("bb-none");
  if (BB.res && !bbResultsFresh()) {
    none.hidden = false;
    none.textContent = "The points have moved: these curves are for the old positions. Find curves again.";
  } else bbShowNone();
}

// --- results ---------------------------------------------------------------------------------
const BB_ORDER = { bridge: 0, real_cycle: 1, flat_cycle: 2, genus0: 3 };
function bbSorted() {
  if (!BB.res) return [];
  return [...BB.res.curves.values()].sort((a, b) =>
    BB_ORDER[a.kind] - BB_ORDER[b.kind] || a.image_mult - b.image_mult || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
function bbListed() { return bbSorted().filter(c => BB.show[c.kind]); }
function bbCurrent() { return BB.res && BB.sel ? BB.res.curves.get(BB.sel) || null : null; }
// "bridge 3": the number within its kind
function bbLabel(c) {
  const same = bbSorted().filter(d => d.kind === c.kind);
  return `${BB_KIND_NAME[c.kind]} ${same.indexOf(c) + 1}`;
}

function bbShowNone() {
  const none = document.getElementById("bb-none");
  const listed = bbListed();
  if (!BB.res || listed.length) { none.hidden = true; return; }
  none.hidden = false;
  none.textContent = BB.res.curves.size ? "None of the kinds ticked above." :
    BB.res.done ? "No curves of these kinds through these points." : "Nothing yet…";
}

function bbShowResults() {
  const sec = document.getElementById("bb-results"), view = document.getElementById("bb-view");
  sec.hidden = !BB.res;
  if (!BB.res) { view.hidden = true; bbDrawPlane(); return; }
  const n = bbCounts();
  document.getElementById("bb-total").textContent =
    `(${n.bridge + n.real_cycle + n.flat_cycle} of genus 1)`;
  const chips = document.getElementById("bb-chips");
  chips.innerHTML = "";
  for (const [k, label, title] of BB_KINDS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "small bb-chip bb-chip-" + k;
    b.setAttribute("aria-pressed", BB.show[k] ? "true" : "false");
    b.title = title;
    b.textContent = `${label} ${n[k]}`;
    b.onclick = () => { BB.show[k] = !BB.show[k]; bbSave(); bbShowResults(); };
    chips.appendChild(b);
  }
  const listed = bbListed();
  if (!listed.some(c => c.key === BB.sel)) BB.sel = listed.length ? listed[0].key : null;
  const gal = document.getElementById("bb-gallery");
  // redraw only what changed: cards are keyed by curve
  const have = new Map([...gal.children].map(el => [el.dataset.key, el]));
  gal.innerHTML = "";
  for (const c of listed) {
    let card = have.get(c.key);
    if (!card) {
      card = document.createElement("button");
      card.type = "button";
      card.className = "bb-card";
      card.dataset.key = c.key;
      const svg = svgEl("svg", { viewBox: `0 0 ${VBW} ${VBH}`, "aria-hidden": "true" });
      card.appendChild(svg);
      const cap = document.createElement("span");
      cap.className = "bb-cap";
      card.appendChild(cap);
      bbCurveShapes(svg, c, null, { thumb: true });
      card.onclick = () => {
        BB.sel = c.key;
        const big = document.getElementById("bb-curve");
        if (big._zoom) big._zoom.reset();
        bbShowResults();
      };
    }
    card.querySelector(".bb-cap").innerHTML =
      `<b class="bb-kind-${c.kind}">${escapeHtml(bbLabel(c))}</b> <span class="muted">· ∏|det| ${c.image_mult}</span>`;
    card.classList.toggle("selected", c.key === BB.sel);
    card.setAttribute("aria-pressed", c.key === BB.sel ? "true" : "false");
    gal.appendChild(card);
  }
  bbShowNone();
  if (BB.res && !bbResultsFresh()) bbStaleNote();
  view.hidden = !bbCurrent();
  if (bbCurrent()) bbShowCurve();
  bbDrawPlane();
}

// --- drawing a curve ---------------------------------------------------------------------
// Real edges as plain lines; a conjugate pair as two strands a little apart
// (the two edges e and sigma(e), whose images coincide); the bridge's strands
// red, a cycle blue; a flat cycle as two parallel real strands. A node fixed
// by the conjugation joins the strands; a pair of conjugate nodes is drawn
// twice, once on each strand.
function bbFit(c) {
  const ps = c.nodes.map(n => [n.x, n.y]);
  const xs = ps.map(p => p[0]), ys = ps.map(p => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const span = Math.max(x1 - x0, y1 - y0, 1e-6);
  const m = span * 0.14;
  x0 -= m; x1 += m; y0 -= m; y1 += m;
  const pad = 22;
  const s = Math.min((VBW - 2 * pad) / (x1 - x0), (VBH - 2 * pad) / (y1 - y0));
  const ox = VBW / 2 - s * (x0 + x1) / 2, oy = VBH / 2 + s * (y0 + y1) / 2;
  const T = p => [ox + s * p[0], oy - s * p[1]];
  T.inv = q => [(q[0] - ox) / s, (oy - q[1]) / s];
  return T;
}

// a unit screen vector as far from parallel to all these directions as can be
function bbOffsetDir(dirs) {
  let best = [0, 1], bestv = -1;
  for (let a = 0; a < 180; a += 7.5) {
    const t = a * Math.PI / 180, n = [Math.cos(t), Math.sin(t)];
    let worst = 1;
    for (const d of dirs) {
      const L = Math.hypot(d[0], d[1]);
      const sin = Math.abs(n[0] * (-d[1]) - n[1] * d[0]) / L;     // screen y is flipped
      worst = Math.min(worst, sin);
    }
    if (worst > bestv) { bestv = worst; best = n; }
  }
  return best;
}

function bbCurveShapes(svg, c, T0, opts = {}) {
  const thumb = !!opts.thumb, faint = !!opts.faint;
  const T = T0 || bbFit(c);
  const k = thumb ? 2.6 : 1;                          // thumbnails are shrunk: draw thicker
  const delta = thumb ? 9 : 4.2;                        // half the gap between two strands
  const nodes = new Map(c.nodes.map(n => [n.id, n]));
  const P = id => T([nodes.get(id).x, nodes.get(id).y]);
  const g = svgEl("g", { class: faint ? "bb-faint" : "bb-curve" });
  if (faint) g.setAttribute("opacity", "0.28");
  svg.appendChild(g);
  // an offset per conjugate component, and for the flat chain
  const offs = new Map();
  for (const comp of c.conjugate_components) {
    const dirs = comp.edges.map(id => c.edges.find(e => e.id === id).dir);
    const n = bbOffsetDir(dirs);
    comp.edges.forEach(id => offs.set(id, n));
  }
  const flat = c.flat ? new Set(c.flat.edges) : new Set();
  let flatN = null;
  if (c.flat) flatN = bbOffsetDir(c.flat.edges.map(id => c.edges.find(e => e.id === id).dir));
  const color = e => e.role === "bridge" ? BB_COL.bridge : e.role === "cycle" ? BB_COL.cycle :
    e.label === "C" ? BB_COL.conj : "var(--ink)";
  const width = w => (1.7 + 0.9 * (w - 1)) * k;
  const unit = d => { const L = Math.hypot(d[0], d[1]); return [d[0] / L, -d[1] / L]; };
  const line = (pts, stroke, sw, extra = {}) => {
    g.appendChild(svgEl("polyline", { points: pts.map(p => p.join(",")).join(" "), fill: "none", stroke,
      "stroke-width": sw, "stroke-linejoin": "round", "stroke-linecap": "round", ...extra }));
  };
  const add = (a, v, t) => [a[0] + v[0] * t, a[1] + v[1] * t];
  const FAR = 4000;
  for (const e of c.edges) {
    const a = P(e.a), u = unit(e.dir);
    const b = e.b ? P(e.b) : add(a, u, FAR);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const kap = Math.min(12 * k, len / 3);
    if (flat.has(e.id)) continue;                     // drawn as a chain below
    if (e.label === "R") {
      line([a, b], color(e), width(e.weight));
      continue;
    }
    const n = offs.get(e.id) || [0, 1];
    const fa = nodes.get(e.a).fixed, fb = e.b ? nodes.get(e.b).fixed : null;
    for (const sg of [1, -1]) {
      const o = [n[0] * delta * sg, n[1] * delta * sg];
      const pts = [];
      if (fa) { pts.push(a, add(add(a, u, kap), o, 1)); } else pts.push(add(a, o, 1));
      if (!e.b) pts.push(add(b, o, 1));
      else if (fb) { pts.push(add(add(b, u, -kap), o, 1), b); } else pts.push(add(b, o, 1));
      line(pts, color(e), width(e.weight));
    }
  }
  // a flat cycle: its chain of edges, from one end to the other, twice
  if (c.flat) {
    const chain = c.flat.edges.map(id => c.edges.find(e => e.id === id));
    const ends = new Map();
    for (const e of chain) for (const v of [e.a, e.b]) ends.set(v, (ends.get(v) || 0) + 1);
    const [u0, v0] = [...ends.entries()].filter(([, m]) => m === 1).map(([v]) => v);
    const a = P(u0), b = P(v0);
    const u = [(b[0] - a[0]), (b[1] - a[1])], L = Math.hypot(u[0], u[1]);
    const uu = [u[0] / L, u[1] / L], kap = Math.min(12 * k, L / 3);
    c.flat.weights.forEach((wi, idx) => {
      const sg = idx === 0 ? 1 : -1, o = [flatN[0] * delta * sg, flatN[1] * delta * sg];
      line([a, add(add(a, uu, kap), o, 1), add(add(b, uu, -kap), o, 1), b], BB_COL.cycle, width(wi));
    });
  }
  if (faint) return T;
  // weights of the edges of Gamma, where more than 1
  if (!thumb) {
    for (const e of c.edges) {
      if (e.weight < 2 && !flat.has(e.id)) continue;
      if (flat.has(e.id) && e !== c.edges.find(x => x.id === c.flat.edges[0])) continue;
      const a = P(e.a), u = unit(e.dir);
      const b = e.b ? P(e.b) : add(a, u, 70);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const nrm = [-u[1], u[0]];
      const t = svgEl("text", { x: mid[0] + nrm[0] * 13, y: mid[1] + nrm[1] * 13 + 4, "font-size": 12,
        "text-anchor": "middle", fill: color(e), class: "bb-weight" });
      t.textContent = flat.has(e.id) ? `${c.flat.weights[0]} + ${c.flat.weights[1]}` :
        e.label === "C" ? `2×${e.weight}` : String(e.weight);
      g.appendChild(t);
    }
  }
  // the points
  const strand = c.flat ? c.flat.strand : {};
  for (const p of c.points) {
    const node = c.nodes.find(n => n.point === p.i);
    let q = P(node.id);
    if (strand[String(p.i)]) {
      const sg = strand[String(p.i)] === 1 ? 1 : -1;
      q = add(q, flatN, delta * sg);
    }
    bbDrawPoint(g, p.kind, q, thumb);
    if (!thumb) {
      const lab = svgEl("text", { x: q[0] + 10, y: q[1] - 9, "font-size": 12, fill: "var(--muted)" });
      lab.textContent = bbName(p.i);
      g.appendChild(lab);
    }
  }
  return T;
}

function bbShowCurve() {
  const c = bbCurrent();
  if (!c) return;
  const svg = document.getElementById("bb-curve");
  svg.innerHTML = "";
  bbCurveShapes(svg, c, null, {});
  if (svg._zoom) svg._zoom.apply();
  document.getElementById("bb-curve-name").textContent = bbLabel(c);
  const leg = document.getElementById("bb-legend");
  const key = (cls, text) => `<span><span class="bb-key ${cls}"></span>${text}</span>`;
  leg.innerHTML = key("bb-key-real", "real edge (fixed)") + key("bb-key-conj", "conjugate pair of edges") +
    (c.kind === "bridge" ? key("bb-key-bridge", "the bridge") : "") +
    (c.kind === "real_cycle" || c.kind === "flat_cycle" ? key("bb-key-cycle", "the cycle") : "") +
    key("bb-key-thin", "thin point") + key("bb-key-fat", "fat point");
  bbDetails(c);
  const list = bbListed(), i = list.findIndex(d => d.key === c.key);
  document.getElementById("bb-prev").disabled = i <= 0;
  document.getElementById("bb-next").disabled = i < 0 || i >= list.length - 1;
}

function bbDetails(c) {
  const el = document.getElementById("bb-details");
  const what = {
    bridge: "The cycle of Γ is a <b>bridge</b>: a conjugate pair of paths between two points fixed by the conjugation (in the quotient Γ/σ a tree, one conjugate part attached at two places).",
    real_cycle: "The cycle of Γ is <b>real</b> (fixed by the conjugation) and passes through points: the quotient Γ/σ has the cycle.",
    flat_cycle: "The cycle of Γ is <b>flat</b>: two parallel real edges with the same ends, of weights " +
      (c.flat ? c.flat.weights.join(" and ") : "") + " (one edge of weight " +
      (c.flat ? c.flat.weights[0] + c.flat.weights[1] : "") + " in the image).",
    genus0: "Genus 0 — listed only for comparison: no cycle.",
  }[c.kind];
  const pts = c.points.map(p => {
    let w = p.where;
    if (c.flat && c.flat.strand[String(p.i)]) w += ` (the edge of weight ${c.flat.weights[c.flat.strand[String(p.i)] - 1]})`;
    return `<li><b>${escapeHtml(bbName(p.i))}</b> (${p.kind}): ${escapeHtml(w)}</li>`;
  }).join("");
  const nodes = c.nodes.filter(n => n.det !== null || (n.point === null));
  const rows = nodes.map(n => {
    const where = n.point !== null ? escapeHtml(bbName(n.point)) : `(${bbShort(n.xs)}, ${bbShort(n.ys)})`;
    const kind = n.fixed ? "fixed" : "conjugate pair";
    return `<tr><td>${where}</td><td>${kind}</td><td>${n.valence}${n.legs ? ` + ${n.legs} leg${n.legs > 1 ? "s" : ""}` : ""}</td>` +
      `<td>${n.det === null ? "–" : n.det}</td></tr>`;
  }).join("");
  const comps = c.conjugate_components.length ?
    c.conjugate_components.map(k => `${k.edges.length} edge${k.edges.length > 1 ? "s" : ""}, attached at ${k.attachments} fixed point${k.attachments > 1 ? "s" : ""}`).join("; ") : "none";
  el.innerHTML = `<p class="mw-small">${what}</p>
    <p class="mw-small">Conjugate parts (each a pair K, σK): ${comps}. Conjugate pairs of ends: ${c.conjugate_end_pairs}.
      Product of the image's vertex multiplicities: <b>${c.image_mult}</b>.</p>
    <ul class="mw-small bb-where">${pts}</ul>
    <details class="bb-vertices"><summary>Vertices</summary>
      <table class="bb-table"><thead><tr><th>at</th><th>under σ</th><th>valence in Γ</th><th>|det| (image)</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="muted mw-small">A conjugate pair of vertices is one row (each of the two has that valence).
        |det|: the multiplicity of the image's vertex, from two of its three edges (weights in the image).</p>
    </details>`;
}
const bbShort = s => { const x = bridgesNum(s); return Number.isInteger(x) ? String(x) : x.toFixed(3).replace(/\.?0+$/, ""); };

// --- saving, export, open ---------------------------------------------------------------------
let bbSaveTimer = null;
function bbSave() {
  clearTimeout(bbSaveTimer);
  bbSaveTimer = setTimeout(() => {
    const el = document.getElementById("bb-saved");
    try {
      localStorage.setItem(BB_KEY, JSON.stringify(bbState()));
      el.textContent = "saved " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch (e) { el.textContent = "not saved"; }
  }, 300);
}
function bbState() {
  return { kind: "tropcurves.bridges.session", version: 1, degree: { kind: BB.kind, d: BB.d, a: BB.a, b: BB.b, custom: BB.custom },
           s: BB.s, points: BB.points, win: BB.win, cycles: BB.cycles, auto: BB.auto, show: BB.show };
}
function bbApply(st) {
  if (!st || st.kind !== "tropcurves.bridges.session") return false;
  const d = st.degree || {};
  Object.assign(BB, { kind: d.kind || "p2", d: d.d || 3, a: d.a || 2, b: d.b || 2, custom: d.custom || BB.custom,
                      s: st.s || 0, points: (st.points || []).map(p => ({ kind: p.kind, x: String(p.x), y: String(p.y) })),
                      win: st.win || BB.win, cycles: st.cycles !== false, auto: !!st.auto,
                      show: Object.assign({}, BB.show, st.show || {}) });
  return true;
}
function bbRestore() {
  try {
    const saved = localStorage.getItem(BB_KEY);
    if (saved && bbApply(JSON.parse(saved))) return;
  } catch (e) { /* a fresh start */ }
}
function bbFormFromState() {
  const set = (id, v) => { document.getElementById(id).value = v; };
  set("bb-kind", BB.kind); set("bb-d", BB.d); set("bb-a", BB.a); set("bb-b", BB.b);
  set("bb-delta", BB.custom); set("bb-s", BB.s);
  document.getElementById("bb-cycles").checked = BB.cycles;
  document.getElementById("bb-auto").checked = BB.auto;
  bbKindFields();
}
function bbKindFields() {
  document.querySelectorAll(".bb-p2").forEach(el => { el.hidden = BB.kind !== "p2"; });
  document.querySelectorAll(".bb-p1p1").forEach(el => { el.hidden = BB.kind !== "p1p1"; });
  document.querySelectorAll(".bb-custom").forEach(el => { el.hidden = BB.kind !== "custom"; });
}

function bbExport() {
  const out = bbState();
  if (BB.res) {
    out.found = { points: BB.res.points, delta: BB.res.delta, complete: BB.res.done && !BB.res.error,
                  real_cycles_searched: BB.res.cycles,
                  curves: bbSorted().map(c => ({ name: bbLabel(c), ...c })) };
  }
  downloadJSON(JSON.stringify(out, null, 1), "bridges.json");
}
function bbOpen(text) {
  let st;
  try { st = JSON.parse(text); } catch (e) { alert("That file is not JSON."); return; }
  if (!bbApply(st)) { alert("That is not a session saved from this page."); return; }
  bbFormFromState();
  bbDegreeChanged(true);
  if (st.found && st.found.curves) {
    BB.res = { delta: st.found.delta, points: st.found.points, curves: new Map(st.found.curves.map(c => [c.key, c])),
               flowKeys: new Set(), done: true, error: st.found.complete ? null : "the saved search was not finished",
               t0: 0, ms: 0, runs: 0, of: 0, cycles: st.found.real_cycles_searched };
    bbStatus();
    bbShowResults();
  }
}

// --- wiring -------------------------------------------------------------------------------
function bbWire() {
  const on = (id, ev, f) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, f); };
  on("modal-cancel", "click", closeModal);
  on("bb-kind", "change", e => { BB.kind = e.target.value; bbKindFields(); bbDegreeChanged(); });
  const num = (id, key) => on(id, "change", e => {
    const v = Math.round(+e.target.value);
    if (!Number.isFinite(v) || v < +e.target.min) { e.target.value = BB[key]; return; }
    BB[key] = v; bbDegreeChanged();
  });
  num("bb-d", "d"); num("bb-a", "a"); num("bb-b", "b"); num("bb-s", "s");
  on("bb-delta", "change", e => { BB.custom = e.target.value; bbDegreeChanged(); });
  on("bb-random", "click", () => bbGuard(() => {
    const kinds = BB.points.map(p => p.kind);
    BB.points = [];
    kinds.forEach(k => BB.points.push(bbRandomPoint(k)));
    bbDrawPlane(); bbCoords(); bbStaleNote(); bbSave();
    if (BB.auto) bbFind();
  }));
  on("bb-fitplane", "click", () => bbGuard(() => {
    bbFitPlane();
    const svg = document.getElementById("bb-plane");
    if (svg._zoom) svg._zoom.reset();
    bbDrawPlane(); bbSave();
  }));
  on("bb-cycles", "change", e => { BB.cycles = e.target.checked; bbSave(); });
  on("bb-auto", "change", e => { BB.auto = e.target.checked; bbSave(); });
  on("bb-find", "click", bbFind);
  on("bb-stop", "click", () => bbStop(false));
  on("bb-prev", "click", () => bbStepCurve(-1));
  on("bb-next", "click", () => bbStepCurve(1));
  on("bb-copy", "click", ev => copyPanelPng("bb-curve", resolvedVar("--panel", "#ffffff"), ev.target, "curve.png"));
  on("bb-export", "click", () => bbGuard(bbExport));
  on("bb-open", "click", () => document.getElementById("bb-open-file").click());
  on("bb-open-file", "change", ev => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (f) f.text().then(t => bbGuard(() => bbOpen(t)));
  });
  document.addEventListener("keydown", ev => {
    if (ev.target.closest && ev.target.closest("input, select, textarea")) return;
    if (!document.getElementById("modal").hidden) return;
    if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
      if (!bbCurrent()) return;
      bbStepCurve(ev.key === "ArrowRight" ? 1 : -1);
      ev.preventDefault();
    }
  });
  // the points' own dragging first, so it is not a pan
  bbWirePlane(document.getElementById("bb-plane"));
  ["bb-plane", "bb-curve"].forEach(id => makeZoomable(document.getElementById(id)));
  const panelHelp = (sel, key) => {
    const h = document.querySelector(sel);
    if (!h || h.querySelector(".help-btn")) return;
    h.classList.add("with-help");
    h.appendChild(helpButton(key));
  };
  panelHelp("#bb-setup .section-head h2", "bridgesSetup");
  panelHelp("#bb-results .view-head h2", "bridgesResults");
  panelHelp("#bb-view .view-head h2", "bridgesCurve");
  const top = document.getElementById("btn-help");
  if (top) top.addEventListener("click", ev => { ev.helpClick = true; toggleHelp(top, "bridgesTop"); });
}

function bbStepCurve(dir) {
  const list = bbListed(), i = list.findIndex(c => c.key === BB.sel);
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  BB.sel = list[j].key;
  const svg = document.getElementById("bb-curve");
  if (svg._zoom) svg._zoom.reset();
  bbShowResults();
  const card = document.querySelector(`.bb-card[data-key="${CSS.escape(BB.sel)}"]`);
  if (card) card.scrollIntoView({ block: "nearest" });
}

bbBoot().catch(err => {
  document.getElementById("boot-msg").innerHTML =
    '<span class="err">Failed to start: ' + escapeHtml(err.message) + "</span>";
  console.error(err);
});
