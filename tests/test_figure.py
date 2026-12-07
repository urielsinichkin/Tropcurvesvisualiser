"""Figures from Python (tropcurves.figure): the app's picture as SVG / TikZ."""
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from tropcurves import figure
from tropcurves.api import Session

ROOT = Path(__file__).resolve().parent.parent
NS = "{http://www.w3.org/2000/svg}"

WEIGHT_TWO = {
    "vertices": ["v0", "v1"],
    "bounded": [{"id": "b", "tail": "v0", "head": "v1", "vec": [2, 0], "name": "e", "color": "#c0392b"}],
    "ends": [{"id": "e1", "tail": "v0", "vec": [-1, 1], "name": "a"},
             {"id": "e2", "tail": "v0", "vec": [-1, -1], "name": "b"},
             {"id": "e3", "tail": "v1", "vec": [1, 2], "name": "c"},
             {"id": "e4", "tail": "v1", "vec": [1, -2], "name": "d", "color": "#2563eb"}],
    "markings": [{"id": "m1", "tail": "v1", "name": "p1"}],
}


@pytest.fixture
def session():
    s = Session()
    ids = {"caterpillar_square": s.add_preset("caterpillar_square")["id"],
           "line": s.add_preset("line")["id"],
           "weight two": s.add_curve(WEIGHT_TWO, name="weight two")["id"]}
    return s, ids


def curve_lines(root):
    g = next(g for g in root.iter(NS + "g") if g.get("class") == "curve")
    return {ln.get("data-edge"): ln for ln in g.iter(NS + "line") if ln.get("data-edge")}


@pytest.mark.parametrize("name", ["caterpillar_square", "line", "weight two"])
def test_svg_is_well_formed_has_every_edge_and_is_deterministic(session, name):
    s, ids = session
    nid = ids[name]
    text = figure.svg(s, nid)
    root = ET.fromstring(text.encode("utf-8"))
    assert root.tag == NS + "svg"
    data = s.render(nid)
    lines = curve_lines(root)
    for e in data["curve"]["edges"]:
        assert e["id"] in lines, f"edge {e['id']} not drawn"
        want = e["color"] or figure.THEME["ink"]
        assert lines[e["id"]].get("stroke") == want
    # the subdivision beside it: a cell per cell, a side per dual edge in its colour
    g = next(g for g in root.iter(NS + "g") if g.get("class") == "subdivision")
    assert len(list(g.iter(NS + "polygon"))) == len(data["subdivision"]["cells"])
    colour = {e["id"]: e["color"] or figure.THEME["ink"] for e in data["curve"]["edges"]}
    for ln in g.iter(NS + "line"):
        if ln.get("data-edge"):
            assert ln.get("stroke") == colour[ln.get("data-edge")]
    # byte for byte the same, from the same session and from a reloaded one
    assert figure.svg(s, nid) == text
    s2 = Session()
    s2.load(s.save())
    assert figure.svg(s2, nid) == text


def test_weights_markings_names_and_wide_even(session):
    s, ids = session
    nid = ids["weight two"]
    root = ET.fromstring(figure.svg(s, nid).encode("utf-8"))
    texts = [t.text for t in root.iter(NS + "text")]
    assert "(w2)" in texts and "weight two" in texts      # the weight label and the title
    assert "a" not in texts and "p1" not in texts          # names are off by default
    marks = [c for c in root.iter(NS + "circle") if c.get("data-marking") == "m1"]
    assert len(marks) == 1 and marks[0].get("r") == "10"   # at a trivalent vertex: two units
    assert curve_lines(root)["b"].get("stroke-width") == "3"

    root = ET.fromstring(figure.svg(s, nid, names=True, wide_even=True, title=False,
                                    subdivision=False).encode("utf-8"))
    texts = [t.text for t in root.iter(NS + "text")]
    assert "e (w2)" in texts and "a" in texts and "p1" in texts and "weight two" not in texts
    lines = curve_lines(root)
    assert lines["b"].get("stroke-width") == "7" and lines["e1"].get("stroke-width") == "2"
    assert not [g for g in root.iter(NS + "g") if g.get("class") == "subdivision"]
    assert root.get("width") == str(figure.VBW)

    root = ET.fromstring(figure.svg(s, nid, labels=False).encode("utf-8"))
    assert "(w2)" not in [t.text for t in root.iter(NS + "text")]


