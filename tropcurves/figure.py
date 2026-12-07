"""Figures of types, from Python: the app's picture as an SVG (or PNG, PDF, TikZ).

The web app draws a type in ``web/app.js`` (``drawCurve``, ``drawSubdivision``).
This module draws the same picture without a browser, from the same data
(``Session.render(node_id)``), in the app's light theme -- figures go on white
paper. Pure Python, no dependencies (it also runs under Pyodide); PNG and PDF
need the optional ``cairosvg`` (``pip install "tropcurves[figures]"``).

Stable interface (other repositories call it; if it must change, the old names
keep working)::

    from tropcurves.api import Session
    from tropcurves import figure

    s = Session()
    n = s.add_preset("caterpillar_square")
    figure.save(s, n["id"], "caterpillar.svg")          # or .png / .pdf
    text = figure.svg(s, n["id"], subdivision=False)    # the SVG as a string
    tex = figure.tikz(s, n["id"])                       # a tikzpicture

Options (all keyword-only, the same for ``svg``, ``save`` and ``tikz``):

* ``subdivision=True`` -- the dual subdivision beside the curve;
* ``labels=True``      -- weight labels ("(w2)") on edges of weight > 1;
* ``names=False``      -- also the edge, end and marking names;
* ``title=True``       -- the type's name above the picture;
* ``wide_even=False``  -- edges of even weight drawn wider (the app's
  "Draw even edges wider" display setting).

Command line (a workspace file as written by ``Session.save()`` or the app's
Export)::

    python3 -m tropcurves.figure workspace.json --node "my type" -o fig.svg
    python3 -m tropcurves.figure workspace.json --all -o figures/

Output is deterministic: the same type gives byte-for-byte the same SVG
(coordinates rounded, elements in a fixed order).

A change to the app's drawing style should be mirrored here (see
docs/DESIGN.md, "Figures from Python").
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from typing import Any, Dict, List, Optional, Sequence, Tuple

__all__ = ["svg", "save", "tikz", "render_svg", "main", "THEME"]

# ---------------------------------------------------------------------------
# the app's light theme (web/styles.css, :root) and picture geometry (app.js)
# ---------------------------------------------------------------------------
THEME = {
    "panel": "#ffffff", "ink": "#1c1c1e", "muted": "#7a7a80", "line": "#e2e2df",
    "accent": "#2f6f4f", "warn": "#b8860b",
}
# SUB_FILL in app.js: color-mix(in srgb, X p%, transparent) = X at opacity p
SUB_FILL = {
    "vertex": ("#2f6f4f", 0.16),
    "marked": ("#8e5bd8", 0.34),
    "crossing": ("#b8860b", 0.28),
}
VBW, VBH, PAD = 600, 400, 30          # one panel, as the app's viewBox
MARK_UNIT_R = 5
FONT_SIZE = 13
FONT_FAMILY = "Helvetica, Arial, sans-serif"
LBL_PAD, LBL_EDGE = 2, 3
GAP = 24                              # between the curve and the subdivision
TITLE_H = 34                          # the band above the panels holding the title
TITLE_SIZE = 16

# Helvetica advance widths (1/1000 em), codes 32..126 (as PDF_W.F1 in app.js),
# to measure labels the way a browser would, without one
_HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556,
         556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722,
         722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
         667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
         556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
         500, 334, 260, 334, 584]


def _text_width(s: str, size: float = FONT_SIZE) -> float:
    t = 0
    for ch in s:
        c = ord(ch)
        t += _HELV[c - 32] if 32 <= c <= 126 else 556
    return t * size / 1000.0


def _num(x: float) -> str:
    """A coordinate, rounded to 2 decimals, written the same way every time."""
    s = f"{x:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _esc(s: str) -> str:
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;"))


def _color(c: Optional[str]) -> str:
    """An edge's colour as the app draws it ("" means the default, the ink)."""
    if not c:
        return THEME["ink"]
    m = re.fullmatch(r"var\(--([a-z-]+)\)", c.strip())
    if m and m.group(1) in THEME:
        return THEME[m.group(1)]
    return c


