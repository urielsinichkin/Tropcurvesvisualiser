"""Genus-1 real tropical curves through thin and fat points (bridges, broccoli).

The objects
-----------
A degree ``Delta`` (a list of nonzero integer vectors summing to 0, one per
end, weight included) and points in the plane: ``r = |Delta| - 2s - 1`` *thin*
points and ``s`` *fat* points. We look for parametrized plane tropical curves
``h : Gamma -> R^2`` of degree ``Delta`` with

* ``Gamma`` connected, of first Betti number 1, no contracted bounded edge,
  every vertex of valence >= 3 (marking legs not counted);
* an isometric involution ``sigma`` of ``Gamma`` with ``h o sigma = h``
  (the conjugation);
* thin points: a marked point ``x`` with ``sigma(x) = x`` and ``h(x) = p``;
* fat points: a conjugate pair ``y, sigma(y)`` with ``h(y) = q``, lying on
  vertices (two swapped legs at a fixed vertex, or ``y`` and ``sigma(y)`` at
  a pair of conjugate vertices) or on conjugate edges (``y`` inside an edge
  ``e`` with ``sigma(e) != e``).

Only *rigid* curves are listed: those isolated among such curves through the
points (for points in general position there are finitely many of them;
non-rigid ones come in families and are not counted).

The quotient
------------
An edge fixed by ``sigma`` is fixed pointwise (a flipped edge would be
contracted). So ``Gamma`` is a fixed part ``F`` plus conjugate pairs of
components ``K, sigma(K)`` of ``Gamma \\ F``, and the quotient
``Gamma / sigma`` is a plane tropical curve whose edges are *real* (an edge of
``F``) or *conjugate* (a pair ``e, sigma(e)``: in the image the two lie on one
segment, so the quotient edge carries the image direction ``2v``, always
even). A conjugate pair of ends of direction ``v`` is one quotient end ``2v``.
Lifting the quotient back (``K`` and ``sigma(K)`` as two copies of each
conjugate component ``Kbar``, glued at its *attachments* -- the fixed nodes
its edges meet, counted with multiplicity),

    b1(Gamma) = b1(Gamma / sigma) + sum over conjugate components (|A| - 1),

with every ``Kbar`` a tree and ``|A| >= 1`` (else ``Gamma`` is disconnected).
So genus 1 happens in exactly three ways:

* **bridge**: the quotient is a tree and one conjugate component attaches at
  two fixed points -- the two copies make the cycle (a broccoli component with
  a stem and one floret, in Gathmann--Markwig--Schroeter's words);
* **real cycle**: the quotient has a cycle, all of it real;
* **flat cycle**: a genus-0 curve (quotient a tree, every conjugate component
  attached once) with a real bounded edge of weight ``w >= 2`` doubled into
  two parallel real edges of weights ``w1 + w2 = w`` (a superabundant cycle;
  the curve's moduli are unchanged).

Finding them
------------
Cut the quotient at the marked points. For a rigid curve through points in
general position every piece has exactly one end (a piece with two ends could
move; one with none is over-determined) and is a trivalent tree -- a *flow*:
edges point towards the piece's end, rays start at the points and merge
pairwise where they meet ahead of both. At each point the rays leaving it
(two, or three when the point is a vertex) sum to zero; the pieces' ends make
up ``Delta`` (pairs of equal vectors possibly one conjugate end); the pieces
and points form a connected graph with at most one cycle.

The search for flows is exponential and runs in the page, in JavaScript
(``bridges/search.js``: dynamic programming over sets of points, an AND-OR
graph of sub-curves rooted at point 0, a cycle by cutting a point in two). It
works in floating point and only *proposes*. This module rebuilds every flow
exactly (:class:`Curves`), rejects any that does not hold, and then labels
it: every way of making the even edges real or conjugate (and an all-
conjugate node fixed or a conjugate pair) that obeys the rules above is a
curve, its genus read off as above.

Directions are bounded by the subset sums of ``Delta`` (cutting an edge
splits the ends). The image's vertices are dual to disjoint cells of the
Newton polygon ``P``: there are ``|Delta| - s + ex + b1 - 2`` of them (``ex``:
the sum over the points of rays - 2; ``b1``: 1 with a cycle in the quotient)
and the sum of ``|det|`` over them is at most ``2 Area(P)``; the search is
pruned by that, and the rebuild checks it.

Everything is exact (``Fraction``).
"""