def test_save_svg_and_tikz(session, tmp_path):
    s, ids = session
    p = figure.save(s, ids["weight two"], str(tmp_path / "w.svg"))
    assert Path(p).read_text(encoding="utf-8") == figure.svg(s, ids["weight two"])
    tex = figure.tikz(s, ids["weight two"], names=True)
    assert tex.startswith("% weight two") and "\\begin{tikzpicture}" in tex and tex.rstrip().endswith("\\end{tikzpicture}")
    assert "{HTML}{C0392B}" in tex and "{e (w2)}" in tex
    assert tex == figure.tikz(s, ids["weight two"], names=True)
    figure.save(s, ids["line"], str(tmp_path / "l.tex"))
    assert "tikzpicture" in (tmp_path / "l.tex").read_text(encoding="utf-8")
    with pytest.raises(ValueError):
        figure.save(s, ids["line"], str(tmp_path / "l.jpg"))


def test_png_needs_cairosvg(session, tmp_path, monkeypatch):
    s, ids = session
    try:
        import cairosvg  # noqa: F401
    except ImportError:
        with pytest.raises(RuntimeError, match="pip install cairosvg"):
            figure.save(s, ids["line"], str(tmp_path / "l.png"))
        return
    figure.save(s, ids["line"], str(tmp_path / "l.png"))
    assert (tmp_path / "l.png").read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    monkeypatch.setitem(sys.modules, "cairosvg", None)       # as if not installed
    with pytest.raises(RuntimeError, match="pip install cairosvg"):
        figure.save(s, ids["line"], str(tmp_path / "l2.pdf"))


def run_cli(*args):
    return subprocess.run([sys.executable, "-m", "tropcurves.figure", *args], cwd=ROOT,
                          capture_output=True, text=True)


def test_command_line(session, tmp_path):
    s, ids = session
    ws = tmp_path / "ws.json"
    ws.write_text(s.save(), encoding="utf-8")
    # one type by name, to a file
    out = tmp_path / "w2.svg"
    r = run_cli(str(ws), "--node", "weight two", "-o", str(out))
    assert r.returncode == 0, r.stderr
    assert out.read_text(encoding="utf-8") == figure.svg(s, ids["weight two"])
    # by id, with options
    r = run_cli(str(ws), "--node", ids["line"], "--no-subdivision", "--names", "-o", str(tmp_path / "l.svg"))
    assert r.returncode == 0, r.stderr
    assert (tmp_path / "l.svg").read_text(encoding="utf-8") == \
        figure.svg(s, ids["line"], subdivision=False, names=True)
    # every type, into a folder
    r = run_cli(str(ws), "--all", "-o", str(tmp_path / "figs"))
    assert r.returncode == 0, r.stderr
    assert sorted(p.name for p in (tmp_path / "figs").iterdir()) == \
        ["caterpillar_square.svg", "line.svg", "weight-two.svg"]
    # mistakes are explained
    r = run_cli(str(ws), "-o", str(tmp_path / "x.svg"))
    assert r.returncode != 0 and "--node or --all" in r.stderr
    r = run_cli(str(ws), "--node", "nope", "-o", str(tmp_path / "x.svg"))
    assert r.returncode != 0 and "no type with id or name" in r.stderr
    r = run_cli(str(ws), "--all", "-o", str(tmp_path / "x.svg"))
    assert r.returncode != 0 and "give a folder" in r.stderr