# ---------------------------------------------------------------------------
# geometry shared by the SVG and TikZ writers: one panel, in viewBox units
# ---------------------------------------------------------------------------
class _Transform:
    """fitTransform in app.js: the points' box fitted into the panel, y up."""

    def __init__(self, points: Sequence[Sequence[float]]):
        self.empty = not points
        if self.empty:
            self.s, self.minx, self.miny, self.ox, self.oy = 1.0, 0.0, 0.0, 0.0, 0.0
            return
        xs = [p[0] for p in points]
        ys = [p[1] for p in points]
        self.minx, maxx, self.miny, maxy = min(xs), max(xs), min(ys), max(ys)
        spanx, spany = max(maxx - self.minx, 1e-9), max(maxy - self.miny, 1e-9)
        self.s = min((VBW - 2 * PAD) / spanx, (VBH - 2 * PAD) / spany)
        self.ox, self.oy = (VBW - self.s * spanx) / 2, (VBH - self.s * spany) / 2

    def __call__(self, p) -> Tuple[float, float]:
        if self.empty:
            return (VBW / 2, VBH / 2)
        return (self.ox + (p[0] - self.minx) * self.s, VBH - (self.oy + (p[1] - self.miny) * self.s))


def _curve_items(data: Dict[str, Any], labels: bool, names: bool, wide_even: bool) -> List[tuple]:
    """drawCurve: the curve panel as a list of drawing items, in drawing order:
    ("line", a, b, colour, width, attrs), ("disc", p, r, fill, stroke, sw, attrs),
    ("text", p, text, colour, size, attrs)."""
    c = data["curve"]
    pts: List[Sequence[float]] = []
    for e in c["edges"]:
        pts.append(e["from"])
        pts.append(e["to"])
    for v in c["vertices"]:
        pts.append((v["x"], v["y"]))
    T = _Transform(pts)
    items: List[tuple] = []
    segments, discs, wanted = [], [], []
    for e in c["edges"]:
        a, b = T(e["from"]), T(e["to"])
        col = _color(e.get("color"))
        width = 3 if e["kind"] == "bounded" else 2
        if wide_even and e.get("weight", 1) % 2 == 0:
            width += 4
        items.append(("line", a, b, col, width, {"data-edge": e["id"], "data-kind": e["kind"]}))
        segments.append((a, b, width / 2))
        parts = []
        if names and e.get("name"):
            parts.append(e["name"])
        if labels and e.get("weight", 1) > 1:
            parts.append(f"(w{e['weight']})")
        if parts:
            wanted.append({"text": " ".join(parts), "color": col, "kind": "edge", "a": a, "b": b,
                           "key": "e:" + e["id"]})
    # markings: fanned out where several sit at one point, tied to it by a line
    at_point: Dict[str, list] = {}
    order: List[str] = []
    for m in c["markings"]:
        p = T(m["at"])
        k = f"{round(p[0])},{round(p[1])}"
        if k not in at_point:
            at_point[k] = []
            order.append(k)
        at_point[k].append((m, p))
    mark_at: Dict[str, Tuple[float, float]] = {}
    for k in order:
        lst = at_point[k]
        for i, (m, p) in enumerate(lst):
            if len(lst) == 1:
                mark_at[m["id"]] = p
                continue
            ang = -math.pi / 2 + 2 * math.pi * i / len(lst)
            r = max(MARK_UNIT_R * max(1, (x.get("valence") or 3) - 2) for x, _ in lst)
            d = (r + 4) / min(1, math.sin(math.pi / len(lst))) + 3
            q = (p[0] + d * math.cos(ang), p[1] + d * math.sin(ang))
            mark_at[m["id"]] = q
            items.append(("line", p, q, THEME["muted"], 1.5, {}))
    for m in c["markings"]:
        p = mark_at[m["id"]]
        col = _color(m.get("color"))
        r = MARK_UNIT_R * max(1, (m.get("valence") or 3) - 2)
        items.append(("disc", p, r, col, THEME["panel"], 1.5, {"data-marking": m["id"]}))
        discs.append((p, r))
        if names and m.get("name"):
            wanted.append({"text": m["name"], "color": col, "kind": "mark", "p": p, "r": r,
                           "key": "m:" + m["id"]})
    items.extend(_place_labels(wanted, segments, discs))
    return items


