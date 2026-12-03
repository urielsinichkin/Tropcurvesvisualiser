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
  const slack = area2 - Math.max(0, nEnds - s - 2) + (opts.extraSlack || 0);
  const scale = 1 + Math.max(...points.map(p => Math.max(Math.abs(p.x), Math.abs(p.y))));
  const EPS = 1e-9 * scale;
  const stats = Object.assign(opts.stats || {}, { groups: 0, area2, slack, directions: dirs.length });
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
    if (rs.length === 4) {
      // a point at a 4-valent vertex: balanced, no two rays the same way
      if (rs.reduce((t, r) => t + r[0], 0) || rs.reduce((t, r) => t + r[1], 0)) return false;
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
        const a = rs[i], b = rs[j];
        if (cross(a[0], a[1], b[0], b[1]) === 0 && a[0] * b[0] + a[1] * b[1] > 0) return false;
      }
      return true;
    }
    return false;
  };
  // the weight of a point at a vertex, as the trivalent vertices it resolves
  // into: sum (|det| - 1) + (rays - 2); for 3 rays |det| of two of them, for
  // 4 the two triangles of its dual quadrilateral (rays in angular order)
  const pointCost = rs => {
    if (rs.length === 3) return Math.abs(cross(rs[0][0], rs[0][1], rs[1][0], rs[1][1]));
    if (rs.length !== 4) return 0;
    const o = rs.slice().sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]));
    const d1 = Math.abs(cross(o[0][0], o[0][1], o[1][0], o[1][1]));
    const d2 = Math.abs(cross(o[0][0] + o[1][0], o[0][1] + o[1][1], o[2][0], o[2][1]));
    return d1 + d2;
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

  // directions by index, and for each the directions it can meet: the sum a
  // direction too, not parallel; with |det|, sorted
  const dirIdx = new Map(dirs.map((d, i) => [K(d[0], d[1]), i]));
  const partners = dirs.map(a => dirs.map((b, j) => [j, Math.abs(cross(a[0], a[1], b[0], b[1])), b])
    .filter(([, det, b]) => det && dirSet.has(K(a[0] + b[0], a[1] + b[1])) && det - 1 <= slack)
    .map(([j, det]) => [j, det]).sort((x, y) => x[1] - y[1]));

  const flows = [];
  const seen = new Set();
  const endList = [...ends].map(k => [Math.floor(k / 8192) - 4096, (k % 8192) - 4096]);
  const family = !!opts.family;
  let originId = 0;
  // One run: the tree of points and pieces rooted at point 0; with split = c,
  // point c is cut in two (a cycle through it): c keeps all its rays but one,
  // and a copy (index n0) carries that one as a free leaf.
  //
  // With opts.family it also finds the 1-parameter families: a group may be
  // *floating* -- its ray starts at P + u W, affine in one parameter u in
  // (lo, hi) -- from one of two sources: an end emitted at a point sliding
  // along a ray (a piece with two ends), or a ray splitting at a sliding point
  // into two branches that meet again (a real cycle that breathes). A flow
  // has at most one. fl: 0 rigid; 1 floating; 2 a branch not yet closed; 3 a
  // rigid ray with a floating part below it.
  function run(split) {
    const n = split === null ? n0 : n0 + 1;
    const pts = [];
    for (let i = 0; i < n; i++) { const p = points[i < n0 ? i : split]; pts.push([p.x, p.y]); }
    const exmax = s + (split === null ? 0 : 1);
    const budget = slack - (split === null ? 0 : 1);
    const full = (1 << n) - 1;
    const G = new Map();                 // mask -> { open: [], closed: [] }
    const Q = new Map();                 // key -> { q, ux, uy, mask, cost, ex, fl, alts }
    const get = m => {
      let e = G.get(m);
      if (!e) { e = { open: [], closed: [], ob: new Map(), cb: new Map() }; G.set(m, e); }
      return e;
    };
    const add = g => {
      const e = get(g.mask), by = g.open >= 0 ? e.ob : e.cb;
      g.di = dirIdx.get(K(g.dx, g.dy));
      (g.open >= 0 ? e.open : e.closed).push(g);
      let b = by.get(g.di);
      if (!b) by.set(g.di, b = []);
      b.push(g);
      if (++stats.groups > maxGroups) throw new Error("the search is too large; try a smaller degree or fewer points");
      if (family && g.fl === 0) spawn(g);
      if (g.fl === 2) close(g);
    };
    const addQ = (q, ux, uy, m, alt, cost, ex, fl) => {
      const key = q + "|" + K(ux, uy) + "|" + m + "|" + fl;
      let e = Q.get(key);
      if (!e) { e = { q, ux, uy, mask: m, cost, ex, fl, alts: [] }; Q.set(key, e); }
      e.alts.push(alt);
      if (cost < e.cost) e.cost = cost;
      if (ex < e.ex) e.ex = ex;
    };
    // c0 + c1 u > 0 on (lo, hi): the interval left, or null
    const restrict = (iv, c0, c1) => {
      if (!(iv[1] - iv[0] > EPS)) return null;
      if (Math.abs(c1) < 1e-12) return c0 > EPS ? iv : null;
      const r = -c0 / c1;
      const lo = c1 > 0 ? Math.max(iv[0], r) : iv[0], hi = c1 > 0 ? iv[1] : Math.min(iv[1], r);
      return hi - lo > EPS ? [lo, hi] : null;
    };
    // where A's and B's rays meet, ahead of both: X(u) = X0 + u XW on (lo, hi)
    const meet = (A, B) => {
      const den = A.dx * B.dy - A.dy * B.dx;
      if (den === 0) return null;
      const d0x = B.x - A.x, d0y = B.y - A.y, d1x = B.wx - A.wx, d1y = B.wy - A.wy;
      const t0 = (d0x * B.dy - d0y * B.dx) / den, t1 = (d1x * B.dy - d1y * B.dx) / den;
      const s0 = (d0x * A.dy - d0y * A.dx) / den, s1 = (d1x * A.dy - d1y * A.dx) / den;
      let iv = [Math.max(A.lo, B.lo), Math.min(A.hi, B.hi)];
      iv = restrict(iv, t0, t1); if (!iv) return null;
      iv = restrict(iv, s0, s1); if (!iv) return null;
      return { x: A.x + t0 * A.dx, y: A.y + t0 * A.dy, wx: A.wx + t1 * A.dx, wy: A.wy + t1 * A.dy,
               lo: iv[0], hi: iv[1], det: Math.abs(den) };
    };
    // cost: the weight (sum of |det| - 1 over vertices, plus the excess, plus
    // 1 for a sliding end and 2 for a breathing cycle)
    const merge = (A, B, m) => {
      if (A.fl && B.fl) return;
      // a cycle is split where the subtree holding its lowest point hangs on it
      // (any vertex of a cycle where a subtree hangs can be the split, so this
      // finds each cycle once): its branches take only higher points
      if (A.fl === 2 && (B.mask & A.org.low)) return;
      if (B.fl === 2 && (A.mask & B.org.low)) return;
      if (A.cost + B.cost > budget || A.ex + B.ex > exmax) return;
      const dx = A.dx + B.dx, dy = A.dy + B.dy;
      if (!dirSet.has(K(dx, dy))) return;
      const den = Math.abs(A.dx * B.dy - A.dy * B.dx);
      if (den === 0 || A.cost + B.cost + den - 1 > budget) return;
      const o = A.open >= 0 ? A : B, f = A.fl ? A : B;
      if (f.fl === 1) { mergeFloat(f, f === A ? B : A, m, dx, dy, o); return; }
      const X = meet(A, B);
      if (!X) return;
      add({ x: X.x, y: X.y, wx: X.wx, wy: X.wy, lo: X.lo, hi: X.hi, dx, dy, open: o.open, odx: o.odx, ody: o.ody,
            mask: m, cost: A.cost + B.cost + X.det - 1, ex: A.ex + B.ex, kind: "m", A, B, det: X.det,
            fl: f.fl, org: f.org, br: f.br });
    };
    // A floating ray F (its start F.x + s F.wx, s its own parameter) meets a
    // rigid ray R: the meeting point is R.start + r R.d, r affine in s. What
    // comes after depends only on R, the direction and the points used, so all
    // such groups are one (shared, like a closed leaf), parametrized by r; each
    // way of building it keeps its map from s to r, and the interval.
    const mergeFloat = (F, R, m, dx, dy, o) => {
      const den = F.dx * R.dy - F.dy * R.dx;
      const ax = R.x - F.x, ay = R.y - F.y;
      const t0 = (ax * R.dy - ay * R.dx) / den, t1 = (-F.wx * R.dy + F.wy * R.dx) / den;
      const r0 = (ax * F.dy - ay * F.dx) / den, r1 = (-F.wx * F.dy + F.wy * F.dx) / den;
      let iv = restrict([F.lo, F.hi], t0, t1);
      if (iv) iv = restrict(iv, r0, r1);
      if (!iv || Math.abs(r1) < 1e-12) return;
      const ra = r0 + r1 * iv[0], rb = r0 + r1 * iv[1];
      const lo = Math.min(ra, rb), hi = Math.max(ra, rb);
      const det = Math.abs(den), cost = F.cost + R.cost + det - 1, ex = F.ex + R.ex;
      const key = dx + "," + dy + "|" + m + "|" + o.open + "|" + o.odx + "," + o.ody;
      if (!R.fsh) R.fsh = new Map();
      let G = R.fsh.get(key);
      const alt = { F, R, t0, t1, r0, r1, det };
      if (G) {
        G.alts.push(alt);
        G.lo = Math.min(G.lo, lo); G.hi = Math.max(G.hi, hi);
        G.cost = Math.min(G.cost, cost); G.ex = Math.min(G.ex, ex);
        return;
      }
      add({ x: R.x, y: R.y, wx: R.dx, wy: R.dy, lo, hi, dx, dy, open: o.open, odx: o.odx, ody: o.ody,
            mask: m, cost, ex, kind: "fm", alts: [alt], fl: 1 });
    };
    // the two sources of a free parameter, on a rigid ray g
    const spawn = g => {
      if (!opts.noEmit) for (const e of endList) {
        const det = Math.abs(cross(g.dx, g.dy, e[0], e[1]));
        const dx = g.dx - e[0], dy = g.dy - e[1];
        // a piece with two ends: one piece fewer than ends, so the points' excess
        // is one less than for a rigid curve (counted here as one more)
        if (!det || !dirSet.has(K(dx, dy)) || g.cost + det > budget || g.ex + 1 > exmax) continue;
        add({ x: g.x, y: g.y, wx: g.dx, wy: g.dy, lo: 0, hi: Infinity, dx, dy, open: g.open, odx: g.odx, ody: g.ody,
              mask: g.mask, cost: g.cost + det, ex: g.ex + 1, kind: "emit", A: g, e, det, fl: 1 });
      }
      // a cycle through a point already (split run): a second cycle is genus 2
      if (opts.noSplit || split !== null) return;
      for (const s1 of dirs) {
        const s2 = [g.dx - s1[0], g.dy - s1[1]];
        if (K(s1[0], s1[1]) >= K(s2[0], s2[1]) || !dirSet.has(K(s2[0], s2[1]))) continue;
        const det = Math.abs(cross(s1[0], s1[1], s2[0], s2[1]));
        if (!det || !cross(s1[0], s1[1], g.dx, g.dy) || g.cost + det + 1 > budget) continue;
        const lowBit = g.mask & -g.mask;
        const O = { id: originId++, A: g, side: [[], []], low: (lowBit << 1) - 1 };
        const br = (b, d, cost, ex) => ({ x: g.x, y: g.y, wx: g.dx, wy: g.dy, lo: 0, hi: Infinity, dx: d[0], dy: d[1],
          open: g.open, odx: g.odx, ody: g.ody, mask: g.mask, cost, ex, kind: "br", org: O, br: b, det, fl: 2 });
        add(br(1, s1, g.cost + det + 1, g.ex));
        add(br(2, s2, 0, 0));
      }
    };
    // a branch meets the other branch of its cycle (sharing only the split's points)
    const close = G1 => {
      const O = G1.org, other = O.side[2 - G1.br];
      O.side[G1.br - 1].push(G1);
      for (const H of other) {
        if ((G1.mask & H.mask) !== O.A.mask) continue;
        if (G1.cost + H.cost > budget || G1.ex + H.ex > exmax) continue;
        const dx = G1.dx + H.dx, dy = G1.dy + H.dy;
        if (!dirSet.has(K(dx, dy))) continue;
        const X = meet(G1, H);
        if (!X || G1.cost + H.cost + X.det - 1 > budget) continue;
        const [a, b] = G1.br === 1 ? [G1, H] : [H, G1];
        add({ x: X.x, y: X.y, wx: X.wx, wy: X.wy, lo: X.lo, hi: X.hi, dx, dy, open: G1.open, odx: G1.odx, ody: G1.ody,
              mask: G1.mask | H.mask, cost: G1.cost + H.cost + X.det - 1, ex: G1.ex + H.ex, kind: "cyc", A: a, B: b,
              det: X.det, fl: 1, org: O });
      }
    };
    // the pairs of groups whose directions can meet within the budget, by direction
    const pairs = (LA, LB, m) => {
      for (const [i, As] of LA) {
        for (const [j, det] of partners[i]) {
          const Bs = LB.get(j);
          if (!Bs) continue;
          for (const A of As) {
            if (A.cost + det - 1 > budget) continue;
            for (const B of Bs) merge(A, B, m);
          }
        }
      }
    };
    const rigid = (x, y, dx, dy) => ({ x, y, wx: 0, wy: 0, lo: -Infinity, hi: Infinity, dx, dy });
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
        r = G.get(m) ? G.get(m).open.filter(g => g.open === q && g.fl !== 2 && ends.has(K(g.dx, g.dy))) : [];
        compCache.set(key, r);
      }
      return r;
    };
    const flOf = (...gs) => gs.some(g => g.fl) ? 1 : 0;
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
                  pairs(o.ob, c.cb, m);
                } else {
                  pairs(ea.ob, eb.cb, m);
                  pairs(ea.cb, eb.ob, m);
                  pairs(ea.cb, eb.cb, m);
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
              add({ ...rigid(pts[q][0], pts[q][1], d[0], d[1]), open: q, odx: d[0], ody: d[1],
                    mask: m, cost: 0, ex: 0, kind: "o", q, fl: 0 });
            }
          }
        }
        compCache.clear();
        if (m & 1) continue;               // no sub-curve hangs from the root
        // 3. a point with complete pieces on its other rays
        for (let q = 1; q < n; q++) {
          const bit = 1 << q;
          if (!(m & bit)) continue;
          if (split !== null && q === n0) {
            if (m === bit) for (const d of dirs) addQ(q, d[0], d[1], m, { k: "free" }, 0, 0, 0);
            continue;
          }
          const comp = complete(m, q);
          if (split === q) {
            if (m === bit) for (const d of dirs) addQ(q, d[0], d[1], m, { k: "free" }, 0, 0, 0);
            for (const g of comp) {
              if (g.ex + 1 > exmax) continue;
              for (const d of dirs) {
                const det = Math.abs(cross(d[0], d[1], g.odx, g.ody));
                if (det !== 0 && g.cost + det <= budget) addQ(q, d[0], d[1], m, { k: "half", g, det }, g.cost + det, g.ex + 1, flOf(g));
              }
            }
            continue;
          }
          for (const g of comp) addQ(q, -g.odx, -g.ody, m, { k: "nu2", g }, g.cost, g.ex, flOf(g));
          const rest = m ^ bit;
          for (let sub = rest; ; sub = (sub - 1) & rest) {
            const A = sub, B = rest ^ sub;
            if (A <= B) {
              const LA = complete(A | bit, q), LB = A === B ? LA : complete(B | bit, q);
              for (const g1 of LA) for (const g2 of LB) {
                if (g1.fl && g2.fl) continue;
                if (A === B && K(g1.odx, g1.ody) >= K(g2.odx, g2.ody)) continue;
                const det = Math.abs(cross(g1.odx, g1.ody, g2.odx, g2.ody));
                if (det === 0) continue;
                const ux = -(g1.odx + g2.odx), uy = -(g1.ody + g2.ody);
                if (!dirSet.has(K(ux, uy)) || cross(ux, uy, g1.odx, g1.ody) === 0 || cross(ux, uy, g2.odx, g2.ody) === 0) continue;
                const cost = g1.cost + g2.cost + det, ex = g1.ex + g2.ex + 1;
                if (cost <= budget && ex <= exmax) addQ(q, ux, uy, m, { k: "nu3", g1, g2, det }, cost, ex, flOf(g1, g2));
              }
            }
            if (sub === 0) break;
          }
        }
        // 3b. a point on four rays: three complete pieces below it
        if (!(m & 1) && exmax >= 2) {
          for (let q = 1; q < n; q++) {
            const bit = 1 << q;
            if (!(m & bit) || split === q || (split !== null && q === n0)) continue;
            const rest = m ^ bit;
            for (let A = rest; ; A = (A - 1) & rest) {
              const R2 = rest ^ A;
              for (let B = R2; ; B = (B - 1) & R2) {
                const C = R2 ^ B;
                for (const g1 of complete(A | bit, q)) for (const g2 of complete(B | bit, q)) {
                  if (!(A < B || (A === B && K(g1.odx, g1.ody) < K(g2.odx, g2.ody)))) continue;
                  if (g1.cost + g2.cost + 2 > budget) continue;
                  for (const g3 of complete(C | bit, q)) {
                    if (!(B < C || (B === C && K(g2.odx, g2.ody) < K(g3.odx, g3.ody)))) continue;
                    if ([g1, g2, g3].filter(g => g.fl).length > 1) continue;
                    const ux = -(g1.odx + g2.odx + g3.odx), uy = -(g1.ody + g2.ody + g3.ody);
                    if (!dirSet.has(K(ux, uy))) continue;
                    const rs = [[ux, uy], [g1.odx, g1.ody], [g2.odx, g2.ody], [g3.odx, g3.ody]];
                    if (!valid(rs)) continue;
                    const pc = pointCost(rs);
                    const cost = g1.cost + g2.cost + g3.cost + pc, ex = g1.ex + g2.ex + g3.ex + 2;
                    if (cost <= budget && ex <= exmax) addQ(q, ux, uy, m, { k: "nu4", g1, g2, g3, pc }, cost, ex, flOf(g1, g2, g3));
                  }
                }
                if (B === 0) break;
              }
              if (A === 0) break;
            }
          }
        }
        // 4. those, as closed leaves: a rigid ray, even with a floating part below
        for (const e of Q.values()) {
          if (e.mask !== m) continue;
          add({ ...rigid(pts[e.q][0], pts[e.q][1], e.ux, e.uy), open: -1, mask: m,
                cost: e.cost, ex: e.ex, kind: "c", Q: e, fl: e.fl ? 3 : 0 });
        }
      }
    }

    // reading the curves off: every way to build a group, within the slack
    const memoG = new Map(), memoQ = new Map();
    let listLeft = maxFlows * 50;
    const more = () => { if (--listLeft < 0) throw new Error("too many curves to list"); };
    const expG = g => {
      if (memoG.has(g)) return memoG.get(g);
      let r = [];
      if (g.kind === "o") r = [{ t: { p: g.q, d: [g.dx, g.dy] }, p: [], c: [], s: [], k: 0, e: 0 }];
      else if (g.kind === "c") {
        for (const o of expQ(g.Q)) r.push({ t: { p: g.Q.q, d: [g.dx, g.dy] }, p: o.p, c: o.c, s: o.s, k: o.k, e: o.e });
      } else if (g.kind === "emit") {
        for (const a of expG(g.A)) {
          const k = a.k + g.det;
          if (k > budget) continue;
          if (a.e + 1 > exmax) continue;
          r.push({ t: { d: [g.dx, g.dy], on: a.t, e: g.e }, p: a.p, c: a.c, s: a.s, k, e: a.e + 1, iv: [0, Infinity] });
          more();
        }
      } else if (g.kind === "fm") {
        // a shared floating group: each way of building it on the interval it has
        for (const al of g.alts) {
          const rr = expG(al.R);
          for (const a of expG(al.F)) {
            let iv = restrict(a.iv, al.t0, al.t1);
            if (iv) iv = restrict(iv, al.r0, al.r1);
            if (!iv) continue;
            const ra = al.r0 + al.r1 * iv[0], rb = al.r0 + al.r1 * iv[1];
            const ivr = [Math.min(ra, rb), Math.max(ra, rb)];
            for (const b of rr) {
              const k = a.k + b.k + al.det - 1, e = a.e + b.e;
              if (k > budget || e > exmax) continue;
              r.push({ t: { d: [g.dx, g.dy], a: a.t, b: b.t }, p: a.p.concat(b.p), c: a.c.concat(b.c),
                       s: a.s.concat(b.s), k, e, iv: ivr });
              more();
            }
          }
        }
      } else if (g.kind === "br") {
        r = [{ t: { split: g.org.id, br: g.br, d: [g.dx, g.dy] }, p: [], c: [], s: [], k: g.br === 1 ? g.det + 1 : 0, e: 0 }];
      } else {
        const ra = expG(g.A), rb = expG(g.B);
        const rs = g.kind === "cyc" ? expG(g.org.A) : [null];
        for (const a of ra) for (const b of rb) for (const o of rs) {
          let k = a.k + b.k + g.det - 1, e = a.e + b.e, p = a.p.concat(b.p), c = a.c.concat(b.c), sp = a.s.concat(b.s);
          if (o) {
            k += o.k; e += o.e; p = p.concat(o.p); c = c.concat(o.c);
            sp = sp.concat(o.s, [{ id: g.org.id, on: o.t }]);
          }
          if (k > budget || e > exmax) continue;
          r.push({ t: { d: [g.dx, g.dy], a: a.t, b: b.t }, p, c, s: sp, k, e,
                   iv: g.kind === "cyc" ? [g.lo, g.hi] : undefined });
          more();
        }
      }
      memoG.set(g, r);
      return r;
    };
    const expQ = e => {
      if (memoQ.has(e)) return memoQ.get(e);
      const r = [];
      for (const alt of e.alts) {
        if (alt.k === "free") r.push({ p: [], c: [[e.q, [[e.ux, e.uy]]]], s: [], k: 0, e: 0 });
        else if (alt.k === "nu2" || alt.k === "half") {
          const x = alt.k === "half" ? 1 : 0, kk = alt.k === "half" ? alt.det : 0;
          for (const o of expG(alt.g)) {
            if (o.e + x > exmax || o.k + kk > budget) continue;
            r.push({ p: o.p.concat([o.t]), c: o.c.concat([[e.q, [[e.ux, e.uy], [alt.g.odx, alt.g.ody]]]]), s: o.s, k: o.k + kk, e: o.e + x });
          }
        } else if (alt.k === "nu4") {
          for (const a of expG(alt.g1)) for (const b of expG(alt.g2)) for (const c of expG(alt.g3)) {
            const k = a.k + b.k + c.k + alt.pc, x = a.e + b.e + c.e + 2;
            if (k > budget || x > exmax) continue;
            r.push({ p: a.p.concat(b.p, c.p, [a.t, b.t, c.t]),
                     c: a.c.concat(b.c, c.c, [[e.q, [[e.ux, e.uy], [alt.g1.odx, alt.g1.ody], [alt.g2.odx, alt.g2.ody],
                                                    [alt.g3.odx, alt.g3.ody]]]]),
                     s: a.s.concat(b.s, c.s), k, e: x });
            more();
          }
        } else {
          for (const a of expG(alt.g1)) for (const b of expG(alt.g2)) {
            const k = a.k + b.k + alt.det, x = a.e + b.e + 1;
            if (k > budget || x > exmax) continue;
            r.push({ p: a.p.concat(b.p, [a.t, b.t]),
                     c: a.c.concat(b.c, [[e.q, [[e.ux, e.uy], [alt.g1.odx, alt.g1.ody], [alt.g2.odx, alt.g2.ody]]]]),
                     s: a.s.concat(b.s), k, e: x });
            more();
          }
        }
      }
      memoQ.set(e, r);
      return r;
    };

    // the root, point 0: complete pieces on two opposite rays or three
    // balanced ones (as half of a split point: one or two rays)
    const down = new Map(), downDir = new Map();
    for (const [m, e] of G) {
      if (!(m & 1)) continue;
      const L = e.open.filter(g => g.open === 0 && g.fl !== 2 && ends.has(K(g.dx, g.dy)));
      if (!L.length) continue;
      down.set(m, L);
      const byDir = new Map();
      for (const g of L) {
        const k = K(g.odx, g.ody);
        if (!byDir.has(k)) byDir.set(k, []);
        byDir.get(k).push(g);
      }
      downDir.set(m, byDir);
    }
    const withDir = (m, x, y) => { const b = downDir.get(m); return (b && b.get(K(x, y))) || []; };
    const rest = full ^ 1;
    const roots = [];
    const lt = (A, g1, B, g2) => A < B || (A === B && K(g1.odx, g1.ody) < K(g2.odx, g2.ody));
    const fls = gs => gs.filter(g => g.fl).length <= 1;
    for (let A = rest; ; A = (A - 1) & rest) {
      for (const g1 of down.get(A | 1) || []) {
        const B = rest ^ A;
        if (split === 0) {
          // half of a split point: one ray, or two not parallel
          if (B === 0) roots.push([g1]);
          for (const g2 of down.get(B | 1) || []) {
            if (lt(A, g1, B, g2) && fls([g1, g2]) && cross(g1.odx, g1.ody, g2.odx, g2.ody) !== 0) roots.push([g1, g2]);
          }
          continue;
        }
        // two opposite rays
        for (const g2 of withDir(B | 1, -g1.odx, -g1.ody)) {
          if (lt(A, g1, B, g2) && fls([g1, g2])) roots.push([g1, g2]);
        }
        // three balanced rays: the third's direction is forced
        for (let B2 = B; ; B2 = (B2 - 1) & B) {
          const C = B ^ B2;
          for (const g2 of down.get(B2 | 1) || []) {
            if (!lt(A, g1, B2, g2)) continue;
            for (const g3 of withDir(C | 1, -(g1.odx + g2.odx), -(g1.ody + g2.ody))) {
              if (!lt(B2, g2, C, g3) || !fls([g1, g2, g3])) continue;
              if (valid([[g1.odx, g1.ody], [g2.odx, g2.ody], [g3.odx, g3.ody]])) roots.push([g1, g2, g3]);
            }
            // four rays (a point at a 4-valent vertex), the fourth forced
            if (exmax < 2) continue;
            for (let C2 = C; ; C2 = (C2 - 1) & C) {
              const D2 = C ^ C2;
              for (const g3 of down.get(C2 | 1) || []) {
                if (!lt(B2, g2, C2, g3)) continue;
                for (const g4 of withDir(D2 | 1, -(g1.odx + g2.odx + g3.odx), -(g1.ody + g2.ody + g3.ody))) {
                  if (!lt(C2, g3, D2, g4) || !fls([g1, g2, g3, g4])) continue;
                  if (valid([[g1.odx, g1.ody], [g2.odx, g2.ody], [g3.odx, g3.ody], [g4.odx, g4.ody]])) roots.push([g1, g2, g3, g4]);
                }
              }
              if (C2 === 0) break;
            }
          }
          if (B2 === 0) break;
        }
      }
      if (A === 0) break;
    }
    for (const gs of roots) {
      const rays0 = gs.map(g => [g.odx, g.ody]);
      const e0 = split === 0 ? gs.length - 1 : gs.length - 2;
      const k0 = split === 0 ? (e0 ? Math.abs(cross(rays0[0][0], rays0[0][1], rays0[1][0], rays0[1][1])) : 0) : pointCost(rays0);
      let combos = [{ p: [], c: [], s: [], k: k0, e: e0 }];
      for (const g of gs) {
        const nxt = [];
        for (const cb of combos) for (const o of expG(g)) {
          if (cb.k + o.k > budget || cb.e + o.e > exmax) continue;
          nxt.push({ p: cb.p.concat(o.p, [o.t]), c: cb.c.concat(o.c), s: cb.s.concat(o.s), k: cb.k + o.k, e: cb.e + o.e });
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
        const splits = cb.s.map(x => ({ id: x.id, on: relabel(x.on, n0, split) }));
        // the pieces' ends, an emitted end included, make up the degree
        const endDirs = pieces.map(t => t.d);
        const emitted = t => t.on ? [t.e].concat(emitted(t.on)) : t.a ? emitted(t.a).concat(emitted(t.b)) : [];
        pieces.forEach(t => endDirs.push(...emitted(t)));
        splits.forEach(x => endDirs.push(...emitted(x.on)));
        if (!endsFit(endDirs)) continue;
        const key = pieces.map(canon).sort().join(";") + "|" + splits.map(x => x.id + ":" + canon(x.on)).sort().join(";");
        if (seen.has(key)) continue;
        seen.add(key);
        const flow = { pieces, rays: [...rays.entries()].sort((a, b) => a[0] - b[0]), key };
        if (splits.length) flow.splits = splits;
        if (gs.some(g => g.fl)) flow.floating = true;
        flows.push(flow);
        if (flows.length > maxFlows) throw new Error("too many curves to list");
      }
    }
  }
  const relabel = (t, a, b) => t.a ? { d: t.d, a: relabel(t.a, a, b), b: relabel(t.b, a, b) }
    : t.on ? { d: t.d, on: relabel(t.on, a, b), e: t.e }
    : t.split !== undefined ? t
    : { p: t.p === a && b !== null ? b : t.p, d: t.d };
  const canon = t => t.a ? "(" + [canon(t.a), canon(t.b)].sort().join(",") + ")"
    : t.on ? "<" + canon(t.on) + "+" + t.e.join(",") + ">"
    : t.split !== undefined ? "s" + t.split + "/" + t.d.join(",")
    : t.p + ":" + t.d.join(",");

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
