"use strict";
// ---------------------------------------------------------------------------
// The search for rigid real tropical curves through thin and fat points: the
// fast half of the bridges page. It proposes *flows* -- each curve's pieces
// (the quotient Gamma/sigma cut at the marked points: trees of rays merging,
// from the points to one end each) and the rays leaving each point -- in
// floating point. tropcurves/bridges.py then rebuilds every flow exactly
// (Fractions), rejects any that do not hold, and labels and classifies the
// curves. The algorithm is the one of tropcurves/bridges.py (Search.solve,
// the reference, kept for tests); see the module docstring there.
//
// Runs in the browser (the bridges page) and in node (tests/test_bridges.py).
// ---------------------------------------------------------------------------

// a coordinate: a number, or a string "a", "a.b" or "a/b"
function bridgesNum(v) {
  if (typeof v === "number") return v;
  const str = String(v).trim();
  const i = str.indexOf("/");
  const x = i < 0 ? Number(str) : Number(str.slice(0, i)) / Number(str.slice(i + 1));
  if (!Number.isFinite(x)) throw new Error("not a number: " + str);
  return x;
}

function bridgesSearch(delta, points0, opts = {}) {
  const t0 = Date.now();
  const points = points0.map(p => ({ kind: p.kind, x: bridgesNum(p.x), y: bridgesNum(p.y) }));
  const timeLimit = opts.timeLimit || 60000;
  const maxGroups = opts.maxGroups || 4000000;
  const maxFlows = opts.maxFlows || 20000;
  const n0 = points.length;
  const s = points.filter(p => p.kind === "fat").length;
  const nEnds = delta.length;
  const cross = (ax, ay, bx, by) => ax * by - ay * bx;
  const K = (x, y) => (x + 4096) * 8192 + (y + 4096);         // a direction as one number

  // directions: nonzero subset sums of the ends; end directions: an end, or a
  // conjugate pair of equal ends (twice it)
  const counts = new Map();
  delta.forEach(v => { const k = K(v[0], v[1]); counts.set(k, (counts.get(k) || 0) + 1); });
  let sums = new Map([[K(0, 0), [0, 0]]]);
  for (const [k, c] of counts) {
    const v = delta.find(w => K(w[0], w[1]) === k);
    const nxt = new Map();
    for (const [, sv] of sums) {
      for (let j = 0; j <= c; j++) {
        const w = [sv[0] + j * v[0], sv[1] + j * v[1]];
        nxt.set(K(w[0], w[1]), w);
      }
    }
    sums = nxt;
  }
  sums.delete(K(0, 0));
  const dirs = [...sums.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const dirSet = new Set(dirs.map(d => K(d[0], d[1])));
  const ends = new Set();
  for (const v of delta) ends.add(K(v[0], v[1]));
  for (const [k, c] of counts) if (c >= 2) {
    const v = delta.find(w => K(w[0], w[1]) === k);
    ends.add(K(2 * v[0], 2 * v[1]));
  }
  // Twice the area of the Newton polygon, and the slack it leaves: the image's
  // vertices are dual to disjoint cells, so sum |det| <= 2 Area; there are
  // |Delta| - s + ex + b1 - 2 of them (ex = sum over the points of rays - 2,
  // b1 = 1 with a cycle). So a curve's weight -- sum (|det| - 1) + ex -- is at
  // most slack - b1.
  const sorted = delta.slice().sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
  let px = 0, py = 0, area2 = 0;
  for (const v of sorted) {
    const qx = px - v[1], qy = py + v[0];
    area2 += px * qy - qx * py;
    px = qx; py = qy;
  }
  area2 = Math.abs(area2);
  const slack = area2 - Math.max(0, nEnds - s - 2);
  const scale = 1 + Math.max(...points.map(p => Math.max(Math.abs(p.x), Math.abs(p.y))));
  const EPS = 1e-9 * scale;
  const stats = { groups: 0, area2, slack, directions: dirs.length };
  const tick = () => {
    if (Date.now() - t0 > timeLimit) throw new Error("the search took too long; try fewer points or a smaller degree");
  };
  const valid = rs => {
    if (rs.length === 2) return rs[0][0] + rs[1][0] === 0 && rs[0][1] + rs[1][1] === 0;
    if (rs.length === 3) {
      const [a, b, c] = rs;
      return a[0] + b[0] + c[0] === 0 && a[1] + b[1] + c[1] === 0 &&
        cross(a[0], a[1], b[0], b[1]) !== 0 && cross(a[0], a[1], c[0], c[1]) !== 0 &&
        cross(b[0], b[1], c[0], c[1]) !== 0;
    }
    return false;
  };

  // do these quotient ends make up the degree? Each is a real end (one
  // vector of Delta) or a conjugate pair (two vectors, half of it)
  const prim = v => { let a = Math.abs(v[0]), b = Math.abs(v[1]); while (b) [a, b] = [b, a % b]; return [v[0] / a, v[1] / a, a]; };
  const avail = new Map();
  for (const v of delta) {
    const [ux, uy, k] = prim(v), key = K(ux, uy);
    if (!avail.has(key)) avail.set(key, new Map());
    const m = avail.get(key); m.set(k, (m.get(k) || 0) + 1);
  }
  const endsFit = list => {
    const need = new Map();
    for (const v of list) {
      const [ux, uy, k] = prim(v), key = K(ux, uy);
      if (!avail.has(key)) return false;
      if (!need.has(key)) need.set(key, new Map());
      const m = need.get(key); m.set(k, (m.get(k) || 0) + 1);
    }
    for (const [key, av] of avail) {
      const nd = need.get(key) || new Map();
      const ks = [...nd.keys()];
      // x_k of the need[k] ends k*u are conjugate pairs (k even): try every split
      const tryAt = (i, use) => {
        if (i === ks.length) {
          for (const [k, c] of av) if ((use.get(k) || 0) !== c) return false;
          for (const [k, c] of use) if ((av.get(k) || 0) !== c) return false;
          return true;
        }
        const k = ks[i], c = nd.get(k);
        for (let x = 0; x <= (k % 2 === 0 ? c : 0); x++) {
          const u2 = new Map(use);
          u2.set(k, (u2.get(k) || 0) + c - x);
          if (x) u2.set(k / 2, (u2.get(k / 2) || 0) + 2 * x);
          if (tryAt(i + 1, u2)) return true;
        }
        return false;
      };
      if (!tryAt(0, new Map())) return false;
    }
    return true;
  };

  const flows = [];
  const seen = new Set();
  // one run: the tree of points and pieces rooted at point 0; with split = c,
  // point c is cut in two (a cycle through it): c keeps all its rays but one,
  // and a copy (index n0) carries that one as a free leaf
  function run(split) {
    const n = split === null ? n0 : n0 + 1;
    const pts = [];
    for (let i = 0; i < n; i++) { const p = points[i < n0 ? i : split]; pts.push([p.x, p.y]); }
    const exmax = s + (split === null ? 0 : 1);
    const budget = slack - (split === null ? 0 : 1);
    const full = (1 << n) - 1;
    const G = new Map();                 // mask -> { open: [], closed: [] }
    const Q = new Map();                 // key -> { q, ux, uy, mask, cost, ex, alts }
    const get = m => { let e = G.get(m); if (!e) { e = { open: [], closed: [] }; G.set(m, e); } return e; };
    const add = g => {
      (g.open >= 0 ? get(g.mask).open : get(g.mask).closed).push(g);
      if (++stats.groups > maxGroups) throw new Error("the search is too large; try a smaller degree or fewer points");
    };
    const addQ = (q, ux, uy, m, alt, cost, ex) => {
      const key = q + "|" + K(ux, uy) + "|" + m;
      let e = Q.get(key);
      if (!e) { e = { q, ux, uy, mask: m, cost, ex, alts: [] }; Q.set(key, e); }
      e.alts.push(alt);
      if (cost < e.cost) e.cost = cost;
      if (ex < e.ex) e.ex = ex;
    };
    // cost: the weight (sum of |det| - 1 over vertices, plus the excess)
    const merge = (A, B, m) => {
      if (A.cost + B.cost > budget || A.ex + B.ex > exmax) return;
      const den = A.dx * B.dy - A.dy * B.dx;
      if (den === 0) return;
      const det = Math.abs(den);
      const cost = A.cost + B.cost + det - 1;
      if (cost > budget) return;
      const dx = A.dx + B.dx, dy = A.dy + B.dy;
      if (!dirSet.has(K(dx, dy))) return;
      const wx = B.x - A.x, wy = B.y - A.y;
      const t = (wx * B.dy - wy * B.dx) / den;
      if (t <= EPS) return;
      const u = (wx * A.dy - wy * A.dx) / den;
      if (u <= EPS) return;
      const o = A.open >= 0 ? A : B;
      add({ x: A.x + t * A.dx, y: A.y + t * A.dy, dx, dy, open: o.open, odx: o.odx, ody: o.ody,
            mask: m, cost, ex: A.ex + B.ex, kind: "m", A, B, det });
    };
    const byPop = [];
    for (let m = 1; m <= full; m++) {
      let c = 0, z = m; while (z) { z &= z - 1; c++; }
      (byPop[c] = byPop[c] || []).push(m);
    }
    const compCache = new Map();
    const complete = (m, q) => {
      const key = m * 64 + q;
      let r = compCache.get(key);
      if (!r) {
        r = G.get(m) ? G.get(m).open.filter(g => g.open === q && ends.has(K(g.dx, g.dy))) : [];
        compCache.set(key, r);
      }
      return r;
    };
    for (let k = 1; k <= n; k++) {
      for (const m of byPop[k]) {
        tick();
        // 1. merges, at most one part open; a mask holding point 0 (the root)
        // only as pieces open at 0
        if (k >= 2) {
          const low = m & -m, rest = m ^ low;
          for (let sub = rest; ; sub = (sub - 1) & rest) {
            const a = low | sub, b = m ^ a;
            if (b) {
              const ea = G.get(a), eb = G.get(b);
              if (ea && eb) {
                if (m & 1) {
                  // the part with point 0 is open at 0, the other closed
                  const [o, c] = a & 1 ? [ea, eb] : [eb, ea];
                  for (const A of o.open) for (const B of c.closed) merge(A, B, m);
                } else {
                  for (const A of ea.open) for (const B of eb.closed) merge(A, B, m);
                  for (const A of ea.closed) for (const B of eb.open) merge(A, B, m);
                  for (const A of ea.closed) for (const B of eb.closed) merge(A, B, m);
                }
              }
            }
            if (sub === 0) break;
          }
        }
        // 2. a bare open leaf (not for the free copy)
        if (k === 1) {
          const q = 31 - Math.clz32(m);
          if (!(split !== null && q === n0)) {
            for (const d of dirs) {
              add({ x: pts[q][0], y: pts[q][1], dx: d[0], dy: d[1], open: q, odx: d[0], ody: d[1],
                    mask: m, cost: 0, ex: 0, kind: "o", q });
            }
          }
        }
        if (m & 1) continue;               // no sub-curve hangs from the root
        // 3. a point with complete pieces on its other rays
        for (let q = 1; q < n; q++) {
          const bit = 1 << q;
          if (!(m & bit)) continue;
          if (split !== null && q === n0) {
            if (m === bit) for (const d of dirs) addQ(q, d[0], d[1], m, { k: "free" }, 0, 0);
            continue;
          }
          const comp = complete(m, q);
          if (split === q) {
            if (m === bit) for (const d of dirs) addQ(q, d[0], d[1], m, { k: "free" }, 0, 0);
            for (const g of comp) {
              if (g.ex + 1 > exmax) continue;
              for (const d of dirs) {
                const det = Math.abs(cross(d[0], d[1], g.odx, g.ody));
                if (det !== 0 && g.cost + det <= budget) addQ(q, d[0], d[1], m, { k: "half", g, det }, g.cost + det, g.ex + 1);
              }
            }
            continue;
          }
          for (const g of comp) addQ(q, -g.odx, -g.ody, m, { k: "nu2", g }, g.cost, g.ex);
          const rest = m ^ bit;
          for (let sub = rest; ; sub = (sub - 1) & rest) {
            const A = sub, B = rest ^ sub;
            if (A <= B) {
              const LA = complete(A | bit, q), LB = A === B ? LA : complete(B | bit, q);
              for (const g1 of LA) for (const g2 of LB) {
                if (A === B && K(g1.odx, g1.ody) >= K(g2.odx, g2.ody)) continue;
                const det = Math.abs(cross(g1.odx, g1.ody, g2.odx, g2.ody));
                if (det === 0) continue;
                const ux = -(g1.odx + g2.odx), uy = -(g1.ody + g2.ody);
                if (!dirSet.has(K(ux, uy)) || cross(ux, uy, g1.odx, g1.ody) === 0 || cross(ux, uy, g2.odx, g2.ody) === 0) continue;
                const cost = g1.cost + g2.cost + det, ex = g1.ex + g2.ex + 1;
                if (cost <= budget && ex <= exmax) addQ(q, ux, uy, m, { k: "nu3", g1, g2, det }, cost, ex);
              }
            }
            if (sub === 0) break;
          }
        }
        // 4. those, as closed leaves
        for (const e of Q.values()) {
          if (e.mask !== m) continue;
          add({ x: pts[e.q][0], y: pts[e.q][1], dx: e.ux, dy: e.uy, open: -1, mask: m,
                cost: e.cost, ex: e.ex, kind: "c", Q: e });
        }
      }
    }

    // reading the curves off: every way to build a group, within the slack
    const memoG = new Map(), memoQ = new Map();
    let listLeft = maxFlows * 50;
    const expG = g => {
      if (memoG.has(g)) return memoG.get(g);
      let r = [];
      if (g.kind === "o") r = [{ t: { p: g.q, d: [g.dx, g.dy] }, p: [], c: [], k: 0, e: 0 }];
      else if (g.kind === "c") {
        for (const o of expQ(g.Q)) r.push({ t: { p: g.Q.q, d: [g.dx, g.dy] }, p: o.p, c: o.c, k: o.k, e: o.e });
      } else {
        const ra = expG(g.A), rb = expG(g.B);
        for (const a of ra) for (const b of rb) {
          const k = a.k + b.k + g.det - 1, e = a.e + b.e;
          if (k > budget || e > exmax) continue;
          r.push({ t: { d: [g.dx, g.dy], a: a.t, b: b.t }, p: a.p.concat(b.p), c: a.c.concat(b.c), k, e });
          if (--listLeft < 0) throw new Error("too many curves to list");
        }
      }
      memoG.set(g, r);
      return r;
    };
    const expQ = e => {
      if (memoQ.has(e)) return memoQ.get(e);
      const r = [];
      for (const alt of e.alts) {
        if (alt.k === "free") r.push({ p: [], c: [[e.q, [[e.ux, e.uy]]]], k: 0, e: 0 });
        else if (alt.k === "nu2" || alt.k === "half") {
          const x = alt.k === "half" ? 1 : 0, kk = alt.k === "half" ? alt.det : 0;
          for (const o of expG(alt.g)) {
            if (o.e + x > exmax || o.k + kk > budget) continue;
            r.push({ p: o.p.concat([o.t]), c: o.c.concat([[e.q, [[e.ux, e.uy], [alt.g.odx, alt.g.ody]]]]), k: o.k + kk, e: o.e + x });
          }
        } else {
          for (const a of expG(alt.g1)) for (const b of expG(alt.g2)) {
            const k = a.k + b.k + alt.det, x = a.e + b.e + 1;
            if (k > budget || x > exmax) continue;
            r.push({ p: a.p.concat(b.p, [a.t, b.t]),
                     c: a.c.concat(b.c, [[e.q, [[e.ux, e.uy], [alt.g1.odx, alt.g1.ody], [alt.g2.odx, alt.g2.ody]]]]),
                     k, e: x });
            if (--listLeft < 0) throw new Error("too many curves to list");
          }
        }
      }
      memoQ.set(e, r);
      return r;
    };

    // the root, point 0: complete pieces on two opposite rays or three
    // balanced ones (as half of a split point: one or two rays)
    const down = new Map();
    for (const [m, e] of G) {
      if (!(m & 1)) continue;
      const L = e.open.filter(g => g.open === 0 && ends.has(K(g.dx, g.dy)));
      if (L.length) down.set(m, L);
    }
    const rest = full ^ 1;
    const roots = [];
    const lt = (A, g1, B, g2) => A < B || (A === B && K(g1.odx, g1.ody) < K(g2.odx, g2.ody));
    for (let A = rest; ; A = (A - 1) & rest) {
      for (const g1 of down.get(A | 1) || []) {
        const B = rest ^ A;
        if (split === 0 && B === 0) roots.push([g1]);
        for (const g2 of down.get(B | 1) || []) {
          if (!lt(A, g1, B, g2)) continue;
          if (split === 0 ? cross(g1.odx, g1.ody, g2.odx, g2.ody) !== 0
                          : g1.odx + g2.odx === 0 && g1.ody + g2.ody === 0) roots.push([g1, g2]);
        }
        if (split !== 0) {
          for (let B2 = B; ; B2 = (B2 - 1) & B) {
            const C = B ^ B2;
            for (const g2 of down.get(B2 | 1) || []) {
              if (!lt(A, g1, B2, g2)) continue;
              for (const g3 of down.get(C | 1) || []) {
                if (!lt(B2, g2, C, g3)) continue;
                if (valid([[g1.odx, g1.ody], [g2.odx, g2.ody], [g3.odx, g3.ody]])) roots.push([g1, g2, g3]);
              }
            }
            if (B2 === 0) break;
          }
        }
      }
      if (A === 0) break;
    }
    for (const gs of roots) {
      const rays0 = gs.map(g => [g.odx, g.ody]);
      const e0 = split === 0 ? gs.length - 1 : gs.length - 2;
      const k0 = e0 ? Math.abs(cross(rays0[0][0], rays0[0][1], rays0[1][0], rays0[1][1])) : 0;
      let combos = [{ p: [], c: [], k: k0, e: e0 }];
      for (const g of gs) {
        const nxt = [];
        for (const cb of combos) for (const o of expG(g)) {
          if (cb.k + o.k > budget || cb.e + o.e > exmax) continue;
          nxt.push({ p: cb.p.concat(o.p, [o.t]), c: cb.c.concat(o.c), k: cb.k + o.k, e: cb.e + o.e });
        }
        combos = nxt;
      }
      for (const cb of combos) {
        const rays = new Map([[0, rays0.slice()]]);
        for (const [q, ds] of cb.c) {
          const qq = split !== null && q === n0 ? split : q;
          rays.set(qq, (rays.get(qq) || []).concat(ds));
        }
        if (split !== null && !valid(rays.get(split) || [])) continue;
        const pieces = cb.p.map(t => relabel(t, n0, split));
        if (!endsFit(pieces.map(t => t.d))) continue;
        const key = pieces.map(canon).sort().join(";");
        if (seen.has(key)) continue;
        seen.add(key);
        flows.push({ pieces, rays: [...rays.entries()].sort((a, b) => a[0] - b[0]), key });
        if (flows.length > maxFlows) throw new Error("too many curves to list");
      }
    }
  }
  const relabel = (t, a, b) => t.a ? { d: t.d, a: relabel(t.a, a, b), b: relabel(t.b, a, b) }
    : { p: t.p === a && b !== null ? b : t.p, d: t.d };
  const canon = t => t.a ? "(" + [canon(t.a), canon(t.b)].sort().join(",") + ")" : t.p + ":" + t.d.join(",");

  // the runs: the tree (null), and one per point a cycle can be cut at;
  // opts.runs picks some (the page's worker runs them one at a time)
  const runs = opts.runs || [null].concat(opts.cycles === false ? [] : points.map((_, c) => c));
  for (const r of runs) {
    run(r);
    if (r === null) stats.treeFlows = flows.length;
  }
  stats.flows = flows.length;
  stats.ms = Date.now() - t0;
  return { flows, stats };
}

if (typeof module !== "undefined" && module.exports) module.exports = { bridgesSearch, bridgesNum };