# --- label placement: placeLabels in app.js ---------------------------------
def _label_rect(at, box):
    return (at[0] - box[0] / 2 - LBL_PAD, at[1] - box[1] / 2 - LBL_PAD, box[0] + 2 * LBL_PAD, box[1] + 2 * LBL_PAD)


def _inside(r) -> bool:
    return r[0] >= LBL_EDGE and r[1] >= LBL_EDGE and r[0] + r[2] <= VBW - LBL_EDGE and r[1] + r[3] <= VBH - LBL_EDGE


def _overlap(a, b) -> bool:
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]


def _hits_disc(r, d) -> bool:
    (px, py), rad = d
    nx = max(r[0], min(px, r[0] + r[2]))
    ny = max(r[1], min(py, r[1] + r[3]))
    return (px - nx) ** 2 + (py - ny) ** 2 < (rad + 1) ** 2


def _in_rect(p, R) -> bool:
    return R[0] <= p[0] <= R[0] + R[2] and R[1] <= p[1] <= R[1] + R[3]


def _cross(p1, p2, q1, q2) -> bool:
    def side(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2 = side(q1, q2, p1), side(q1, q2, p2)
    d3, d4 = side(p1, p2, q1), side(p1, p2, q2)
    return ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0))


def _hits_segment(r, seg) -> bool:
    a, b, half = seg
    pad = half + 1
    R = (r[0] - pad, r[1] - pad, r[2] + 2 * pad, r[3] + 2 * pad)
    x2, y2 = R[0] + R[2], R[1] + R[3]
    if _in_rect(a, R) or _in_rect(b, R):
        return True
    return (_cross(a, b, (R[0], R[1]), (x2, R[1])) or _cross(a, b, (x2, R[1]), (x2, y2))
            or _cross(a, b, (x2, y2), (R[0], y2)) or _cross(a, b, (R[0], y2), (R[0], R[1])))


def _penalty(rect, segments, discs, placed) -> int:
    n = 0 if _inside(rect) else 1
    n += sum(1 for s in segments if _hits_segment(rect, s))
    n += sum(1 for d in discs if _hits_disc(rect, d))
    n += sum(1 for p in placed if _overlap(rect, p))
    return n


def _edge_spots(req, box):
    ax, ay = req["a"]
    dx, dy = req["b"][0] - ax, req["b"][1] - ay
    ln = math.hypot(dx, dy) or 1
    nx, ny = -dy / ln, dx / ln
    out = []
    for gap in (5, 13, 22, 32):
        off = box[1] / 2 + gap
        for t in (0.5, 0.38, 0.62, 0.26, 0.74, 0.14, 0.86):
            for side in (1, -1):
                out.append((ax + dx * t + nx * off * side, ay + dy * t + ny * off * side))
    return out


def _mark_spots(req, box):
    out = []
    for gap in (6, 14, 24, 36):
        for d in ((1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1)):
            n = math.hypot(*d)
            ux, uy = d[0] / n, d[1] / n
            reach = req["r"] + gap + (abs(ux) * box[0] + abs(uy) * box[1]) / 2
            out.append((req["p"][0] + ux * reach, req["p"][1] + uy * reach))
    return out


def _place_labels(wanted, segments, discs) -> List[tuple]:
    placed, out = [], []
    for req in wanted:
        box = (_text_width(req["text"]), FONT_SIZE)
        spots = _edge_spots(req, box) if req["kind"] == "edge" else _mark_spots(req, box)
        best, best_score = None, None
        for at in spots:
            rect = _label_rect(at, box)
            score = _penalty(rect, segments, discs, placed)
            if best_score is None or score < best_score:
                best, best_score = (at, rect), score
            if score == 0:
                break
        placed.append(best[1])
        out.append(("text", best[0], req["text"], req["color"], FONT_SIZE, {"data-label": req["key"]}))
    return out


