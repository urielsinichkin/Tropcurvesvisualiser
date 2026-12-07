# Tropical Curves Visualiser

A tool for working with **combinatorial types of rational (genus 0) plane
parametrized tropical curves**: input them, view their dual subdivision, edit
their slopes/markings/labels/colors, and derive new types by contracting edges
or resolving vertices — with edits propagating through the derivation tree.

The finished tool runs in the browser (Python core via Pyodide, responsive
SVG UI). This repository currently contains the **pure-Python core library**.

- Design of record: [`docs/DESIGN.md`](docs/DESIGN.md)
- Deferred features / decisions: [`docs/POSTPONED.md`](docs/POSTPONED.md)

## Core library (`tropcurves`)

Pure Python, exact integer arithmetic, no third-party runtime dependencies.

```python
from tropcurves import builders, newton_polygon, apply_two_ends_edit
from tropcurves.geometry import Vec2

c = builders.caterpillar_square()   # 4 ends, one bounded edge (dual: unit square)
print(c.edges["e"].vec)             # Vec2(1, 1) — solved by balancing
print(newton_polygon(c))            # the unit square, CCW from the origin

# Change one end's slope; a dependent end absorbs it to stay balanced:
apply_two_ends_edit(c, "a", Vec2(-2, -1), dependent_end_id="c")
```

## Figures from Python (`tropcurves.figure`)

Draw a type the way the app draws it -- the curve (edge colours, weight labels,
markings) and its dual subdivision beside it, light theme -- as an SVG, in one
call. Pure Python, no dependencies; PNG and PDF need the optional `cairosvg`
(`pip install "tropcurves[figures]"`).

```python
from tropcurves.api import Session
from tropcurves import figure

s = Session()
n = s.add_preset("caterpillar_square")
figure.save(s, n["id"], "caterpillar.svg")
```

API (a stable interface: if it ever changes, the old names keep working and the
change is noted here):

- `figure.svg(session, node_id, *, subdivision=True, labels=True, names=False, title=True, wide_even=False) -> str`
  -- the SVG document. `subdivision`: the dual subdivision beside the curve;
  `labels`: weight labels such as `(w2)` on edges of weight > 1; `names`: also
  the edge, end and marking names; `title`: the type's name above;
  `wide_even`: edges of even weight drawn wider (the app's display setting).
- `figure.save(session, node_id, path, *, scale=2.0, **options) -> str` -- writes
  `.svg`; `.png` (`scale` times the pixel size) or `.pdf` through `cairosvg`
  (an error says what to install if it is missing); `.tex` as TikZ. Returns the path.
- `figure.tikz(session, node_id, *, subdivision=True, labels=True, names=False, title=True, wide_even=False, width_cm=None) -> str`
  -- the same picture as a `tikzpicture` (needs only `\usepackage{tikz}`); one
  panel is 10 cm wide unless `width_cm` sets the whole width.

Command line, for a workspace file written by `Session.save()` or the app's Export:

```bash
python3 -m tropcurves.figure workspace.json --node "my type" -o my-type.svg
python3 -m tropcurves.figure workspace.json --node t3 --node t7 -o figures/
python3 -m tropcurves.figure workspace.json --all --format png -o figures/
```

`--node` takes a type's id or name (repeatable); `--all` draws every type; with
neither, a workspace of one type draws it. `-o` is a file (`.svg`, `.png`, `.pdf`,
`.tex`) for one type or a folder (files named after the types, in `--format`,
default `svg`). Options: `--no-subdivision`, `--names`, `--no-labels`,
`--no-title`, `--wide-even`.

The output is deterministic -- the same type gives byte-for-byte the same file --
so figures committed to git change only when the curve does.

## Web app

A browser UI lives in `web/` and runs the Python core in your browser via
Pyodide (no server, no install). Run it locally by serving the **repository
root** and opening the `web/` page:

```bash
python3 -m http.server 8000        # from the repo root
# then open http://localhost:8000/web/index.html
```

It loads the Pyodide runtime from a CDN on first visit, then reads the
`tropcurves` package straight from this repo. Your workspace autosaves in the
browser (localStorage); use **Export/Import** to move it between devices.

To publish it, enable GitHub Pages for this repository (served from the repo
root); the app is then at `…/web/index.html`. A second page, the moduli map
(`…/moduli/`), walks the curve of one drawn type through its moduli space (the map
ev × ft to (ℝ²)^k × M₀,₅), across walls; open it from the app's **Moduli map…** button.
A third, **Bridges & broccoli** (`…/bridges/`, from the **Bridges & broccoli…**
button), lists the genus-1 real tropical curves (with a conjugation) of a chosen
degree through thin and fat points you place.

### Deploying a change to the web app

Browsers cache these files aggressively, and a stale script paired with a fresh
`index.html` silently breaks newly added controls.

`app.js` handles itself: the loader at the bottom of `index.html` fetches it
(and `help-tips.js`, and the Python package) with `cache: "no-cache"`, so the
browser revalidates each file on every load — a changed file arrives at once,
**even if `index.html` itself was served from cache**, and an unchanged one
costs a `304 Not Modified` with no body instead of a download. A fixed `?v=N`
would live *inside* `index.html`, so a cached page would keep asking for the
old script forever and never learn a new version exists.

When you deploy a change under `web/`, bump:

- `APP_VERSION` at the top of `web/app.js` (shown in the top bar, so you can
  confirm what's loaded), and
- the `?v=N` on the `<link rel="stylesheet">` tag, if you changed `styles.css`.

If the top-bar version is lower than expected, the browser is still on a cached
`index.html`; it will refresh on its own shortly, or you can force it by loading
the page with a throwaway query such as `?x=1`.

## Development

```bash
pip install -e ".[dev]"
pytest
```
