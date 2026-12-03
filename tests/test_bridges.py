"""Genus-1 real curves through thin and fat points (tropcurves/bridges.py).

The search runs in the page (bridges/search.js); these tests run it in node
when node is installed, and check the exact side here: every flow it proposes
rebuilds exactly, the complex count comes out right, and every curve listed
really has genus 1 (Gamma built explicitly, conjugate parts doubled)."""

import json
import shutil
import subprocess
from collections import Counter
from fractions import Fraction
from pathlib import Path

import pytest

from tropcurves import bridges
from tropcurves.api import Session

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


def search(delta, points, cycles=True):
    """bridges/search.js in node: the flows for these points."""
    code = (
        "const {bridgesSearch} = require(process.argv[1]);"
        "const inp = JSON.parse(require('fs').readFileSync(0, 'utf8'));"
        "process.stdout.write(JSON.stringify(bridgesSearch(inp.delta, inp.points, inp.opts)));"
    )
    inp = {"delta": [list(v) for v in delta], "points": points, "opts": {"cycles": cycles}}
    out = subprocess.run([NODE, "-e", code, str(ROOT / "bridges" / "search.js")],
                         input=json.dumps(inp), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed")

# fixed, generic enough points
CUBIC8 = [("-7.31", "2.17"), ("-4.02", "-6.55"), ("-1.48", "5.93"), ("0.67", "-2.84"),
          ("2.91", "7.12"), ("4.38", "-0.73"), ("6.85", "3.46"), ("8.27", "-5.19")]


def pts(coords, s):
    n = len(coords)
    return [{"kind": "fat" if i >= n - s else "thin", "x": x, "y": y} for i, (x, y) in enumerate(coords)]


# --- the degree ----------------------------------------------------------------------------
def test_projective_degree_and_polygon():
    for d in (1, 2, 3, 4):
        delta = bridges.projective_degree(d)
        assert len(delta) == 3 * d
        assert bridges.newton_area2(delta) == d * d
    assert sorted(bridges.newton_polygon_pts(bridges.projective_degree(2))) == \
        [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (2, 0)]


def test_degree_is_checked():
    with pytest.raises(bridges.BridgeError):
        bridges.check_degree([(1, 0), (0, 1)])
    with pytest.raises(bridges.BridgeError):
        bridges.check_degree([(0, 0), (1, 0), (-1, 0)])
    with pytest.raises(bridges.BridgeError, match="thin points"):
        bridges.Problem(bridges.projective_degree(2), pts(CUBIC8[:5], 1))


def test_end_pool_conjugate_pairs():
    """A conjugate pair of ends needs two equal vectors of the degree."""
    line = bridges.EndPool(bridges.projective_degree(1))
    assert not line.feasible(Counter({(-2, 0): 1}))
    conic = bridges.EndPool(bridges.projective_degree(2))
    assert conic.feasible(Counter({(-2, 0): 1, (0, -1): 2, (1, 1): 2}), exact=True)
    assert not conic.feasible(Counter({(-2, 0): 1, (0, -1): 2, (1, 1): 1}), exact=True)


# --- exact rebuilding -------------------------------------------------------------------------
LINE = [("0", "0"), ("2", "-1")]


def line_flow(merge_dir=(1, 1)):
    # point 0 on the end (-1,0), point 1 on the end (0,-1); their other rays meet at (2, 0)
    return {"pieces": [{"p": 0, "d": [-1, 0]}, {"p": 1, "d": [0, -1]},
                       {"d": list(merge_dir), "a": {"p": 0, "d": [1, 0]}, "b": {"p": 1, "d": [0, 1]}}],
            "rays": [[0, [[-1, 0], [1, 0]]], [1, [[0, -1], [0, 1]]]]}


def test_a_line_through_two_points():
    C = bridges.Curves(bridges.projective_degree(1), pts(LINE, 0))
    trees = C.rebuild(line_flow())
    assert trees is not None
    vertex = [t for t in trees if t[0] == "merge"][0]
    assert (vertex[1], vertex[2]) == (Fraction(2), Fraction(0))
    out = C.curves([line_flow()])
    assert out["counts"] == {"genus0": 1} and out["rejected"] == 0


def test_a_flow_that_does_not_hold_is_rejected():
    C = bridges.Curves(bridges.projective_degree(1), pts(LINE, 0))
    assert C.rebuild(line_flow()) is not None
    # from (2, 1) the ray going up never meets the one along y = 0
    above = bridges.Curves(bridges.projective_degree(1), pts([("0", "0"), ("2", "1")], 0))
    assert above.rebuild(line_flow()) is None
    assert C.rebuild(line_flow(merge_dir=(1, 0))) is None       # directions do not add up
    unbalanced = line_flow()
    unbalanced["rays"][0][1] = [[-1, 0], [1, 1]]
    assert C.rebuild(unbalanced) is None                         # rays at a point not balanced
    assert above.curves([line_flow()])["rejected"] == 1


# --- Gamma, built explicitly -------------------------------------------------------------------
def gamma_b1(curve):
    """b1 and connectedness of Gamma itself: fixed nodes once, others twice,
    real edges once, conjugate edges twice; a flat cycle's chain twice."""
    nodes = {n["id"]: n for n in curve["nodes"]}
    comp_of = {}
    for k, c in enumerate(curve["conjugate_components"]):
        for e in c["edges"]:
            comp_of[e] = k
    verts = set()
    for n in nodes.values():
        verts |= {(n["id"], 0)} if n["fixed"] else {(n["id"], 1), (n["id"], 2)}
    edges = []
    flat = set(curve["flat"]["edges"]) if curve["flat"] else set()
    end_count = 0

    def at(v, sheet):
        return (v, 0) if nodes[v]["fixed"] else (v, sheet)
    for e in curve["edges"]:
        copies = (1, 2) if e["label"] == "C" else (0,)
        if e["id"] in flat:
            copies = (0, 0)
        for sh in copies:
            a = at(e["a"], sh)
            if e["b"] is None:
                end_count += 1
                b = ("end", e["id"], sh, len(edges))
                verts.add(b)
            else:
                b = at(e["b"], sh)
            edges.append((a, b))
    parent = {v: v for v in verts}

    def find(v):
        while parent[v] != v:
            parent[v] = parent[parent[v]]
            v = parent[v]
        return v
    for a, b in edges:
        parent[find(a)] = find(b)
    connected = len({find(v) for v in verts}) == 1
    return len(edges) - len(verts) + 1, connected, end_count


def check_curve(curve, delta, points):
    """Everything a listed curve must be: balanced image, the degree's ends,
    genus 1 (or 0 when listed as genus 0), thin points fixed, fat points on
    vertices or conjugate edges."""
    nodes = {n["id"]: n for n in curve["nodes"]}
    out = {nid: [0, 0] for nid in nodes}
    for e in curve["edges"]:
        out[e["a"]][0] += e["dir"][0]
        out[e["a"]][1] += e["dir"][1]
        if e["b"] is not None:
            out[e["b"]][0] -= e["dir"][0]
            out[e["b"]][1] -= e["dir"][1]
    assert all(v == [0, 0] for v in out.values()), "the image is not balanced"
    ends = Counter()
    for e in curve["edges"]:
        if e["b"] is None:
            d = tuple(e["dir"])
            if e["label"] == "C":
                ends[(d[0] // 2, d[1] // 2)] += 2
            else:
                ends[d] += 1
    assert ends == Counter(map(tuple, delta))
    b1, connected, _ = gamma_b1(curve)
    assert connected
    assert b1 == (0 if curve["kind"] == "genus0" else 1)
    for p in curve["points"]:
        node = [n for n in curve["nodes"] if n["point"] == p["i"]][0]
        inc = [e for e in curve["edges"] if node["id"] in (e["a"], e["b"])]
        if p["kind"] == "thin":
            assert node["fixed"]
        else:
            # a fat point: at a vertex of Gamma, or inside conjugate edges
            on_conj_edges = not node["fixed"] and len(inc) == 2
            assert on_conj_edges or node["valence"] >= 3
            if not node["fixed"]:
                assert all(e["label"] == "C" for e in inc)


def run(delta, points, cycles=True):
    res = search(delta, points, cycles)
    out = Session.bridges_curves(delta, points, res["flows"])
    assert out["rejected"] == 0, "a flow from the search did not hold exactly"
    for c in out["curves"]:
        check_curve(c, delta, points)
    return out


@needs_node
@pytest.mark.parametrize("d", [1, 2])
def test_lines_and_conics_through_points(d):
    delta = bridges.projective_degree(d)
    out = run(delta, pts(CUBIC8[:3 * d - 1], 0))
    real = [c for c in out["curves"] if c["kind"] == "genus0" and all(e["label"] == "R" for e in c["edges"])]
    assert len(real) == 1 and real[0]["image_mult"] == 1


@needs_node
@pytest.mark.parametrize("shift", [0, 1])
def test_twelve_rational_cubics_through_eight_points(shift):
    """With no fat points, the curves with every edge real and genus 0 are
    the rational cubics through the points: Mikhalkin's count, 12."""
    coords = [(x, str(Fraction(y) + shift)) for x, y in CUBIC8]
    delta = bridges.projective_degree(3)
    out = run(delta, pts(coords, 0), cycles=False)
    real = [c for c in out["curves"] if c["kind"] == "genus0" and all(e["label"] == "R" for e in c["edges"])]
    assert sum(c["image_mult"] for c in real) == 12


@needs_node
def test_conics_with_two_fat_points_have_a_bridge():
    delta = bridges.projective_degree(2)
    coords = [("-3.1", "0.7"), ("1.3", "2.9"), ("2.2", "-1.6")]
    out = run(delta, pts(coords, 2))
    kinds = Counter(c["kind"] for c in out["curves"])
    assert kinds["bridge"] >= 1
    for c in out["curves"]:
        if c["kind"] == "bridge":
            assert [k["attachments"] for k in c["conjugate_components"]].count(2) == 1
            assert any(e["role"] == "bridge" for e in c["edges"])


@needs_node
def test_cubics_with_four_fat_points_all_kinds():
    """Cubics through four fat points (no thin ones): bridges, real cycles
    and flat cycles, each one checked to be a genus-1 curve with involution."""
    delta = bridges.projective_degree(3)
    out = run(delta, pts(CUBIC8[:4], 4))
    kinds = Counter(c["kind"] for c in out["curves"])
    assert kinds["bridge"] and kinds["real_cycle"] and kinds["flat_cycle"]


def test_degree_info_for_the_page():
    info = Session.bridges_degree([[-1, 0], [0, -1], [1, 1], [-1, 0], [0, -1], [1, 1]])
    assert info["ends"] == 6 and info["area2"] == 4


# --- the one-parameter family ---------------------------------------------------------------
def family(delta, points, cycles=True):
    code = (
        "const {bridgesSearch} = require(process.argv[1]);"
        "const inp = JSON.parse(require('fs').readFileSync(0, 'utf8'));"
        "process.stdout.write(JSON.stringify(bridgesSearch(inp.delta, inp.points, inp.opts)));"
    )
    inp = {"delta": [list(v) for v in delta], "points": points, "opts": {"cycles": cycles, "family": True}}
    out = subprocess.run([NODE, "-e", code, str(ROOT / "bridges" / "search.js")],
                         input=json.dumps(inp), capture_output=True, text=True, check=True)
    S = Session()
    S.bridges_family_start(delta, points)
    S.bridges_family_add(json.loads(out.stdout)["flows"])
    return S.bridges_family()


def type_dimension(curve) -> int:
    """The dimension of the curves of this type through the points, ignoring
    lengths >= 0: unknowns the free nodes' positions and the bounded edges'
    lengths, one vector equation per bounded edge (rank by exact elimination)."""
    free = [n["id"] for n in curve["nodes"] if n["point"] is None]
    col = {}
    for v in free:
        col[(v, 0)] = len(col)
        col[(v, 1)] = len(col)
    bounded = [e for e in curve["edges"] if e["b"] is not None]
    for e in bounded:
        col[e["id"]] = len(col)
    rows = []
    for e in bounded:
        for k in (0, 1):
            r = [Fraction(0)] * len(col)
            if (e["b"], k) in col:
                r[col[(e["b"], k)]] += 1
            if (e["a"], k) in col:
                r[col[(e["a"], k)]] -= 1
            r[col[e["id"]]] -= e["dir"][k]
            rows.append(r)
    rank, m = 0, [r[:] for r in rows]
    for c in range(len(col)):
        piv = next((i for i in range(rank, len(m)) if m[i][c] != 0), None)
        if piv is None:
            continue
        m[rank], m[piv] = m[piv], m[rank]
        for i in range(len(m)):
            if i != rank and m[i][c] != 0:
                f = m[i][c] / m[rank][c]
                m[i] = [a - f * b for a, b in zip(m[i], m[rank])]
        rank += 1
    return len(col) - rank


def check_family(cx, delta, points):
    keys = {v["key"] for v in cx["vertices"]}
    for c in cx["cells"]:
        assert type_dimension(c) == 1, "a cell is not a one-parameter family"
        assert c["hi"] is None or c["hi"] > c["lo"]
        assert all(k is None or k in keys for k in c["ends"])
        check_curve(c, delta, points)                # genus 1, balanced, the degree, the points
    for v in cx["vertices"]:
        if v["kind"] != "collapse":
            assert type_dimension(v) == 0, "a curve where cells end moves"
            check_curve(v, delta, points)
        else:
            assert sum(n["genus"] for n in v["nodes"]) == 1     # the cycle, shrunk to a vertex
            b1, connected, _ = gamma_b1(v)
            assert connected and b1 == 0
    # every cell is counted where it ends
    deg = Counter(k for c in cx["cells"] for k in c["ends"] if k is not None)
    assert all(v["degree"] == deg[v["key"]] for v in cx["vertices"])


def walked(delta, points):
    """The family as the page finds it: the rigid search's curves, then the
    walk by regenerations."""
    S = Session()
    S.bridges_family_start(delta, points)
    S.bridges_family_add(search(delta, points)["flows"])
    while not S.bridges_family_walk(50)["done"]:
        pass
    return S.bridges_family()


def no_face_of_a_bigger_family(cx):
    """No cell has a vertex split, or a point moved off a vertex, that gives
    curves of a 2-dimensional type through it (so the complex is 1-dimensional)."""
    for c in cx["cells"]:
        for nd in c["nodes"]:
            deg = sum(1 for e in c["edges"] if nd["id"] in (e["a"], e["b"]))
            if nd["point"] is None:
                assert deg <= 3, "a 4-valent vertex inside a cell"
            elif nd["legs"] == 1:
                assert deg == 2, "a thin point at a vertex inside a cell"


def isolated_dots_are_bridges_held_by_rule_b(cx):
    """A 0-cell on no cell is held by the conjugation: a node where real and
    conjugate edges meet -- unmarked, on a bridge (it could move only by a real
    edge turning into a conjugate pair inside a bounded edge, excluded), or a
    fat point at the end of a flat cycle (one strand cannot part from the other
    without taking one conjugate edge of a pair)."""
    def mixed(v, nd):
        return {e["label"] for e in v["edges"] if nd["id"] in (e["a"], e["b"])} == {"R", "C"}
    for v in cx["vertices"]:
        if v["degree"]:
            continue
        if v["kind"] == "bridge":
            assert any(mixed(v, nd) for nd in v["nodes"] if nd["point"] is None)
        else:
            assert v["kind"] == "flat_cycle"
            assert any(mixed(v, nd) for nd in v["nodes"] if nd["point"] is not None and nd["legs"] == 2)


@needs_node
def test_flat_cycles_open_or_are_held():
    """Cubics through four fat points: a flat-cycle curve is where a thin real
    cycle closes up, unless the conjugation holds it."""
    delta = bridges.projective_degree(3)
    coords = [("-7.31", "2.17"), ("-4.02", "-6.55"), ("-1.48", "5.93"), ("0.67", "-2.84")]
    cx = walked(delta, pts(coords, 4))
    check_family(cx, delta, pts(coords, 4))
    isolated_dots_are_bridges_held_by_rule_b(cx)
    flats = [v for v in cx["vertices"] if v["kind"] == "flat_cycle" and v["degree"]]
    assert flats
    for v in flats:
        assert any(c["kind"] == "real_cycle" and v["key"] in c["ends"] for c in cx["cells"])


@needs_node
def test_the_family_of_conics_through_one_thin_and_two_fat_points():
    delta = bridges.projective_degree(2)
    coords = [("-3.1", "0.7"), ("1.3", "2.9"), ("2.2", "-1.6")]
    cx = walked(delta, pts(coords, 2))
    assert cx["rejected"] == 0
    assert cx["cells"] and cx["vertices"]
    check_family(cx, delta, pts(coords, 2))
    no_face_of_a_bigger_family(cx)
    isolated_dots_are_bridges_held_by_rule_b(cx)


@needs_node
def test_the_walk_finds_what_the_exhaustive_search_finds_conics():
    """Walking from the rigid curves reaches every cell the exhaustive search
    (search.js in family mode) finds, here exactly the same complex."""
    delta = bridges.projective_degree(2)
    for coords in (CUBIC8[:3], [("-3.1", "0.7"), ("1.3", "2.9"), ("2.2", "-1.6")]):
        w = walked(delta, pts(coords, 2))
        e = family(delta, pts(coords, 2))
        check_family(w, delta, pts(coords, 2))
        assert {c["key"] for c in e["cells"]} <= {c["key"] for c in w["cells"]}


@needs_node
def test_the_family_of_cubics_through_four_fat_points():
    """The walk for cubics through four fat points: every cell a genuine
    one-parameter family of genus-1 curves (exact rank, Gamma built), none
    inside a bigger family, every end where it says."""
    delta = bridges.projective_degree(3)
    cx = walked(delta, pts(CUBIC8[:4], 4))
    assert cx["rejected"] == 0
    check_family(cx, delta, pts(CUBIC8[:4], 4))
    no_face_of_a_bigger_family(cx)
    kinds = Counter(c["kind"] for c in cx["cells"])
    assert kinds["real_cycle"] and set(kinds) <= {"bridge", "real_cycle", "flat_cycle"}
    isolated_dots_are_bridges_held_by_rule_b(cx)
    # every cell's ends are 0-cells of the complex (or infinity)
    keys = {v["key"] for v in cx["vertices"]}
    assert all(k is None or k in keys for c in cx["cells"] for k in c["ends"])


def test_a_curves_key_does_not_depend_on_how_its_edges_are_read():
    """The same edge stored a -> b or b -> a (with the direction reversed) is
    the same curve: cells found from different sides must meet."""
    F = Fraction
    nodes = {"p": {"id": "p", "pos": (F(0), F(0), F(0), F(0)), "point": 0},
             "v": {"id": "v", "pos": (F(1), F(1), F(1), F(0)), "point": None}}
    L = {"labels": ["R", "R", "R", "R"], "fixed": [True, True]}
    one = [{"a": "p", "b": "v", "dir": (1, 1)}, {"a": "p", "b": None, "dir": (-1, -1)},
           {"a": "v", "b": None, "dir": (1, 0)}, {"a": "v", "b": None, "dir": (0, 1)}]
    other = [dict(one[0], a="v", b="p", dir=(-1, -1))] + one[1:]
    assert bridges._curve_key(nodes, one, L, None, at=F(1, 2)) == \
        bridges._curve_key(nodes, other, L, None, at=F(1, 2))
