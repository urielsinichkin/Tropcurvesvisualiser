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


def _point_dets(rs: Sequence[Vec]) -> int:
    """The area a point at a vertex takes: |det| of two of 3 rays; for 4, the
    two triangles of its dual quadrilateral (rays in angular order)."""
    if len(rs) == 3:
        return abs(_cross(rs[0], rs[1]))
    if len(rs) == 4:
        o = sorted(rs, key=lambda v: math.atan2(v[1], v[0]))
        return abs(_cross(o[0], o[1])) + abs(_cross(_add(o[0], o[1]), o[2]))
    return 0


def _valid_point(rs: Sequence[Vec], dirs) -> bool:
    """Rays leaving a marked point: two opposite ones, three balanced ones
    pairwise not parallel, or four balanced ones (a point at a 4-valent
    vertex) no two the same way."""
    if len(rs) == 2:
        return _add(rs[0], rs[1]) == (0, 0)
    if len(rs) == 3:
        a, b, c = rs
        return _add(_add(a, b), c) == (0, 0) and _cross(a, b) != 0 and _cross(a, c) != 0 \
            and _cross(b, c) != 0
    if len(rs) == 4:
        if sum(r[0] for r in rs) or sum(r[1] for r in rs):
            return False
        return all(not (_cross(a, b) == 0 and a[0] * b[0] + a[1] * b[1] > 0)
                   for i, a in enumerate(rs) for b in rs[i + 1:])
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
                if nd["point"] is None and nu == 2:
                    # a node inside an edge of the image: a vertex of Gamma only
                    # where a real edge becomes a conjugate pair, or two pairs meet
                    # -- and only along an end: inside a bounded edge it could sit
                    # anywhere, one more free parameter the image does not see, so
                    # a bounded edge is wholly real or wholly a conjugate pair
                    opts = [(True, "")] if nc >= 1 and any(edges[j]["b"] is None for j in inc[nd["id"]]) else []
                elif nd["point"] is None:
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
        total += sum(_point_dets(rs) for rs in rays.values() if len(rs) >= 3)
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



# --- the one-parameter family ----------------------------------------------------------
#
# Genus-1 curves through |Delta| - 1 point conditions form a one-parameter
# family: a 1-dimensional complex. Its 1-cells are the curves of one
# combinatorial type (the solutions of one type are convex, so one cell per
# type): positions affine in a parameter u on an interval. Its 0-cells are
# where cells end: an edge reaches length 0 and is contracted (a vertex of
# higher valence, a point on a vertex, a collapsed cycle).
#
# A cell's free parameter comes from one of three places (cutting at the
# points, each piece contributes ends - 1 + its genus): a piece with two ends
# (an end attached at a point sliding along a ray), a piece with a cycle that
# breathes (a ray splitting at a sliding point, the branches meeting again),
# or a node of the quotient inside an edge of the image -- where a real edge
# becomes a conjugate pair, or two conjugate pairs meet -- sliding along it.
# The search (bridges/search.js, opts.family) proposes the first two as
# floating flows; the third comes from the rigid flows here.

def _aff(x, y):
    return (F(x), F(0), F(y), F(0))


def _aff_at(p, u):
    return (p[0] + u * p[1], p[2] + u * p[3])


def _ray_aff(t, d):
    """The point P + t d, P and t affine: t = (t0, t1)."""
    return lambda P: (P[0] + t[0] * d[0], P[1] + t[1] * d[0], P[2] + t[0] * d[1], P[3] + t[1] * d[1])


