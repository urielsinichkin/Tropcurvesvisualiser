"use strict";
// ---------------------------------------------------------------------------
// Bridges & broccoli: the family of genus-1 real tropical curves through thin
// and fat points.
//
// Choose a degree Delta and s; place |Delta| - 2s - 1 thin points and s fat
// points. The plane tropical curves of genus 1 with a conjugation (an
// involution of the abstract curve compatible with the map) through them --
// thin points fixed by it, fat points on vertices or on conjugate edges --
// form a one-parameter family: a 1-dimensional complex. Its 1-cells are the
// curves of one combinatorial type, moving with one parameter (bridges, real
// cycles, flat cycles); its 0-cells the curves where cells end and meet (an
// edge contracted, a point reaching a vertex, a cycle collapsing). The page
// draws the complex as a graph, and a cell's curve with a slider along it.
//
// The search (search.js, family mode) runs in a Web Worker, in floating
// point, a run at a time: the tree run first, then one run per point for
// cycles through the points. Each batch of flows goes to Python
// (tropcurves/bridges.py, Family), which rebuilds it exactly, labels it, and
// builds the cells and where they end.
//
// web/app.js is loaded first, in library mode, for Python, zoom, export and help.
// ---------------------------------------------------------------------------
const BB_KEY = "tropcurves.bridges.v1";
const BB_COL = { conj: "#d9822b", bridge: "#d62728", cycle: "#1f77b4", fat: "#d9822b",
                 flat_cycle: "#17a398", real_cycle: "#1f77b4", collapse: "#8a8a8f" };
const BB_KIND_NAME = { bridge: "bridge", real_cycle: "real cycle", flat_cycle: "flat cycle",
                       collapse: "collapsed cycle", genus0: "genus 0" };

const BB = {
  kind: "p2", d: 3, a: 2, b: 2, custom: "(-1,0)*3, (0,-1)*3, (1,1)*3",
  s: 1,
  points: [],          // [{ kind: "thin" | "fat", x: "1.25", y: "-3.5" }] -- thin ones first
  win: { x0: -10, x1: 10, y0: -7, y1: 7 },
  cycles: true, auto: false,
  lifts: null,         // the lifts (tropcurves.families.export), once asked for
  res: null,           // the search: { delta, points, done, error, ms, runs, of, cx: the complex }
  sel: null,           // { kind: "cell" | "vertex", key }
  lam: 0.5,            // where on the chosen cell (0..1)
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
    const p = { kind, x: bbRandomCoord(cx - mx, cx + mx), y: bbRandomCoord(cy - my, cy + my), ...bbDefaultLift(kind) };
    if (!BB.points.some(q => q.x === p.x || q.y === p.y)) return p;
  }
}
// leading coefficients of a point's lift: nonzero, real for a thin point,
// with a nonzero imaginary part for a fat one (a generic pair)
function bbDefaultLift(kind) {
  const r = () => { const n = 1 + Math.floor(Math.random() * 5), d = 1 + Math.floor(Math.random() * 3);
                    return (Math.random() < 0.5 ? "-" : "") + (d === 1 ? n : n + "/" + d); };
  if (kind === "thin") return { xi: r(), eta: r() };
  const im = () => { const n = 1 + Math.floor(Math.random() * 3); return (Math.random() < 0.5 ? "-" : "+") + (n === 1 ? "" : n) + "i"; };
  return { xi: r() + im(), eta: r() + im() };
}
function bbFixLift(p) {
  const real = v => !/i/.test(String(v));
  if (!p.xi || !p.eta || (p.kind === "thin" && !(real(p.xi) && real(p.eta))) ||
      (p.kind === "fat" && real(p.xi) && real(p.eta))) Object.assign(p, bbDefaultLift(p.kind));
  return p;
}
// keep the points there are, adding or dropping some to have thin and s fat
function bbEnsurePoints(thin, fat) {
  const t = BB.points.filter(p => p.kind === "thin"), f = BB.points.filter(p => p.kind === "fat");
  // a fat point too many becomes thin when thin ones are short, and back
  while (t.length < thin && f.length > fat) t.push({ ...f.pop(), kind: "thin" });
  while (f.length < fat && t.length > thin) f.push({ ...t.pop(), kind: "fat" });
  t.length = Math.min(t.length, Math.max(0, thin));
  f.length = Math.min(f.length, fat);
  BB.points = [...t, ...f].map(bbFixLift);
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
  // the chosen curve, faintly, when it was found for these very points
  const cur = bbCurrent();
  if (cur && bbResultsFresh()) bbCurveShapes(svg, cur, T, { faint: true, u: bbU(cur) });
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
    [["xi", "ξ"], ["eta", "η"]].forEach(([c, sym]) => {
      const lab = document.createElement("label");
      lab.className = "bb-lift-coef";
      lab.title = p.kind === "thin" ? "Leading coefficient of the lift (a nonzero rational)" :
        "Leading coefficient of the lift p (a nonzero Gaussian rational such as 2-3i/2; the other point is its conjugate)";
      lab.textContent = sym + " ";
      const inp = document.createElement("input");
      inp.type = "text"; inp.value = p[c]; inp.size = 7; inp.spellcheck = false;
      inp.setAttribute("aria-label", `${bbName(i)} ${c}`);
      inp.onchange = () => {
        let v;
        try { v = api("families_number", inp.value.trim(), p.kind === "thin"); }
        catch (e) { inp.value = p[c]; reportError(e); return; }
        p[c] = v; inp.value = v;
        BB.lifts = null;
        bbShowLifts();
        bbSave();
      };
      lab.appendChild(inp);
      row.appendChild(lab);
    });
    box.appendChild(row);
  });
}

