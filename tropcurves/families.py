"""Leading-order lifts of one-parameter families of genus-1 tropical curves.

The tropical side comes from :mod:`tropcurves.bridges` (``Family``): the cells
of the one-parameter family of genus-1 tropical curves with a conjugation
through ``r`` thin and ``s`` fat points, ``r + 2s = |Delta| - 1``. Here every
cell is lifted to algebraic curves over the field of Puiseux series in ``t``,
at leading order, given the points' lifts

    x = xi * t^(-X) + ...,   y = eta * t^(-Y) + ...      (tropical point (X, Y))

with ``xi, eta`` Gaussian rationals (real for a thin point; a fat point is the
pair ``p = (xi, eta)``, ``conj(p)``). The tropical convention is "max":
``val`` of ``x`` is ``-X``.

Phases
------
Build Gamma itself from the cell (fixed nodes once, the others as a conjugate
pair; real edges once, conjugate edges twice). At leading order an algebraic
lift is a *phase* at every vertex ``V`` of Gamma of valence ``k >= 3``: the
rational curve

    phi_V(z) = (A_V prod_m (z - z_m)^(-a_m),  B_V prod_m (z - z_m)^(-b_m))

in the torus, with a puncture ``z_m`` for every edge at ``V`` (outgoing weighted
direction ``(a_m, b_m)``; the punctures normalized to ``inf, 0, 1``, the rest
unknowns). Near puncture ``k`` (primitive direction ``(p, q)``) it runs into
the coset where the character ``chi(x, y) = x^-q y^p`` equals

    A^-q B^p prod_{m != k} (z_k - z_m)^(q a_m - p b_m).

The conditions are all monomial: an edge's two ends see the same coset, a point
on an edge lies in its coset, a point at a vertex is ``phi_V(z_p)`` for an
unknown ``z_p``. So the solutions are found by integer linear algebra (Smith
normal form) on the exponents of the ``A, B``; what is left is a small
polynomial system in the unknown punctures and marked points. The free
direction of the solution is the family's parameter ``mu`` (the leading
coefficient of the algebraic parameter whose valuation is the cell's ``u``).

What leading order does not see
-------------------------------
* A vertex of Gamma whose edges are all parallel -- where a real even edge
  splits into a conjugate pair: its phase is a single coset, and where the
  split sits (often the cell's parameter) is second-order data. If a fat point
  lies in that coset (at the split, or on its edges), the cell has no lift at
  all for a pair with non-real leading coefficients (status ``empty``).
* A flat cycle: its two parallel edges share their coset.
* The ``w`` refinements of a bounded edge of weight ``w`` (deformation
  patterns): one phase solution stands for ``prod w`` algebraic families.

Cells of the first two kinds are reported with status ``second_order`` and no
lifts. Everything is exact (``Fraction``, Gaussian rationals) up to the roots
of the final polynomial system and of the torus, which are given exactly (a
root of a known polynomial or ``c^(1/d)`` with a branch) and approximately.
"""

from __future__ import annotations

import cmath
import math
from collections import Counter
from fractions import Fraction
from itertools import product
from typing import Any, Dict, List, Optional, Sequence, Tuple

F = Fraction