class Family(Problem):
    """The 1-dimensional complex of genus-1 curves with conjugation through
    the points, from the flows the page's search proposed (rigid and
    floating), checked exactly."""

    # --- rebuilding a flow with positions affine in u -----------------------------------
    def build(self, flow: Dict[str, Any]) -> Optional[dict]:
        """Nodes (affine positions), edges, the interval of u (None, None for a
        rigid flow); None if the flow does not hold."""
        try:
            return self._build(flow)
        except (BridgeError, KeyError, TypeError, ValueError, ZeroDivisionError):
            return None

    def _build(self, flow):
        nodes: Dict[str, dict] = {}
        for i, (_, x, y) in enumerate(self.points):
            nodes[f"p{i}"] = {"id": f"p{i}", "pos": _aff(x, y), "point": i}
        edges: List[dict] = []
        cons: List[Tuple[F, F]] = []
        used: Counter = Counter()
        dets: List[int] = []
        param = []
        splits = {int(x["id"]): x["on"] for x in flow.get("splits", [])}
        split_at: Dict[int, tuple] = {}
        split_dirs: Dict[int, List[Vec]] = {}

        def node(pos):
            nid = f"v{len(nodes)}"
            nodes[nid] = {"id": nid, "pos": pos, "point": None}
            return nid

        def vec(v):
            return (int(v[0]), int(v[1]))

        def slide(t):
            """A point sliding along t's ray: P + u a, u > 0 (the parameter)."""
            n0, a = ray(t)
            P = nodes[n0]["pos"]
            if P[1] or P[3]:
                raise BridgeError("two free parameters")
            if param:
                raise BridgeError("two free parameters")
            param.append(True)
            cons.append((F(0), F(1)))
            v = node((P[0], F(a[0]), P[2], F(a[1])))
            edges.append({"a": n0, "b": v, "dir": a})
            return v, a

        def ray(t):
            if "a" in t:
                na, da = ray(t["a"])
                nb, db = ray(t["b"])
                d = vec(t["d"])
                if _add(da, db) != d:
                    raise BridgeError("directions do not add up")
                den = _cross(da, db)
                if den == 0:
                    raise BridgeError("parallel rays")
                PA, PB = nodes[na]["pos"], nodes[nb]["pos"]
                D = tuple(PB[k] - PA[k] for k in range(4))
                t0 = (D[0] * db[1] - D[2] * db[0]) / den
                t1 = (D[1] * db[1] - D[3] * db[0]) / den
                s0 = (D[0] * da[1] - D[2] * da[0]) / den
                s1 = (D[1] * da[1] - D[3] * da[0]) / den
                cons.append((t0, t1))
                cons.append((s0, s1))
                v = node(_ray_aff((t0, t1), da)(PA))
                edges.append({"a": na, "b": v, "dir": da})
                edges.append({"a": nb, "b": v, "dir": db})
                dets.append(abs(den))
                return v, d
            if "on" in t:
                v, a = slide(t["on"])
                e, d = vec(t["e"]), vec(t["d"])
                if _add(d, e) != a or _cross(a, e) == 0:
                    raise BridgeError("a bad end")
                edges.append({"a": v, "b": None, "dir": e})
                dets.append(abs(_cross(a, e)))
                return v, d
            if "split" in t:
                k = int(t["split"])
                if k not in split_at:
                    split_at[k] = slide(splits[k])
                    split_dirs[k] = []
                v, a = split_at[k]
                d = vec(t["d"])
                split_dirs[k].append(d)
                return v, d
            i, d = int(t["p"]), vec(t["d"])
            if not 0 <= i < len(self.points):
                raise BridgeError("not a point")
            used[(i, d)] += 1
            return f"p{i}", d

        for t in flow["pieces"]:
            n, d = ray(t)
            edges.append({"a": n, "b": None, "dir": d})
        for k, ds in split_dirs.items():
            a = split_at[k][1]
            if len(ds) != 2 or _add(ds[0], ds[1]) != a or _cross(ds[0], ds[1]) == 0:
                raise BridgeError("a bad split")
            dets.append(abs(_cross(ds[0], ds[1])))
        # the points' rays, the ends, the area
        rays = {int(i): [vec(v) for v in ds] for i, ds in flow.get("rays", [])}
        for i in range(len(self.points)):
            rs = rays.get(i, [])
            if not _valid_point(rs, self.dirs):
                return None
            if Counter((i, d) for d in rs) != Counter({k: c for k, c in used.items() if k[0] == i}):
                return None
            if len(rs) >= 3:
                dets.append(_point_dets(rs))
        if not self.pool.feasible(Counter(e["dir"] for e in edges if e["b"] is None), exact=True):
            return None
        if sum(dets) > self.area2:
            return None
        # every bounded edge has positive length on the interval
        for e in edges:
            if e["b"] is not None:
                cons.append(self._length(nodes, e))
        lo, hi = (F(0) if param else None), None
        for c0, c1 in cons:
            if c1 == 0:
                if c0 <= 0:
                    return None
            elif not param:
                return None
            elif c1 > 0:
                lo = max(lo, -c0 / c1)
            else:
                hi = -c0 / c1 if hi is None else min(hi, -c0 / c1)
        if param and hi is not None and hi <= lo:
            return None
        if not _connected(nodes, edges):
            return None
        return {"nodes": nodes, "edges": edges, "lo": lo, "hi": hi, "floating": bool(param)}

    @staticmethod
    def _length(nodes, e) -> Tuple[F, F]:
        """An edge's length (in units of its direction), affine in u."""
        A, B, d = nodes[e["a"]]["pos"], nodes[e["b"]]["pos"], e["dir"]
        k = 0 if d[0] else 2
        return ((B[k] - A[k]) / d[k // 2], (B[k + 1] - A[k + 1]) / d[k // 2])

    # --- the cells ---------------------------------------------------------------------
    def __init__(self, delta, points) -> None:
        super().__init__(delta, points)
        self.cells: Dict[str, dict] = {}
        self.verts: Dict[str, dict] = {}
        self.seen: set = set()
        self.rejected = 0
        self.exact: Dict[str, dict] = {}
        self.walked: set = set()

    def add(self, flows: Sequence[Dict[str, Any]]) -> None:
        """Take more flows (from one more run of the search)."""
        cells, verts = self.cells, self.verts
        for fl in flows:
            g = self.build(fl)
            if g is None:
                self.rejected += 1
                continue
            key = (fl.get("key") or "") + ("~" if g["floating"] else "")
            if key in self.seen:
                continue
            self.seen.add(key)
            node_list = list(g["nodes"].values())
            if g["floating"]:
                for L in self.label(node_list, g["edges"]):
                    self._cell(cells, verts, g, L)
            else:
                for L in self.label(node_list, g["edges"]):
                    if L["genus"] == 1:
                        self._vertex(verts, g["nodes"], g["edges"], L, None)
                    elif L["genus"] == 0:
                        for flat in _flat_choices(self.points, g["nodes"], g["edges"], L):
                            self._vertex(verts, g["nodes"], g["edges"], L, flat)
                        self._seed_births(g, L)
                self._transitions(cells, verts, g)

    def _seed_births(self, g, L):
        """A rigid curve of genus 0 with a vertex of genus 1 is where a cycle
        collapses: grow one out of each fixed node (a polygon, or a bridge)."""
        nodes = {k: dict(v, pos=(v["pos"][0], F(0), v["pos"][2], F(0))) for k, v in g["nodes"].items()}
        edges = g["edges"]
        D = {"nodes": nodes, "edges": edges, "L": L, "flat": None, "genus_at": {}}
        node_list = list(nodes.values())
        inc: Dict[str, List[Tuple[int, Vec]]] = {nd["id"]: [] for nd in node_list}
        for j, e in enumerate(edges):
            inc[e["a"]].append((j, e["dir"]))
            if e["b"] is not None:
                inc[e["b"]].append((j, _neg(e["dir"])))
        for k, nd in enumerate(node_list):
            if L["fixed"][k]:
                self._births(D, nd["id"], inc[nd["id"]])
                self._splits_at(D, nd["id"], inc[nd["id"]])

    def result(self) -> Dict[str, Any]:
        cells, verts = self.cells, self.verts
        deg: Counter = Counter()
        for c in cells.values():
            for k in c["ends"]:
                if k is not None:
                    deg[k] += 1
        for k, v in verts.items():
            v["degree"] = deg[k]
        return {"cells": list(cells.values()), "vertices": list(verts.values()),
                "components": _components(cells, verts), "rejected": self.rejected,
                "area2": self.area2, "ends": len(self.delta), "s": self.s}

    def summary(self) -> Dict[str, Any]:
        return {"cells": len(self.cells), "vertices": len(self.verts), "rejected": self.rejected,
                "kinds": dict(Counter(c["kind"] for c in self.cells.values()))}

    def complex(self, flows: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
        self.add(flows)
        return self.result()

    def _transitions(self, cells, verts, g):
        """Sliding nodes: on a rigid curve, a node where a real end of even
        direction becomes a conjugate pair of ends (or two pairs meet) moves
        along the end."""
        nodes, edges = g["nodes"], g["edges"]
        for j, e in enumerate(edges):
            if not _even(e["dir"]) or e["b"] is not None:
                continue                         # along an end only (see label)
            A = nodes[e["a"]]["pos"]
            d = e["dir"]
            T = {"id": "t", "pos": (A[0], F(d[0]), A[2], F(d[1])), "point": None}
            n2 = dict(nodes)
            n2["t"] = T
            e2 = [x for k, x in enumerate(edges) if k != j]
            e2.append({"a": e["a"], "b": "t", "dir": d})
            e2.append({"a": "t", "b": e["b"], "dir": d})
            lo, hi = F(0), None
            if e["b"] is not None:
                L0, _ = self._length(nodes, e)
                hi = L0
            g2 = {"nodes": n2, "edges": e2, "lo": lo, "hi": hi, "floating": True}
            for L in self.label(list(n2.values()), e2):
                self._cell(cells, verts, g2, L)

    def _cell(self, cells, verts, g, L):
        """A labelled floating type: a 1-cell if of genus 1 (or genus 0 with a
        real edge of weight >= 2 to double)."""
        if L["genus"] == 1:
            self._add_cell(cells, verts, g, L, None)
        elif L["genus"] == 0:
            for flat in _flat_choices(self.points, g["nodes"], g["edges"], L):
                self._add_cell(cells, verts, g, L, flat)

    def _add_cell(self, cells, verts, g, L, flat):
        lo, hi = g["lo"], g["hi"]
        nodes, edges = g["nodes"], g["edges"]
        kind = _kind(L, flat)
        mid = (lo + hi) / 2 if hi is not None else None
        if mid is not None:
            key = _curve_key(nodes, edges, L, flat, at=mid)
        else:
            key = _curve_key(nodes, edges, L, flat, at=lo, moving=True)
        if key in cells:
            return
        ends = []
        for u in (lo, hi):
            if u is None:
                ends.append(None)
                continue
            D = _contract(nodes, edges, L, flat, u)
            vkey = self._vertex(verts, D["nodes"], D["edges"], D["L"], D["flat"], D["genus_at"])
            ends.append(vkey)
        out = self._out(nodes, edges, L, flat, kind)
        out.update({"key": key, "lo": float(lo), "hi": None if hi is None else float(hi),
                    "lo_exact": str(lo), "hi_exact": None if hi is None else str(hi), "ends": ends})
        cells[key] = out

    def _vertex(self, verts, nodes, edges, L, flat, genus_at=None):
        """A 0-cell (a curve at a point of the family), by key."""
        genus_at = genus_at or {}
        key = _curve_key(nodes, edges, L, flat, at=F(0), genus_at=genus_at)
        if key not in verts:
            kind = "collapse" if any(genus_at.values()) else _kind(L, flat)
            out = self._out(nodes, edges, L, flat, kind, genus_at)
            out["key"] = key
            verts[key] = out
            # kept exactly, for walking on from it
            self.exact[key] = {"nodes": {k: dict(v, pos=(v["pos"][0], F(0), v["pos"][2], F(0))) if v["pos"][1] or v["pos"][3]
                                         else v for k, v in nodes.items()},
                               "edges": edges, "L": L, "flat": flat, "genus_at": genus_at}
        return key

    def _out(self, nodes, edges, L, flat, kind, genus_at=None):
        """The page's description of a curve; node positions as x + u vx."""
        genus_at = genus_at or {}
        lab, fixed, where = L["labels"], L["fixed"], L["where"]
        node_list = list(nodes.values())
        idx = {nd["id"]: k for k, nd in enumerate(node_list)}
        inc: Dict[str, List[int]] = {nd["id"]: [] for nd in node_list}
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
        if kind == "real_cycle":
            for j in _cycle_edges(node_list, edges):
                role[j] = "cycle"
        flat_edges = set(flat["edges"]) if flat else set()
        for j in range(len(edges)):
            if j in flat_edges:
                role[j] = "cycle"
        out_nodes = []
        for k, nd in enumerate(node_list):
            js = inc[nd["id"]]
            nr = sum(1 for j in js if lab[j] == "R") + sum(1 for j in js if j in flat_edges)
            nc = sum(1 for j in js if lab[j] == "C")
            legs = 0
            if nd["point"] is not None:
                legs = 1 if self.points[nd["point"]][0] == "thin" else 2
            P = nd["pos"]
            out_nodes.append({"id": nd["id"], "x": float(P[0]), "vx": float(P[1]), "y": float(P[2]),
                              "vy": float(P[3]), "exact": [_canon_num(F(c)) for c in P],
                              "point": nd["point"], "fixed": fixed[k],
                              "valence": (nr + 2 * nc) if fixed[k] else nc, "legs": legs,
                              "genus": genus_at.get(nd["id"], 0)})
        out_edges = []
        for j, e in enumerate(edges):
            d = e["dir"]
            gd = _half(d) if lab[j] == "C" else d
            out_edges.append({"id": f"e{j}", "a": e["a"], "b": e["b"], "dir": list(d), "label": lab[j],
                              "weight": _gcd(gd), "role": role[j]})
        pts = []
        for k, nd in enumerate(node_list):
            if nd["point"] is not None:
                pts.append({"i": nd["point"], "kind": self.points[nd["point"]][0], "where": where[k]})
        pts.sort(key=lambda p: p["i"])
        res = {"kind": kind, "nodes": out_nodes, "edges": out_edges, "points": pts,
               "conjugate_end_pairs": sum(1 for j, e in enumerate(edges) if e["b"] is None and lab[j] == "C"),
               "conjugate_components": [{"edges": [f"e{j}" for j in c["edges"]], "attachments": c["attachments"]}
                                        for c in L["conjugate_components"]],
               "flat": None}
        if flat:
            res["flat"] = {"edges": [f"e{j}" for j in flat["edges"]], "weights": flat["weights"],
                           "strand": {str(p): b for p, b in flat["strand"].items()}}
        return res


def _connected(nodes, edges) -> bool:
    parent = {k: k for k in nodes}

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for e in edges:
        if e["b"] is not None:
            parent[find(e["a"])] = find(e["b"])
    return len({find(k) for k in nodes}) == 1


def _kind(L, flat) -> str:
    if flat:
        return "flat_cycle"
    if L["b1_quotient"] == 1:
        return "real_cycle"
    if L["genus"] == 1:
        return "bridge"
    return "genus0"


def _flat_choices(points, nodes, edges, L):
    """Ways to split a real bounded chain of weight >= 2 (through thin points)
    into two parallel real edges."""
    lab = L["labels"]
    node_list = list(nodes.values())
    inc: Dict[str, List[int]] = {nd["id"]: [] for nd in node_list}
    for j, e in enumerate(edges):
        inc[e["a"]].append(j)
        if e["b"] is not None:
            inc[e["b"]].append(j)

    def through(v):
        if v is None:
            return False
        nd = nodes[v]
        return nd["point"] is not None and points[nd["point"]][0] == "thin" and len(inc[v]) == 2 and \
            all(lab[j] == "R" for j in inc[v])
    done = set()
    for j0, e0 in enumerate(edges):
        if j0 in done or lab[j0] != "R" or _gcd(e0["dir"]) < 2:
            continue
        chain, pts_on, ends_ = [j0], [], []
        for start in (e0["a"], e0["b"]):
            prev, v = j0, start
            while through(v):
                pts_on.append(nodes[v]["point"])
                nxt = [j for j in inc[v] if j != prev][0]
                chain.append(nxt)
                e = edges[nxt]
                v = e["b"] if e["a"] == v else e["a"]
                prev = nxt
            ends_.append(v)
        done.update(chain)
        if None in ends_:
            continue
        w = _gcd(e0["dir"])
        for w1 in range(1, w // 2 + 1):
            for bits in product((1, 2), repeat=len(pts_on)):
                if w1 == w - w1 and pts_on and bits[0] == 2:
                    continue
                yield {"edges": sorted(chain), "weights": [w1, w - w1], "strand": dict(zip(pts_on, bits))}


def _canon_num(x: F) -> str:
    return f"{x.numerator}/{x.denominator}"


def _curve_key(nodes, edges, L, flat, at, moving=False, genus_at=None) -> str:
    """A curve's identity: node positions at u = at (and, for a ray, how the
    nodes move, normalized), edges by node, labels, fixedness."""
    genus_at = genus_at or {}
    lab, fixed = L["labels"], L["fixed"]
    node_list = list(nodes.values())
    vel = None
    if moving:
        vs = [abs(c) for nd in node_list for c in (nd["pos"][1], nd["pos"][3]) if c]
        m = max(vs) if vs else F(1)
        vel = [(nd["pos"][1] / m, nd["pos"][3] / m) for nd in node_list]
    desc = []
    for k, nd in enumerate(node_list):
        x, y = _aff_at(nd["pos"], at)
        d = (_canon_num(x), _canon_num(y), -1 if nd["point"] is None else nd["point"], int(fixed[k]),
             genus_at.get(nd["id"], 0))
        if vel:
            d = d + (_canon_num(vel[k][0]), _canon_num(vel[k][1]))
        desc.append(d)
    order = sorted(range(len(node_list)), key=lambda k: desc[k])
    rank = {node_list[k]["id"]: r for r, k in enumerate(order)}
    flat_edges = set(flat["edges"]) if flat else set()
    es = []
    for j, e in enumerate(edges):
        a = rank[e["a"]]
        b = rank[e["b"]] if e["b"] is not None else -1
        dx, dy = e["dir"]
        if b != -1 and b < a:
            a, b, dx, dy = b, a, -dx, -dy           # the same edge read the other way
        es.append((a, b, dx, dy, lab[j], j in flat_edges))
    es.sort()
    fl = ""
    if flat:
        fl = str(flat["weights"]) + str(sorted(flat["strand"].items()))
    return repr([desc[k] for k in order]) + repr(es) + fl


def _contract(nodes, edges, L, flat, u) -> dict:
    """The curve at u = an end of the cell: edges of length 0 contracted. A
    cycle of Gamma contracted with them becomes genus at the vertex."""
    lab, fixed, where = L["labels"], L["fixed"], L["where"]
    node_list = list(nodes.values())
    idx = {nd["id"]: k for k, nd in enumerate(node_list)}
    zero = []
    for j, e in enumerate(edges):
        if e["b"] is None:
            continue
        c0, c1 = Family._length(nodes, e)
        if c0 + c1 * u == 0:
            zero.append(j)
    parent = {nd["id"]: nd["id"] for nd in node_list}

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for j in zero:
        parent[find(edges[j]["a"])] = find(edges[j]["b"])
    groups: Dict[str, List[str]] = {}
    for nd in node_list:
        groups.setdefault(find(nd["id"]), []).append(nd["id"])
    new_nodes: Dict[str, dict] = {}
    new_fixed: Dict[str, bool] = {}
    new_where: Dict[str, str] = {}
    for root, members in groups.items():
        x, y = _aff_at(nodes[members[0]]["pos"], u)
        pt = [nodes[m]["point"] for m in members if nodes[m]["point"] is not None]
        new_nodes[root] = {"id": root, "pos": (x, F(0), y, F(0)), "point": pt[0] if pt else None}
        new_fixed[root] = any(fixed[idx[m]] for m in members)
        new_where[root] = next((where[idx[m]] for m in members if nodes[m]["point"] is not None), "")
    keep = [j for j in range(len(edges)) if j not in set(zero)]
    new_edges = []
    new_lab = []
    for j in keep:
        e = edges[j]
        new_edges.append({"a": find(e["a"]), "b": None if e["b"] is None else find(e["b"]), "dir": e["dir"]})
        new_lab.append(lab[j])
    new_flat = None
    merged = {m for ms in groups.values() if len(ms) > 1 for m in ms}
    if flat:
        rest = [keep.index(j) for j in flat["edges"] if j in keep]
        if rest:
            strand = {p: b for p, b in flat["strand"].items()
                      if not any(nodes[m]["point"] == p for m in merged)}
            new_flat = {"edges": rest, "weights": flat["weights"], "strand": strand}
    # the genus each merged vertex takes: Gamma's cycles among its contracted edges
    genus_at: Dict[str, int] = {}
    flat_set = set(flat["edges"]) if flat else set()
    for root, members in groups.items():
        if len(members) < 2:
            continue
        inner = [j for j in zero if find(edges[j]["a"]) == root]
        g = _gamma_b1(members, [edges[j] for j in inner], [lab[j] for j in inner],
                      {m: fixed[idx[m]] for m in members}, [j in flat_set for j in inner])
        if g:
            genus_at[root] = g
    # two parallel real edges between the same nodes (a cycle gone flat): one
    # edge of the summed weight, split -- as a flat cycle is written
    if new_flat is None:
        by_ends: Dict[tuple, List[int]] = {}
        for k, e in enumerate(new_edges):
            if e["b"] is not None and new_lab[k] == "R":
                pair = tuple(sorted((e["a"], e["b"])))
                by_ends.setdefault(pair + (_primitive(e["dir"])[0] if e["a"] <= e["b"]
                                           else _primitive(_neg(e["dir"]))[0],), []).append(k)
        for ks in by_ends.values():
            if len(ks) == 2:
                k1, k2 = ks
                e1, e2 = new_edges[k1], new_edges[k2]
                d2 = e2["dir"] if e2["a"] == e1["a"] else _neg(e2["dir"])
                w = sorted((_gcd(e1["dir"]), _gcd(d2)))
                new_edges[k1] = {"a": e1["a"], "b": e1["b"], "dir": _add(e1["dir"], d2)}
                del new_edges[k2]
                del new_lab[k2]
                new_flat = {"edges": [k1 if k1 < k2 else k1 - 1], "weights": w, "strand": {}}
                break
    nl = list(new_nodes.values())
    LD = {"labels": new_lab, "fixed": [new_fixed[nd["id"]] for nd in nl], "where": [new_where[nd["id"]] for nd in nl]}
    LD.update(Problem._genus(nl, new_edges, new_lab, LD["fixed"]) or {"b1_quotient": 0, "genus": 0,
                                                                         "conjugate_components": []})
    return {"nodes": new_nodes, "edges": new_edges, "L": LD, "flat": new_flat, "genus_at": genus_at}


def _gamma_b1(members, edges, labels, fixed, flat_flags) -> int:
    """b1 of the part of Gamma over these nodes and edges: fixed nodes once,
    others twice (one on each sheet); real edges once, conjugate and flat
    edges twice."""
    verts = set()
    for m in members:
        verts |= {(m, 0)} if fixed[m] else {(m, 1), (m, 2)}
    parent = {v: v for v in verts}

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    E = 0
    for e, lab, flat in zip(edges, labels, flat_flags):
        copies = (1, 2) if lab == "C" else (0, 0) if flat else (0,)
        for sh in copies:
            a = (e["a"], 0) if fixed[e["a"]] else (e["a"], sh or 1)
            b = (e["b"], 0) if fixed[e["b"]] else (e["b"], sh or 1)
            E += 1
            parent[find(a)] = find(b)
    C = len({find(v) for v in verts})
    return E - len(verts) + C


def _components(cells, verts) -> List[dict]:
    """Connected components of the complex: vertices, cells, rays, loops."""
    parent = {k: k for k in verts}

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for c in cells.values():
        ks = [k for k in c["ends"] if k is not None]
        for k in ks[1:]:
            parent[find(ks[0])] = find(k)
    comps: Dict[str, dict] = {}
    for k in verts:
        comps.setdefault(find(k), {"vertices": [], "cells": []})["vertices"].append(k)
    lone = 0
    for c in cells.values():
        ks = [k for k in c["ends"] if k is not None]
        if ks:
            comps[find(ks[0])]["cells"].append(c["key"])
        else:
            lone += 1
            comps[f"line{lone}"] = {"vertices": [], "cells": [c["key"]]}
    out = []
    for comp in comps.values():
        cs = [cells[k] for k in comp["cells"]]
        rays = sum(1 for c in cs for k in c["ends"] if k is None)
        out.append({"vertices": comp["vertices"], "cells": comp["cells"], "rays": rays,
                    "loops": max(0, len(cs) - (len(comp["vertices"]) + rays) + 1)})
    out.sort(key=lambda c: -len(c["cells"]))
    return out



# --- walking: from each curve where cells end, every way it regenerates ----------------
#
# A 0-cell D is a rigid curve. The cells ending at D are the types T that
# contract to D: resolve one node of D -- split a vertex in two joined by a new
# edge, move a point off a vertex onto one of its edges, pull a node where a
# real edge becomes a conjugate pair out of a vertex -- or grow a cycle back
# out of a vertex of genus 1. T is a cell through D when the curves of type T
# through the points form a line through D (the kernel of T's edge equations
# is one-dimensional) and moving along it lengthens the new edges; the cell
# runs until another length reaches 0, where the other end is contracted. So
# the complex is found from any curve on each component, by local linear
# algebra.

def _kernel_float(n, rows):
    """A basis of the kernel of rows (floats), by elimination: the dimension,
    and a vector if it is one."""
    m = [r[:] for r in rows]
    piv = []
    r = 0
    for c in range(n):
        best = max(range(r, len(m)), key=lambda i: abs(m[i][c]), default=None)
        if best is None or abs(m[best][c]) < 1e-9:
            continue
        m[r], m[best] = m[best], m[r]
        p = m[r][c]
        m[r] = [x / p for x in m[r]]
        for i in range(len(m)):
            if i != r and abs(m[i][c]) > 0:
                f = m[i][c]
                m[i] = [x - f * y for x, y in zip(m[i], m[r])]
        piv.append(c)
        r += 1
        if r == len(m):
            break
    free = [c for c in range(n) if c not in piv]
    if len(free) != 1:
        return len(free), None
    v = [0.0] * n
    v[free[0]] = 1.0
    for i, c in enumerate(piv):
        v[c] = -m[i][free[0]]
    return 1, v


def _edge_rows(nodes, edges, col, exact):
    """cross(pos_b - pos_a, dir) = 0 for each bounded edge, in the free
    nodes' coordinates (the right-hand side: the fixed nodes' part)."""
    rows = []
    zero = F(0) if exact else 0.0
    for e in edges:
        if e["b"] is None:
            continue
        r = [zero] * len(col)
        dx, dy = e["dir"]
        for v, sg in ((e["b"], 1), (e["a"], -1)):
            if (v, 0) in col:
                r[col[(v, 0)]] += sg * dy
                r[col[(v, 1)]] -= sg * dx
        rows.append(r)
    return rows


def _family_walk(self: "Family", steps: Optional[int] = None, max_vertices: int = 20000) -> Dict[str, Any]:
    """Regenerate 0-cells not walked from yet -- at most `steps` of them (all,
    when None) -- and say how far it got."""
    done = 0
    while steps is None or done < steps:
        todo = [k for k, v in self.verts.items() if k not in self.walked]
        if not todo:
            break
        # ordinary curves first, collapsed cycles (births) after
        todo.sort(key=lambda k: self.verts[k]["kind"] == "collapse")
        k = todo[0]
        self.walked.add(k)
        if len(self.verts) > max_vertices:
            raise BridgeError("the family is too large to walk")
        self._regenerate(k)
        done += 1
    pending = sum(1 for k in self.verts if k not in self.walked)
    return {"walked": len(self.walked), "pending": pending, "cells": len(self.cells),
            "vertices": len(self.verts), "done": pending == 0}


def _family_regenerate(self: "Family", key: str) -> None:
    D = self.exact.get(key)
    if D is None:
        return
    nodes, edges, L = D["nodes"], D["edges"], D["L"]
    flat, genus_at = D["flat"], D["genus_at"]
    lab, fixed = L["labels"], L["fixed"]
    node_list = list(nodes.values())
    idx = {nd["id"]: k for k, nd in enumerate(node_list)}
    inc: Dict[str, List[Tuple[int, Vec]]] = {nd["id"]: [] for nd in node_list}
    for j, e in enumerate(edges):
        inc[e["a"]].append((j, e["dir"]))
        if e["b"] is not None:
            inc[e["b"]].append((j, _neg(e["dir"])))
    if any(genus_at.values()):
        # a cycle growing out of the vertex of genus 1: a polygon, or a bridge
        # (the vertex splitting along a conjugate edge)
        D2 = {"nodes": nodes, "edges": edges, "L": L, "flat": None, "genus_at": {}}
        for v, items in inc.items():
            if genus_at.get(v):
                self._births(D2, v, items)
                self._splits_at(D2, v, items)
        return
    for v, items in inc.items():
        self._splits_at(D, v, items)
    if flat:
        # the flat cycle opens: its two strands part at one end of the chain
        U = _unflatten(D)
        if U is not None:
            D2, ends_ = U
            inc2: Dict[str, List[Tuple[int, Vec]]] = {nd: [] for nd in D2["nodes"]}
            for j, e in enumerate(D2["edges"]):
                inc2[e["a"]].append((j, e["dir"]))
                if e["b"] is not None:
                    inc2[e["b"]].append((j, _neg(e["dir"])))
            # a thin quadrilateral: at each end exactly one strand moves off
            X, Y = ends_
            optX = list(_split_options(D2, X, inc2[X], parting=D2["strands"]))
            optY = list(_split_options(D2, Y, inc2[Y], parting=D2["strands"]))
            for mX, dX in optX:
                for mY, dY in optY:
                    if _cross(dX, dY) == 0:
                        continue
                    self._try_splits(D2, [(X, mX, dX), (Y, mY, dY)])


def _unflatten(D):
    """D's flat chain written as its two parallel strands (strand i through
    the thin points put on it), as a curve of genus 1 with no flat edge; and
    the chain's two end nodes."""
    nodes, edges, L, flat = D["nodes"], D["edges"], D["L"], D["flat"]
    chain = set(flat["edges"])
    adj: Dict[str, List[int]] = {}
    for j in chain:
        for x in (edges[j]["a"], edges[j]["b"]):
            adj.setdefault(x, []).append(j)
    ends_ = [x for x, js in adj.items() if len(js) == 1]
    if len(ends_) != 2 or any(x is None for x in ends_):
        return None
    # the chain's nodes in order from ends_[0]
    order, prev, v = [ends_[0]], None, ends_[0]
    while v != ends_[1]:
        j = next(j for j in adj[v] if j != prev)
        e = edges[j]
        v = e["b"] if e["a"] == v else e["a"]
        order.append(v)
        prev = j
    j0 = next(iter(chain))
    w = _gcd(edges[j0]["dir"])
    prim = (edges[j0]["dir"][0] // w, edges[j0]["dir"][1] // w)
    A, B = nodes[order[0]]["pos"], nodes[order[-1]]["pos"]
    if (B[0] - A[0]) * prim[0] + (B[2] - A[2]) * prim[1] < 0:
        prim = _neg(prim)
    lab = L["labels"]
    new_edges, new_lab = [], []
    for j, e in enumerate(edges):
        if j not in chain:
            new_edges.append(e)
            new_lab.append(lab[j])
    for strand, ws in ((1, flat["weights"][0]), (2, flat["weights"][1])):
        path = [order[0]] + [x for x in order[1:-1] if flat["strand"].get(nodes[x]["point"]) == strand] + [order[-1]]
        for a, b in zip(path, path[1:]):
            new_edges.append({"a": a, "b": b, "dir": (ws * prim[0], ws * prim[1])})
            new_lab.append("R")
    L2 = dict(L, labels=new_lab)
    strands = {j for j in range(len(new_edges)) if j >= len(edges) - len(chain)}
    return {"nodes": nodes, "edges": new_edges, "L": L2, "flat": None, "genus_at": {}, "strands": strands}, ends_


def _split_options(D, v, items, parting=None):
    """Every way to pull some edge-ends at v off to a new node w (a vertex, or
    a node where labels change), as (moved edges, direction v -> w); with
    `parting`, exactly one of those edges goes to w."""
    k = len(items)
    is_pt = D["nodes"][v]["point"] is not None
    for mask in range(1, 1 << k):
        if not is_pt and mask & 1:
            continue                        # unordered: the first item stays at v
        move = [items[i] for i in range(k) if mask >> i & 1]
        keep = [items[i] for i in range(k) if not mask >> i & 1]
        if not keep and not is_pt:
            continue
        if len(move) == k and is_pt:
            continue
        d = (sum(x[1][0] for x in move), sum(x[1][1] for x in move))
        if d == (0, 0):
            continue
        if len(move) == 1 and _cross(d, move[0][1]) != 0:
            continue
        if len(keep) == 1 and not is_pt and _cross(d, keep[0][1]) != 0:
            continue
        if len(move) == 1 and len(keep) + is_pt < 2 and not is_pt:
            continue
        if parting is not None and sum(1 for j, _ in move if j in parting) != 1:
            continue
        yield [j for j, _ in move], d


def _family_splits_at(self: "Family", D, v, items) -> None:
    for moved, d in _split_options(D, v, items):
        self._try_split(D, v, moved, d)


def _family_try_split(self: "Family", D, v, moved: List[int], d: Vec) -> None:
    """T: D with the edge-ends `moved` taken from v to a new node w, joined to v
    by a new edge (direction d, from v to w). A cell when T's curves through the
    points are a line through D, lengthening v-w."""
    self._try_splits(D, [(v, moved, d)])


def _family_try_splits(self: "Family", D, splits) -> None:
    """Several splits at once (v, moved, d), each a new node and a new edge;
    all the new edges must grow together."""
    nodes, edges = D["nodes"], D["edges"]
    T_nodes = dict(nodes)
    T_edges = [dict(e) for e in edges]
    new, parts = set(), {}
    for v, moved, d in splits:
        w = "w" + str(len(T_nodes))
        while w in T_nodes:
            w += "'"
        T_nodes[w] = {"id": w, "pos": nodes[v]["pos"], "point": None}
        for j in moved:
            e = T_edges[j]
            if e["a"] == v and e["b"] != v:
                e["a"] = w
            elif e["b"] == v:
                e["b"] = w
            else:
                e["a"] = w
        T_edges.append({"a": v, "b": w, "dir": d})
        new.add(len(T_edges) - 1)
        parts[v] = (v, w)
    self._try_cell(D, T_nodes, T_edges, new, parts)


def _family_try_cell(self: "Family", D, T_nodes, T_edges, new_edges: set, split: Dict[str, tuple]) -> None:
    """Common to splits and births: the kernel, the direction, the labels."""
    free = [k for k, nd in T_nodes.items() if nd["point"] is None]
    col = {}
    for k in free:
        col[(k, 0)] = len(col)
        col[(k, 1)] = len(col)
    rows = _edge_rows(T_nodes, T_edges, col, exact=False)
    dim, vec = _kernel_float(len(col), [[float(x) for x in r] for r in rows])
    if dim != 1:
        return
    # exact kernel, and its sign: the new edges grow
    kern = moduli_nullspace(_edge_rows(T_nodes, T_edges, col, exact=True), len(col))
    if len(kern) != 1:
        return
    kv = kern[0]
    vel = {k: (kv[col[(k, 0)]], kv[col[(k, 1)]]) for k in free}

    def dlen(e):
        va = vel.get(e["a"], (F(0), F(0)))
        vb = vel.get(e["b"], (F(0), F(0)))
        dx, dy = e["dir"]
        return ((vb[0] - va[0]) * dx + (vb[1] - va[1]) * dy) / (dx * dx + dy * dy)
    signs = {dlen(T_edges[j]) for j in new_edges}
    if any(x == 0 for x in signs) or (min(signs) < 0 < max(signs)):
        return
    if max(signs) < 0:
        kv = [-x for x in kv]
        vel = {k: (-a, -b) for k, (a, b) in vel.items()}
    nodes_aff = {}
    for k, nd in T_nodes.items():
        P = nd["pos"]
        a, b = vel.get(k, (F(0), F(0)))
        nodes_aff[k] = {"id": k, "pos": (P[0], a, P[2], b), "point": nd["point"]}
    hi = None
    for j, e in enumerate(T_edges):
        if e["b"] is None or j in new_edges:
            continue
        c0, c1 = Family._length(nodes_aff, e)
        if c0 <= 0:
            return
        if c1 < 0:
            hi = -c0 / c1 if hi is None else min(hi, -c0 / c1)
    g = {"nodes": nodes_aff, "edges": T_edges, "lo": F(0), "hi": hi, "floating": True}
    # labels: D's on its edges and nodes, any on what is new
    lab, fixed = D["L"]["labels"], D["L"]["fixed"]
    d_idx = {nd["id"]: k for k, nd in enumerate(D["nodes"].values())}
    old_edges = [j for j in range(len(T_edges)) if j not in new_edges]
    t_list = list(nodes_aff.values())
    for LT in self.label(t_list, T_edges):
        if any(LT["labels"][j] != lab[j] for j in old_edges if j < len(lab)):
            continue
        ok = True
        for k, nd in enumerate(t_list):
            nid = nd["id"]
            if nid in split:
                continue
            if nid in d_idx and LT["fixed"][k] != fixed[d_idx[nid]]:
                ok = False
                break
        if not ok:
            continue
        tk = {nd["id"]: k for k, nd in enumerate(t_list)}
        for orig, parts in split.items():
            f_any = any(LT["fixed"][tk[p]] for p in parts if p in tk)
            if f_any != fixed[d_idx[orig]]:
                ok = False
        if not ok:
            continue
        flat = D["flat"]
        if flat:
            if LT["genus"] == 0:
                self._add_cell(self.cells, self.verts, g, LT, {"edges": flat["edges"], "weights": flat["weights"],
                                                            "strand": flat["strand"]})
        elif LT["genus"] == 1:
            self._add_cell(self.cells, self.verts, g, LT, None)


def _family_births(self: "Family", D, v, items) -> None:
    """A cycle growing out of a vertex of genus 1: the vertex becomes a
    polygon, one corner per edge-end, in each cyclic order and with each
    circulation (the direction of the first side) that keeps every side a
    direction; or (two edge-ends groups) two parallel edges (a flat cycle)."""
    from itertools import permutations
    k = len(items)
    if k < 2 or k > 6:
        return
    nodes, edges = D["nodes"], D["edges"]
    pt = nodes[v]["point"]
    slots = list(items)
    # where the point goes: with one of the edge-ends, or a corner of its own
    # (the point on a side of the polygon)
    places = [None]
    if pt is not None:
        places = list(range(k)) + [k]
        slots.append((-1, (0, 0)))
    first = slots[0]
    for place in places:
        use = slots if place == k else slots[:k]
        n = len(use)
        for perm in permutations(use[1:]):
            order = [first] + list(perm)
            if n > 2 and _key_order(order[1]) > _key_order(order[-1]):
                continue                            # a cycle read backwards is the same
            # corner i takes slot i; side i runs from corner i to corner i+1 with
            # direction c_i = c_0 - (the edge-ends' directions at corners 1..i)
            for c0 in sorted(self.dirs):
                sides = []
                c = c0
                for i in range(n):
                    sides.append(c)
                    if i + 1 < n:
                        c = _add(c, _neg(order[i + 1][1]))
                if any(x == (0, 0) for x in sides):
                    continue
                if _add(_add(sides[-1], order[0][1]), _neg(sides[0])) != (0, 0):
                    continue
                corners = [f"c{i}_{v}" for i in range(n)]
                if place is None:
                    pc = None
                elif place == k:
                    pc = next(i for i, x in enumerate(order) if x[0] == -1)
                else:
                    pc = next(i for i, x in enumerate(order) if x[0] == items[place][0])
                T_nodes = {kk: nd for kk, nd in nodes.items() if kk != v}
                for i, cn in enumerate(corners):
                    T_nodes[cn] = {"id": cn, "pos": nodes[v]["pos"], "point": pt if i == pc else None}
                T_edges = []
                for j, e in enumerate(edges):
                    e2 = dict(e)
                    for i, (jj, _) in enumerate(order):
                        if jj == j:
                            if e2["a"] == v:
                                e2["a"] = corners[i]
                            elif e2["b"] == v:
                                e2["b"] = corners[i]
                    T_edges.append(e2)
                new = set()
                for i in range(n):
                    T_edges.append({"a": corners[i], "b": corners[(i + 1) % n], "dir": sides[i]})
                    new.add(len(T_edges) - 1)
                self._try_cell(D, T_nodes, T_edges, new, {v: tuple(corners)})


def _key_order(item):
    return (item[0], item[1])


from .moduli import _nullspace as moduli_nullspace  # noqa: E402

Family.walk = _family_walk
Family._splits_at = _family_splits_at
Family._regenerate = _family_regenerate
Family._try_split = _family_try_split
Family._try_splits = _family_try_splits
Family._try_cell = _family_try_cell
Family._births = _family_births