from __future__ import annotations

import math
from collections import Counter
from fractions import Fraction
from itertools import product
from typing import Any, Dict, List, Optional, Sequence, Tuple

F = Fraction
Vec = Tuple[int, int]


class BridgeError(ValueError):
    """Bad input (degree, points) or a search too large to finish."""


# --- small vector helpers ---------------------------------------------------------
def _cross(a: Vec, b: Vec) -> int:
    return a[0] * b[1] - a[1] * b[0]


def _add(a: Vec, b: Vec) -> Vec:
    return (a[0] + b[0], a[1] + b[1])


def _neg(a: Vec) -> Vec:
    return (-a[0], -a[1])


def _even(a: Vec) -> bool:
    return a[0] % 2 == 0 and a[1] % 2 == 0


def _gcd(a: Vec) -> int:
    return math.gcd(a[0], a[1])


def _half(a: Vec) -> Vec:
    return (a[0] // 2, a[1] // 2)


def _primitive(a: Vec) -> Tuple[Vec, int]:
    g = _gcd(a)
    return (a[0] // g, a[1] // g), g


# --- the degree ------------------------------------------------------------------------
def projective_degree(d: int) -> List[Vec]:
    """Degree d curves in the projective plane: d ends each of (-1,0), (0,-1), (1,1)."""
    return [(-1, 0)] * d + [(0, -1)] * d + [(1, 1)] * d


def check_degree(delta: Sequence[Sequence[int]]) -> List[Vec]:
    out = []
    for v in delta:
        a, b = int(v[0]), int(v[1])
        if a == 0 and b == 0:
            raise BridgeError("an end of the degree is the zero vector")
        out.append((a, b))
    if len(out) < 2:
        raise BridgeError("a degree needs at least two ends")
    if sum(a for a, _ in out) or sum(b for _, b in out):
        raise BridgeError("the ends of the degree do not sum to zero")
    return out


def newton_area2(delta: Sequence[Vec]) -> int:
    """Twice the area of the Newton polygon: its sides are the ends turned by
    90 degrees, in order of angle."""
    vs = sorted(delta, key=lambda v: math.atan2(v[1], v[0]))
    x = y = 0
    pts = []
    for v in vs:
        pts.append((x, y))
        x, y = x - v[1], y + v[0]
    s = 0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        s += x1 * y2 - x2 * y1
    return abs(s)


def newton_polygon_pts(delta: Sequence[Vec]) -> List[Vec]:
    """The Newton polygon's vertices (with points on sides), counterclockwise,
    translated to have its lowest-leftmost point at the origin."""
    vs = sorted(delta, key=lambda v: math.atan2(v[1], v[0]))
    x = y = 0
    pts = []
    for v in vs:
        pts.append((x, y))
        x, y = x - v[1], y + v[0]
    mx = min(p[0] for p in pts)
    my = min(p[1] for p in pts)
    return [(p[0] - mx, p[1] - my) for p in pts]


def subset_sums(delta: Sequence[Vec]) -> set:
    """Nonzero sums of sub-multisets of the ends: every edge direction (cutting
    the edge splits the ends in two)."""
    cnt = Counter(delta)
    items = list(cnt.items())
    sums = {(0, 0)}
    for v, c in items:
        nxt = set()
        for s in sums:
            for k in range(c + 1):
                nxt.add((s[0] + k * v[0], s[1] + k * v[1]))
        sums = nxt
    sums.discard((0, 0))
    return sums


class EndPool:
    """Which multisets of quotient (image) ends the degree can supply: an end
    ``D`` is a real end (one vector ``D`` of the degree) or a conjugate pair
    (two vectors ``D/2``)."""

    def __init__(self, delta: Sequence[Vec]) -> None:
        self.count = Counter(delta)
        self.dirs = set(self.count)
        self.dirs |= {(2 * v[0], 2 * v[1]) for v, c in self.count.items() if c >= 2}
        # group by primitive direction: multiples k*u
        self.groups: Dict[Vec, Dict[int, int]] = {}
        for v, c in self.count.items():
            u, k = _primitive(v)
            self.groups.setdefault(u, {})[k] = c

    def feasible(self, ends: Counter, exact: bool = False) -> bool:
        by_u: Dict[Vec, Dict[int, int]] = {}
        for D, n in ends.items():
            if n <= 0:
                continue
            u, k = _primitive(D)
            if u not in self.groups:
                return False
            by_u.setdefault(u, {})[k] = n
        for u, avail in self.groups.items():
            if not self._fits(by_u.get(u, {}), avail, exact):
                return False
        for u in by_u:
            if u not in self.groups:
                return False
        return True

    @staticmethod
    def _fits(need: Dict[int, int], avail: Dict[int, int], exact: bool) -> bool:
        # need[k]: quotient ends k*u; each is real (uses avail[k]) or, k even,
        # conjugate (uses 2 of avail[k/2]). Try every split.
        ks = sorted(need)
        choices = []
        for k in ks:
            n = need[k]
            hi = n if k % 2 == 0 else 0
            choices.append(range(hi + 1))
        for xs in product(*choices):
            use: Dict[int, int] = {}
            for k, x in zip(ks, xs):
                use[k] = use.get(k, 0) + need[k] - x
                if x:
                    use[k // 2] = use.get(k // 2, 0) + 2 * x
            if all(use.get(k, 0) <= avail.get(k, 0) for k in use) and \
                    (not exact or all(use.get(k, 0) == c for k, c in avail.items())):
                return True
        return False


# --- rays, points ----------------------------------------------------------------------
class _R:
    """A ray: from ``(x, y)`` in direction ``d``."""

    __slots__ = ("x", "y", "d")

    def __init__(self, x, y, d):
        self.x, self.y, self.d = x, y, d


def _merge(A: _R, B: _R) -> Optional[Tuple[F, F, int]]:
    """Where the two rays meet, ahead of both (None if they do not)."""
    den = _cross(A.d, B.d)
    if den == 0:
        return None
    wx, wy = B.x - A.x, B.y - A.y
    t = (wx * B.d[1] - wy * B.d[0]) / den
    if t <= 0:
        return None
    u = (wx * A.d[1] - wy * A.d[0]) / den
    if u <= 0:
        return None
    return A.x + t * A.d[0], A.y + t * A.d[1], den


def _valid_point(rs: Sequence[Vec], dirs) -> bool:
    """Rays leaving a marked point: two opposite ones, or three balanced ones,
    pairwise not parallel."""
    if len(rs) == 2:
        return _add(rs[0], rs[1]) == (0, 0)
    if len(rs) == 3:
        a, b, c = rs
        return _add(_add(a, b), c) == (0, 0) and _cross(a, b) != 0 and _cross(a, c) != 0 \
            and _cross(b, c) != 0
    return False


class Problem:
    """A degree and the points: checked, with what the checks below need."""

    def __init__(self, delta: Sequence[Sequence[int]], points: Sequence[Dict[str, Any]]) -> None:
        self.delta = check_degree(delta)
        self.n_ends = len(self.delta)
        self.points = []
        for p in points:
            kind = p.get("kind", "thin")
            if kind not in ("thin", "fat"):
                raise BridgeError(f"a point is thin or fat, not {kind!r}")
            self.points.append((kind, F(str(p["x"])), F(str(p["y"]))))
        self.s = sum(1 for k, _, _ in self.points if k == "fat")
        r = len(self.points) - self.s
        if r != self.n_ends - 2 * self.s - 1:
            raise BridgeError(
                f"with |Delta| = {self.n_ends} and s = {self.s} fat points there must be "
                f"{self.n_ends - 2 * self.s - 1} thin points, not {r}")
        seen = set()
        for _, x, y in self.points:
            if (x, y) in seen:
                raise BridgeError("two points are at the same place")
            seen.add((x, y))
        self.area2 = newton_area2(self.delta)
        self.dirs = subset_sums(self.delta)
        self.pool = EndPool(self.delta)

    # --- the quotient as a graph, and its labellings ------------------------------------
    def graph(self, trees: Sequence[tuple]) -> Tuple[List[dict], List[dict]]:
        """The quotient as nodes and edges: points, merge vertices, and edges
        (an end has ``b = None``); each edge with its image direction, pointing
        along the flow (towards the piece's end)."""
        nodes: List[dict] = [{"id": f"p{i}", "x": x, "y": y, "point": i}
                             for i, (_, x, y) in enumerate(self.points)]
        edges: List[dict] = []

        def walk(t) -> str:
            if t[0] == "leaf":
                return f"p{t[1]}"
            _, x, y, d, A, B, det = t
            vid = f"v{len(nodes)}"
            nodes.append({"id": vid, "x": x, "y": y, "point": None})
            for sub in (A, B):
                a = walk(sub)
                edges.append({"a": a, "b": vid, "dir": _tree_dir(sub)})
            return vid
        for t in trees:
            top = walk(t)
            edges.append({"a": top, "b": None, "dir": _tree_dir(t)})
        for j, e in enumerate(edges):
            e["id"] = f"e{j}"
        return nodes, edges

    def label(self, nodes: List[dict], edges: List[dict]) -> List[dict]:
        """Every valid way to make the quotient a curve with involution: even
        edges real or conjugate, all-conjugate nodes fixed or a conjugate pair.
        Returns the labelled curves with their genus data."""
        inc: Dict[str, List[int]] = {nd["id"]: [] for nd in nodes}
        for j, e in enumerate(edges):
            inc[e["a"]].append(j)
            if e["b"] is not None:
                inc[e["b"]].append(j)
        even = [j for j, e in enumerate(edges) if _even(e["dir"])]
        if len(even) > 18:
            raise BridgeError("too many even edges to label")
        target = Counter(self.delta)
        results: List[dict] = []
        for bits in product((0, 1), repeat=len(even)):
            lab = ["R"] * len(edges)
            for j, b in zip(even, bits):
                if b:
                    lab[j] = "C"
            # ends make up the degree
            supply: Counter = Counter()
            for j, e in enumerate(edges):
                if e["b"] is None:
                    if lab[j] == "R":
                        supply[e["dir"]] += 1
                    else:
                        supply[_half(e["dir"])] += 2
            if supply != target:
                continue
            # per node: which fixedness choices are allowed, and the point's place
            options: List[List[Tuple[bool, str]]] = []
            bad = False
            for nd in nodes:
                ls = [lab[j] for j in inc[nd["id"]]]
                nc = ls.count("C")
                nu = len(ls)
                if nd["point"] is None:
                    opts = [(True, "")] + ([(False, "")] if nc == nu else [])
                else:
                    kind = self.points[nd["point"]][0]
                    if kind == "thin":
                        if nu == 2 and nc == 0:
                            opts = [(True, "on a real edge")]
                        elif nu == 2 and nc == 1:
                            opts = [(True, "at a fixed vertex where a real edge becomes a conjugate pair")]
                        elif nu == 2:
                            opts = [(True, "at a fixed vertex where two conjugate pairs meet")]
                        else:
                            opts = [(True, "at a fixed vertex")]
                    else:
                        if nu == 2 and nc == 0:
                            opts = []
                        elif nu == 2 and nc == 1:
                            opts = [(True, "at a fixed vertex where a real edge becomes a conjugate pair")]
                        elif nu == 2:
                            opts = [(False, "on a pair of conjugate edges"),
                                    (True, "at a fixed vertex where two conjugate pairs meet")]
                        elif nc == nu:
                            opts = [(True, "at a fixed vertex"), (False, "at a pair of conjugate vertices")]
                        else:
                            opts = [(True, "at a fixed vertex")]
                if not opts:
                    bad = True
                    break
                options.append(opts)
            if bad:
                continue
            free = [k for k, o in enumerate(options) if len(o) > 1]
            for pick in product(*[range(len(options[k])) for k in free]):
                choice = [o[0] for o in options]
                for k, c in zip(free, pick):
                    choice[k] = options[k][c]
                g = self._genus(nodes, edges, lab, [c[0] for c in choice])
                if g is None:
                    continue
                results.append({"labels": lab, "fixed": [c[0] for c in choice],
                                "where": [c[1] for c in choice], **g})
        return results

    @staticmethod
    def _genus(nodes, edges, lab, fixed) -> Optional[dict]:
        """b1 of the quotient, the conjugate components with their attachments;
        None when Gamma would be disconnected or a conjugate component not a tree."""
        idx = {nd["id"]: k for k, nd in enumerate(nodes)}
        n_end = sum(1 for e in edges if e["b"] is None)
        b1q = len(edges) - (len(nodes) + n_end) + 1
        # conjugate components: conjugate edges joined at non-fixed nodes
        parent = list(range(len(edges)))

        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a
        at: Dict[int, List[int]] = {}
        for j, e in enumerate(edges):
            for v in (e["a"], e["b"]):
                if v is not None:
                    at.setdefault(idx[v], []).append(j)
        for v, js in at.items():
            if not fixed[v]:
                if any(lab[j] != "C" for j in js):
                    return None
                for j in js[1:]:
                    a, b = find(js[0]), find(j)
                    if a != b:
                        parent[a] = b
        comps: Dict[int, dict] = {}
        for j, e in enumerate(edges):
            if lab[j] != "C":
                continue
            c = comps.setdefault(find(j), {"edges": [], "nodes": set(), "att": 0, "ends": 0})
            c["edges"].append(j)
            for v in (e["a"], e["b"]):
                if v is None:
                    c["ends"] += 1
                elif fixed[idx[v]]:
                    c["att"] += 1
                else:
                    c["nodes"].add(v)
        S = 0
        out_comps = []
        for c in comps.values():
            if c["att"] < 1:
                return None
            if len(c["nodes"]) + c["att"] + c["ends"] - len(c["edges"]) != 1:
                return None
            S += c["att"] - 1
            out_comps.append({"edges": sorted(c["edges"]), "attachments": c["att"]})
        return {"b1_quotient": b1q, "genus": b1q + S, "conjugate_components": out_comps}


def _tree_dir(t) -> Vec:
    return t[2] if t[0] == "leaf" else t[3]


# --- flows found elsewhere (the page's search), rebuilt exactly ----------------------
def _tree_from_json(t, points, pts_used: Counter) -> tuple:
    """A piece as sent by the page's search ({p, d} for a leaf, {d, a, b} for
    a merge), rebuilt with exact vertices; raises BridgeError if it does not
    hold (rays not meeting ahead of both, directions not adding up)."""
    if "a" not in t:
        i = int(t["p"])
        d = (int(t["d"][0]), int(t["d"][1]))
        if not 0 <= i < len(points) or d == (0, 0):
            raise BridgeError("a leaf of a piece is not at a point")
        pts_used[(i, d)] += 1
        return ("leaf", i, d)
    A = _tree_from_json(t["a"], points, pts_used)
    B = _tree_from_json(t["b"], points, pts_used)
    d = (int(t["d"][0]), int(t["d"][1]))
    da, db = _tree_dir(A), _tree_dir(B)
    if _add(da, db) != d:
        raise BridgeError("a merge's direction is not the sum of its two")
    ra = _ray_of(A, points)
    rb = _ray_of(B, points)
    m = _merge(ra, rb)
    if m is None:
        raise BridgeError("two rays of a piece do not meet ahead of both")
    x, y, det = m
    return ("merge", x, y, d, A, B, det)


def _ray_of(t, points) -> _R:
    if t[0] == "leaf":
        _, x, y = points[t[1]]
        return _R(x, y, t[2])
    return _R(t[1], t[2], t[3])


def _canon(t) -> str:
    if t[0] == "leaf":
        return f"{t[1]}:{t[2][0]},{t[2][1]}"
    a, b = sorted((_canon(t[4]), _canon(t[5])))
    return f"({a},{b})"


def _tree_vertices(t) -> List[tuple]:
    if t[0] == "leaf":
        return []
    return [t] + _tree_vertices(t[4]) + _tree_vertices(t[5])


class Curves:
    """The curves through the points, from flows: exact checks, the labelling
    by conjugation, the genus, and the description the page draws."""

    def __init__(self, delta, points) -> None:
        self.S = Problem(delta, points)

    def rebuild(self, flow: Dict[str, Any]) -> Optional[List[tuple]]:
        """The flow's pieces with exact vertices, or None if it does not hold."""
        S = self.S
        used: Counter = Counter()
        try:
            trees = [_tree_from_json(t, S.points, used) for t in flow["pieces"]]
        except (BridgeError, KeyError, TypeError, ValueError):
            return None
        rays: Dict[int, List[Vec]] = {}
        for i, ds in flow.get("rays", []):
            rays[int(i)] = [(int(a), int(b)) for a, b in ds]
        n = len(S.points)
        for i in range(n):
            rs = rays.get(i, [])
            if not _valid_point(rs, S.dirs):
                return None
            if Counter((i, d) for d in rs) != Counter({k: v for k, v in used.items() if k[0] == i}):
                return None
        ends = Counter(_tree_dir(t) for t in trees)
        if not S.pool.feasible(ends, exact=True):
            return None
        # pieces and points: connected, at most one cycle
        parent = list(range(n + len(trees)))

        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a
        nedges = 0
        for j, t in enumerate(trees):
            for (i, _) in _leaves(t):
                nedges += 1
                a, b = find(n + j), find(i)
                if a != b:
                    parent[a] = b
        if len({find(a) for a in range(n + len(trees))}) != 1:
            return None
        if nedges - (n + len(trees)) + 1 > 1:
            return None
        # area: the image's vertices are dual to disjoint cells of the polygon
        total = sum(abs(v[6]) for t in trees for v in _tree_vertices(t))
        total += sum(abs(_cross(rs[0], rs[1])) for rs in rays.values() if len(rs) == 3)
        if total > S.area2:
            return None
        return trees

    def curves(self, flows: Sequence[Dict[str, Any]], genus0: bool = True) -> Dict[str, Any]:
        S = self.S
        seen = set()
        out: List[dict] = []
        rejected = 0
        for fl in flows:
            trees = self.rebuild(fl)
            if trees is None:
                rejected += 1
                continue
            key = tuple(sorted(_canon(t) for t in trees))
            if key in seen:
                continue
            seen.add(key)
            fkey = ";".join(key)
            nodes, edges = S.graph(trees)
            for L in S.label(nodes, edges):
                lkey = fkey + "|" + "".join(L["labels"]) + "|" + "".join("f" if f else "p" for f in L["fixed"])
                g, b1q = L["genus"], L["b1_quotient"]
                if g == 1:
                    kind = "bridge" if b1q == 0 else "real_cycle"
                    c = self._describe(nodes, edges, L, kind)
                    c["key"] = lkey
                    out.append(c)
                elif g == 0:
                    base = self._describe(nodes, edges, L, "genus0")
                    base["key"] = lkey
                    if genus0:
                        out.append(base)
                    for c in self._flat_cycles(nodes, edges, L):
                        c["key"] = lkey + "|" + ",".join(c["flat"]["edges"]) + "|" + \
                            str(c["flat"]["weights"]) + "|" + str(sorted(c["flat"]["strand"].items()))
                        out.append(c)
        order = {"bridge": 0, "real_cycle": 1, "flat_cycle": 2, "genus0": 3}
        out.sort(key=lambda c: (order[c["kind"]], c["sort"]))
        for k, c in enumerate(out):
            c["index"] = k + 1
            del c["sort"]
        counts = Counter(c["kind"] for c in out)
        return {"curves": out, "counts": dict(counts), "rejected": rejected,
                "area2": S.area2, "ends": len(S.delta), "s": S.s}

    # --- describing a curve for the page -------------------------------------------------
    def _describe(self, nodes, edges, L, kind) -> dict:
        S = self.S
        lab, fixed, where = L["labels"], L["fixed"], L["where"]
        inc: Dict[str, List[int]] = {nd["id"]: [] for nd in nodes}
        for j, e in enumerate(edges):
            inc[e["a"]].append(j)
            if e["b"] is not None:
                inc[e["b"]].append(j)
        role = [""] * len(edges)
        if kind == "bridge":
            for c in L["conjugate_components"]:
                if c["attachments"] == 2:
                    for j in c["edges"]:
                        role[j] = "bridge"
        elif kind == "real_cycle":
            for j in _cycle_edges(nodes, edges):
                role[j] = "cycle"
        out_nodes = []
        verts = []
        mult = 1
        for k, nd in enumerate(nodes):
            js = inc[nd["id"]]
            nr = sum(1 for j in js if lab[j] == "R")
            nc = len(js) - nr
            legs = 0
            if nd["point"] is not None:
                legs = 1 if S.points[nd["point"]][0] == "thin" else 2
            val = (nr + 2 * nc) if fixed[k] else nc
            det = None
            if len(js) == 3:
                a, b = edges[js[0]]["dir"], edges[js[1]]["dir"]
                det = abs(_cross(a, b))
                mult *= det
            out_nodes.append({"id": nd["id"], "x": float(nd["x"]), "y": float(nd["y"]),
                              "xs": str(nd["x"]), "ys": str(nd["y"]), "point": nd["point"],
                              "fixed": fixed[k], "valence": val, "legs": legs, "det": det})
            if len(js) >= 3:
                verts.append(k)
        out_edges = []
        for j, e in enumerate(edges):
            d = e["dir"]
            gd = _half(d) if lab[j] == "C" else d
            out_edges.append({"id": e["id"], "a": e["a"], "b": e["b"], "dir": list(d),
                              "label": lab[j], "weight": _gcd(gd), "role": role[j]})
        pts = [{"i": i, "kind": S.points[i][0], "where": where[k]}
               for k, nd in enumerate(nodes) if nd["point"] is not None for i in [nd["point"]]]
        pts.sort(key=lambda p: p["i"])
        nconj = sum(1 for x in lab if x == "C")
        k_pairs = sum(1 for j, e in enumerate(edges) if e["b"] is None and lab[j] == "C")
        return {"kind": kind, "nodes": out_nodes, "edges": out_edges, "points": pts,
                "image_mult": mult, "conjugate_end_pairs": k_pairs,
                "conjugate_components": [{"edges": [edges[j]["id"] for j in c["edges"]],
                                          "attachments": c["attachments"]}
                                         for c in L["conjugate_components"]],
                "flat": None,
                "sort": (mult, nconj, tuple(sorted(str(e["dir"]) + lab[j] for j, e in enumerate(edges))))}

    def _flat_cycles(self, nodes, edges, L) -> List[dict]:
        """A genus-0 curve with a real bounded edge of weight w >= 2 (possibly
        through thin points) split into two parallel real edges w1 + w2 = w:
        a flat cycle. The thin points on it go on either edge."""
        S = self.S
        lab, fixed, where = L["labels"], L["fixed"], L["where"]
        inc: Dict[str, List[int]] = {nd["id"]: [] for nd in nodes}
        for j, e in enumerate(edges):
            inc[e["a"]].append(j)
            if e["b"] is not None:
                inc[e["b"]].append(j)
        idx = {nd["id"]: k for k, nd in enumerate(nodes)}

        def passthrough(v: Optional[str]) -> bool:
            # a thin point inside a real edge: the chain goes on through it
            if v is None:
                return False
            k = idx[v]
            nd = nodes[k]
            return nd["point"] is not None and S.points[nd["point"]][0] == "thin" and \
                len(inc[v]) == 2 and all(lab[j] == "R" for j in inc[v])
        done = set()
        out = []
        for j0, e0 in enumerate(edges):
            if j0 in done or lab[j0] != "R" or _gcd(e0["dir"]) < 2:
                continue
            # the maximal chain of real edges through thin points
            chain, pts_on = [j0], []
            ends_ = []
            for start in (e0["a"], e0["b"]):
                prev, v = j0, start
                while passthrough(v):
                    pts_on.append(nodes[idx[v]]["point"])
                    nxt = [j for j in inc[v] if j != prev][0]
                    chain.append(nxt)
                    e = edges[nxt]
                    v = e["b"] if e["a"] == v else e["a"]
                    prev = nxt
                ends_.append(v)
            done.update(chain)
            if None in ends_:
                continue                    # an end: no cycle
            w = _gcd(e0["dir"])
            for w1 in range(1, w // 2 + 1):
                w2 = w - w1
                m = len(pts_on)
                for bits in product((1, 2), repeat=m):
                    if w1 == w2 and m and bits[0] == 2:
                        continue            # the two edges are alike: one choice each way
                    c = self._describe(nodes, edges, L, "flat_cycle")
                    for j in chain:
                        c["edges"][j]["role"] = "cycle"
                    c["flat"] = {"edges": [edges[j]["id"] for j in chain], "weights": [w1, w2],
                                 "strand": {str(p): b for p, b in zip(pts_on, bits)}}
                    c["sort"] = c["sort"] + (w1, bits)
                    out.append(c)
        return out


def _leaves(t) -> List[Tuple[int, Vec]]:
    if t[0] == "leaf":
        return [(t[1], t[2])]
    return _leaves(t[4]) + _leaves(t[5])


def _cycle_edges(nodes, edges) -> List[int]:
    """The edges on the quotient's one cycle (ends pruned away, then leaves)."""
    inc: Dict[str, List[int]] = {nd["id"]: [] for nd in nodes}
    for j, e in enumerate(edges):
        if e["b"] is None:
            continue
        inc[e["a"]].append(j)
        inc[e["b"]].append(j)
    alive = {j for j, e in enumerate(edges) if e["b"] is not None}
    deg = {v: len(js) for v, js in inc.items()}
    stack = [v for v, dg in deg.items() if dg <= 1]
    while stack:
        v = stack.pop()
        for j in inc[v]:
            if j in alive:
                alive.discard(j)
                e = edges[j]
                u = e["b"] if e["a"] == v else e["a"]
                deg[u] -= 1
                if deg[u] == 1:
                    stack.append(u)
        deg[v] = 0
    return sorted(alive)
