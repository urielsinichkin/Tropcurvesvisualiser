"""Leading-order lifts of genus-1 families (tropcurves.families).

The strongest check is internal: the cells of the dual subdivision are lifted
one by one (local curves of the phases, binomials at crossings), and the
scalings that glue them must agree on every shared lattice point; and at every
point (and both points of a conjugate pair) the dominant terms of the
polynomial cancel."""

from fractions import Fraction

import pytest

from tropcurves import families as fm
from tropcurves import bridges

from .test_bridges import walked, needs_node, CUBIC8, pts


def test_gaussian_rationals():
    assert fm.QI.parse("1/2-3i") == fm.QI(Fraction(1, 2), -3)
    assert fm.QI.parse("i") == fm.QI(0, 1)
    assert fm.QI.parse("-i/2") == fm.QI(0, Fraction(-1, 2))
    assert fm.QI.parse("2") * fm.QI.parse("i") == fm.QI(0, 2)
    assert (fm.QI(1, 1) ** -2) * fm.QI(1, 1) ** 2 == fm.QI(1)


def test_smith_normal_form():
    M = [[2, 4, 4], [-6, 6, 12], [10, -4, -16]]
    U, d, V = fm.smith(M)
    D = [[sum(U[i][k] * M[k][l] * V[l][j] for k in range(3) for l in range(3)) for j in range(3)] for i in range(3)]
    assert D == [[d[i] if i == j else 0 for j in range(3)] for i in range(3)]
    assert d == [2, 6, 12]


def test_resultant_of_two_lines():
    # z2 - z1 and z2 + z1 - 2: resultant in z2 vanishes at z1 = 1
    f = [fm.P1([0, -1]), fm.P1([1])]
    g = [fm.P1([-2, 1]), fm.P1([1])]
    R = fm.resultant(f, g)
    assert R.deg == 1 and abs(R(1)) < 1e-12


LIFTS = [("2", "3"), ("-1/2", "5"), ("3", "-2"), ("7/3", "1"), ("-4", "-1"), ("1", "1/2"), ("5/2", "-3"), ("-3/4", "-2")]


def lifted_points(n, s):
    out = []
    for i in range(n):
        a, b = LIFTS[i]
        if i >= n - s:
            out.append({"kind": "fat", "xi": a + "+2i", "eta": b + "-i"})
        else:
            out.append({"kind": "thin", "xi": a, "eta": b})
    return out


def check_lifts(cx, P, lp, delta):
    lifted = 0
    for c in cx["cells"]:
        L = fm.lift_cell(c, lp)
        if L["status"] != "lifted":
            assert L["status"] in ("second_order", "unsupported", "empty")
            continue
        for var in L["variants"]:
            for fam in var["families"]:
                G = fm.lift_gamma(c, [p["kind"] for p in lp], var)
                lo = Fraction(c["lo_exact"])
                hi = Fraction(c["hi_exact"]) if c["hi_exact"] else lo + 2
                lf = fm.Lift(G, lp, fam, 0.8 + 0.35j)
                R = fm.leading_polynomial(lf, (lo + hi) / 2, delta)
                assert R["mismatch"] < 1e-9 and not R["missing"]
                for i, (X, Y) in enumerate(P):
                    for conj in ((False, True) if lp[i]["kind"] == "fat" else (False,)):
                        xi, eta = fm.QI.parse(lp[i]["xi"]), fm.QI.parse(lp[i]["eta"])
                        if conj:
                            xi, eta = xi.conj(), eta.conj()
                        X, Y = Fraction(X), Fraction(Y)
                        ex = {m: nu + m[0] * X + m[1] * Y for m, (nu, _) in R["coeffs"].items()}
                        top = max(ex.values())
                        dom = [m for m in ex if ex[m] == top]
                        assert len(dom) >= 2, "a point not on the tropical curve"
                        s = sum(R["coeffs"][m][1] * xi.c() ** m[0] * eta.c() ** m[1] for m in dom)
                        size = max(abs(R["coeffs"][m][1] * xi.c() ** m[0] * eta.c() ** m[1]) for m in dom)
                        assert abs(s) < 1e-8 * size, "the point is not on the lift at leading order"
                lifted += 1
    return lifted


@needs_node
def test_cubics_through_six_points_and_a_pair():
    delta = bridges.projective_degree(3)
    P = pts(CUBIC8[:7], 1)
    cx = walked(delta, P)
    lp = lifted_points(7, 1)
    assert check_lifts(cx, [(p["x"], p["y"]) for p in P], lp, delta) >= 20


@needs_node
def test_cubics_through_eight_real_points():
    """All real points: every cell is lifted, except where two parallel ends
    meet at leading order (second order)."""
    delta = bridges.projective_degree(3)
    P = pts(CUBIC8, 0)
    cx = walked(delta, P)
    lp = lifted_points(8, 0)
    n = check_lifts(cx, [(p["x"], p["y"]) for p in P], lp, delta)
    second = [c for c in cx["cells"] if fm.lift_cell(c, lp)["status"] == "second_order"]
    assert len(second) <= 1 and n >= 30


@needs_node
def test_cubics_with_a_generic_pair_bridges_have_no_lift():
    """A generic pair (non-real leading coefficients) cannot meet a vertex with
    all edges parallel; on these points every bridge cell is such a cell."""
    delta = bridges.projective_degree(3)
    P = pts(CUBIC8[:7], 1)
    cx = walked(delta, P)
    lp = lifted_points(7, 1)
    st = {c["kind"]: set() for c in cx["cells"]}
    for c in cx["cells"]:
        st[c["kind"]].add(fm.lift_cell(c, lp)["status"])
    assert st["bridge"] == {"empty"}
    assert "lifted" in st["real_cycle"]


@needs_node
def test_export_round_trip(tmp_path):
    import json
    delta = bridges.projective_degree(2)
    P = pts([("-3.1", "1.7"), ("1.2", "-2.9"), ("2.6", "3.3"), ("-0.4", "0.9")], 1)
    lp = lifted_points(4, 1)
    for p, q in zip(lp, P):
        p["x"], p["y"] = q["x"], q["y"]
    cx = fm.compute(delta, lp)
    res = fm.export(delta, lp, cx)
    text = json.dumps(res, default=str)
    back = json.loads(text)
    assert back["format"] == fm.FORMAT and len(back["cells"]) == len(cx["cells"])
    assert sum(back["summary"].values()) == len(cx["cells"])