// --- the search ---------------------------------------------------------------------------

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
    self.postMessage({ id: m.id, ok: true, flows: out.flows, stats: out.stats });
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err) });
  }
};`;
    bbWorker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
  } catch (e) {
    bbWorkerFailed = true;
    bbWorker = null;
  }
  return bbWorker;
}

// The tree run, then (if asked) one run per point for cycles through it; each
// run's flows go to Python, which adds them to the complex.
function bbFind() {
  bbGuard(() => {
    const info = bbDegreeInfo();
    if (info.thin < 0) throw new Error("too many fat points for this degree");
    bbStop(true);
    const job = ++bbJob;
    const delta = info.delta, points = BB.points.map(p => ({ ...p }));
    const runs = [null].concat(BB.cycles ? points.map((_, c) => c) : []);
    api("bridges_family_start", delta, points);
    BB.res = { delta, points, done: false, error: null, t0: performance.now(), ms: 0, runs: 0, of: runs.length,
               cycles: BB.cycles, cx: null, summary: null, flowKeys: new Set() };
    BB.sel = null;
    document.getElementById("bb-stop").hidden = false;
    document.getElementById("bb-find").disabled = true;
    bbStatus();
    bbShowResults();
    const step = k => {
      if (job !== bbJob) return;
      if (k >= runs.length) { bbWalk(job); return; }
      const msg = { id: job, delta, points, runs: [runs[k]], timeLimit: 600000 };
      const after = data => {
        if (job !== bbJob) return;
        bbGuard(() => bbTake(data, k));
        if (BB.res && !BB.res.error) setTimeout(() => step(k + 1), 0); else bbFinish();
      };
      const w = bbMakeWorker();
      if (w) {
        w.onmessage = e => { if (e.data.id === job) after(e.data); };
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
          after(data);
        }, 30);
      }
    };
    step(0);
  });
}

function bbTake(data, k) {
  const R = BB.res;
  if (!R) return;
  R.runs = k + 1;
  if (!data.ok) { R.error = data.error; bbStatus(); return; }
  const fresh = data.flows.filter(f => !R.flowKeys.has(f.key));
  fresh.forEach(f => R.flowKeys.add(f.key));
  if (fresh.length) R.summary = api("bridges_family_add", fresh);
  R.ms = performance.now() - R.t0;
  bbStatus();
}

// From the rigid curves found, walk on: every way each curve regenerates, a
// few curves a call, so the page stays responsive and shows how far it is.
function bbWalk(job) {
  const R = BB.res;
  if (!R || job !== bbJob) return;
  R.walking = true;
  const tick = () => {
    if (job !== bbJob || !BB.res) return;
    let st;
    try { st = api("bridges_family_walk", 15); }
    catch (e) { R.error = String(e.message || e); bbFinish(); return; }
    R.walk = st;
    R.summary = Object.assign({}, R.summary, { cells: st.cells, vertices: st.vertices });
    R.ms = performance.now() - R.t0;
    bbStatus();
    if (st.done) bbFinish(); else setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}

function bbFinish() {
  const R = BB.res;
  if (R) {
    R.done = true;
    R.ms = performance.now() - R.t0;
    try { R.cx = api("bridges_family"); } catch (e) { reportError(e); }
  }
  document.getElementById("bb-stop").hidden = true;
  document.getElementById("bb-find").disabled = false;
  bbStatus();
  bbShowResults();
  BB.lifts = null;
  bbShowLifts();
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
  BB.lifts = null;
  bbStatus();
  bbShowResults();
  bbShowLifts();
}

// --- lifts to Puiseux series (tropcurves/families.py) -----------------------------------------
const BB_LIFT_STATUS = {
  lifted: "lifted", empty: "no lift", second_order: "needs second order",
  unsupported: "not supported yet", error: "error", mixed: "mixed",
};
function bbShowLifts() {
  const sec = document.getElementById("bb-lifts");
  const R = BB.res;
  const ready = !!(R && R.done && R.cx && R.cx.cells && R.cx.cells.length && !R.error);
  sec.hidden = !(R && R.cx && R.cx.cells && R.cx.cells.length);
  document.getElementById("bb-lift").disabled = !ready;
  document.getElementById("bb-download").disabled = !BB.lifts;
  const ul = document.getElementById("bb-lift-summary");
  const st = document.getElementById("bb-lift-status");
  if (!BB.lifts) {
    ul.innerHTML = "";
    st.textContent = ready ? "" : "find the whole family first";
    return;
  }
  const L = BB.lifts;
  const fams = [];
  L.cells.forEach(c => (c.lift.variants || []).forEach(v => (v.families || []).forEach(f => fams.push([c, f]))));
  const realN = fams.filter(([, f]) => f.real && f.real.real).length;
  st.textContent = `${L.cells.length} cells · ${fams.length} famil${fams.length === 1 ? "y" : "ies"} of curves, ${realN} with real members`;
  const byStatus = {};
  L.cells.forEach(c => { byStatus[c.lift.status] = (byStatus[c.lift.status] || 0) + 1; });
  ul.innerHTML = Object.entries(byStatus).map(([k, n]) =>
    `<li><b>${n}</b> cell${n === 1 ? "" : "s"}: ${escapeHtml(BB_LIFT_STATUS[k] || k)}</li>`).join("");
}
function bbLift() {
  const R = BB.res;
  if (!R || !R.done || !R.cx) return;
  const st = document.getElementById("bb-lift-status");
  st.textContent = "lifting…";
  document.getElementById("bb-lift").disabled = true;
  // let the status paint before Python takes the thread
  setTimeout(() => {
    try {
      BB.lifts = api("families_lift", BB.points.map(p => ({ xi: p.xi, eta: p.eta })));
    } catch (e) { BB.lifts = null; reportError(e); }
    bbShowLifts();
    if (BB.sel) bbShowResults();
  }, 30);
}
function bbLiftOf(key) {
  if (!BB.lifts) return null;
  const c = BB.lifts.cells.find(x => x.key === key);
  return c ? c.lift : null;
}
function bbLiftHtml(c) {
  const L = bbLiftOf(c.key);
  if (!L) return "";
  const fams = [];
  (L.variants || []).forEach(v => (v.families || []).forEach(f => fams.push(f)));
  const why = L.why || ((L.variants || []).find(v => v.why) || {}).why || "";
  const par = { mu: "μ (the leading coefficient of the cell's parameter)", kappa0: "κ₀ (the gap between the two split ends)" };
  const items = fams.map((f, k) => {
    const r = f.real || {};
    const real = r.real === true ? "has real members" + (r.kappa0 ? ` (${escapeHtml(r.kappa0)})` : "") :
      r.real === false ? "no real members" : "realness not decided";
    return `<li>family ${k + 1}: parameter ${escapeHtml(par[f.parameter] || f.parameter || "none")}; ${real}</li>`;
  }).join("");
  return `<p class="mw-small"><b>Lifts:</b> ${escapeHtml(BB_LIFT_STATUS[L.status] || L.status)}${why ? " — " + escapeHtml(why) : ""}</p>` +
    (items ? `<ul class="mw-small">${items}</ul>` : "");
}
function bbDownloadFamilies() {
  if (!BB.lifts) return;
  downloadJSON(JSON.stringify(BB.lifts, null, 1), "families.json");
}
function bbDrawPolygon() {
  openSubdivisionEditor(cells => bbGuard(() => {
    const H = jsHull(cells.flat());
    if (H.length < 3) throw new Error("draw a polygon with nonzero area");
    const ends = [];
    for (let k = 0; k < H.length; k++) {
      const a = H[k], b = H[(k + 1) % H.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const g = Math.abs(gcdInt(dx, dy));
      ends.push(`(${dy / g},${-dx / g})*${g}`);
    }
    BB.kind = "custom";
    BB.custom = ends.join(", ");
    bbFormFromState();
    bbDegreeChanged();
  }));
}
function gcdInt(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; }

function bbStatus() {
  const el = document.getElementById("bb-status");
  const R = BB.res;
  if (!R) { el.textContent = ""; return; }
  const sec = (R.ms / 1000).toFixed(R.ms < 10000 ? 1 : 0) + " s";
  const S = R.summary || { cells: 0, vertices: 0 };
  const found = `${S.cells} famil${S.cells === 1 ? "y" : "ies"} (1-cells), ${S.vertices} special curve${S.vertices === 1 ? "" : "s"} (0-cells)`;
  let text;
  if (!R.done && R.walking) {
    const w = R.walk || { walked: 0, pending: 0 };
    text = `Following the families… ${found} so far (${sec}; ${w.walked} curves regenerated, ${w.pending} to go)`;
  } else if (!R.done) {
    text = R.runs === 0 ? "Finding the rigid curves…" :
      `Finding the rigid curves… (${sec}; cycles through the points: ${R.runs - 1} of ${R.of - 1} points done)`;
  } else if (R.error) {
    text = (R.error === "stopped" ? "Stopped" : "Not finished: " + R.error) + ` — ${found} found (${sec}). The picture may be incomplete.`;
  } else {
    text = `Done in ${sec}: ${found}` + (R.cycles ? "." : " — cycles through the points not searched, so the picture may be incomplete.");
  }
  if (S.rejected) text += ` ${S.rejected} proposal${S.rejected === 1 ? "" : "s"} failed the exact check.`;
  el.textContent = text;
  el.classList.toggle("err", !!(R.done && R.error && R.error !== "stopped"));
}

// the points moved since the family was computed
function bbResultsFresh() {
  const R = BB.res;
  return !!R && R.points.length === BB.points.length &&
    R.points.every((p, i) => p.x === BB.points[i].x && p.y === BB.points[i].y && p.kind === BB.points[i].kind);
}
function bbStaleNote() {
  const none = document.getElementById("bb-none");
  if (BB.res && !bbResultsFresh()) {
    none.hidden = false;
    none.textContent = "The points have moved: this family is for the old positions. Find the family again.";
  } else none.hidden = true;
}

// --- the complex ------------------------------------------------------------------------------
const bbCells = () => (BB.res && BB.res.cx ? BB.res.cx.cells : []);
const bbVerts = () => (BB.res && BB.res.cx ? BB.res.cx.vertices : []);
function bbCurrent() {
  if (!BB.sel || !BB.res || !BB.res.cx) return null;
  const list = BB.sel.kind === "cell" ? bbCells() : bbVerts();
  return list.find(x => x.key === BB.sel.key) || null;
}
const bbIsCell = c => c && c.lo !== undefined;
// the parameter u for the slider's place on a cell (a ray: far enough to see it move)
function bbRange(c) {
  if (c.hi !== null) return [c.lo, c.hi];
  const xs = c.nodes.map(n => n.x + c.lo * n.vx), ys = c.nodes.map(n => n.y + c.lo * n.vy);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1);
  const v = Math.max(...c.nodes.map(n => Math.hypot(n.vx, n.vy)), 1e-9);
  return [c.lo, c.lo + 1.2 * size / v];
}
function bbU(c) {
  if (!bbIsCell(c)) return 0;
  const [a, b] = bbRange(c);
  return a + (b - a) * BB.lam;
}
function bbVertexName(v) {
  const i = bbVerts().indexOf(v);
  return `${BB_KIND_NAME[v.kind]} curve ${i + 1}`;
}
function bbCellName(c) {
  const i = bbCells().indexOf(c);
  return `${BB_KIND_NAME[c.kind]} family ${i + 1}`;
}
const bbCompOf = key => {
  const cx = BB.res.cx;
  return cx.components.findIndex(cm => cm.cells.includes(key) || cm.vertices.includes(key));
};

function bbShowResults() {
  const sec = document.getElementById("bb-results"), view = document.getElementById("bb-view");
  const cx = BB.res && BB.res.cx;
  sec.hidden = !BB.res;
  if (!cx) { view.hidden = true; document.getElementById("bb-graph").innerHTML = ""; bbDrawPlane(); return; }
  const comps = cx.components.filter(c => c.cells.length || c.vertices.length);
  const rays = cx.cells.reduce((s, c) => s + c.ends.filter(e => e === null).length, 0);
  const loops = comps.reduce((s, c) => s + c.loops, 0);
  const collapses = cx.vertices.filter(v => v.kind === "collapse").length;
  const folds = cx.vertices.filter(v => v.degree === 1 && v.kind !== "collapse").length;
  document.getElementById("bb-total").textContent = comps.length ?
    `(${comps.length} component${comps.length === 1 ? "" : "s"})` : "";
  const sum = document.getElementById("bb-summary");
  sum.innerHTML = cx.cells.length || cx.vertices.length ?
    `<b>${cx.cells.length}</b> families of one type (edges), <b>${cx.vertices.length}</b> curves where they end or meet (dots);
     <b>${rays}</b> going off to infinity (∞), <b>${collapses}</b> where the cycle shrinks to a point (squares),
     <b>${folds}</b> where the family turns back (a dot on one edge); <b>${loops}</b> independent loop${loops === 1 ? "" : "s"}.` :
    (BB.res.done ? "No genus-1 curves with a conjugation through these points." : "");
  const list = document.getElementById("bb-comps");
  list.innerHTML = comps.length > 1 ? comps.map((c, i) =>
    `<li><button type="button" class="linklike" data-comp="${i}">Component ${i + 1}</button>: ${c.cells.length} edge${c.cells.length === 1 ? "" : "s"},
      ${c.vertices.length} dot${c.vertices.length === 1 ? "" : "s"}, ${c.rays} to ∞, ${c.loops} loop${c.loops === 1 ? "" : "s"}</li>`).join("") : "";
  list.querySelectorAll("[data-comp]").forEach(b => {
    b.onclick = () => bbZoomComponent(+b.dataset.comp);
  });
  if (!bbCurrent()) {
    const first = cx.cells[0];
    BB.sel = first ? { kind: "cell", key: first.key } : cx.vertices[0] ? { kind: "vertex", key: cx.vertices[0].key } : null;
    BB.lam = 0.5;
  }
  bbDrawGraph();
  bbStaleNote();
  view.hidden = !bbCurrent();
  if (bbCurrent()) bbShowCurve();
  bbDrawPlane();
}

// --- the graph of the complex: a force layout, per component -------------------------------
let bbLayout = null;     // { key -> [x, y] } for the complex shown
function bbLayoutGraph(cx) {
  const pos = new Map();
  const comps = cx.components.filter(c => c.cells.length || c.vertices.length);
  // nodes: the 0-cells, and a stub for each end at infinity
  const nodesOf = [], edgesOf = [];
  for (const comp of comps) {
    const ns = comp.vertices.slice(), es = [];
    for (const key of comp.cells) {
      const c = cx.cells.find(x => x.key === key);
      const ends = c.ends.map((e, i) => e === null ? `∞${key}#${i}` : e);
      ends.forEach(e => { if (e.startsWith("∞")) ns.push(e); });
      es.push([ends[0], ends[1] === undefined ? ends[0] : ends[1]]);
    }
    nodesOf.push(ns); edgesOf.push(es);
  }
  // each component in its own box, side by side in rows
  const sizes = nodesOf.map(ns => Math.max(1, Math.sqrt(ns.length)));
  let x0 = 0, y0 = 0, rowH = 0;
  const W = Math.max(8, Math.sqrt(sizes.reduce((s, z) => s + z * z, 0)) * 1.6);
  comps.forEach((comp, ci) => {
    const ns = nodesOf[ci], es = edgesOf[ci], z = sizes[ci];
    if (x0 + z > W && x0 > 0) { x0 = 0; y0 += rowH + 1; rowH = 0; }
    const P = new Map(ns.map((k, i) => {
      const t = 2 * Math.PI * i / ns.length;
      return [k, [Math.cos(t) * z / 2, Math.sin(t) * z / 2]];
    }));
    // Fruchterman-Reingold
    const k = z / Math.sqrt(ns.length + 1) * 0.9;
    let temp = z / 4;
    for (let it = 0; it < 300; it++) {
      const disp = new Map(ns.map(n => [n, [0, 0]]));
      for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
        const a = P.get(ns[i]), b = P.get(ns[j]);
        let dx = a[0] - b[0], dy = a[1] - b[1];
        let d = Math.hypot(dx, dy) || 1e-3;
        const f = k * k / d;
        dx /= d; dy /= d;
        disp.get(ns[i])[0] += dx * f; disp.get(ns[i])[1] += dy * f;
        disp.get(ns[j])[0] -= dx * f; disp.get(ns[j])[1] -= dy * f;
      }
      for (const [u, v] of es) {
        if (u === v) continue;
        const a = P.get(u), b = P.get(v);
        let dx = a[0] - b[0], dy = a[1] - b[1];
        const d = Math.hypot(dx, dy) || 1e-3;
        const f = d * d / k;
        dx /= d; dy /= d;
        disp.get(u)[0] -= dx * f; disp.get(u)[1] -= dy * f;
        disp.get(v)[0] += dx * f; disp.get(v)[1] += dy * f;
      }
      for (const n of ns) {
        const dd = disp.get(n), L = Math.hypot(dd[0], dd[1]) || 1;
        const p = P.get(n);
        p[0] += dd[0] / L * Math.min(L, temp);
        p[1] += dd[1] / L * Math.min(L, temp);
      }
      temp *= 0.985;
    }
    const xs = [...P.values()].map(p => p[0]), ys = [...P.values()].map(p => p[1]);
    const mx = Math.min(...xs), my = Math.min(...ys);
    const w = Math.max(...xs) - mx || 1, h = Math.max(...ys) - my || 1, sc = z / Math.max(w, h);
    for (const [n, p] of P) pos.set(n, [x0 + (p[0] - mx) * sc, y0 + (p[1] - my) * sc]);
    comp.box = [x0, y0, x0 + w * sc, y0 + h * sc];
    x0 += z + 1;
    rowH = Math.max(rowH, h * sc);
  });
  return { pos, comps, edgesOf };
}