def _subdivision_items(data: Dict[str, Any]) -> List[tuple]:
    """drawSubdivision: lattice, cells, dual sides in their edges' colours,
    lattice points."""
    sub = data["subdivision"]
    cells = sub["cells"]
    pts = [v for cell in cells for v in cell]
    if data.get("newton"):
        pts.extend(data["newton"])
    T = _Transform(pts)
    items: List[tuple] = []
    # the lattice as graph paper over the whole panel (drawLattice)
    if not T.empty and T.s > 0:
        x_lo, x_hi = T.minx + (0 - T.ox) / T.s, T.minx + (VBW - T.ox) / T.s
        y_lo, y_hi = T.miny + (0 - T.oy) / T.s, T.miny + (VBH - T.oy) / T.s
        x0, x1, y0, y1 = math.ceil(x_lo), math.floor(x_hi), math.ceil(y_lo), math.floor(y_hi)
        if x1 - x0 <= 80 and y1 - y0 <= 80:
            for x in range(x0, x1 + 1):
                items.append(("line", T((x, y_lo)), T((x, y_hi)), THEME["line"], 1, {"class": "lattice"}))
            for y in range(y0, y1 + 1):
                items.append(("line", T((x_lo, y)), T((x_hi, y)), THEME["line"], 1, {"class": "lattice"}))
            for x in range(x0, x1 + 1):
                for y in range(y0, y1 + 1):
                    items.append(("dot", T((x, y)), 1.4, THEME["muted"], 0.55))
    owners = sub.get("cell_vertices")
    marked = sub.get("marked") or []
    for i, cell in enumerate(cells):
        if owners is not None:
            crossing = owners[i] is None
        else:
            crossing = len(cell) == 4 and (cell[0][0] + cell[2][0] == cell[1][0] + cell[3][0]
                                           and cell[0][1] + cell[2][1] == cell[1][1] + cell[3][1])
        kind = "marked" if i < len(marked) and marked[i] else "crossing" if crossing else "vertex"
        fill, op = SUB_FILL[kind]
        items.append(("poly", [T(v) for v in cell], fill, op, THEME["ink"], 1.5, {"data-kind": kind}))
    colour = {e["id"]: _color(e.get("color")) for e in data["curve"]["edges"]}
    for s in sub.get("edges") or []:
        if s["edge"] not in colour:
            continue
        items.append(("line", T(s["a"]), T(s["b"]), colour[s["edge"]], 2,
                      {"stroke-linecap": "round", "data-edge": s["edge"]}))
    seen = set()
    for cell in cells:
        for v in cell:
            k = tuple(v)
            if k in seen:
                continue
            seen.add(k)
            items.append(("dot", T(v), 3, THEME["ink"], None))
    return items


def _layout(session, node_id, subdivision, labels, names, title, wide_even):
    """The panels (offset, items) and the whole picture's size."""
    data = session.render(node_id)
    top = TITLE_H if title else 0
    panels = [((0, top), _curve_items(data, labels, names, wide_even))]
    note = None
    if subdivision:
        if data.get("subdivision"):
            panels.append(((VBW + GAP, top), _subdivision_items(data)))
        else:
            note = ((VBW + GAP, top), data.get("subdivision_error") or "no subdivision")
    width = VBW + (VBW + GAP if subdivision else 0)
    return data, panels, note, width, top + VBH


# ---------------------------------------------------------------------------
# SVG
# ---------------------------------------------------------------------------
def _attrs(extra: Dict[str, Any]) -> str:
    return "".join(f' {k}="{_esc(v)}"' for k, v in extra.items())


