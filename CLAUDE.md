# Working on this repository

A browser tool for combinatorial types of rational plane tropical curves:
Python core in `tropcurves/` (exact arithmetic, no SageMath), run in the
browser by Pyodide; the UI is `web/` (plain HTML/CSS/JS, no build step),
served by GitHub Pages at https://urielsinichkin.github.io/Tropcurvesvisualiser/web/.
`docs/DESIGN.md` is the design record -- keep it current with each change.
A second page, `moduli/` (the moduli map: a walk across walls for one type), loads `web/app.js` in
library mode (`window.TROP_LIBRARY_MODE`) for Python, drawing, export and help,
and links `web/styles.css` at the same `?v=` (a test checks).
The `polyhedron/` and `bridges/` pages work the same way; `bridges/search.js` is
the one piece of mathematics in JavaScript (a fast search whose proposals
`tropcurves/bridges.py` checks exactly; its tests run it in node).

## Conventions

- Always merge finished work into `master` (a `--no-ff` merge commit named
  "Merge branch '<branch>': <what it brings>") and push `master`, as well as
  the working branch.
- Tests: `python3 -m pytest -q`. A new module in `tropcurves/` must also be
  listed in `PKG_FILES` in `web/app.js` (a test checks this).
- Bump `APP_VERSION` in `web/app.js` on every change to the web app, and
  whenever `styles.css` changes bump the `styles.css?v=` number in
  `web/index.html` and every page's `index.html` and `STYLES_VERSION` in `web/app.js` (a test checks they
  match; app.js uses it to repair stale cached copies of index.html).
- Reuse the shared UI pieces rather than building new ones:
  - **reordering any list: drag and drop with `makeSortable` / `sortGrip` /
    `moveInArray`** -- never up/down arrow buttons;
  - picking an edge/vertex/marking on a picture: `mountPicker` / `pickFrame`;
  - zoomable pictures: `makeZoomable`;
  - dialogs listing types: `typeTreeOrder` + `foldableTypeTree`;
  - loading a workspace file: `offerImport` (asks add or replace).
- `tropcurves/figure.py` draws types from Python as the app does (other
  repositories call it: keep its API stable). A change to `drawCurve`,
  `drawSubdivision`, `placeLabels` or the light theme is mirrored there.
- Documentation: `web/help.html` is the user guide and `web/help-tips.js` the
  in-app "?" help (one entry per panel and dialog, each linking to a guide
  section). A new or changed feature updates both; a new dialog passes its
  help key to `dialogHead(helpKey, ...)` (or calls `attachDialogHelp`), a new
  panel adds its "?" in `wirePanelHelp`. Tests check keys and anchors match.
- Every UI change has to work with a mouse, touch (phone, iPad) and the iPad
  Pencil; check it headless in Chromium with Playwright (CDP touch events for
  touch, `Input.dispatchMouseEvent` with `pointerType: "pen"` for the pen).