function bbDrawGraph() {
  const svg = document.getElementById("bb-graph");
  svg.innerHTML = "";
  const cx = BB.res && BB.res.cx;
  if (!cx) return;
  if (!bbLayout || bbLayout.cx !== cx) bbLayout = { cx, ...bbLayoutGraph(cx) };
  const { pos } = bbLayout;
  if (!pos.size) return;
  const xs = [...pos.values()].map(p => p[0]), ys = [...pos.values()].map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = 22, s = Math.min((VBW - 2 * pad) / Math.max(x1 - x0, 1e-6), (VBH - 2 * pad) / Math.max(y1 - y0, 1e-6));
  const ox = (VBW - s * (x1 - x0)) / 2, oy = (VBH - s * (y1 - y0)) / 2;
  const T = p => [ox + (p[0] - x0) * s, oy + (p[1] - y0) * s];
  bbLayout.T = T;
  const sel = BB.sel || {};
  // edges: the 1-cells (curved apart when several join the same two dots)
  const pairCount = new Map();
  const gE = svgEl("g", {}), gN = svgEl("g", {});
  svg.append(gE, gN);
  for (const c of cx.cells) {
    const ends = c.ends.map((e, i) => e === null ? `∞${c.key}#${i}` : e);
    const a = T(pos.get(ends[0])), b = T(pos.get(ends[1] === undefined ? ends[0] : ends[1]));
    const pk = [ends[0], ends[1]].sort().join("|");
    const nth = pairCount.get(pk) || 0;
    pairCount.set(pk, nth + 1);
    let d;
    if (ends[0] === ends[1]) {
      const r = 14 + 6 * nth;
      d = `M ${a[0]} ${a[1]} c ${-r} ${-2 * r} ${r} ${-2 * r} 0 0`;
    } else {
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const off = nth === 0 ? 0 : (nth % 2 ? 1 : -1) * Math.ceil(nth / 2) * 12;
      const qx = mx - (b[1] - a[1]) / L * off, qy = my + (b[0] - a[0]) / L * off;
      d = `M ${a[0]} ${a[1]} Q ${qx} ${qy} ${b[0]} ${b[1]}`;
    }
    const chosen = sel.kind === "cell" && sel.key === c.key;
    const col = BB_COL[c.kind] || "var(--ink)";
    gE.appendChild(keepSize(svgEl("path", { d, fill: "none", stroke: col, "stroke-width": chosen ? 4 : 1.8,
      "stroke-dasharray": c.ends.includes(null) ? "5 3" : "none", opacity: chosen ? 1 : 0.85 }), { sw: chosen ? 4 : 1.8 }));
    const hit = keepSize(svgEl("path", { d, fill: "none", stroke: "transparent", "stroke-width": 14,
      class: "bb-hit", "data-cell": c.key }), { sw: 14 });
    const title = svgEl("title", {});
    title.textContent = bbCellName(c);
    hit.appendChild(title);
    gE.appendChild(hit);
  }
  // dots: the 0-cells; squares where the cycle collapses; ∞ for ends at infinity
  for (const [k, p] of pos) {
    const q = T(p);
    if (k.startsWith("∞")) {
      const t = keepSize(svgEl("text", { x: q[0], y: q[1] + 4, "text-anchor": "middle", "font-size": 12,
        fill: "var(--muted)" }), { fs: 12, at: q, d: [0, 4] });
      t.textContent = "∞";
      gN.appendChild(t);
      continue;
    }
    const v = cx.vertices.find(x => x.key === k);
    const chosen = sel.kind === "vertex" && sel.key === k;
    const col = BB_COL[v.kind] || "var(--ink)";
    const r = chosen ? 7 : 5;
    let el;
    if (v.kind === "collapse") {
      el = keepSize(svgEl("rect", { x: q[0] - r, y: q[1] - r, width: 2 * r, height: 2 * r, fill: "var(--panel)",
        stroke: col, "stroke-width": 2 }), { sw: 2 });
    } else {
      el = keepSize(svgEl("circle", { cx: q[0], cy: q[1], r, fill: col, stroke: chosen ? "var(--ink)" : "var(--panel)",
        "stroke-width": chosen ? 2.5 : 1.5 }), { r, sw: chosen ? 2.5 : 1.5 });
    }
    gN.appendChild(el);
    const hit = keepSize(svgEl("circle", { cx: q[0], cy: q[1], r: 12, fill: "transparent", class: "bb-hit",
      "data-vertex": k }), { r: 12 });
    const title = svgEl("title", {});
    title.textContent = bbVertexName(v) + (v.degree ? ` — ${v.degree} famil${v.degree === 1 ? "y" : "ies"} meet here` : " — on no family");
    hit.appendChild(title);
    gN.appendChild(hit);
  }
  if (svg._zoom) svg._zoom.apply();
}