# --- Gaussian rationals ------------------------------------------------------------
class QI:
    """An element a + b i of Q(i), exactly."""
    __slots__ = ("re", "im")

    def __init__(self, re: Any = 0, im: Any = 0) -> None:
        self.re = F(re)
        self.im = F(im)

    @staticmethod
    def parse(s: Any) -> "QI":
        """'3/2', '-1+2i', '1/3-i/2', 'i', or a number / [re, im]."""
        if isinstance(s, QI):
            return s
        if isinstance(s, (list, tuple)):
            return QI(F(str(s[0])), F(str(s[1])))
        if isinstance(s, (int, F)):
            return QI(s)
        t = str(s).replace(" ", "").replace("I", "i").replace("j", "i")
        if not t:
            raise ValueError("an empty number")
        if "i" not in t:
            return QI(F(t))
        # split at the last + or - that is not at the start or after e / ( / *
        k = len(t) - 1
        while k > 0 and not (t[k] in "+-" and t[k - 1] not in "eE(*/"):
            k -= 1
        re_s, im_s = (t[:k], t[k:]) if k > 0 else ("0", t)
        im_s = im_s.replace("*i", "i").replace("i*", "i")
        if im_s in ("i", "+i"):
            im = F(1)
        elif im_s == "-i":
            im = F(-1)
        elif im_s.endswith("i"):
            im = F(im_s[:-1])
        elif "i/" in im_s:                       # i/2, -i/3
            a, b = im_s.split("i/")
            im = F((a + "1") if a in ("", "+", "-") else a) / F(b)
        else:
            raise ValueError(f"cannot read {s!r} as a Gaussian rational")
        return QI(F(re_s), im)

    def __add__(self, o): o = QI.parse(o); return QI(self.re + o.re, self.im + o.im)
    __radd__ = __add__
    def __sub__(self, o): o = QI.parse(o); return QI(self.re - o.re, self.im - o.im)
    def __rsub__(self, o): return QI.parse(o) - self
    def __neg__(self): return QI(-self.re, -self.im)

    def __mul__(self, o):
        o = QI.parse(o)
        return QI(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    __rmul__ = __mul__

    def norm(self) -> F:
        return self.re * self.re + self.im * self.im

    def conj(self) -> "QI":
        return QI(self.re, -self.im)

    def inv(self) -> "QI":
        n = self.norm()
        if n == 0:
            raise ZeroDivisionError("0 has no inverse")
        return QI(self.re / n, -self.im / n)

    def __truediv__(self, o): return self * QI.parse(o).inv()
    def __rtruediv__(self, o): return QI.parse(o) * self.inv()

    def __pow__(self, k: int) -> "QI":
        if k < 0:
            return self.inv() ** (-k)
        r, b = QI(1), self
        while k:
            if k & 1:
                r = r * b
            b = b * b
            k >>= 1
        return r

    def __eq__(self, o) -> bool:
        try:
            o = QI.parse(o)
        except (ValueError, TypeError):
            return NotImplemented
        return self.re == o.re and self.im == o.im

    def __hash__(self):
        return hash((self.re, self.im))

    def is_zero(self) -> bool:
        return self.re == 0 and self.im == 0

    def is_real(self) -> bool:
        return self.im == 0

    def c(self) -> complex:
        return complex(float(self.re), float(self.im))

    def __str__(self) -> str:
        if self.im == 0:
            return str(self.re)
        im = self.im
        ims = "i" if im == 1 else "-i" if im == -1 else f"{im}i"
        if self.re == 0:
            return ims
        return f"{self.re}{'' if ims.startswith('-') else '+'}{ims}"

    __repr__ = __str__


# --- integer linear algebra ------------------------------------------------------------
def smith(M: List[List[int]]) -> Tuple[List[List[int]], List[int], List[List[int]]]:
    """Smith normal form: unimodular U (m x m), V (n x n) with U M V = diag(d),
    d_1 | d_2 | ..., d_i > 0 for i < rank and 0 after."""
    m = len(M)
    n = len(M[0]) if m else 0
    A = [row[:] for row in M]
    U = [[int(i == j) for j in range(m)] for i in range(m)]
    V = [[int(i == j) for j in range(n)] for i in range(n)]

    def swap_rows(i, j):
        A[i], A[j] = A[j], A[i]
        U[i], U[j] = U[j], U[i]

    def swap_cols(i, j):
        for row in A:
            row[i], row[j] = row[j], row[i]
        for row in V:
            row[i], row[j] = row[j], row[i]

    def add_row(src, dst, k):           # row dst += k row src
        A[dst] = [a + k * b for a, b in zip(A[dst], A[src])]
        U[dst] = [a + k * b for a, b in zip(U[dst], U[src])]

    def add_col(src, dst, k):           # col dst += k col src
        for row in A:
            row[dst] += k * row[src]
        for row in V:
            row[dst] += k * row[src]

    t = 0
    while t < min(m, n):
        # the smallest nonzero entry in the remaining block as pivot
        best = None
        for i in range(t, m):
            for j in range(t, n):
                if A[i][j] and (best is None or abs(A[i][j]) < abs(A[best[0]][best[1]])):
                    best = (i, j)
        if best is None:
            break
        swap_rows(t, best[0])
        swap_cols(t, best[1])
        while True:
            done = True
            for i in range(t + 1, m):
                if A[i][t]:
                    q = A[i][t] // A[t][t]
                    add_row(t, i, -q)
                    if A[i][t]:
                        swap_rows(t, i)
                        done = False
            for j in range(t + 1, n):
                if A[t][j]:
                    q = A[t][j] // A[t][t]
                    add_col(t, j, -q)
                    if A[t][j]:
                        swap_cols(t, j)
                        done = False
            if done:
                # divisibility of the rest by the pivot
                bad = next(((i, j) for i in range(t + 1, m) for j in range(t + 1, n)
                            if A[i][j] % A[t][t]), None)
                if bad is None:
                    break
                add_row(bad[0], t, 1)
        if A[t][t] < 0:
            A[t] = [-a for a in A[t]]
            U[t] = [-a for a in U[t]]
        t += 1
    d = [A[i][i] if i < min(m, n) else 0 for i in range(min(m, n))]
    return U, d, V


# --- univariate and bivariate polynomials over Q(i) -------------------------------------
class P1:
    """A univariate polynomial over Q(i): coefficients, constant term first."""

    def __init__(self, c: Sequence[Any]) -> None:
        c = [QI.parse(x) for x in c]
        while c and c[-1].is_zero():
            c.pop()
        self.c = c

    @property
    def deg(self) -> int:
        return len(self.c) - 1

    def __add__(self, o):
        n = max(len(self.c), len(o.c))
        return P1([(self.c[i] if i < len(self.c) else QI()) + (o.c[i] if i < len(o.c) else QI())
                   for i in range(n)])

    def __neg__(self):
        return P1([-x for x in self.c])

    def __sub__(self, o):
        return self + (-o)

    def __mul__(self, o):
        if isinstance(o, (QI, int, F)):
            o = QI.parse(o)
            return P1([x * o for x in self.c])
        if not self.c or not o.c:
            return P1([])
        out = [QI() for _ in range(len(self.c) + len(o.c) - 1)]
        for i, a in enumerate(self.c):
            if a.is_zero():
                continue
            for j, b in enumerate(o.c):
                out[i + j] = out[i + j] + a * b
        return P1(out)

    def is_zero(self) -> bool:
        return not self.c

    def divmod(self, o: "P1") -> Tuple["P1", "P1"]:
        r = list(self.c)
        q = [QI() for _ in range(max(0, len(r) - len(o.c) + 1))]
        lead = o.c[-1].inv()
        while len(r) >= len(o.c) and r:
            k = len(r) - len(o.c)
            f = r[-1] * lead
            q[k] = f
            for i, b in enumerate(o.c):
                r[k + i] = r[k + i] - f * b
            r.pop()
            while r and r[-1].is_zero():
                r.pop()
        return P1(q), P1(r)

    def monic(self) -> "P1":
        return self * self.c[-1].inv() if self.c else self

    def gcd(self, o: "P1") -> "P1":
        a, b = self, o
        while not b.is_zero():
            a, b = b, a.divmod(b)[1]
        return a.monic()

    def deriv(self) -> "P1":
        return P1([x * i for i, x in enumerate(self.c)][1:])

    def squarefree(self) -> "P1":
        if self.deg < 1:
            return self.monic()
        g = self.gcd(self.deriv())
        return self.divmod(g)[0].monic() if g.deg > 0 else self.monic()

    def __call__(self, z: complex) -> complex:
        v = 0j
        for x in reversed(self.c):
            v = v * z + x.c()
        return v

    def roots(self) -> List[complex]:
        """All complex roots of the square-free part (Aberth, then Newton)."""
        p = self.squarefree()
        n = p.deg
        if n < 1:
            return []
        cs = [x.c() for x in p.c]
        lead = cs[-1]
        cs = [x / lead for x in cs]
        if n == 1:
            return [-cs[0]]
        dp = [cs[i] * i for i in range(1, n + 1)]

        def ev(z):
            v = 0j
            for x in reversed(cs):
                v = v * z + x
            return v

        def evd(z):
            v = 0j
            for x in reversed(dp):
                v = v * z + x
            return v
        R = 1 + max(abs(x) for x in cs[:-1])
        zs = [R * cmath.exp(2j * math.pi * (k + 0.25) / n) * 0.9 for k in range(n)]
        for _ in range(500):
            moved = 0.0
            new = []
            for k, z in enumerate(zs):
                f, fd = ev(z), evd(z)
                if f == 0:
                    new.append(z)
                    continue
                ratio = f / fd if fd else f
                s = sum(1 / (z - w) for j, w in enumerate(zs) if j != k and z != w)
                step = ratio / (1 - ratio * s)
                new.append(z - step)
                moved = max(moved, abs(step) / max(1.0, abs(z)))
            zs = new
            if moved < 1e-15:
                break
        out = []
        for z in zs:
            for _ in range(5):
                fd = evd(z)
                if not fd:
                    break
                z = z - ev(z) / fd
            out.append(z)
        return out

    def to_json(self) -> List[str]:
        return [str(x) for x in self.c]


def resultant(f: List[P1], g: List[P1]) -> P1:
    """Resultant in the second variable of f = sum f_k(z1) z2^k and g likewise
    (lists of P1, constant term first): det of the Sylvester matrix (Bareiss)."""
    while f and f[-1].is_zero():
        f = f[:-1]
    while g and g[-1].is_zero():
        g = g[:-1]
    m, n = len(f) - 1, len(g) - 1
    if m < 0 or n < 0:
        return P1([])
    if m == 0:
        r = P1([1])
        for _ in range(n):
            r = r * f[0]
        return r
    if n == 0:
        r = P1([1])
        for _ in range(m):
            r = r * g[0]
        return r
    N = m + n
    zero = P1([])
    S = [[zero] * N for _ in range(N)]
    for i in range(n):
        for k in range(m + 1):
            S[i][i + m - k] = f[k]
    for i in range(m):
        for k in range(n + 1):
            S[n + i][i + n - k] = g[k]
    # fraction-free Gaussian elimination over Q(i)[z1]
    sign = 1
    prev = P1([1])
    A = [row[:] for row in S]
    for k in range(N - 1):
        if A[k][k].is_zero():
            sw = next((i for i in range(k + 1, N) if not A[i][k].is_zero()), None)
            if sw is None:
                return P1([])
            A[k], A[sw] = A[sw], A[k]
            sign = -sign
        for i in range(k + 1, N):
            for j in range(k + 1, N):
                num = A[i][j] * A[k][k] - A[i][k] * A[k][j]
                A[i][j] = num.divmod(prev)[0]
            A[i][k] = zero
        prev = A[k][k]
    det = A[N - 1][N - 1]
    return det * QI(sign)


# --- Gamma --------------------------------------------------------------------------------
def _prim(v: Tuple[int, int]) -> Tuple[Tuple[int, int], int]:
    g = math.gcd(v[0], v[1])
    return (v[0] // g, v[1] // g), g


def _parallel(u, v) -> bool:
    return u[0] * v[1] - u[1] * v[0] == 0


class Gamma:
    """Gamma of a cell (or 0-cell) of :class:`bridges.Family`, with its
    conjugation, and the points' marks on it.

    ``verts``: id -> {"fixed", "node", "sheet", "pos", "punct": [(edge id,
    outgoing weighted dir)], "marks": [(point index, "p" | "pbar")]};
    ``edges``: id -> {"a", "b" (None for an end), "dir" (weighted, from a)};
    ``sigma``: vertex and edge ids -> their conjugates.
    """

    def __init__(self, cell: Dict[str, Any], kinds: Sequence[str], fat_sheet: Optional[Dict[int, int]] = None) -> None:
        nodes = {n["id"]: n for n in cell["nodes"]}
        self.cell = cell
        comp_of: Dict[str, int] = {}
        for k, c in enumerate(cell.get("conjugate_components", [])):
            for e in c["edges"]:
                comp_of[e] = k
        self.verts: Dict[str, dict] = {}
        self.edges: Dict[str, dict] = {}
        self.sigma: Dict[str, str] = {}
        fat_sheet = fat_sheet or {}

        def vid(n, sheet):
            return n if nodes[n]["fixed"] else f"{n}~{sheet}"
        for n in nodes.values():
            sheets = (0,) if n["fixed"] else (1, 2)
            for sh in sheets:
                v = vid(n["id"], sh)
                self.verts[v] = {"id": v, "node": n["id"], "fixed": n["fixed"], "sheet": sh,
                                 "pos": tuple(F(c) for c in n["exact"]) if "exact" in n else
                                 tuple(F(str(c)) for c in (n["x"], n.get("vx", 0.0), n["y"], n.get("vy", 0.0))),
                                 "punct": [], "marks": []}
            if not n["fixed"]:
                self.sigma[vid(n["id"], 1)] = vid(n["id"], 2)
                self.sigma[vid(n["id"], 2)] = vid(n["id"], 1)
            else:
                self.sigma[n["id"]] = n["id"]
            if n["point"] is not None:
                i = n["point"]
                if kinds[i] == "thin":
                    self.verts[n["id"]]["marks"].append((i, "p"))
                elif n["fixed"]:
                    self.verts[n["id"]]["marks"] += [(i, "p"), (i, "pbar")]
                else:
                    s = fat_sheet.get(i, 1)
                    self.verts[vid(n["id"], s)]["marks"].append((i, "p"))
                    self.verts[vid(n["id"], 3 - s)]["marks"].append((i, "pbar"))
        flat = set(cell["flat"]["edges"]) if cell.get("flat") else set()
        self.flat = bool(flat)
        for e in cell["edges"]:
            d = tuple(e["dir"])
            if e["label"] == "C":
                copies = [(1, (d[0] // 2, d[1] // 2)), (2, (d[0] // 2, d[1] // 2))]
            elif e["id"] in flat:
                w = cell["flat"]["weights"]
                g = math.gcd(*d)
                copies = [(0, (d[0] // g * w[0], d[1] // g * w[0])), (0, (d[0] // g * w[1], d[1] // g * w[1]))]
            else:
                copies = [(0, d)]
            ids = []
            for k, (sh, dd) in enumerate(copies):
                eid = e["id"] if len(copies) == 1 else f"{e['id']}~{k + 1}"
                ids.append(eid)
                a = vid(e["a"], sh or 1)
                b = None if e["b"] is None else vid(e["b"], sh or 1)
                self.edges[eid] = {"id": eid, "a": a, "b": b, "dir": dd, "qedge": e["id"]}
                self.verts[a]["punct"].append((eid, dd))
                if b is not None:
                    self.verts[b]["punct"].append((eid, (-dd[0], -dd[1])))
            if e["label"] == "C":
                self.sigma[ids[0]], self.sigma[ids[1]] = ids[1], ids[0]
            else:
                for i in ids:
                    self.sigma[i] = i

    def degenerate(self) -> List[str]:
        """Vertices of valence >= 3 whose edges are all parallel."""
        out = []
        for v in self.verts.values():
            ds = [d for _, d in v["punct"]]
            if len(ds) >= 3 and all(_parallel(ds[0], x) for x in ds[1:]):
                out.append(v["id"])
        return out

    def weights(self) -> Dict[str, int]:
        return {e["id"]: math.gcd(*e["dir"]) for e in self.edges.values()}


# --- the phase system ---------------------------------------------------------------------
class _Eq:
    """prod torus^t * prod factor^f = prod base^c (all exponents integers)."""
    __slots__ = ("t", "f", "c")

    def __init__(self) -> None:
        self.t: Counter = Counter()
        self.f: Counter = Counter()
        self.c: Counter = Counter()

    def add(self, o: "_Eq", k: int = 1) -> None:
        for D, S in ((self.t, o.t), (self.f, o.f), (self.c, o.c)):
            for key, v in S.items():
                D[key] += k * v


INF = "inf"


class PhaseSystem:
    """The monomial system of a Gamma through the points."""

    def __init__(self, G: Gamma, pts: Sequence[Dict[str, Any]]) -> None:
        self.G = G
        self.pts = pts
        self.bases: Dict[Any, QI] = {"-1": QI(-1)}
        for i, p in enumerate(pts):
            xi, eta = QI.parse(p["xi"]), QI.parse(p["eta"])
            if xi.is_zero() or eta.is_zero():
                raise ValueError(f"point {i}: the leading coefficients must be nonzero")
            self.bases[("xi", i, "p")] = xi
            self.bases[("eta", i, "p")] = eta
            self.bases[("xi", i, "pbar")] = xi.conj()
            self.bases[("eta", i, "pbar")] = eta.conj()
        self.slots: Dict[str, Dict[Any, Any]] = {}     # vertex -> slot -> INF | 0 | 1 | ("z", name)
        self.unknowns: List[str] = []
        self.torus: List[Tuple[str, str]] = []
        self.eqs: List[_Eq] = []
        self.free_verts = [v for v in G.verts.values() if len(v["punct"]) >= 3]
        self._normalize()
        self._build()

    # punctures: real edges first, then conjugate pairs together, so that the
    # first three slots (inf, 0, 1) are as real as the vertex allows
    def _normalize(self) -> None:
        for v in self.free_verts:
            ps = list(v["punct"])
            ps.sort(key=lambda p: (self.G.sigma.get(p[0]) != p[0], p[0]))
            order = [p[0] for p in ps]
            sl: Dict[Any, Any] = {}
            for k, eid in enumerate(order):
                if k < 3:
                    sl[("e", eid)] = (INF, 0, 1)[k]
                else:
                    name = f"z[{v['id']}:{eid}]"
                    self.unknowns.append(name)
                    sl[("e", eid)] = ("z", name)
            for (i, which) in v["marks"]:
                name = f"z[{v['id']}:{i}{'' if which == 'p' else '*'}]"
                self.unknowns.append(name)
                sl[("m", i, which)] = ("z", name)
            self.slots[v["id"]] = sl
            self.torus += [(v["id"], "A"), (v["id"], "B")]
        self.tidx = {t: k for k, t in enumerate(self.torus)}

    def _factor(self, eq: _Eq, vid: str, s1: Any, s2: Any, k: int) -> None:
        """Multiply eq's left side by (z_s1 - z_s2)^k."""
        if k == 0:
            return
        a, b = self.slots[vid][s1], self.slots[vid][s2]
        if a == INF or b == INF:
            raise ValueError("a factor at infinity")
        if not isinstance(a, tuple) and not isinstance(b, tuple):
            d = a - b
            if d == -1:
                eq.c["-1"] -= k            # moved to the right side: (-1)^k on the left
            elif d != 1:
                raise ValueError("two punctures coincide")
            return
        key, sign = (vid, s1, s2), 1
        ka, kb = str(a), str(b)
        if ka > kb:
            key, sign = (vid, s2, s1), -1
        eq.f[key] += k
        if sign < 0 and k % 2:
            eq.c["-1"] -= 1

    def _chi_at(self, eq: _Eq, vid: str, eid: str, sign: int = 1) -> None:
        """Multiply eq's left side by chi^sign of the coset that V's curve runs
        into along edge eid (the character of the primitive outgoing direction)."""
        v = self.G.verts[vid]
        dirs = dict(v["punct"])
        (p, q), _ = _prim(dirs[eid])
        eq.t[self.tidx[(vid, "A")]] += -q * sign
        eq.t[self.tidx[(vid, "B")]] += p * sign
        sk = ("e", eid)
        if self.slots[vid][sk] == INF:
            return
        for other, (am, bm) in v["punct"]:
            if other == eid:
                continue
            so = ("e", other)
            if self.slots[vid][so] == INF:
                continue
            self._factor(eq, vid, sk, so, (q * am - p * bm) * sign)

    def _point_chi(self, eq: _Eq, i: int, which: str, d: Tuple[int, int], sign: int = 1) -> None:
        """Multiply the right side by chi_d(point)^sign."""
        (p, q), _ = _prim(d)
        eq.c[("xi", i, which)] += -q * sign
        eq.c[("eta", i, which)] += p * sign

    def _build(self) -> None:
        G = self.G
        free = {v["id"] for v in self.free_verts}
        for e in G.edges.values():
            if e["b"] is None:
                continue
            a, b = e["a"], e["b"]
            if a in free and b in free:
                eq = _Eq()
                self._chi_at(eq, a, e["id"])
                self._chi_at(eq, b, e["id"])     # outgoing from b is -dir: chi_{-v} = 1/chi_v
                self.eqs.append(eq)
        # 2-valent marked nodes: the coset of each of its edges holds the point
        for v in G.verts.values():
            if v["id"] in free:
                continue
            if not v["marks"]:
                raise ValueError(f"vertex {v['id']} of valence {len(v['punct'])} without a point")
            (i, which), = v["marks"]
            for eid, d in v["punct"]:
                e = G.edges[eid]
                other = e["b"] if e["a"] == v["id"] else e["a"]
                if other is None:
                    # an end through the point: no condition beyond the point's own
                    continue
                if other not in free:
                    raise ValueError("two points on one edge")
                eq = _Eq()
                self._chi_at(eq, other, eid)
                # other's outgoing direction is -d (d is outgoing from the point)
                self._point_chi(eq, i, which, (-d[0], -d[1]))
                self.eqs.append(eq)
        # points at vertices: phi_V(z_p) = p
        for v in self.free_verts:
            for (i, which) in v["marks"]:
                for coord, tor, base in ((0, "A", "xi"), (1, "B", "eta")):
                    eq = _Eq()
                    eq.t[self.tidx[(v["id"], tor)]] += 1
                    for eid, d in v["punct"]:
                        if self.slots[v["id"]][("e", eid)] == INF:
                            continue
                        self._factor(eq, v["id"], ("m", i, which), ("e", eid), -d[coord])
                    eq.c[(base, i, which)] += 1
                    self.eqs.append(eq)

    # --- values ----------------------------------------------------------------------------
    def const(self, c: Counter) -> QI:
        r = QI(1)
        for key, k in c.items():
            if k:
                r = r * self.bases[key] ** k
        return r

    def factor_poly(self, key) -> Dict[str, Any]:
        """(z_s1 - z_s2) as {"z": name or None, "z2": name or None, "c": constant}."""
        vid, s1, s2 = key
        a, b = self.slots[vid][s1], self.slots[vid][s2]
        return {"a": a, "b": b}

    def factor_value(self, key, zval: Dict[str, complex]) -> complex:
        vid, s1, s2 = key
        a, b = self.slots[vid][s1], self.slots[vid][s2]
        va = zval[a[1]] if isinstance(a, tuple) else a
        vb = zval[b[1]] if isinstance(b, tuple) else b
        return va - vb


# --- solving ------------------------------------------------------------------------------------
class _MPoly:
    """A polynomial in the unknown z's over Q(i): {exponent tuple: QI}."""

    def __init__(self, n: int, terms: Optional[Dict[Tuple[int, ...], QI]] = None) -> None:
        self.n = n
        self.t = {k: v for k, v in (terms or {}).items() if not v.is_zero()}

    @staticmethod
    def const(n, c: QI) -> "_MPoly":
        return _MPoly(n, {(0,) * n: c})

    @staticmethod
    def linear(n, a, b) -> "_MPoly":
        """z_a - z_b; a, b an index or a number."""
        t: Dict[Tuple[int, ...], QI] = {}
        c = QI(0)
        for x, s in ((a, 1), (b, -1)):
            if isinstance(x, tuple):
                e = [0] * n
                e[x[1]] = 1
                t[tuple(e)] = t.get(tuple(e), QI()) + QI(s)
            else:
                c = c + QI(s * x)
        t[(0,) * n] = t.get((0,) * n, QI()) + c
        return _MPoly(n, t)

    def __mul__(self, o: "_MPoly") -> "_MPoly":
        out: Dict[Tuple[int, ...], QI] = {}
        for a, x in self.t.items():
            for b, y in o.t.items():
                k = tuple(i + j for i, j in zip(a, b))
                out[k] = out.get(k, QI()) + x * y
        return _MPoly(self.n, out)

    def __sub__(self, o: "_MPoly") -> "_MPoly":
        out = dict(self.t)
        for k, v in o.t.items():
            out[k] = out.get(k, QI()) - v
        return _MPoly(self.n, out)

    def pow(self, k: int) -> "_MPoly":
        r = _MPoly.const(self.n, QI(1))
        for _ in range(k):
            r = r * self
        return r

    def vars(self) -> set:
        return {i for k in self.t for i, e in enumerate(k) if e}

    def as_p1(self, i: int) -> P1:
        deg = max((k[i] for k in self.t), default=0)
        c = [QI() for _ in range(deg + 1)]
        for k, v in self.t.items():
            c[k[i]] = c[k[i]] + v
        return P1(c)

    def as_p2(self, i: int, j: int) -> List[P1]:
        """As a polynomial in z_j with coefficients in Q(i)[z_i]."""
        dj = max((k[j] for k in self.t), default=0)
        out = []
        for e in range(dj + 1):
            di = max((k[i] for k in self.t if k[j] == e), default=0)
            c = [QI() for _ in range(di + 1)]
            for k, v in self.t.items():
                if k[j] == e:
                    c[k[i]] = c[k[i]] + v
            out.append(P1(c))
        return out

    def ev(self, z: Sequence[complex]) -> complex:
        s = 0j
        for k, v in self.t.items():
            term = v.c()
            for i, e in enumerate(k):
                if e:
                    term *= z[i] ** e
            s += term
        return s


class LiftError(ValueError):
    pass


def _root_branch(c: complex, d: int, k: int) -> complex:
    r, a = abs(c), cmath.phase(c)
    return r ** (1.0 / d) * cmath.exp(1j * (a + 2 * math.pi * k) / d)


def solve(G: Gamma, pts: Sequence[Dict[str, Any]], expect: int = 1) -> Dict[str, Any]:
    """The leading-order lifts of one cell's Gamma: a list of solution
    families, each with the phases (A_V, B_V) as kappa * mu^k (mu the
    parameter), its punctures and marked points, and whether it is real."""
    S = PhaseSystem(G, pts)
    nT = len(S.torus)
    M = [[eq.t.get(j, 0) for j in range(nT)] for eq in S.eqs]
    if not M:
        raise LiftError("no conditions")
    U, d, V = smith(M)
    rank = sum(1 for x in d if x)
    # transformed equations
    rows: List[_Eq] = []
    for i in range(len(S.eqs)):
        r = _Eq()
        for j, eq in enumerate(S.eqs):
            if U[i][j]:
                r.add(eq, U[i][j])
        rows.append(r)
    residual = rows[rank:]
    nz = len(S.unknowns)
    zidx = {name: k for k, name in enumerate(S.unknowns)}
    # residual equations as polynomials: prod f^(f+) - c prod f^(f-) = 0
    polys: List[_MPoly] = []
    for r in residual:
        c = S.const(r.c)
        if not r.f:
            if not (c == QI(1)):
                return {"status": "none", "why": "the conditions are inconsistent at leading order",
                        "families": []}
            continue
        lhs = _MPoly.const(nz, QI(1))
        rhs = _MPoly.const(nz, c)
        for key, k in r.f.items():
            vid, s1, s2 = key
            a, b = S.slots[vid][s1], S.slots[vid][s2]
            a = ("z", zidx[a[1]]) if isinstance(a, tuple) else a
            b = ("z", zidx[b[1]]) if isinstance(b, tuple) else b
            lin = _MPoly.linear(nz, a, b)
            if k > 0:
                lhs = lhs * lin.pow(k)
            else:
                rhs = rhs * lin.pow(-k)
        polys.append(lhs - rhs)
    free_torus = nT - rank
    zdim = nz - len(polys)
    if free_torus + zdim != expect:
        return {"status": "unsupported", "why": f"the phases have {free_torus} free torus directions and "
                f"{nz} unknown punctures with {len(polys)} equations (expected {expect} free parameters)",
                "families": []}
    zsols, zinfo = _solve_z(polys, nz, free_torus == expect)
    if zsols is None:
        return {"status": "unsupported", "why": zinfo, "families": []}
    fams = []
    for zs in zsols:
        zval = {name: zs[k] for name, k in zidx.items()}
        # discard solutions where two slots meet
        bad = False
        for vid, sl in S.slots.items():
            vals = [v for v in sl.values() if v != INF]
            nums = [zval[v[1]] if isinstance(v, tuple) else complex(v) for v in vals]
            for x in range(len(nums)):
                for y in range(x + 1, len(nums)):
                    if abs(nums[x] - nums[y]) < 1e-9 * (1 + abs(nums[x])):
                        bad = True
        if bad:
            continue
        # the torus: y_i^d_i = const_i / prod factors^f
        rhs = []
        for i in range(rank):
            r = rows[i]
            v = S.const(r.c).c()
            for key, k in r.f.items():
                v /= S.factor_value(key, zval) ** k
            rhs.append(v)
        for branch in product(*[range(d[i]) for i in range(rank)]):
            y = [_root_branch(rhs[i], d[i], branch[i]) for i in range(rank)]
            fam = {"z": {name: [zval[name].real, zval[name].imag] for name in S.unknowns},
                   "z_poly": zinfo.get("poly"), "branch": list(branch), "phases": {}}
            for (vid, ab), k in S.tidx.items():
                kappa = 1 + 0j
                expo = 0
                for j in range(nT):
                    if V[k][j] == 0:
                        continue
                    if j < rank:
                        kappa *= y[j] ** V[k][j]
                    else:
                        expo += V[k][j]
                fam["phases"].setdefault(vid, {})[ab] = {"kappa": [kappa.real, kappa.imag], "mu": expo}
            fam["parameter"] = ("mu" if free_torus == 1 else "z") if expect else None
            fams.append(fam)
    out = {"status": "lifted", "families": fams, "torus_divisors": d[:rank],
           "unknowns": S.unknowns, "equations": len(S.eqs), "torus": nT}
    _realness(G, S, out)
    return out


def _solve_z(polys: List[_MPoly], nz: int, zero_dim: bool):
    """The unknown punctures: all solutions (zero-dimensional systems in at
    most two unknowns), or a single free one."""
    if nz == 0:
        return [[]], {}
    if not zero_dim:
        if nz == 1 and not polys:
            return None, "the parameter is a puncture position (not yet supported)"
        return None, "a curve of puncture positions (not yet supported)"
    used = set()
    for p in polys:
        used |= p.vars()
    if len(used) < nz:
        return None, "an unknown puncture is not determined"
    if nz == 1:
        f = polys[0].as_p1(0)
        for p in polys[1:]:
            f = f.gcd(p.as_p1(0))
        return [[z] for z in f.roots()], {"poly": f.squarefree().to_json()}
    if nz == 2:
        a, b = polys[0], polys[1]
        R = resultant(a.as_p2(0, 1), b.as_p2(0, 1))
        if R.is_zero():
            return None, "the two equations for the punctures share a factor"
        sols = []
        for z0 in R.roots():
            # z1: common roots of the two, by numerical gcd of their values
            fa = [c(z0) for c in a.as_p2(0, 1)]
            fb = [c(z0) for c in b.as_p2(0, 1)]
            cand = _roots_c(fa)
            for z1 in cand:
                if all(abs(p.ev([z0, z1])) < 1e-7 * (1 + _size(p, [z0, z1])) for p in polys):
                    sols.append([z0, z1])
        return _dedup(sols), {"poly": R.squarefree().to_json()}
    return None, f"{nz} unknown punctures (at most two are supported)"


def _size(p: _MPoly, z) -> float:
    s = 0.0
    for k, v in p.t.items():
        term = abs(v.c())
        for i, e in enumerate(k):
            term *= abs(z[i]) ** e
        s += term
    return s


def _roots_c(cs: List[complex]) -> List[complex]:
    while cs and abs(cs[-1]) < 1e-300:
        cs = cs[:-1]
    n = len(cs) - 1
    if n < 1:
        return []
    if n == 1:
        return [-cs[0] / cs[1]]
    lead = cs[-1]
    cs = [x / lead for x in cs]
    R = 1 + max(abs(x) for x in cs[:-1])
    zs = [R * cmath.exp(2j * math.pi * (k + 0.25) / n) * 0.9 for k in range(n)]
    for _ in range(500):
        new = []
        moved = 0.0
        for k, z in enumerate(zs):
            f = sum(c * z ** i for i, c in enumerate(cs))
            fd = sum(i * c * z ** (i - 1) for i, c in enumerate(cs) if i)
            ratio = f / fd if fd else f
            s = sum(1 / (z - w) for j, w in enumerate(zs) if j != k and z != w)
            step = ratio / (1 - ratio * s)
            new.append(z - step)
            moved = max(moved, abs(step))
        zs = new
        if moved < 1e-14:
            break
    return zs


def _dedup(sols):
    out = []
    for s in sols:
        if not any(all(abs(a - b) < 1e-7 * (1 + abs(a)) for a, b in zip(s, t)) for t in out):
            out.append(s)
    return out


# --- reality -----------------------------------------------------------------------------------
def _realness(G: Gamma, S: PhaseSystem, out: Dict[str, Any]) -> None:
    """Mark each family real (with the arguments of mu where it is) or not.

    A lift is real when the conjugation of Gamma carries its phases to their
    complex conjugates. With the punctures normalized as in PhaseSystem, a
    vertex whose punctures are all real edges has sigma(z) = conj(z): real
    when A, B are real (and its marked points come in conjugate pairs); a
    conjugate pair of vertices: A_{sigma V} = conj(A_V). Other fixed vertices
    (with swapped punctures) are not decided yet ("unknown")."""
    for fam in out["families"]:
        fam["real"] = _real_family(G, S, fam)


def _real_family(G: Gamma, S: PhaseSystem, fam) -> Dict[str, Any]:
    conds = []          # (kappa1, k1, kappa2, k2): kappa1 mu^k1 = conj(kappa2 mu^k2)
    for v in S.free_verts:
        vid = v["id"]
        sv = G.sigma[vid]
        swapped = any(G.sigma[e] != e for e, _ in v["punct"])
        if v["fixed"] and swapped:
            return {"real": None, "why": "a fixed vertex with conjugate punctures (not yet decided)"}
        for ab in ("A", "B"):
            a = fam["phases"][vid][ab]
            b = fam["phases"][sv][ab]
            conds.append((complex(*a["kappa"]), a["mu"], complex(*b["kappa"]), b["mu"]))
        # marked points: conj(z_p) = z_{sigma p} (thin points: real)
        for (i, which) in v["marks"]:
            name = S.slots[vid][("m", i, which)][1]
            other = "pbar" if which == "p" else "p"
            if (i, other) in v["marks"]:
                oname = S.slots[vid][("m", i, other)][1]
            elif v["fixed"]:
                oname = name
            else:
                oname = S.slots[sv][("m", i, other)][1]
            z1 = complex(*fam["z"][name])
            z2 = complex(*fam["z"][oname])
            if abs(z1.conjugate() - z2) > 1e-7 * (1 + abs(z1)):
                return {"real": False}
    # the moduli punctures of conjugate vertex pairs
    for v in S.free_verts:
        sv = G.sigma[v["id"]]
        for key, val in S.slots[v["id"]].items():
            if isinstance(val, tuple) and key[0] == "e":
                oval = S.slots[sv].get(("e", G.sigma[key[1]]))
                if not isinstance(oval, tuple):
                    return {"real": None, "why": "puncture normalizations do not match"}
                z1, z2 = complex(*fam["z"][val[1]]), complex(*fam["z"][oval[1]])
                if abs(z1.conjugate() - z2) > 1e-7 * (1 + abs(z1)):
                    return {"real": False}
    if fam["parameter"] not in ("mu", None):
        return {"real": None, "why": "the parameter is a puncture"}
    # kappa1 mu^k1 = conj(kappa2) conj(mu)^k2 for mu = r e^(i theta)
    thetas = None
    for k1c, k1, k2c, k2 in conds:
        if k1 != k2:
            return {"real": None, "why": "conjugate phases move differently"}
        if abs(abs(k1c) - abs(k2c)) > 1e-7 * (1 + abs(k1c)):
            return {"real": False}
        # e^(2 i k theta) = conj(k2c) / k1c
        w = k2c.conjugate() / k1c
        if k1 == 0:
            if abs(w - 1) > 1e-7:
                return {"real": False}
            continue
        ph = cmath.phase(w)
        sols = [((ph + 2 * math.pi * m) / (2 * k1)) % (2 * math.pi) for m in range(2 * abs(k1))]
        sols = [round(x, 9) % round(2 * math.pi, 9) for x in sols]
        if thetas is None:
            thetas = set(sols)
        else:
            thetas = {x for x in thetas if any(abs(x - y) < 1e-6 or abs(abs(x - y) - 2 * math.pi) < 1e-6
                                                for y in sols)}
        if not thetas:
            return {"real": False}
    if thetas is None:
        return {"real": True, "mu_args": "any"}
    return {"real": True, "mu_args": sorted(thetas)}


# --- cells ---------------------------------------------------------------------------------------
def lift_cell(cell: Dict[str, Any], points: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    """Every leading-order lift of one cell of the family (all ways of
    putting the fat points of a conjugate component on its two sheets)."""
    kinds = [p["kind"] for p in points]
    G0 = Gamma(cell, kinds)
    if G0.flat:
        return {"status": "second_order", "why": "a flat cycle: its two parallel edges share their coset",
                "variants": []}
    deg = G0.degenerate()
    blocked = _fat_at_split(G0, kinds, deg)
    if blocked:
        return {"status": "empty", "why": "a conjugate pair meets a vertex whose edges are all parallel "
                f"({', '.join(blocked)}): its two points would share a coset, so a pair with non-real "
                "leading coefficients has no lift here", "degenerate": deg, "variants": []}
    split = _end_split(G0, deg)
    if split is not None:
        return _lift_end_split(cell, points, kinds, split)
    if deg:
        return {"status": "second_order", "why": "vertices with all edges parallel: " + ", ".join(deg),
                "degenerate": deg, "variants": []}
    # fat points on conjugate (non-fixed) nodes: 2^(m-1) relative sheet choices per component
    nodes = {n["id"]: n for n in cell["nodes"]}
    fat_free = [n["point"] for n in cell["nodes"]
                if n["point"] is not None and kinds[n["point"]] == "fat" and not n["fixed"]]
    variants = []
    choices = [dict(zip(fat_free, bits)) for bits in product((1, 2), repeat=len(fat_free))]
    # sheets of different components are independent; keep the first fat point of
    # each component on sheet 1
    comp = _node_components(cell)
    seen_first = {}
    for ch in choices:
        ok = True
        for i, s in ch.items():
            nid = next(n["id"] for n in cell["nodes"] if n["point"] == i)
            c = comp.get(nid)
            if c not in seen_first:
                seen_first[c] = i
            if seen_first[c] == i and s != 1:
                ok = False
        if not ok:
            continue
        G = Gamma(cell, kinds, fat_sheet=ch)
        try:
            res = solve(G, points)
        except (ValueError, ZeroDivisionError) as e:
            res = {"status": "error", "why": str(e), "families": []}
        res["fat_sheets"] = {str(k): v for k, v in ch.items()}
        res["refinements"] = _refinements(G)
        variants.append(res)
    st = {r["status"] for r in variants}
    status = "lifted" if "lifted" in st else (st.pop() if len(st) == 1 else "mixed")
    return {"status": status, "variants": variants}


def _end_split(G: Gamma, deg: Sequence[str]) -> Optional[dict]:
    """A single vertex with all edges parallel where a real bounded edge of
    weight 2 splits into two ends (real, or a conjugate pair), no point there:
    the bridges page's sliding node."""
    if len(deg) != 1:
        return None
    V = G.verts[deg[0]]
    if V["marks"] or len(V["punct"]) != 3:
        return None
    bounded = [e for e, _ in V["punct"] if G.edges[e]["b"] is not None]
    ends = [e for e, _ in V["punct"] if G.edges[e]["b"] is None]
    if len(bounded) != 1 or len(ends) != 2:
        return None
    e = G.edges[bounded[0]]
    if G.sigma[e["id"]] != e["id"] or math.gcd(*e["dir"]) != 2:
        return None
    return {"vertex": V["id"], "edge": e["id"], "ends": ends,
            "conjugate": G.sigma[ends[0]] == ends[1]}


def _lift_end_split(cell, points, kinds, split) -> Dict[str, Any]:
    """Second order on a splitting end (second-order-models.md, 4): the rest of
    the curve is the cell with the end unsplit, rigid at leading order; the
    two ends' cosets are rho +- sqrt(-kappa) in the edge's adapted coordinate,
    kappa = kappa0 t^l with l the edge's lattice length (the cell's u). So the
    family is parametrized by kappa0; it is real for real kappa0 of the sign
    that makes the ends as the cell has them (two real ends: kappa0 < 0; a
    conjugate pair: kappa0 > 0), and the rest real."""
    G = _reduce_end_split(Gamma(cell, kinds), split)
    t, eid = split["vertex"], split["edge"]
    try:
        res = solve(G, points, expect=0)
    except (ValueError, ZeroDivisionError) as err:
        res = {"status": "error", "why": str(err), "families": []}
    want = "kappa0 > 0" if split["conjugate"] else "kappa0 < 0"
    for fam in res.get("families", []):
        fam["parameter"] = "kappa0"
        base = fam.get("real", {}).get("real")
        fam["real"] = {"real": base, "kappa0": want} if base else fam.get("real", {"real": base})
    res["second_order"] = {"kind": "end split", "vertex": t, "edge": eid, "ends": split["ends"],
                           "kappa": "kappa0 * t^(lattice length of the edge to the split)",
                           "ends_cosets": "rho +- sqrt(-kappa), rho the edge's coset"}
    res["fat_sheets"] = {}
    res["refinements"] = _refinements(G)
    return {"status": res["status"], "variants": [res], "gamma_reduced": True}


def _reduce_end_split(G: Gamma, split: dict) -> Gamma:
    """Gamma with the split end unsplit: the split vertex and its two ends
    removed, the bounded edge made an end."""
    t, eid = split["vertex"], split["edge"]
    e = G.edges[eid]
    other = e["a"] if e["b"] == t else e["b"]
    d = e["dir"] if e["a"] == other else (-e["dir"][0], -e["dir"][1])
    for x in split["ends"]:
        del G.edges[x]
    del G.verts[t]
    G.edges[eid] = dict(e, a=other, b=None, dir=d)
    return G


def lift_gamma(cell: Dict[str, Any], kinds: Sequence[str], variant: Dict[str, Any]) -> Gamma:
    """The Gamma a variant of lift_cell's result was solved on."""
    G = Gamma(cell, kinds, fat_sheet={int(k): v for k, v in variant.get("fat_sheets", {}).items()})
    so = variant.get("second_order")
    if so and so.get("kind") == "end split":
        G = _reduce_end_split(G, {"vertex": so["vertex"], "edge": so["edge"], "ends": so["ends"]})
    return G


def _fat_at_split(G: Gamma, kinds: Sequence[str], deg: Sequence[str]) -> List[str]:
    """Degenerate vertices whose coset a fat point's mark lies in: at the vertex,
    or along one of its edges (through points on edges, which keep the coset).
    All edges at such a vertex share one coset, so the mark p and its conjugate
    would have chi_v(p) real at leading order (second-order-models.md, 5)."""
    out = []
    for vid in deg:
        hit = any(kinds[i] == "fat" for i, _ in G.verts[vid]["marks"])
        for eid, _ in G.verts[vid]["punct"]:
            if hit:
                break
            prev, e = vid, G.edges[eid]
            while True:
                nxt = e["b"] if e["a"] == prev else e["a"]
                if nxt is None:
                    break
                V = G.verts[nxt]
                if any(kinds[i] == "fat" for i, _ in V["marks"]):
                    hit = True
                    break
                if len(V["punct"]) != 2:
                    break
                other = [x for x, _ in V["punct"] if x != e["id"]][0]
                prev, e = nxt, G.edges[other]
        if hit:
            out.append(vid)
    return out


def _refinements(G: Gamma) -> int:
    """Algebraic families per phase solution: the product of the weights of the
    bounded edges (their deformation patterns differ at higher order)."""
    r = 1
    for e in G.edges.values():
        if e["b"] is not None:
            r *= math.gcd(*e["dir"])
    return r


def _node_components(cell) -> Dict[str, int]:
    """Non-fixed nodes by the conjugate component they lie in."""
    nodes = {n["id"]: n for n in cell["nodes"]}
    parent = {k: k for k in nodes}

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for e in cell["edges"]:
        if e["b"] is not None and not nodes[e["a"]]["fixed"] and not nodes[e["b"]]["fixed"]:
            parent[find(e["a"])] = find(e["b"])
    return {k: find(k) for k, n in nodes.items() if not n["fixed"]}


def lift_family(cx: Dict[str, Any], points: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    """Lift every cell of a family (the result of ``bridges.Family.result()``)."""
    cells = []
    count = Counter()
    for c in cx["cells"]:
        L = lift_cell(c, points)
        count[L["status"]] += 1
        cells.append({"key": c["key"], "kind": c["kind"], "lift": L})
    return {"cells": cells, "summary": dict(count)}


# --- the leading-order polynomial ------------------------------------------------------------
def _rot(v):
    return (-v[1], v[0])


def _angle(v) -> float:
    return math.atan2(v[1], v[0])


def _cross2(a, b):
    return a[0] * b[1] - a[1] * b[0]


class Lift:
    """One family of a cell's lifts, evaluated at a parameter: the phases, the
    edges' cosets, and the leading-order polynomial at a point u of the cell."""

    def __init__(self, G: Gamma, pts: Sequence[Dict[str, Any]], fam: Dict[str, Any], mu: complex) -> None:
        self.G, self.fam, self.mu = G, fam, mu
        self.S = PhaseSystem(G, pts)
        self.pts = pts
        self.z = {k: complex(*v) for k, v in fam["z"].items()}
        self.AB = {}
        for vid, ph in fam["phases"].items():
            self.AB[vid] = tuple(complex(*ph[c]["kappa"]) * mu ** ph[c]["mu"] for c in ("A", "B"))

    def slot(self, vid, key) -> Any:
        v = self.S.slots[vid][key]
        return self.z[v[1]] if isinstance(v, tuple) else v

    def chi(self, vid: str, eid: str) -> complex:
        """The coset value chi_{v}(x, y) = x^-q y^p along edge eid, seen from
        vid, v the primitive direction out of vid."""
        v = self.G.verts[vid]
        dirs = dict(v["punct"])
        (p, q), _ = _prim(dirs[eid])
        A, B = self.AB[vid]
        val = A ** (-q) * B ** p
        zk = self.slot(vid, ("e", eid))
        if zk == INF:
            return val
        for other, (am, bm) in v["punct"]:
            if other == eid:
                continue
            zm = self.slot(vid, ("e", other))
            if zm == INF:
                continue
            val *= (zk - zm) ** (q * am - p * bm)
        return val

    def edge_coset(self, eid: str) -> Tuple[Tuple[int, int], complex]:
        """(primitive direction from a, chi value) of an edge."""
        e = self.G.edges[eid]
        (p, q), _ = _prim(e["dir"])
        for end, sgn in ((e["a"], 1), (e["b"], -1)):
            if end is None:
                continue
            V = self.G.verts[end]
            if len(V["punct"]) >= 3:
                c = self.chi(end, eid)
                return (p, q), (c if sgn == 1 else 1 / c)
        for end, sgn in ((e["a"], 1), (e["b"], -1)):
            if end is not None and self.G.verts[end]["marks"]:
                (i, which), = self.G.verts[end]["marks"]
                xi, eta = QI.parse(self.pts[i]["xi"]).c(), QI.parse(self.pts[i]["eta"]).c()
                if which == "pbar":
                    xi, eta = xi.conjugate(), eta.conjugate()
                return (p, q), xi ** (-q) * eta ** p
        raise LiftError(f"edge {eid}: no coset")

    def vertex_poly(self, vid: str) -> Dict[Tuple[int, int], complex]:
        """The implicit equation of phi_V: sum c_ij x^i y^j over the lattice
        points of V's dual polygon (placed with its lowest corner at 0)."""
        v = self.G.verts[vid]
        poly = _dual_polygon([d for _, d in v["punct"]])
        supp = _lattice_points(poly)
        A, B = self.AB[vid]
        finite = [(self.slot(vid, ("e", e)), d) for e, d in v["punct"] if self.slot(vid, ("e", e)) != INF]
        # x^i y^j o phi = A^i B^j prod (z - z_m)^(-(i a_m + j b_m))
        E = [[-(i * d[0] + j * d[1]) for (_, d) in finite] for (i, j) in supp]
        K = [-min(E[s][m] for s in range(len(supp))) for m in range(len(finite))]
        rows = {}
        cols = []
        for s, (i, j) in enumerate(supp):
            pz = [1 + 0j]
            for m, (zm, _) in enumerate(finite):
                for _ in range(E[s][m] + K[m]):
                    pz = _pmul(pz, [-zm, 1])
            coef = A ** i * B ** j
            cols.append([c * coef for c in pz])
        n = max(len(c) for c in cols)
        Mx = [[cols[s][k] if k < len(cols[s]) else 0j for s in range(len(supp))] for k in range(n)]
        ker = _kernel(Mx, len(supp))
        return {supp[s]: ker[s] for s in range(len(supp))}


def _pmul(a, b):
    out = [0j] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        for j, y in enumerate(b):
            out[i + j] += x * y
    return out


def _kernel(M: List[List[complex]], n: int) -> List[complex]:
    """A kernel vector of M (complex, by Gaussian elimination with pivoting),
    for a kernel of dimension one."""
    A = [row[:] for row in M]
    piv_cols = []
    r = 0
    for c in range(n):
        best = max(range(r, len(A)), key=lambda i: abs(A[i][c]), default=None)
        if best is None or abs(A[best][c]) < 1e-10 * max(1.0, max((abs(x) for row in A for x in row), default=1)):
            continue
        A[r], A[best] = A[best], A[r]
        p = A[r][c]
        A[r] = [x / p for x in A[r]]
        for i in range(len(A)):
            if i != r and A[i][c]:
                f = A[i][c]
                A[i] = [x - f * y for x, y in zip(A[i], A[r])]
        piv_cols.append(c)
        r += 1
        if r == len(A):
            break
    free = [c for c in range(n) if c not in piv_cols]
    if not free:
        raise LiftError("the local curve has no equation (numerically)")
    f = free[0]
    x = [0j] * n
    x[f] = 1
    for k, c in enumerate(piv_cols):
        x[c] = -A[k][f]
    return x


def _dual_polygon(dirs: Sequence[Tuple[int, int]]) -> List[Tuple[int, int]]:
    """Vertices of the dual polygon of a balanced star (edges rot90 of the
    outgoing weighted directions, in counter-clockwise order), lowest-left at 0."""
    ds = sorted(dirs, key=_angle)
    pts = [(0, 0)]
    for d in ds[:-1]:
        r = _rot(d)
        pts.append((pts[-1][0] + r[0], pts[-1][1] + r[1]))
    mx = min(p[0] for p in pts)
    my = min(p[1] for p in pts if p[0] == mx)
    return [(p[0] - mx, p[1] - my) for p in pts]


def _lattice_points(poly: Sequence[Tuple[int, int]]) -> List[Tuple[int, int]]:
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    n = len(poly)
    orient = sum(_cross2(poly[i], poly[(i + 1) % n]) for i in range(n))
    out = []
    for x in range(min(xs), max(xs) + 1):
        for y in range(min(ys), max(ys) + 1):
            ok = True
            for i in range(n):
                a, b = poly[i], poly[(i + 1) % n]
                c = _cross2((b[0] - a[0], b[1] - a[1]), (x - a[0], y - a[1]))
                if (c < 0 and orient > 0) or (c > 0 and orient < 0):
                    ok = False
                    break
            if ok:
                out.append((x, y))
    return out


def _newton_lattice(delta: Sequence[Tuple[int, int]]) -> List[Tuple[int, int]]:
    return _lattice_points(_dual_polygon(delta))


def _seg_cross(P, Q, A, d, ray: bool):
    """Where the path P->Q meets the edge A + s d (0 <= s <= 1, or s >= 0 for a
    ray): the path parameter in (0, 1], or None."""
    r = (Q[0] - P[0], Q[1] - P[1])
    den = _cross2(r, d)
    if den == 0:
        return None
    w = (A[0] - P[0], A[1] - P[1])
    lam = _cross2(w, d) / den           # along the path
    s = _cross2(w, r) / den             # along the edge
    if lam <= 0 or lam > 1:
        return None
    if s < 0 or (not ray and s > 1):
        return None
    return lam


def leading_polynomial(L: "Lift", u: Any, delta: Sequence[Tuple[int, int]]) -> Dict[str, Any]:
    """The leading-order polynomial of the lift at the cell's parameter u:
    for every lattice point m of the Newton polygon, (nu_m, c_m) with
    f = sum c_m t^(-nu_m) x^m + higher order (max convention), and the largest
    mismatch between neighbouring cells' coefficients (a check: ~0)."""
    G = L.G
    u = F(u)
    pos = {vid: (v["pos"][0] + u * v["pos"][1], v["pos"][2] + u * v["pos"][3]) for vid, v in G.verts.items()}
    segs = []                                   # (eid, A, d, ray)
    for e in G.edges.values():
        A = pos[e["a"]]
        if e["b"] is None:
            segs.append((e["id"], A, e["dir"], True))
        else:
            B = pos[e["b"]]
            segs.append((e["id"], A, (B[0] - A[0], B[1] - A[1]), False))
    W = {e["id"]: e["dir"] for e in G.edges.values()}
    # the far region and its gradient
    lat = _newton_lattice(delta)
    r0 = (F(-1000), F(-1003))
    m_far = max(lat, key=lambda m: m[0] * r0[0] + m[1] * r0[1])
    ext = max([abs(c) for p in pos.values() for c in p] + [F(1)])
    P0 = (r0[0] * (ext + 1) * 1000 + F(1, 7919), r0[1] * (ext + 1) * 1000 + F(1, 104729))

    def walk(P):
        """(F(P), gradient just before P) integrating from P0."""
        hits = []
        for eid, A, d, ray in segs:
            lam = _seg_cross(P0, P, A, d, ray)
            if lam is not None:
                hits.append((lam, eid))
        hits.sort()
        g = m_far
        Fv = m_far[0] * P0[0] + m_far[1] * P0[1]
        last = F(0)
        r = (P[0] - P0[0], P[1] - P0[1])
        for lam, eid in hits:
            if lam >= 1:
                break
            Fv += (lam - last) * (g[0] * r[0] + g[1] * r[1])
            last = lam
            w = W[eid]
            j = _rot(w)
            if j[0] * r[0] + j[1] * r[1] < 0:
                j = (-j[0], -j[1])
            g = (g[0] + j[0], g[1] + j[1])
        Fv += (1 - last) * (g[0] * r[0] + g[1] * r[1])
        return Fv, g

    # image vertices: free vertices' positions and crossings
    free = [vid for vid, v in G.verts.items() if len(v["punct"]) >= 3]
    Qs: Dict[Tuple[F, F], dict] = {}
    for vid in free:
        Qs.setdefault(pos[vid], {"verts": [], "through": []})["verts"].append(vid)
    for i in range(len(segs)):
        for j in range(i + 1, len(segs)):
            e1, A1, d1, r1 = segs[i]
            e2, A2, d2, r2 = segs[j]
            den = _cross2(d1, d2)
            if den == 0:
                continue
            w = (A2[0] - A1[0], A2[1] - A1[1])
            s1 = _cross2(w, d2) / den
            s2 = _cross2(w, d1) / den
            if s1 <= 0 or s2 <= 0 or (not r1 and s1 >= 1) or (not r2 and s2 >= 1):
                continue
            X = (A1[0] + s1 * d1[0], A1[1] + s1 * d1[1])
            Qs.setdefault(X, {"verts": [], "through": []})
    for X, q in Qs.items():
        for eid, A, d, ray in segs:
            # X in the relative interior of the edge?
            w = (X[0] - A[0], X[1] - A[1])
            if _cross2(w, d) != 0:
                continue
            k = 0 if d[0] else 1
            s = w[k] / d[k]
            if s > 0 and (ray or s < 1):
                q["through"].append(eid)
    # the local polynomials, placed and scaled
    cells = []
    for X, q in Qs.items():
        poly = {(0, 0): 1 + 0j}
        dirs = []
        for vid in q["verts"]:
            poly = _lmul(poly, L.vertex_poly(vid))
            dirs += [d for _, d in G.verts[vid]["punct"]]
        for eid in q["through"]:
            (p, qq), rho = L.edge_coset(eid)
            w = math.gcd(*W[eid])
            b = {(-qq, p): 1 + 0j, (0, 0): -rho}
            for _ in range(w):
                poly = _lmul(poly, b)
            dirs += [W[eid], (-W[eid][0], -W[eid][1])]
        mi = min(m[0] for m in poly)
        mj = min(m[1] for m in poly)
        poly = {(m[0] - mi, m[1] - mj): c for m, c in poly.items()}
        # the translation: the gradient in one sector at X
        angs = sorted(set(_angle(d) for d in dirs))
        gaps = [(angs[(k + 1) % len(angs)] - angs[k]) % (2 * math.pi) or 2 * math.pi for k in range(len(angs))]
        k = max(range(len(angs)), key=lambda i: gaps[i])
        th = angs[k] + gaps[k] / 2
        dvec = (F(math.cos(th)).limit_denominator(10 ** 6), F(math.sin(th)).limit_denominator(10 ** 6))
        near = [abs(a - b) for Y in Qs for a, b in zip(Y, X) if Y != X] + [abs(c) for p in pos.values() for c in p]
        eps = (min([x for x in near if x > 0] + [F(1)])) / 10 ** 4
        _, g = walk((X[0] + eps * dvec[0], X[1] + eps * dvec[1]))
        top = max(poly, key=lambda m: m[0] * dvec[0] + m[1] * dvec[1])
        T = (g[0] - top[0], g[1] - top[1])
        Fx, _ = walk(X)
        cells.append({"X": X, "F": Fx, "c": {(m[0] + T[0], m[1] + T[1]): c for m, c in poly.items()}})
    # one scale per cell, from neighbours sharing lattice points
    scale = [None] * len(cells)
    scale[0] = 1 + 0j
    changed = True
    while changed:
        changed = False
        for a in range(len(cells)):
            if scale[a] is None:
                continue
            for b in range(len(cells)):
                if scale[b] is not None:
                    continue
                common = [m for m in cells[a]["c"] if m in cells[b]["c"] and abs(cells[b]["c"][m]) > 1e-300]
                if common:
                    m = max(common, key=lambda m: abs(cells[a]["c"][m]))
                    scale[b] = scale[a] * cells[a]["c"][m] / cells[b]["c"][m]
                    changed = True
    coeffs: Dict[Tuple[int, int], Tuple[F, complex]] = {}
    worst = 0.0
    for k, C in enumerate(cells):
        if scale[k] is None:
            raise LiftError("the cells of the subdivision are not connected")
        for m, c in C["c"].items():
            nu = C["F"] - m[0] * C["X"][0] - m[1] * C["X"][1]
            val = c * scale[k]
            if m in coeffs:
                nu0, c0 = coeffs[m]
                if nu0 != nu:
                    raise LiftError(f"lattice point {m}: two tropical coefficients {nu0} and {nu}")
                worst = max(worst, abs(c0 - val) / max(abs(c0), abs(val), 1e-300))
            else:
                coeffs[m] = (nu, val)
    missing = [m for m in lat if m not in coeffs]
    return {"coeffs": coeffs, "mismatch": worst, "missing": missing, "cells": len(cells)}


def _lmul(a: Dict[Tuple[int, int], complex], b: Dict[Tuple[int, int], complex]) -> Dict[Tuple[int, int], complex]:
    out: Dict[Tuple[int, int], complex] = {}
    for m, x in a.items():
        for n, y in b.items():
            k = (m[0] + n[0], m[1] + n[1])
            out[k] = out.get(k, 0j) + x * y
    return {k: v for k, v in out.items() if v != 0}


# --- the file of families --------------------------------------------------------------------
FORMAT = "tropcurves-families"
FORMAT_VERSION = 1


def _num(x: complex) -> List[float]:
    return [x.real, x.imag]


def _poly_json(cell, kinds, var, fam, points, delta) -> Optional[Dict[str, Any]]:
    """The leading-order polynomial at the middle of the cell: for each lattice
    point m, nu_m (exact, and its slope in u), and c_m = gamma_m * p^k_m with p
    the family's parameter (mu or kappa0; k_m = 0 when the phases are rigid)."""
    G = lift_gamma(cell, kinds, var)
    lo = F(cell["lo_exact"])
    hi = F(cell["hi_exact"]) if cell.get("hi_exact") else lo + 2
    u = (lo + hi) / 2
    try:
        R1 = leading_polynomial(Lift(G, points, fam, 1 + 0j), u, delta)
        R2 = leading_polynomial(Lift(G, points, fam, 2 + 0j), u, delta)
        h = (hi - lo) / 1000
        R3 = leading_polynomial(Lift(G, points, fam, 1 + 0j), u + h, delta)
    except (LiftError, ValueError, ZeroDivisionError) as e:
        return {"error": str(e)}
    ref = max(R1["coeffs"], key=lambda m: abs(R1["coeffs"][m][1]))
    out = []
    for m, (nu, c1) in sorted(R1["coeffs"].items()):
        c2 = R2["coeffs"][m][1]
        r = (c2 / R2["coeffs"][ref][1]) / (c1 / R1["coeffs"][ref][1])
        k = round(math.log2(abs(r))) if abs(r) > 0 else 0
        nu3 = R3["coeffs"].get(m, (None,))[0]
        out.append({"m": list(m), "nu": str(nu), "nu_slope": None if nu3 is None else str((nu3 - nu) / h),
                    "gamma": _num(c1 / R1["coeffs"][ref][1]), "k": k})
    return {"u": str(u), "terms": out, "mismatch": R1["mismatch"],
            "note": "f = sum gamma_m p^k_m t^(-nu_m) x^m1 y^m2 + higher order, at the cell's u; "
                    "nu_m(u) = nu + nu_slope (u - u0) near u0 (max convention, x = xi t^-X)"}


def _real_from_polynomial(terms) -> Dict[str, Any]:
    """Real members of a family whose phases the vertex rules could not decide:
    those p = r e^(i theta) for which every gamma_m p^k_m is real (up to one
    common factor, made 1 at the reference term)."""
    ks = {t["k"] for t in terms}
    thetas = None
    for t in terms:
        g = complex(*t["gamma"])
        if abs(g) < 1e-12:
            continue
        a = cmath.phase(g)
        k = t["k"] - min(ks)
        if k == 0:
            if abs(math.sin(a)) > 1e-7:
                return {"real": False}
            continue
        sols = {round(((-a + math.pi * n) / k) % (2 * math.pi), 7) for n in range(2 * k)}
        thetas = sols if thetas is None else {x for x in thetas if any(
            abs(x - y) < 1e-5 or abs(abs(x - y) - 2 * math.pi) < 1e-5 for y in sols)}
        if not thetas:
            return {"real": False}
    if thetas is None:
        return {"real": True, "param_args": "any"}
    # with k measured from min(ks) the reference may not be real at these angles: check
    good = []
    for th in sorted(thetas):
        p = cmath.exp(1j * th)
        vals = [complex(*t["gamma"]) * p ** (t["k"] - min(ks)) for t in terms]
        ref = max(vals, key=abs)
        if all(abs((v / ref).imag) < 1e-7 for v in vals):
            good.append(th)
    return {"real": bool(good), "param_args": good} if good else {"real": False}


def export(delta: Sequence[Sequence[int]], points: Sequence[Dict[str, Any]], cx: Dict[str, Any],
           with_polynomials: bool = True) -> Dict[str, Any]:
    """The whole family as one JSON-ready dict: the input, every cell (its
    tropical curve, exactly) and its leading-order lifts."""
    delta = [tuple(int(c) for c in v) for v in delta]
    kinds = [p["kind"] for p in points]
    cells = []
    summary: Counter = Counter()
    for c in cx["cells"]:
        L = lift_cell(c, points)
        summary[L["status"]] += 1
        for var in L["variants"]:
            if not with_polynomials:
                continue
            for fam in var.get("families", []):
                fam["polynomial"] = _poly_json(c, kinds, var, fam, points, delta)
                if fam.get("real", {}).get("real") is None and fam["polynomial"] and "terms" in fam["polynomial"]:
                    fam["real"] = dict(_real_from_polynomial(fam["polynomial"]["terms"]), how="from the polynomial")
        cells.append({
            "key": c["key"], "kind": c["kind"],
            "u": {"lo": c["lo_exact"], "hi": c["hi_exact"]},
            "ends": c.get("ends"),
            "nodes": [{"id": n["id"], "pos": n.get("exact"), "point": n["point"], "fixed": n["fixed"],
                       "legs": n["legs"]} for n in c["nodes"]],
            "edges": [{"id": e["id"], "a": e["a"], "b": e["b"], "dir": e["dir"], "label": e["label"],
                       "weight": e["weight"]} for e in c["edges"]],
            "conjugate_components": c.get("conjugate_components"), "flat": c.get("flat"),
            "lift": L,
        })
    return {
        "format": FORMAT, "format_version": FORMAT_VERSION,
        "conventions": "Puiseux series in t, max convention: a point with tropical (X, Y) is "
                       "(xi t^-X, eta t^-Y); node positions are 'x vx y vy' as x + u vx, y + u vy; "
                       "phases A_V = kappa mu^k; see tropcurves/families.py",
        "degree": [list(v) for v in delta],
        "points": [dict(p) for p in points],
        "summary": dict(summary),
        "vertices": cx.get("vertices", []),
        "cells": cells,
    }


def compute(delta: Sequence[Sequence[int]], points: Sequence[Dict[str, Any]], node: str = "node",
            cycles: bool = True) -> Dict[str, Any]:
    """The tropical family through the points (bridges/search.js run in node,
    then bridges.Family with its walk), for the command line."""
    import json
    import subprocess
    from pathlib import Path
    from . import bridges
    search = Path(__file__).resolve().parent.parent / "bridges" / "search.js"
    code = ("const {bridgesSearch} = require(process.argv[1]);"
            "const inp = JSON.parse(require('fs').readFileSync(0, 'utf8'));"
            "process.stdout.write(JSON.stringify(bridgesSearch(inp.delta, inp.points, inp.opts)));")
    tp = [{"kind": p["kind"], "x": str(p["x"]), "y": str(p["y"])} for p in points]
    inp = {"delta": [list(v) for v in delta], "points": tp, "opts": {"cycles": cycles}}
    out = subprocess.run([node, "-e", code, str(search)], input=json.dumps(inp),
                         capture_output=True, text=True, check=True)
    fam = bridges.Family(delta, tp)
    fam.add(json.loads(out.stdout)["flows"])
    while not fam.walk(50)["done"]:
        pass
    return fam.result()


def main(argv: Optional[Sequence[str]] = None) -> int:
    """python3 -m tropcurves.families input.json -o families.json

    input.json: {"degree": [[-1,0], ...] or {"P2": d}, "points": [{"kind":
    "thin" | "fat", "x": "1/2", "y": "-3", "xi": "2", "eta": "1+i"}, ...]}
    (thin points first is not required)."""
    import argparse
    import json
    from . import bridges
    ap = argparse.ArgumentParser(prog="python3 -m tropcurves.families", description=main.__doc__.split("\n")[0])
    ap.add_argument("input")
    ap.add_argument("-o", "--output", default="-")
    ap.add_argument("--no-polynomials", action="store_true")
    a = ap.parse_args(argv)
    inp = json.load(open(a.input))
    deg = inp["degree"]
    delta = bridges.projective_degree(int(deg["P2"])) if isinstance(deg, dict) else [tuple(v) for v in deg]
    cx = compute(delta, inp["points"])
    res = export(delta, inp["points"], cx, with_polynomials=not a.no_polynomials)
    text = json.dumps(res, indent=1, default=str)
    if a.output == "-":
        print(text)
    else:
        open(a.output, "w").write(text)
        print(f"{len(res['cells'])} cells: {res['summary']} -> {a.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