def _svg_item(it, dx: float, dy: float) -> str:
    kind = it[0]
    if kind == "line":
        _, a, b, col, w, extra = it
        return (f'<line x1="{_num(a[0] + dx)}" y1="{_num(a[1] + dy)}" x2="{_num(b[0] + dx)}" '
                f'y2="{_num(b[1] + dy)}" stroke="{_esc(col)}" stroke-width="{_num(w)}"{_attrs(extra)}/>')
    if kind == "disc":
        _, p, r, fill, stroke, sw, extra = it
        return (f'<circle cx="{_num(p[0] + dx)}" cy="{_num(p[1] + dy)}" r="{_num(r)}" fill="{_esc(fill)}" '
                f'stroke="{_esc(stroke)}" stroke-width="{_num(sw)}"{_attrs(extra)}/>')
    if kind == "dot":
        _, p, r, fill, op = it
        o = f' opacity="{_num(op)}"' if op is not None else ""
        return f'<circle cx="{_num(p[0] + dx)}" cy="{_num(p[1] + dy)}" r="{_num(r)}" fill="{_esc(fill)}"{o}/>'
    if kind == "poly":
        _, ps, fill, op, stroke, sw, extra = it
        pts = " ".join(f"{_num(x + dx)},{_num(y + dy)}" for x, y in ps)
        return (f'<polygon points="{pts}" fill="{_esc(fill)}" fill-opacity="{_num(op)}" stroke="{_esc(stroke)}" '
                f'stroke-width="{_num(sw)}" stroke-linejoin="round"{_attrs(extra)}/>')
    if kind == "text":
        _, p, s, col, size, extra = it
        # vertically centred on p (the app's dominant-baseline: middle), written
        # as a baseline shift, which every SVG renderer reads the same way
        return (f'<text x="{_num(p[0] + dx)}" y="{_num(p[1] + dy + 0.35 * size)}" font-size="{_num(size)}" '
                f'fill="{_esc(col)}" text-anchor="middle"{_attrs(extra)}>{_esc(s)}</text>')
    raise ValueError(kind)


def svg(session, node_id: str, *, subdivision: bool = True, labels: bool = True, names: bool = False,
        title: bool = True, wide_even: bool = False) -> str:
    """The type ``node_id`` of ``session`` as the app draws it, as an SVG document."""
    data, panels, note, width, height = _layout(session, node_id, subdivision, labels, names, title, wide_even)
    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}" font-family="{FONT_FAMILY}">',
        f'<title>{_esc(data.get("name") or node_id)}</title>',
        f'<rect x="0" y="0" width="{width}" height="{height}" fill="{THEME["panel"]}"/>',
    ]
    if title:
        out.append(f'<text x="{_num(PAD)}" y="{_num(TITLE_H - 10)}" font-size="{TITLE_SIZE}" font-weight="bold" '
                   f'fill="{THEME["ink"]}" text-anchor="start">{_esc(data.get("name") or "")}</text>')
    names_ = ["curve", "subdivision"]
    for k, ((dx, dy), items) in enumerate(panels):
        out.append(f'<g class="{names_[k]}">')
        out.extend(_svg_item(it, dx, dy) for it in items)
        out.append("</g>")
    if note:
        (dx, dy), msg = note
        out.append(f'<text x="{_num(dx + VBW / 2)}" y="{_num(dy + VBH / 2)}" font-size="{FONT_SIZE}" '
                   f'fill="{THEME["muted"]}" text-anchor="middle">{_esc(msg)}</text>')
    out.append("</svg>")
    return "\n".join(out) + "\n"


render_svg = svg     # an alias, kept stable