function bbZoomComponent(i) {
  const svg = document.getElementById("bb-graph");
  const comp = bbLayout && bbLayout.comps[i];
  if (!comp || !svg._zoom) return;
  const key = comp.cells[0] ? { kind: "cell", key: comp.cells[0] } : { kind: "vertex", key: comp.vertices[0] };
  BB.sel = key; BB.lam = 0.5;
  bbShowResults();
}

function bbWireGraph(svg) {
  svg.addEventListener("click", ev => {
    const t = ev.target.closest && ev.target.closest(".bb-hit");
    if (!t) return;
    if (t.dataset.cell) BB.sel = { kind: "cell", key: t.dataset.cell };
    else if (t.dataset.vertex) BB.sel = { kind: "vertex", key: t.dataset.vertex };
    BB.lam = 0.5;
    bbResetCurveZoom();
    bbGuard(bbShowResults);
  });
}
function bbResetCurveZoom() {
  const big = document.getElementById("bb-curve");
  if (big._zoom) big._zoom.reset();
}

// --- drawing a curve ---------------------------------------------------------------------
// Real edges as plain lines; a conjugate pair as two strands a little apart
// (the two edges e and sigma(e), whose images coincide); the bridge's strands
// red, a cycle blue; a flat cycle as two parallel real strands. A node fixed
// by the conjugation joins the strands; a pair of conjugate nodes is drawn
// twice, once on each strand. Node positions are x + u vx (u: where on the cell).
const bbAt = (n, u) => [n.x + u * n.vx, n.y + u * n.vy];
function bbFit(c) {
  // a cell: fit its whole range, so the picture keeps still while it moves
  const us = bbIsCell(c) ? bbRange(c) : [0];
  const ps = [];
  for (const u of us) for (const n of c.nodes) ps.push(bbAt(n, u));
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
  const faint = !!opts.faint, u = opts.u || 0;
  const T = T0 || bbFit(c);
  const delta = 4.2;                                    // half the gap between two strands
  const nodes = new Map(c.nodes.map(n => [n.id, n]));
  const P = id => T(bbAt(nodes.get(id), u));
  const g = svgEl("g", { class: faint ? "bb-faint" : "bb-curve" });
  if (faint) g.setAttribute("opacity", "0.28");
  svg.appendChild(g);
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
  const width = w => 1.7 + 0.9 * (w - 1);
  const unit = d => { const L = Math.hypot(d[0], d[1]); return [d[0] / L, -d[1] / L]; };
  const line = (pts, stroke, sw) => {
    g.appendChild(svgEl("polyline", { points: pts.map(p => p.join(",")).join(" "), fill: "none", stroke,
      "stroke-width": sw, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  };
  const add = (a, v, t) => [a[0] + v[0] * t, a[1] + v[1] * t];
  const FAR = 4000;
  for (const e of c.edges) {
    if (flat.has(e.id)) continue;                     // drawn as a chain below
    const a = P(e.a), un = unit(e.dir);
    const b = e.b ? P(e.b) : add(a, un, FAR);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (e.b && len < 1e-6) continue;                  // contracted here
    const kap = Math.min(12, len / 3);
    if (e.label === "R") { line([a, b], color(e), width(e.weight)); continue; }
    const n = offs.get(e.id) || [0, 1];
    const fa = nodes.get(e.a).fixed, fb = e.b ? nodes.get(e.b).fixed : null;
    for (const sg of [1, -1]) {
      const o = [n[0] * delta * sg, n[1] * delta * sg];
      const pts = [];
      if (fa) pts.push(a, add(add(a, un, kap), o, 1)); else pts.push(add(a, o, 1));
      if (!e.b) pts.push(add(b, o, 1));
      else if (fb) pts.push(add(add(b, un, -kap), o, 1), b); else pts.push(add(b, o, 1));
      line(pts, color(e), width(e.weight));
    }
  }
  if (c.flat) {
    const chain = c.flat.edges.map(id => c.edges.find(e => e.id === id));
    const ends = new Map();
    for (const e of chain) for (const v of [e.a, e.b]) ends.set(v, (ends.get(v) || 0) + 1);
    const tips = [...ends.entries()].filter(([, m]) => m === 1).map(([v]) => v);
    if (tips.length === 2) {
      const a = P(tips[0]), b = P(tips[1]);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L > 1e-6) {
        const uu = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], kap = Math.min(12, L / 3);
        c.flat.weights.forEach((wi, idx) => {
          const sg = idx === 0 ? 1 : -1, o = [flatN[0] * delta * sg, flatN[1] * delta * sg];
          line([a, add(add(a, uu, kap), o, 1), add(add(b, uu, -kap), o, 1), b], BB_COL.cycle, width(wi));
        });
      }
    }
  }
  if (faint) return T;
  // weights of the edges of Gamma, where more than 1
  for (const e of c.edges) {
    const isFlat = flat.has(e.id);
    if (e.weight < 2 && !isFlat) continue;
    if (isFlat && e.id !== c.flat.edges[0]) continue;
    const a = P(e.a), un = unit(e.dir);
    const b = e.b ? P(e.b) : add(a, un, 70);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], nrm = [-un[1], un[0]];
    const t = svgEl("text", { x: mid[0] + nrm[0] * 13, y: mid[1] + nrm[1] * 13 + 4, "font-size": 12,
      "text-anchor": "middle", fill: color(e), class: "bb-weight" });
    t.textContent = isFlat ? `${c.flat.weights[0]} + ${c.flat.weights[1]}` :
      e.label === "C" ? `2×${e.weight}` : String(e.weight);
    g.appendChild(t);
  }
  // a cycle collapsed to a point: a ring at that vertex
  for (const n of c.nodes) {
    if (!n.genus) continue;
    const q = P(n.id);
    g.appendChild(keepSize(svgEl("circle", { cx: q[0], cy: q[1], r: 9, fill: "none", stroke: BB_COL.collapse,
      "stroke-width": 2, "stroke-dasharray": "3 2" }), { r: 9, sw: 2 }));
  }
  // the points
  const strand = c.flat ? c.flat.strand : {};
  for (const p of c.points) {
    const node = c.nodes.find(n => n.point === p.i);
    let q = P(node.id);
    if (strand[String(p.i)] && flatN) q = add(q, flatN, delta * (strand[String(p.i)] === 1 ? 1 : -1));
    bbDrawPoint(g, p.kind, q, false);
    const lab = svgEl("text", { x: q[0] + 10, y: q[1] - 9, "font-size": 12, fill: "var(--muted)" });
    lab.textContent = bbName(p.i);
    g.appendChild(lab);
  }
  return T;
}

let bbCurveT = null;
function bbShowCurve(keepT) {
  const c = bbCurrent();
  if (!c) return;
  const svg = document.getElementById("bb-curve");
  svg.innerHTML = "";
  if (!keepT || !bbCurveT) bbCurveT = bbFit(c);
  bbCurveShapes(svg, c, bbCurveT, { u: bbU(c) });
  if (svg._zoom) svg._zoom.apply();
  const cell = bbIsCell(c);
  document.getElementById("bb-curve-name").textContent = cell ? bbCellName(c) : bbVertexName(c);
  document.getElementById("bb-cellbar").hidden = !cell;
  if (cell) {
    bbPaintSlider();
    const name = k => {
      if (k === null) return "∞";
      const v = bbVerts().find(x => x.key === k);
      return v ? bbVertexName(v) : "?";
    };
    const [e0, e1] = c.ends;
    const b0 = document.getElementById("bb-end0"), b1 = document.getElementById("bb-end1");
    b0.textContent = "← " + name(e0); b0.disabled = e0 === null; b0.dataset.key = e0 || "";
    b1.textContent = name(e1) + " →"; b1.disabled = e1 === null; b1.dataset.key = e1 || "";
  }
  const leg = document.getElementById("bb-legend");
  const key = (cls, text) => `<span><span class="bb-key ${cls}"></span>${text}</span>`;
  leg.innerHTML = key("bb-key-real", "real edge (fixed)") + key("bb-key-conj", "conjugate pair of edges") +
    (c.kind === "bridge" ? key("bb-key-bridge", "the bridge") : "") +
    (c.kind === "real_cycle" || c.kind === "flat_cycle" ? key("bb-key-cycle", "the cycle") : "") +
    (c.kind === "collapse" ? key("bb-key-collapse", "the cycle, shrunk to a point") : "") +
    key("bb-key-thin", "thin point") + key("bb-key-fat", "fat point");
  bbDetails(c);
}