def save(session, node_id: str, path: str, *, scale: float = 2.0, **options) -> str:
    """Write the figure to ``path``: ``.svg`` as is; ``.png`` or ``.pdf`` through
    ``cairosvg`` (optional: ``pip install "tropcurves[figures]"``); ``.tex`` as
    TikZ. ``scale`` multiplies a PNG's pixel size (2: sharp on screens).
    The other options are those of :func:`svg`. Returns the path."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".svg":
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(svg(session, node_id, **options))
    elif ext in (".png", ".pdf"):
        try:
            import cairosvg  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                f"writing {ext} needs cairosvg, which is not installed: "
                'pip install cairosvg   (or: pip install "tropcurves[figures]"); '
                "or save as .svg") from exc
        data = svg(session, node_id, **options).encode("utf-8")
        if ext == ".png":
            cairosvg.svg2png(bytestring=data, write_to=path, scale=scale)
        else:
            cairosvg.svg2pdf(bytestring=data, write_to=path)
    elif ext == ".tex":
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(tikz(session, node_id, **options))
    else:
        raise ValueError(f"unknown figure format {ext or '(none)'!r}: use .svg, .png, .pdf or .tex")
    return path


# ---------------------------------------------------------------------------
# TikZ
# ---------------------------------------------------------------------------
_TEX_SPECIAL = {"\\": r"\textbackslash{}", "{": r"\{", "}": r"\}", "$": r"\$", "&": r"\&", "#": r"\#",
                "%": r"\%", "_": r"\_", "^": r"\^{}", "~": r"\~{}"}


def _tex(s: str) -> str:
    return "".join(_TEX_SPECIAL.get(ch, ch) for ch in s)


def tikz(session, node_id: str, *, subdivision: bool = True, labels: bool = True, names: bool = False,
         title: bool = True, wide_even: bool = False, width_cm: Optional[float] = None) -> str:
    """The same picture as a ``tikzpicture`` (needs only ``\\usepackage{tikz}``).
    One panel is 10 cm wide unless ``width_cm`` (the whole picture's width) says otherwise."""
    data, panels, note, width, height = _layout(session, node_id, subdivision, labels, names, title, wide_even)
    unit = (width_cm / width) if width_cm else 10.0 / VBW          # cm per viewBox unit
    pt = unit / 2.54 * 72.27                                       # pt per viewBox unit
    colours: Dict[str, str] = {}

    def col(c: str) -> str:
        c = c.lower()
        if not re.fullmatch(r"#[0-9a-f]{6}", c):
            return c                        # a colour name (red, blue, ...) TikZ knows
        if c not in colours:
            colours[c] = f"tropfig{len(colours)}"
        return colours[c]

    def P(x, y):
        return f"({_num(x * unit)},{_num(-y * unit)})"

    body: List[str] = []
    if title:
        body.append(f"\\node[anchor=base west,font=\\bfseries,text={col(THEME['ink'])}] at {P(PAD, TITLE_H - 10)} "
                    f"{{{_tex(data.get('name') or '')}}};")
    for (dx, dy), items in panels:
        for it in items:
            k = it[0]
            if k == "line":
                _, a, b, c, w, extra = it
                cap = ",line cap=round" if extra.get("stroke-linecap") == "round" else ""
                body.append(f"\\draw[{col(c)},line width={_num(w * pt)}pt{cap}] "
                            f"{P(a[0] + dx, a[1] + dy)} -- {P(b[0] + dx, b[1] + dy)};")
            elif k == "disc":
                _, p, r, fill, stroke, sw, _e = it
                body.append(f"\\filldraw[fill={col(fill)},draw={col(stroke)},line width={_num(sw * pt)}pt] "
                            f"{P(p[0] + dx, p[1] + dy)} circle ({_num(r * unit)});")
            elif k == "dot":
                _, p, r, fill, op = it
                o = f",opacity={_num(op)}" if op is not None else ""
                body.append(f"\\fill[{col(fill)}{o}] {P(p[0] + dx, p[1] + dy)} circle ({_num(r * unit)});")
            elif k == "poly":
                _, ps, fill, op, stroke, sw, _e = it
                path = " -- ".join(P(x + dx, y + dy) for x, y in ps)
                body.append(f"\\filldraw[fill={col(fill)},fill opacity={_num(op)},draw={col(stroke)},"
                            f"line width={_num(sw * pt)}pt,line join=round] {path} -- cycle;")
            elif k == "text":
                _, p, s, c, size, _e = it
                body.append(f"\\node[text={col(c)},font=\\scriptsize,inner sep=0pt] at {P(p[0] + dx, p[1] + dy)} "
                            f"{{{_tex(s)}}};")
    if note:
        (dx, dy), msg = note
        body.append(f"\\node[text={col(THEME['muted'])},font=\\scriptsize] at {P(dx + VBW / 2, dy + VBH / 2)} "
                    f"{{{_tex(msg)}}};")
    head = [f"% {data.get('name') or node_id} -- drawn by tropcurves.figure",
            "\\begin{tikzpicture}"]
    head += [f"\\definecolor{{{n}}}{{HTML}}{{{c.lstrip('#').upper()}}}" for c, n in colours.items()]
    head.append(f"\\useasboundingbox {P(0, 0)} rectangle {P(width, height)};")
    return "\n".join(head + body + ["\\end{tikzpicture}"]) + "\n"


# ---------------------------------------------------------------------------
# command line
# ---------------------------------------------------------------------------
def _slug(s: str) -> str:
    s = re.sub(r"[^A-Za-z0-9._-]+", "-", s).strip("-.")
    return s or "type"


def _find(session, key: str) -> str:
    nodes = session.list_nodes()
    if any(n["id"] == key for n in nodes):
        return key
    hits = [n["id"] for n in nodes if n["name"] == key]
    if len(hits) == 1:
        return hits[0]
    if not hits:
        raise SystemExit(f"no type with id or name {key!r} (types: "
                         + ", ".join(repr(n["name"] or n["id"]) for n in nodes) + ")")
    raise SystemExit(f"several types are named {key!r}; give one of their ids: {', '.join(hits)}")


def main(argv: Optional[Sequence[str]] = None) -> int:
    from .api import Session
    ap = argparse.ArgumentParser(
        prog="python3 -m tropcurves.figure",
        description="Draw types of a workspace file (Session.save() or the app's Export) as figures.")
    ap.add_argument("workspace", help="the workspace JSON file")
    ap.add_argument("--node", action="append", default=[], metavar="NAME_OR_ID",
                    help="a type to draw, by id or name (repeatable)")
    ap.add_argument("--all", action="store_true", help="draw every type")
    ap.add_argument("--no-subdivision", action="store_true", help="the curve only")
    ap.add_argument("--names", action="store_true", help="edge, end and marking names")
    ap.add_argument("--no-labels", action="store_true", help="no weight labels")
    ap.add_argument("--no-title", action="store_true", help="no title")
    ap.add_argument("--wide-even", action="store_true", help="edges of even weight drawn wider")
    ap.add_argument("--format", choices=["svg", "png", "pdf", "tex"], default="svg",
                    help="the format of files written into a folder (default svg)")
    ap.add_argument("-o", "--output", required=True,
                    help="a file (.svg, .png, .pdf, .tex) for one type, or a folder")
    a = ap.parse_args(argv)
    s = Session()
    with open(a.workspace, encoding="utf-8") as f:
        s.load(f.read())
    nodes = s.list_nodes()
    if a.all:
        ids = [n["id"] for n in nodes]
    elif a.node:
        ids = [_find(s, k) for k in a.node]
    elif len(nodes) == 1:
        ids = [nodes[0]["id"]]
    else:
        ap.error(f"the workspace has {len(nodes)} types: choose with --node or --all")
    opts = dict(subdivision=not a.no_subdivision, labels=not a.no_labels, names=a.names,
                title=not a.no_title, wide_even=a.wide_even)
    out = a.output
    to_folder = os.path.isdir(out) or out.endswith(("/", os.sep)) or not os.path.splitext(out)[1]
    if not to_folder:
        if len(ids) != 1:
            ap.error(f"{len(ids)} types to draw: give a folder as -o")
        print(save(s, ids[0], out, **opts))
        return 0
    os.makedirs(out, exist_ok=True)
    name_of = {n["id"]: n["name"] for n in nodes}
    slugs = [_slug(name_of.get(i) or i) for i in ids]
    for i, sl in zip(ids, slugs):
        if slugs.count(sl) > 1:
            sl = f"{sl}-{_slug(i)}"
        print(save(s, i, os.path.join(out, f"{sl}.{a.format}"), **opts))
    return 0


if __name__ == "__main__":
    sys.exit(main())