function bbDetails(c) {
  const el = document.getElementById("bb-details");
  const cell = bbIsCell(c);
  const what = {
    bridge: "The cycle of Γ is a <b>bridge</b>: a conjugate pair of paths between two points fixed by the conjugation (in the quotient Γ/σ a tree, one conjugate part attached at two places).",
    real_cycle: "The cycle of Γ is <b>real</b>: fixed by the conjugation, a cycle of the quotient Γ/σ.",
    flat_cycle: "The cycle of Γ is <b>flat</b>: two parallel real edges with the same ends, of weights " +
      (c.flat ? c.flat.weights.join(" and ") : "") + ".",
    collapse: "The cycle has <b>shrunk to a point</b>: a vertex of genus 1 (ringed). The family ends here.",
  }[c.kind] || "";
  let where = "";
  if (cell) {
    const name = k => k === null ? "goes off to infinity" : "ends at " + bbVertexName(bbVerts().find(x => x.key === k));
    where = `<p class="mw-small">A family of curves of one combinatorial type, moving with one parameter: one end ${name(c.ends[0])},
      the other ${name(c.ends[1])}. Move along it with the slider (or ▶).</p>`;
  } else {
    const inc = bbCells().filter(x => x.ends.includes(c.key));
    where = `<p class="mw-small">${inc.length ? `Where ${inc.length} famil${inc.length === 1 ? "y ends" : "ies meet"}` +
      (inc.length === 1 && c.kind !== "collapse" ? " (the family turns back here)" : "") + ":" : "A curve on no family."}</p>
      <ul class="mw-small bb-incident">${inc.map(x => `<li><button type="button" class="linklike" data-cell="${escapeHtml(x.key)}">${escapeHtml(bbCellName(x))}</button></li>`).join("")}</ul>`;
  }
  const pts = c.points.map(p => {
    let w = p.where;
    if (c.flat && c.flat.strand[String(p.i)]) w += ` (the edge of weight ${c.flat.weights[c.flat.strand[String(p.i)] - 1]})`;
    return `<li><b>${escapeHtml(bbName(p.i))}</b> (${p.kind}): ${escapeHtml(w || "at a vertex")}</li>`;
  }).join("");
  const comps = c.conjugate_components.length ?
    c.conjugate_components.map(k => `${k.edges.length} edge${k.edges.length > 1 ? "s" : ""}, attached at ${k.attachments} fixed point${k.attachments > 1 ? "s" : ""}`).join("; ") : "none";
  const u = bbU(c);
  const rows = c.nodes.filter(n => n.point === null && n.valence + n.legs >= 3).map(n => {
    const p = bbAt(n, u);
    return `<tr><td>(${p[0].toFixed(2)}, ${p[1].toFixed(2)})</td><td>${n.fixed ? "fixed" : "conjugate pair"}</td>` +
      `<td>${n.valence}${n.genus ? " (genus 1)" : ""}</td></tr>`;
  }).join("");
  el.innerHTML = `<p class="mw-small">${what}</p>${where}
    <p class="mw-small">Conjugate parts (each a pair K, σK): ${comps}. Conjugate pairs of ends: ${c.conjugate_end_pairs}.</p>
    <ul class="mw-small bb-where">${pts}</ul>
    <details class="bb-vertices"><summary>Vertices</summary>
      <table class="bb-table"><thead><tr><th>at</th><th>under σ</th><th>valence in Γ</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="muted mw-small">A conjugate pair of vertices is one row (each of the two has that valence).</p>
    </details>`;
  if (cell) el.insertAdjacentHTML("beforeend", bbLiftHtml(c));
  el.querySelectorAll("[data-cell]").forEach(b => {
    b.onclick = () => { BB.sel = { kind: "cell", key: b.dataset.cell }; BB.lam = 0.5; bbResetCurveZoom(); bbGuard(bbShowResults); };
  });
}

// moving along a cell: the slider (pointer events, so a mouse, a finger and the
// Pencil all drag it; arrow keys when focused), and ▶
function bbPaintSlider() {
  const sl = document.getElementById("bb-lam");
  sl.querySelector(".pc-slider-thumb").style.left = `calc((100% - 20px) * ${BB.lam})`;
  sl.querySelector(".pc-slider-fill").style.width = `calc((100% - 20px) * ${BB.lam})`;
  sl.setAttribute("aria-valuenow", String(Math.round(BB.lam * 1000)));
}
function bbWireSlider() {
  const sl = document.getElementById("bb-lam");
  let active = false;
  const at = ev => {
    const r = sl.getBoundingClientRect();
    return Math.max(0, Math.min(1, (ev.clientX - r.left - 10) / Math.max(1, r.width - 20)));
  };
  sl.addEventListener("pointerdown", ev => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    ev.preventDefault();
    active = true;
    try { sl.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic */ }
    bbGuard(() => bbSetLam(at(ev), true));
  });
  sl.addEventListener("pointermove", ev => { if (active) bbGuard(() => bbSetLam(at(ev), true)); });
  const end = () => { if (active) { active = false; bbGuard(() => bbSetLam(BB.lam)); } };
  sl.addEventListener("pointerup", end);
  sl.addEventListener("pointercancel", end);
  sl.addEventListener("keydown", ev => {
    const step = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02, End: 1, Home: -1 }[ev.key];
    if (step == null) return;
    ev.preventDefault();
    bbGuard(() => bbSetLam(BB.lam + step));
  });
}
let bbPlayTimer = 0;
function bbSetLam(lam, quick) {
  BB.lam = Math.min(1, Math.max(0, lam));
  bbShowCurve(true);
  if (!quick) bbDrawPlane();
}
function bbPlay() {
  const btn = document.getElementById("bb-play");
  if (bbPlayTimer) { cancelAnimationFrame(bbPlayTimer); bbPlayTimer = 0; btn.textContent = "▶"; return; }
  btn.textContent = "❚❚";
  let t0 = null, from = BB.lam >= 0.999 ? 0 : BB.lam;
  const tick = t => {
    if (t0 === null) t0 = t;
    const lam = from + (t - t0) / 4000;
    if (lam >= 1 || !bbIsCell(bbCurrent())) { bbSetLam(1); bbPlayTimer = 0; btn.textContent = "▶"; return; }
    bbSetLam(lam, true);
    bbPlayTimer = requestAnimationFrame(tick);
  };
  bbPlayTimer = requestAnimationFrame(tick);
}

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
  return { kind: "tropcurves.bridges.session", version: 2, degree: { kind: BB.kind, d: BB.d, a: BB.a, b: BB.b, custom: BB.custom },
           s: BB.s, points: BB.points, win: BB.win, cycles: BB.cycles, auto: BB.auto };
}
function bbApply(st) {
  if (!st || st.kind !== "tropcurves.bridges.session") return false;
  const d = st.degree || {};
  Object.assign(BB, { kind: d.kind || "p2", d: d.d || 3, a: d.a || 2, b: d.b || 2, custom: d.custom || BB.custom,
                      s: st.s || 0, points: (st.points || []).map(p => bbFixLift({ kind: p.kind, x: String(p.x), y: String(p.y),
                                                                      xi: p.xi, eta: p.eta })),
                      win: st.win || BB.win, cycles: st.cycles !== false, auto: !!st.auto });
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
  const R = BB.res;
  if (R && R.cx) {
    out.family = { points: R.points, delta: R.delta, complete: R.done && !R.error,
                   cycles_through_points_searched: R.cycles, ...R.cx };
  }
  downloadJSON(JSON.stringify(out, null, 1), "bridges-family.json");
}
function bbOpen(text) {
  let st;
  try { st = JSON.parse(text); } catch (e) { alert("That file is not JSON."); return; }
  if (!bbApply(st)) { alert("That is not a session saved from this page."); return; }
  bbFormFromState();
  bbDegreeChanged(true);
  if (st.family && st.family.cells) {
    const f = st.family;
    BB.res = { delta: f.delta, points: f.points, done: true, error: f.complete ? null : "the saved search was not finished",
               t0: 0, ms: 0, runs: 0, of: 0, cycles: f.cycles_through_points_searched, flowKeys: new Set(),
               cx: { cells: f.cells, vertices: f.vertices, components: f.components },
               summary: { cells: f.cells.length, vertices: f.vertices.length, rejected: f.rejected || 0 } };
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
    BB.lifts = null;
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
  on("bb-lift", "click", () => bbGuard(bbLift));
  on("bb-download", "click", () => bbGuard(bbDownloadFamilies));
  on("bb-draw", "click", () => bbGuard(bbDrawPolygon));
  on("bb-stop", "click", () => bbStop(false));
  bbWireSlider();
  on("bb-play", "click", () => bbGuard(bbPlay));
  ["bb-end0", "bb-end1"].forEach(id => on(id, "click", e => bbGuard(() => {
    const k = e.currentTarget.dataset.key;
    if (!k) return;
    BB.sel = { kind: "vertex", key: k };
    bbResetCurveZoom();
    bbShowResults();
  })));
  on("bb-copy", "click", ev => copyPanelPng("bb-curve", resolvedVar("--panel", "#ffffff"), ev.target, "curve.png"));
  on("bb-copy-graph", "click", ev => copyPanelPng("bb-graph", resolvedVar("--panel", "#ffffff"), ev.target, "family.png"));
  on("bb-export", "click", () => bbGuard(bbExport));
  on("bb-open", "click", () => document.getElementById("bb-open-file").click());
  on("bb-open-file", "change", ev => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (f) f.text().then(t => bbGuard(() => bbOpen(t)));
  });
  // the points' own dragging first, so it is not a pan
  bbWirePlane(document.getElementById("bb-plane"));
  bbWireGraph(document.getElementById("bb-graph"));
  ["bb-plane", "bb-curve", "bb-graph"].forEach(id => makeZoomable(document.getElementById(id)));
  const panelHelp = (sel, key) => {
    const h = document.querySelector(sel);
    if (!h || h.querySelector(".help-btn")) return;
    h.classList.add("with-help");
    h.appendChild(helpButton(key));
  };
  panelHelp("#bb-setup .section-head h2", "bridgesSetup");
  panelHelp("#bb-results .view-head h2", "bridgesResults");
  panelHelp("#bb-view .view-head h2", "bridgesCurve");
  panelHelp("#bb-lifts .view-head h2", "bridgesLifts");
  const top = document.getElementById("btn-help");
  if (top) top.addEventListener("click", ev => { ev.helpClick = true; toggleHelp(top, "bridgesTop"); });
}

bbBoot().catch(err => {
  document.getElementById("boot-msg").innerHTML =
    '<span class="err">Failed to start: ' + escapeHtml(err.message) + "</span>";
  console.error(err);
});
