"use strict";

// ---------------------------------------------------------------------------
// Pyodide bootstrap
// ---------------------------------------------------------------------------
const PKG_FILES = [
  "geometry.py", "curve.py", "balancing.py", "newton.py", "layout.py",
  "subdivision.py", "subdivision_import.py", "operations.py", "workspace.py",
  "refined.py", "evaluation.py", "moduli.py", "polyhedron.py", "bridges.py", "families.py", "figure.py", "schema.py", "builders.py", "api.py", "__init__.py",
];
// The moduli page (moduli/) loads this file too, for its drawing, export and
// help code: there it only defines things and does not start the main app.
const LIBRARY_MODE = !!window.TROP_LIBRARY_MODE;
// Bump on each deploy. Shown in the top bar, so the loaded build is verifiable
// at a glance. (index.html revalidates this file on every load, so no ?v=
// bump is needed for it -- only styles.css still uses a manual one.)
const APP_VERSION = "91";
// Must match the styles.css?v= in index.html (a test checks).
const STYLES_VERSION = "65";

// index.html can be a stale cached copy -- phones restore old tabs from cache
// -- naming an old styles.css?v= and predating newer scripts and buttons.
// app.js itself is always fresh (index.html revalidates it on every load), so it
// brings the rest up to date: the current stylesheet, the help text, and the
// top bar's Help button.
function ensureFreshPage() {
  const link = [...document.querySelectorAll('link[rel="stylesheet"]')]
    .find(l => /(^|\/)styles\.css/.test(l.getAttribute("href") || ""));
  const v = link && ((link.getAttribute("href").match(/[?&]v=(\d+)/) || [])[1]);
  if (v !== STYLES_VERSION) {
    const fresh = document.createElement("link");
    fresh.rel = "stylesheet";
    fresh.href = "styles.css?v=" + STYLES_VERSION;
    document.head.appendChild(fresh);
  }
  if (typeof HELP === "undefined" && !document.querySelector('script[src^="help-tips.js"]')) {
    const sc = document.createElement("script");
    sc.src = "help-tips.js?t=" + Math.floor(Date.now() / 60000);
    document.head.appendChild(sc);
  }
  if (!document.getElementById("btn-github")) {
    const drive = document.getElementById("btn-drive") || document.getElementById("btn-load");
    if (drive) {
      const b = document.createElement("button");
      b.id = "btn-github";
      b.title = "Open a file from a GitHub repository, and commit the library back to it";
      b.textContent = "⑂ GitHub…";
      drive.after(b);
    }
  }
  if (!document.getElementById("btn-moduli")) {
    const mult = document.getElementById("btn-mult");
    if (mult) {
      const b = document.createElement("button");
      b.id = "btn-moduli";
      b.title = "Open the moduli map explorer in a new tab";
      b.textContent = "Moduli map…";
      mult.after(b);
    }
  }
  if (!document.getElementById("btn-bridges")) {
    const moduli = document.getElementById("btn-moduli");
    if (moduli) {
      const b = document.createElement("button");
      b.id = "btn-bridges";
      b.title = "Genus-1 real curves through thin and fat points, in a new tab";
      b.textContent = "Bridges & broccoli…";
      moduli.after(b);
    }
  }
  if (!document.getElementById("btn-pdf")) {
    const save = document.getElementById("btn-save");
    if (save) {
      const b = document.createElement("button");
      b.id = "btn-pdf";
      b.title = "Chosen types, drawn, in a PDF";
      b.textContent = "PDF…";
      save.after(b);
    }
  }
  if (!document.getElementById("btn-help")) {
    const drive = document.getElementById("btn-github") || document.getElementById("btn-drive") || document.getElementById("btn-load");
    if (drive) {
      const b = document.createElement("button");
      b.id = "btn-help";
      b.title = "What the buttons do, and the full guide";
      b.textContent = "? Help";
      drive.after(b);
    }
  }
}
if (!LIBRARY_MODE) ensureFreshPage();
const STORAGE_KEY = "tropcurves.workspace.v1";
const SETTINGS_KEY = "tropcurves.settings.v1";
const COLLAPSED_KEY = "tropcurves.collapsed.v1";   // type-tree view state, per browser
const DESC_SHOWN = 80;     // characters of a description shown in the types list
const LAYOUT_KEY = "tropcurves.layout.v1";         // side-panel widths, per browser

let pyodide = null;
let callFn = null;
let selectedId = null;

// The package's files, all at once. "no-cache" revalidates each against the
// server (a 304 with no body when unchanged), so they are never stale and
// never downloaded again for nothing. The package sits beside web/ on the
// site, or inside the served folder when that is the repository root.
async function fetchPkgFiles() {
  const get = async (base, name) => {
    const r = await fetch(base + name, { cache: "no-cache" });
    if (!r.ok) throw new Error("could not fetch " + name + " (" + r.status + ")");
    return r.text();
  };
  let base = "../tropcurves/", first;
  try { first = await get(base, PKG_FILES[0]); }
  catch (e) { base = "tropcurves/"; first = await get(base, PKG_FILES[0]); }
  const rest = await Promise.all(PKG_FILES.slice(1).map(f => get(base, f)));
  return [first, ...rest];
}

async function boot() {
  const ver = document.getElementById("app-version");
  if (ver) ver.textContent = "v" + APP_VERSION;
  applyBackgroundTheme(loadSettings().bgColor); // before anything is painted
  applyPanelWidths(loadLayout());
  await bootCore(document.getElementById("boot-msg"));

  // restore autosave
  let restored = false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) { api("load", saved); restored = true; }
  } catch (e) { /* ignore */ }

  document.getElementById("boot").hidden = true;
  document.getElementById("app").hidden = false;
  applyPanelWidths(loadLayout());
  wireGlobalButtons();

  const nodes = api("list_nodes");
  if (!nodes.length && !restored) {
    api("add_preset", "caterpillar_square");
  }
  refreshAll();
  const all = api("list_nodes");
  if (all.length) selectNode(all[0].id);
}

// Python and the tropcurves package, with a session to call (both pages).
async function bootCore(msg) {
  msg.textContent = "Loading Python runtime…";
  pyodide = await loadPyodide();
  msg.textContent = "Loading tropcurves…";
  pyodide.FS.mkdir("tropcurves");
  const texts = await fetchPkgFiles();
  PKG_FILES.forEach((f, i) => pyodide.FS.writeFile("tropcurves/" + f, texts[i]));
  pyodide.runPython(`
import sys, json, traceback
if '.' not in sys.path: sys.path.insert(0, '.')
from tropcurves.api import Session
session = Session()
def call(name, args_json):
    try:
        args = json.loads(args_json)
        return json.dumps(getattr(session, name)(*args))
    except Exception as e:
        return json.dumps({"__error": str(e)})
`);
  callFn = pyodide.globals.get("call");
}

function api(method, ...args) {
  const raw = callFn(method, JSON.stringify(args));
  const res = JSON.parse(raw);
  if (res && res.__error) throw new Error(res.__error);
  return res;
}

// A notice for errors that would otherwise go unseen (the console is not
// something users look at): what failed, and that the library is safe.
function reportError(err) {
  const msg = (err && (err.message || err.reason || err)) + "";
  console.error(err);
  let box = document.getElementById("error-toast");
  if (!box) {
    box = document.createElement("div");
    box.id = "error-toast"; box.className = "error-toast"; box.setAttribute("role", "alert");
    document.body.appendChild(box);
  }
  box.innerHTML = "";
  const text = document.createElement("span");
  text.textContent = "Something went wrong: " + msg.slice(0, 300) +
    ". Your library is saved; reload the page if the view looks wrong.";
  const x = document.createElement("button");
  x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Dismiss");
  x.onclick = () => box.remove();
  box.append(text, x);
}
window.addEventListener("error", ev => {
  if (ev.error || ev.message) reportError(ev.error || ev.message);
});
window.addEventListener("unhandledrejection", ev => reportError(ev.reason || "an operation failed"));

function autosave() {
  try { localStorage.setItem(STORAGE_KEY, api("save")); markSaved(); }
  catch (e) { /* storage may be unavailable */ }
}
function markSaved() {
  const el = document.getElementById("autosave");
  el.textContent = "saved " + new Date().toLocaleTimeString();
}

// ---------------------------------------------------------------------------
// display settings: the default color used for any edge/end/marking that has
// not been given its own color. Stored separately from the workspace (it's a
// display preference, not curve data). With no override it tracks the current
// theme (var(--ink)) so curves stay readable in light and dark automatically.
// ---------------------------------------------------------------------------
function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"); }
  catch (e) { return {}; }
}
function saveSettings(s) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
}
function isHex6(v) { return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v); }

function themeInkHex() {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim();
    if (isHex6(v)) return v;
  } catch (e) { /* ignore */ }
  return "#1c1c1e";
}

// For an SVG attribute value: a literal CSS var() stays correct even if the
// theme changes after this page loaded, so prefer it over a resolved hex.
function defaultColorForRender() {
  const s = loadSettings();
  return isHex6(s.defaultColor) ? s.defaultColor : "var(--ink)";
}
// For an <input type=color>, which requires a concrete "#rrggbb" (no var()).
function defaultColorHex() {
  const s = loadSettings();
  return isHex6(s.defaultColor) ? s.defaultColor : themeInkHex();
}
// The color to actually draw for an edge/end/marking ("" means "use default").
function renderColor(c) { return c || defaultColorForRender(); }

// Labels are shown unless turned off, so an older saved settings blob (which
// has neither key) keeps the behaviour it had.
function showEdgeLabels(s) { return (s || loadSettings()).edgeLabels !== false; }
function showMarkingLabels(s) { return (s || loadSettings()).markingLabels !== false; }
// Even edges (weight 2, 4, ...) drawn wider, to see the parity at a glance.
function wideEvenEdges(s) { return (s || loadSettings()).wideEven === true; }
function edgeWidth(e, settings) {
  const w = e.kind === "bounded" ? 3 : 2;
  return wideEvenEdges(settings) && e.weight % 2 === 0 ? w + 4 : w;
}

// ---------------------------------------------------------------------------
// background theme: ONE chosen color, everything else derived
//
// The color the user picks is the background *behind the curve* (the panel) --
// that is the one they actually want to control, e.g. to match the paper of
// another app they paste into. The page background, borders, text and muted
// text are then derived from it: text goes near-black or near-white by the
// panel's relative luminance (keeping a hint of its hue so it reads as
// designed), and the page takes a small step away from the panel so panels
// still read as raised. That stays coherent for ANY chosen color.
// ---------------------------------------------------------------------------
const BG_PRESETS = [
  ["#ffffff", "White"],
  ["#f7f7f5", "Paper"],
  ["#fdf6e3", "Cream"],
  ["#eef2f7", "Cool grey"],
  ["#e9f0ea", "Sage"],
  ["#202225", "Charcoal"],
  ["#1b2430", "Slate"],
  ["#102620", "Forest"],
];

function hexToRgb(h) {
  const s = String(h).replace("#", "");
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function rgbToHex(c) {
  const f = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return "#" + f(c[0]) + f(c[1]) + f(c[2]);
}
function relLum(rgb) {
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}
function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function deriveTheme(panelHex) {
  const panel = hexToRgb(panelHex);
  const lum = relLum(panel);
  const dark = lum < 0.4;
  const toward = dark ? [255, 255, 255] : [0, 0, 0];
  const ink = mixRgb(panel, toward, dark ? 0.93 : 0.9);
  // The page sits a step away from the panel so panels read as raised. Darker
  // normally; but an (almost) black panel has no room below it, so there we
  // lift the page instead of leaving the two indistinguishable.
  const page = lum < 0.01
    ? mixRgb(panel, [255, 255, 255], 0.13)
    : mixRgb(panel, [0, 0, 0], dark ? 0.35 : 0.05);
  return {
    dark,
    bg: rgbToHex(page),
    panel: rgbToHex(panel),
    ink: rgbToHex(ink),
    muted: rgbToHex(mixRgb(panel, ink, 0.55)),
    line: rgbToHex(mixRgb(panel, ink, 0.18)),
    accent: dark ? "#4fae7f" : "#2f6f4f",
    accentInk: dark ? "#10130f" : "#ffffff",
    danger: dark ? "#e06a6a" : "#b23b3b",
    warn: dark ? "#d8a63a" : "#b8860b",
    shadow: dark ? "0 1px 3px rgba(0,0,0,.4)"
                 : "0 1px 3px rgba(0,0,0,.08), 0 4px 16px rgba(0,0,0,.05)",
  };
}

// Inline custom properties on :root win over the stylesheet's light/dark
// blocks, so setting them overrides the system theme; removing them restores it.
function applyBackgroundTheme(bgHex) {
  const st = document.documentElement.style;
  if (!isHex6(bgHex)) {
    ["--bg", "--panel", "--ink", "--muted", "--line", "--accent", "--accent-ink",
     "--danger", "--warn", "--shadow", "color-scheme"].forEach(p => st.removeProperty(p));
    return;
  }
  const t = deriveTheme(bgHex);
  st.setProperty("--bg", t.bg);
  st.setProperty("--panel", t.panel);
  st.setProperty("--ink", t.ink);
  st.setProperty("--muted", t.muted);
  st.setProperty("--line", t.line);
  st.setProperty("--accent", t.accent);
  st.setProperty("--accent-ink", t.accentInk);
  st.setProperty("--danger", t.danger);
  st.setProperty("--warn", t.warn);
  st.setProperty("--shadow", t.shadow);
  st.setProperty("color-scheme", t.dark ? "dark" : "light"); // native controls follow
}

// The chosen color IS the curve/panel background, so report that one.
function currentBgHex() {
  const s = loadSettings();
  if (isHex6(s.bgColor)) return s.bgColor;
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--panel").trim();
    if (isHex6(v)) return v;
  } catch (e) { /* ignore */ }
  return "#ffffff";
}

function resolvedVar(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (v) return v;
  } catch (e) { /* ignore */ }
  return fallback;
}

// ---------------------------------------------------------------------------
// top-level actions
// ---------------------------------------------------------------------------
// Bind defensively: if index.html is an older cached copy that lacks an
// element, skip it instead of throwing and taking the whole app down with it.
function bind(id, prop, handler) {
  const el = document.getElementById(id);
  if (el) el[prop] = handler;
  else console.warn("missing element (stale index.html?):", id);
}

// The actions collapse behind ☰ on a narrow screen (see styles.css). Opening
// is a class on the panel; anything that acts, Escape, or a tap outside closes
// it again. On a wide screen the class does nothing, so this is harmless there.
function wireMenu() {
  const btn = document.getElementById("btn-menu");
  const menu = document.getElementById("menu");
  if (!btn || !menu) return;
  const setOpen = open => {
    menu.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  };
  btn.onclick = ev => {
    ev.stopPropagation();
    setOpen(!menu.classList.contains("open"));
  };
  menu.addEventListener("click", ev => { if (ev.target.closest("button")) setOpen(false); });
  document.addEventListener("click", ev => {
    if (ev.target !== btn && !menu.contains(ev.target)) setOpen(false);
  });
  document.addEventListener("keydown", ev => { if (ev.key === "Escape") setOpen(false); });
}

// ---------------------------------------------------------------------------
// resizable side panels
//
// The splitters between the columns drag with any pointer -- mouse, pen, or a
// finger on a tablet -- and the widths are kept per browser. Each side panel
// has sensible bounds, and the curve in the middle is never squeezed below a
// usable width. Double-click (or double-tap) a splitter to restore the
// default; with focus on one, the arrow keys nudge it.
// ---------------------------------------------------------------------------
const PANEL_WIDTHS = {            // [min, max, default] in CSS px
  types: [160, 560, 240],
  controls: [220, 640, 300],
};
const MIN_VIEWS_WIDTH = 360;

// The live layout is held in memory -- a drag updates it on every move -- and
// written to storage when the drag ends, so a release never snaps back to the
// last saved width.
let liveLayout = null;
function loadLayout() {
  if (!liveLayout) {
    try { liveLayout = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}"); }
    catch (e) { liveLayout = {}; }
  }
  return liveLayout;
}
function saveLayout(layout) {
  liveLayout = layout;
  try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch (e) { /* ignore */ }
}
function panelWidth(which) {
  const w = loadLayout()[which];
  return typeof w === "number" ? w : PANEL_WIDTHS[which][2];
}
// Show the saved widths -- shrunk, if the window is now too narrow for them,
// so the curve keeps its room. The saved preference is not touched, so
// widening the window again brings the chosen widths back.
function applyPanelWidths(layout) {
  const root = document.documentElement.style;
  const want = w => (typeof layout[w] === "number" ? layout[w] : PANEL_WIDTHS[w][2]);
  let t = want("types"), c = want("controls");
  const app = document.getElementById("app");
  if (app && app.clientWidth && window.innerWidth > 900) {
    const avail = app.clientWidth - 48 - MIN_VIEWS_WIDTH;
    const over = t + c - avail;
    if (over > 0) {
      const tt = Math.max(PANEL_WIDTHS.types[0], Math.round(t - over * t / (t + c)));
      c = Math.max(PANEL_WIDTHS.controls[0], avail - tt);
      t = tt;
    }
  }
  root.setProperty("--types-w", t + "px");
  root.setProperty("--controls-w", c + "px");
}
window.addEventListener("resize", () => applyPanelWidths(loadLayout()));
// the widest this panel may be, leaving the other panel and the curve their room
function clampPanel(which, w) {
  const [lo, hi] = PANEL_WIDTHS[which];
  const app = document.getElementById("app");
  const other = which === "types" ? "controls" : "types";
  const room = app ? app.clientWidth - 24 /* padding */ - 24 /* splitters */
                   - panelWidth(other) - MIN_VIEWS_WIDTH : hi;
  return Math.round(Math.max(lo, Math.min(hi, room, w)));
}
function setPanel(which, w, save) {
  const layout = loadLayout();
  layout[which] = clampPanel(which, w);
  applyPanelWidths(layout);
  if (save) saveLayout(layout);
}

function wireSplitter(id, which, sign) {
  const el = document.getElementById(id);
  if (!el) return;
  let startX = 0, startW = 0, dragging = false;
  el.addEventListener("pointerdown", ev => {
    if (ev.button !== undefined && ev.button !== 0) return;
    dragging = true; startX = ev.clientX; startW = panelWidth(which);
    el.setPointerCapture(ev.pointerId);
    el.classList.add("dragging"); document.body.classList.add("resizing");
    ev.preventDefault();
  });
  el.addEventListener("pointermove", ev => {
    if (!dragging) return;
    // dragging right widens the left panel and narrows the right one
    setPanel(which, startW + sign * (ev.clientX - startX), false);
  });
  const end = ev => {
    if (!dragging) return;
    dragging = false;
    try { el.releasePointerCapture(ev.pointerId); } catch (e) { /* already gone */ }
    el.classList.remove("dragging"); document.body.classList.remove("resizing");
    setPanel(which, panelWidth(which), true);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("dblclick", () => {
    const layout = { ...loadLayout() }; delete layout[which];
    saveLayout(layout); applyPanelWidths(layout);
  });
  el.addEventListener("keydown", ev => {
    const step = ev.shiftKey ? 64 : 16;
    if (ev.key === "ArrowLeft") setPanel(which, panelWidth(which) - sign * step, true);
    else if (ev.key === "ArrowRight") setPanel(which, panelWidth(which) + sign * step, true);
    else return;
    ev.preventDefault();
  });
}

// the columns fill the window under the top bar, whose height can change
function trackTopbarHeight() {
  const tb = document.getElementById("topbar");
  if (!tb) return;
  const set = () => document.documentElement.style.setProperty("--topbar-h", tb.offsetHeight + "px");
  set();
  if (window.ResizeObserver) new ResizeObserver(set).observe(tb);
  else window.addEventListener("resize", set);
}

function wireGlobalButtons() {
  wireMenu();
  trackTopbarHeight();
  wireSplitter("split-types", "types", +1);
  wireSplitter("split-controls", "controls", -1);
  wireZoom();
  wirePanelHelp();
  bind("btn-new", "onclick", openNewDialog);
  bind("panel-layout", "onclick", openPanelLayoutDialog);
  bind("btn-settings", "onclick", openSettingsDialog);
  bind("btn-mult", "onclick", openMultiplicityDialog);
  bind("btn-moduli", "onclick", () => window.open("../moduli/", "_blank"));
  bind("btn-bridges", "onclick", () => window.open("../bridges/", "_blank"));
  bind("paint-curve", "onclick", () => openPaintDialog());
  bind("paint-change", "onclick", () => openPaintDialog());
  bind("paint-cancel", "onclick", stopPainting);
  bind("btn-save", "onclick", openExportDialog);
  bind("btn-pdf", "onclick", openPdfDialog);
  bind("btn-load", "onclick", () => document.getElementById("file-input").click());
  bind("btn-drive", "onclick", openDriveDialog);
  bind("btn-github", "onclick", openGitHubDialog);
  bind("file-input", "onchange", importJSON);
  bind("modal-cancel", "onclick", closeModal);
  // the curve copies transparent (drop it on any background); the subdivision
  // copies with its panel background, since its cells are translucent fills
  // copy the plain figure: paint mode's rings and targets are not part of it
  bind("copy-curve", "onclick", async ev => {
    const held = painting;
    if (held) { painting = null; renderSelected(); }
    try { await copyPanelPng("curve-svg", null, ev.target, "curve.png"); }
    finally { if (held) { painting = held; renderSelected(); } }
  });
  bind("copy-sub", "onclick", ev =>
    copyPanelPng("sub-svg", resolvedVar("--panel", "#ffffff"), ev.target, "subdivision.png"));
}

// ---------------------------------------------------------------------------
// copying a panel as a PNG
// ---------------------------------------------------------------------------
// The live SVG paints with CSS custom properties (var(--ink), color-mix(...)),
// which mean nothing once the markup is detached from the document. So the
// clone gets every paint property resolved to a literal value first, otherwise
// the exported image comes out black or blank.
const COPY_SCALE = 2;
const PAINT_PROPS = ["fill", "stroke", "stroke-width", "stroke-dasharray",
  "stroke-linejoin", "stroke-linecap", "opacity", "fill-opacity", "stroke-opacity",
  "font-size", "font-family", "font-weight", "text-anchor"];

async function svgToPngBlob(svgId, background) {
  const clone = standaloneSvg(svgId, background);
  const w = +clone.getAttribute("width"), h = +clone.getAttribute("height");
  const xml = new XMLSerializer().serializeToString(clone);
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error("could not rasterize the drawing"));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = w * COPY_SCALE;
  canvas.height = h * COPY_SCALE;
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return await new Promise((resolve, reject) =>
    canvas.toBlob(b => b ? resolve(b) : reject(new Error("could not encode the image")), "image/png"));
}

// A detached copy of a panel's SVG that reads the same anywhere: paints
// resolved, the whole figure (not the zoomed part), and a background if given.
function standaloneSvg(svgId, background) {
  const live = document.getElementById(svgId);
  if (!live) throw new Error("nothing to copy");
  const clone = live.cloneNode(true);
  clone.setAttribute("xmlns", SVGNS);

  const liveNodes = live.querySelectorAll("*");
  const cloneNodes = clone.querySelectorAll("*");
  for (let i = 0; i < liveNodes.length; i++) {
    const cs = getComputedStyle(liveNodes[i]);
    for (const p of PAINT_PROPS) {
      const v = cs.getPropertyValue(p);
      if (v) cloneNodes[i].setAttribute(p, v.trim());
    }
  }

  clone.setAttribute("viewBox", `0 0 ${VBW} ${VBH}`);   // the whole figure, not the zoomed part
  applyKeptSizes(clone, 1);
  const vb = [0, 0, VBW, VBH];
  const [vx, vy, w, h] = vb;
  clone.setAttribute("width", w);
  clone.setAttribute("height", h);
  if (background) {
    const rect = document.createElementNS(SVGNS, "rect");
    rect.setAttribute("x", vx); rect.setAttribute("y", vy);
    rect.setAttribute("width", w); rect.setAttribute("height", h);
    rect.setAttribute("fill", background);
    clone.insertBefore(rect, clone.firstChild);
  }
  return clone;
}

function flashButton(btn, text) {
  if (!btn) return;
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = btn.dataset.label; }, 1500);
}

async function copyPanelPng(svgId, background, btn, filename) {
  let blob;
  try {
    blob = await svgToPngBlob(svgId, background);
  } catch (e) { flashButton(btn, "Failed"); return; }
  try {
    if (!navigator.clipboard || !window.ClipboardItem) throw new Error("no clipboard");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    flashButton(btn, "Copied ✓");
  } catch (e) {
    // Not every browser allows writing images to the clipboard; still hand the
    // image over rather than just failing.
    try {
      const a = document.getElementById("download-anchor");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      flashButton(btn, "Saved ↓");
    } catch (e2) { flashButton(btn, "Failed"); }
  }
}

function downloadJSON(text, filename) {
  downloadBlob(new Blob([text], { type: "application/json" }), filename);
}

// Export asks which types to save. A subset is not a truncation: whatever is
// left out is *deleted* from the copy being written, so a kept type re-attaches
// to its nearest kept ancestor (carrying the skipped steps) or becomes a root,
// and the file reads back as the same curves.
function openExportDialog() {
  const nodes = api("list_nodes");
  const body = dialogHead("export", "Export",
    "Choose what to save. A type whose parent is left out is re-attached to " +
    "the nearest included one, carrying the steps in between, so it is still " +
    "the same derivation; with no included ancestor it becomes a root.");
  if (!nodes.length) {
    body.insertAdjacentHTML("beforeend", `<p class="muted">No types to export.</p>`);
    openModal(); return;
  }

  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.add("wide");
  const byId = {}; nodes.forEach(n => byId[n.id] = n);
  const go = document.createElement("button");
  go.className = "primary";
  const list = typeChecklist(nodes, n => {
    go.textContent = n === 0 ? "Export" : n === nodes.length ? `Export all ${n}` : `Export ${n} of ${nodes.length}`;
    go.disabled = n === 0;
  });
  body.appendChild(row([list.foldAll]));
  body.appendChild(list.el);
  const picked = list.picked;
  go.onclick = () => {
    const ids = picked();
    let text;
    try { text = ids.length === nodes.length ? api("save") : api("export_subset", ids); }
    catch (e) { showModalError(e.message); return; }
    downloadJSON(text, exportFilename(ids, nodes, byId));
    closeModal();
  };
  body.appendChild(row([go, list.all, list.none]));
  body.appendChild(errBox());
  openModal();
}

// The types as a foldable tree of checkboxes (Export, Export as PDF): nothing
// ticked to begin with; a row with derived types can tick (or untick) itself
// together with all of them in one go. onCount(n) hears every change.
// Returns { el, foldAll, all, none, picked() }.
function typeChecklist(nodes, onCount) {
  const byId = {}; nodes.forEach(n => byId[n.id] = n);
  const list = document.createElement("div");
  list.className = "export-list";
  list.style.margin = "10px 0";
  const boxes = [], subtreeBtns = [];
  const boxOf = id => boxes.find(b => b.value === id);
  const fold = foldableTypeTree(typeTreeOrder(nodes), (n, depth, lead) => {
    const line = document.createElement("div");
    line.className = "export-row";
    line.dataset.id = n.id;
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.value = n.id; cb.checked = false;
    cb.id = "export-cb-" + n.id;
    lead.appendChild(cb);
    const name = document.createElement("label");
    name.className = "tname"; name.htmlFor = cb.id;
    name.textContent = n.name;
    const meta = document.createElement("span");
    meta.className = "muted";
    meta.textContent = `${n.num_ends} ends · ${n.num_bounded} edges · ${n.num_markings} marks`;
    const below = api("descendants", n.id).filter(id => byId[id]);
    const cell = document.createElement("span");
    if (below.length) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "small subtree-btn";
      const ids = [n.id, ...below];
      b.onclick = () => {
        const on = !ids.every(id => boxOf(id).checked);
        ids.forEach(id => { boxOf(id).checked = on; });
        sync();
      };
      subtreeBtns.push({ b, ids, count: below.length });
      cell.appendChild(b);
    }
    line.append(lead, name, meta, cell);
    list.appendChild(line);
    boxes.push(cb);
    return { line: line, box: cb };
  });
  const picked = () => boxes.filter(b => b.checked).map(b => b.value);
  const sync = () => {
    subtreeBtns.forEach(({ b, ids, count }) => {
      const allOn = ids.every(id => boxOf(id).checked);
      b.textContent = (allOn ? "Unselect" : "Select") + ` with ${count} derived`;
      b.title = (allOn ? "Untick" : "Tick") + " this type and every type derived from it";
    });
    fold.refold();                 // folded rows count their ticked types
    onCount(picked().length);
  };
  boxes.forEach(b => { b.onchange = sync; });
  const all = document.createElement("button"); all.className = "small"; all.textContent = "Select all";
  const none = document.createElement("button"); none.className = "small"; none.textContent = "Select none";
  all.onclick = () => { boxes.forEach(b => { b.checked = true; }); sync(); };
  none.onclick = () => { boxes.forEach(b => { b.checked = false; }); sync(); };
  sync();
  return { el: list, foldAll: fold.foldAll, all, none, picked };
}

// ---------------------------------------------------------------------------
// Export as PDF
//
// The chosen types, each drawn as on screen (the curve, and its subdivision),
// with its name, a line of counts, its description and its ends and markings,
// one, two or four to a page. The PDF is written here, as vectors: each
// picture is drawn off screen with the app's own drawing code, and every
// line, polygon, circle and label of it becomes the same PDF drawing
// operation -- so the PDF matches the screen and stays sharp at any zoom. Text
// is Helvetica (a standard PDF font, nothing embedded), in Windows-1252, other
// characters spelled out or replaced.
// ---------------------------------------------------------------------------
const PDF_PAPER = { a4: [595.28, 841.89], letter: [612, 792] };

// Helvetica and Helvetica-Bold advance widths (1/1000 em) for codes 32..126
const PDF_W = {
  F1: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],
  F2: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584],
};
const PDF_SPELL = { "Δ": "Delta", "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "−": "-", "₀": "0", "₁": "1", "₂": "2",
  "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "²": "2", "ℝ": "R", "≠": "!=", "∞": "inf", "⋯": "..." };
const PDF_1252 = { "€": 128, "‚": 130, "„": 132, "…": 133, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "™": 153 };

// text as Windows-1252 bytes (a JS string of char codes 0..255)
function pdfBytes(text) {
  let out = "";
  for (const ch of String(text)) {
    if (PDF_SPELL[ch]) { out += PDF_SPELL[ch]; continue; }
    const c = ch.codePointAt(0);
    if (PDF_1252[ch]) out += String.fromCharCode(PDF_1252[ch]);
    else if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) out += ch;
    else if (c === 9 || c === 10) out += " ";
    else out += "?";
  }
  return out;
}
function pdfTextWidth(bytes, font, size) {
  const w = PDF_W[font] || PDF_W.F1;
  let t = 0;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes.charCodeAt(i);
    t += c >= 32 && c <= 126 ? w[c - 32] : 556;
  }
  return t * size / 1000;
}
const pdfNum = x => (Math.round(x * 100) / 100).toString();
const pdfStr = bytes => "(" + bytes.replace(/[\\()]/g, m => "\\" + m)
  .replace(/[\x80-\xff]/g, m => "\\" + m.charCodeAt(0).toString(8).padStart(3, "0")) + ")";

// A page being written: drawing operations in PDF units (origin bottom left).
class PdfPage {
  constructor(w, h, doc) { this.w = w; this.h = h; this.doc = doc; this.ops = []; }
  // three components (an alpha that comes along is the caller's: see alpha())
  color(rgb, stroke) { this.ops.push(rgb.slice(0, 3).map(c => pdfNum(c / 255)).join(" ") + (stroke ? " RG" : " rg")); }
  alpha(a) { this.ops.push(`/${this.doc.gs(a)} gs`); }
  text(x, y, text, o = {}) {
    const font = o.bold ? "F2" : "F1", size = o.size || 10;
    const b = pdfBytes(text);
    let tx = x;
    if (o.anchor === "middle") tx -= pdfTextWidth(b, font, size) / 2;
    else if (o.anchor === "end") tx -= pdfTextWidth(b, font, size);
    this.ops.push("q");
    if (o.alpha != null && o.alpha < 1) this.alpha(o.alpha);
    this.color(o.rgb || [0, 0, 0], false);
    this.ops.push(`BT /${font} ${pdfNum(size)} Tf ${pdfNum(tx)} ${pdfNum(y)} Td ${pdfStr(b)} Tj ET Q`);
  }
  // wrapped lines of at most `width`, at most `max` lines (the last cut with "...")
  wrap(text, width, o = {}) {
    const font = o.bold ? "F2" : "F1", size = o.size || 10, max = o.max || 99;
    const lines = [];
    String(text).split(/\n/).forEach(par => {
      let cur = "";
      par.split(/\s+/).filter(Boolean).forEach(word => {
        const next = cur ? cur + " " + word : word;
        if (!cur || pdfTextWidth(pdfBytes(next), font, size) <= width) cur = next;
        else { lines.push(cur); cur = word; }
      });
      lines.push(cur);
    });
    if (lines.length > max) {
      const keep = lines.slice(0, max);
      let last = keep[max - 1] + " ...";
      while (pdfTextWidth(pdfBytes(last), font, size) > width && last.length > 4) last = last.slice(0, -5) + " ...";
      keep[max - 1] = last;
      return keep;
    }
    return lines;
  }
}

class PdfDoc {
  constructor(paper) { this.size = PDF_PAPER[paper] || PDF_PAPER.a4; this.pages = []; this.alphas = new Map(); }
  page() { const p = new PdfPage(this.size[0], this.size[1], this); this.pages.push(p); return p; }
  gs(a) {
    const k = (Math.round(a * 1000) / 1000).toString();
    if (!this.alphas.has(k)) this.alphas.set(k, "GS" + this.alphas.size);
    return this.alphas.get(k);
  }
  // the file, as a Blob
  blob(title) {
    const objs = [];                       // object bodies, numbered from 1
    const add = body => { objs.push(body); return objs.length; };
    const catalog = add(null), pages = add(null);
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const gsDict = [...this.alphas].map(([a, n]) => `/${n} << /ca ${a} /CA ${a} >>`).join(" ");
    const kids = this.pages.map(p => {
      const content = p.ops.join("\n");
      const c = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      return add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${pdfNum(p.w)} ${pdfNum(p.h)}] ` +
                 `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> /ExtGState << ${gsDict} >> >> /Contents ${c} 0 R >>`);
    });
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
    objs[pages - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
    const info = add(`<< /Title ${pdfStr(pdfBytes(title || "Tropical curves"))} /Producer (Tropical Curves) >>`);
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets = [];
    objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
      offsets.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("");
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return new Blob([bytes], { type: "application/pdf" });
  }
}

// a computed CSS color as [r, g, b, alpha], or null for none / transparent
function pdfColor(css) {
  if (!css || css === "none" || css === "transparent") return null;
  let m = /^rgba?\(([^)]+)\)/.exec(css);
  if (m) {
    const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
    const a = p.length > 3 ? p[3] : 1;
    return a > 0 ? [p[0], p[1], p[2], a] : null;
  }
  m = /^color\(srgb\s+([^)]+)\)/.exec(css);
  if (m) {
    const p = m[1].split(/[\s\/]+/).filter(Boolean).map(parseFloat);
    const a = p.length > 3 ? p[3] : 1;
    return a > 0 ? [p[0] * 255, p[1] * 255, p[2] * 255, a] : null;
  }
  return null;
}

// Draw an on-screen-styled SVG into the box (PDF units, x, y the bottom left)
// of a page: its lines, polygons, polylines, circles and labels -- centred
// across, at the top of the box.
function pdfDrawSvg(page, svg, box) {
  // what is drawn, with a little room (not the picture's empty margins)
  let vb = svg.viewBox.baseVal;
  try {
    const bb = svg.getBBox(), pad = 8;
    if (bb.width > 1 && bb.height > 1) {
      const x0 = Math.max(vb.x, bb.x - pad), y0 = Math.max(vb.y, bb.y - pad);
      const x1 = Math.min(vb.x + vb.width, bb.x + bb.width + pad), y1 = Math.min(vb.y + vb.height, bb.y + bb.height + pad);
      vb = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }
  } catch (e) { /* not laid out: the whole picture */ }
  const s = Math.min(box.w / vb.width, box.h / vb.height);
  const ox = box.x + (box.w - vb.width * s) / 2, top = box.y + box.h;
  const X = x => ox + (x - vb.x) * s, Y = y => top - (y - vb.y) * s;
  const ops = page.ops;
  ops.push(`q ${pdfNum(box.x)} ${pdfNum(box.y)} ${pdfNum(box.w)} ${pdfNum(box.h)} re W n`);
  svg.querySelectorAll("line, polyline, polygon, circle, text").forEach(el => {
    const cls = el.getAttribute("class") || "";
    if (/pick-hit|label-hit/.test(cls)) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    const op = parseFloat(cs.opacity || "1");
    if (el.tagName === "text") {
      const fill = pdfColor(cs.fill);
      if (!fill || !el.textContent.trim()) return;
      page.text(X(el.x.baseVal.length ? el.x.baseVal[0].value : 0), Y(el.y.baseVal.length ? el.y.baseVal[0].value : 0),
        el.textContent, { size: parseFloat(cs.fontSize) * s, rgb: fill, alpha: fill[3] * op,
                          anchor: cs.textAnchor, bold: parseInt(cs.fontWeight, 10) >= 600 });
      return;
    }
    const fill = el.tagName === "line" || el.tagName === "polyline" ? null : pdfColor(cs.fill);
    const stroke = pdfColor(cs.stroke);
    const sw = parseFloat(cs.strokeWidth) * s;
    if (!fill && !(stroke && sw > 0)) return;
    let path;
    if (el.tagName === "line") {
      path = `${pdfNum(X(el.x1.baseVal.value))} ${pdfNum(Y(el.y1.baseVal.value))} m ${pdfNum(X(el.x2.baseVal.value))} ${pdfNum(Y(el.y2.baseVal.value))} l`;
    } else if (el.tagName === "circle") {
      const cx = X(el.cx.baseVal.value), cy = Y(el.cy.baseVal.value), r = el.r.baseVal.value * s, k = 0.5523 * r;
      path = `${pdfNum(cx + r)} ${pdfNum(cy)} m ` +
        `${pdfNum(cx + r)} ${pdfNum(cy + k)} ${pdfNum(cx + k)} ${pdfNum(cy + r)} ${pdfNum(cx)} ${pdfNum(cy + r)} c ` +
        `${pdfNum(cx - k)} ${pdfNum(cy + r)} ${pdfNum(cx - r)} ${pdfNum(cy + k)} ${pdfNum(cx - r)} ${pdfNum(cy)} c ` +
        `${pdfNum(cx - r)} ${pdfNum(cy - k)} ${pdfNum(cx - k)} ${pdfNum(cy - r)} ${pdfNum(cx)} ${pdfNum(cy - r)} c ` +
        `${pdfNum(cx + k)} ${pdfNum(cy - r)} ${pdfNum(cx + r)} ${pdfNum(cy - k)} ${pdfNum(cx + r)} ${pdfNum(cy)} c h`;
    } else {
      const pts = [...el.points];
      if (!pts.length) return;
      path = pts.map((p, i) => `${pdfNum(X(p.x))} ${pdfNum(Y(p.y))} ${i ? "l" : "m"}`).join(" ") + (el.tagName === "polygon" ? " h" : "");
    }
    const parts = ["q"];
    const fa = fill ? fill[3] * op * parseFloat(cs.fillOpacity || "1") : 1;
    const sa = stroke ? stroke[3] * op * parseFloat(cs.strokeOpacity || "1") : 1;
    ops.push(parts.join(" "));
    if (fill) {
      if (fa < 1) page.alpha(fa);
      page.color(fill, false);
      ops.push(path + " f");
    }
    if (stroke && sw > 0) {
      if (sa < 1) page.alpha(sa);
      page.color(stroke, true);
      const dash = cs.strokeDasharray && cs.strokeDasharray !== "none"
        ? cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter(x => x >= 0).map(x => pdfNum(x * s)).join(" ") : "";
      ops.push(`${pdfNum(sw)} w ${cs.strokeLinecap === "round" ? 1 : cs.strokeLinecap === "square" ? 2 : 0} J ` +
               `${cs.strokeLinejoin === "round" ? 1 : 0} j [${dash}] 0 d ${path} S`);
    }
    ops.push("Q");
  });
  ops.push("Q");
}

// the off-screen pictures the PDF is drawn from (laid out, so styles apply)
function pdfStage() {
  let st = document.getElementById("pdf-stage");
  if (!st) {
    st = document.createElement("div");
    st.id = "pdf-stage";
    st.setAttribute("aria-hidden", "true");
    st.style.cssText = "position:fixed;left:-20000px;top:0;width:600px;pointer-events:none";
    ["pdf-curve", "pdf-sub"].forEach(id => {
      const svg = document.createElementNS(SVGNS, "svg");
      svg.id = id;
      svg.setAttribute("viewBox", `0 0 ${VBW} ${VBH}`);
      svg.setAttribute("width", VBW); svg.setAttribute("height", VBH);
      st.appendChild(svg);
    });
    document.body.appendChild(st);
  }
  // paper is white: the pictures in the colors the app uses on a white
  // background, whatever the screen's theme (custom properties set here win
  // for everything inside)
  const t = deriveTheme("#ffffff");
  [["--bg", t.bg], ["--panel", t.panel], ["--ink", t.ink], ["--muted", t.muted], ["--line", t.line],
   ["--accent", t.accent], ["--danger", t.danger], ["--warn", t.warn]].forEach(([k, v]) => st.style.setProperty(k, v));
  return st;
}

// The document: o = { ids, perPage (1, 2, 4), paper, subdivision, description, details }
function buildTypesPdf(o) {
  const stage = pdfStage();
  const nodes = api("list_nodes"), byId = {};
  nodes.forEach(n => { byId[n.id] = n; });
  const doc = new PdfDoc(o.paper);
  const [W, H] = doc.size, M = 40;
  const ink = rgbOf(stage.style.getPropertyValue("--ink")), muted = rgbOf(stage.style.getPropertyValue("--muted"));
  const per = o.perPage === 4 ? 4 : o.perPage === 2 ? 2 : 1;
  const cols = per === 4 ? 2 : 1, rows = per === 1 ? 1 : 2, gap = 18;
  const cellW = (W - 2 * M - (cols - 1) * gap) / cols, cellH = (H - 2 * M - 16 - (rows - 1) * gap) / rows;
  const big = per === 1;
  let page = null;
  o.ids.forEach((id, k) => {
    if (k % per === 0) page = doc.page();
    const slot = k % per, cx = M + (slot % cols) * (cellW + gap);
    const ctop = H - M - Math.floor(slot / cols) * (cellH + gap);
    const n = byId[id], data = api("render", id);
    let y = ctop - (big ? 16 : 13);
    page.text(cx, y, n.name, { bold: true, size: big ? 16 : 12, rgb: ink });
    const parent = n.parent_id && byId[n.parent_id] ? ` · derived from ${byId[n.parent_id].name}` : "";
    y -= big ? 16 : 13;
    page.text(cx, y, `${n.num_ends} ends · ${n.num_bounded} bounded edges · ${n.num_markings} markings${parent}`,
              { size: big ? 9.5 : 8, rgb: muted });
    const textLines = (str, max, size) => {
      page.wrap(str, cellW, { size, max }).forEach(line => { y -= size * 1.3; page.text(cx, y, line, { size, rgb: ink }); });
    };
    if (o.description && n.description) { y -= 4; textLines(n.description, big ? 8 : per === 2 ? 3 : 2, big ? 10 : 8.5); }
    if (o.details) {
      const ends = data.curve.edges.filter(e => e.kind === "end").map(e => `${e.name} (${e.vec.join(", ")})`);
      const marks = data.curve.markings.map(m => m.name);
      y -= 4;
      textLines(`Ends: ${ends.join(", ")}` + (marks.length ? `.  Markings: ${marks.join(", ")}.` : "."), big ? 4 : 2, big ? 9 : 7.5);
    }
    y -= 8;
    // the pictures: below the text, the curve and (if asked, and there is one) the subdivision
    drawCurve(data, { svgId: "pdf-curve" });
    const hasSub = o.subdivision && drawSubdivision(data, "pdf-sub");
    const bottom = ctop - cellH, room = y - bottom;
    if (room < 40) return;
    if (!hasSub) pdfDrawSvg(page, document.getElementById("pdf-curve"), { x: cx, y: bottom, w: cellW, h: room });
    else if (per === 2) {                       // side by side
      const wc = cellW * 0.6;
      pdfDrawSvg(page, document.getElementById("pdf-curve"), { x: cx, y: bottom, w: wc - 6, h: room });
      pdfDrawSvg(page, document.getElementById("pdf-sub"), { x: cx + wc + 6, y: bottom, w: cellW - wc - 6, h: room });
    } else {                                    // one above the other
      const hc = room * 0.6;
      pdfDrawSvg(page, document.getElementById("pdf-curve"), { x: cx, y: bottom + room - hc, w: cellW, h: hc });
      pdfDrawSvg(page, document.getElementById("pdf-sub"), { x: cx, y: bottom, w: cellW, h: room - hc - 8 });
    }
  });
  const when = new Date().toLocaleDateString();
  doc.pages.forEach((p, i) => {
    p.text(M, M - 22, `Tropical curves · ${when}`, { size: 8, rgb: muted });
    p.text(W - M, M - 22, `page ${i + 1} of ${doc.pages.length}`, { size: 8, rgb: muted, anchor: "end" });
  });
  return doc;
}
function rgbOf(css) {
  const probe = document.createElement("span");
  probe.style.color = css;
  document.body.appendChild(probe);
  const c = pdfColor(getComputedStyle(probe).color);
  probe.remove();
  return c ? c.slice(0, 3) : [0, 0, 0];
}

function openPdfDialog() {
  const nodes = api("list_nodes");
  const body = dialogHead("pdf", "Export as PDF",
    "Choose the types; each is drawn as on screen — the curve and, if you like, its " +
    "subdivision — with its name, its description and its ends and markings.");
  if (!nodes.length) {
    body.insertAdjacentHTML("beforeend", `<p class="muted">No types to export.</p>`);
    openModal(); return;
  }
  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.add("wide");
  const st = loadSettings().pdf || {};
  const go = document.createElement("button");
  go.className = "primary";
  const list = typeChecklist(nodes, n => {
    go.textContent = n === 0 ? "Save PDF" : `Save PDF (${n} type${n === 1 ? "" : "s"})`;
    go.disabled = n === 0;
  });
  const per = selectOf([["1", "one type a page"], ["2", "two types a page"], ["4", "four types a page"]]);
  per.value = String(st.perPage || 2);
  const paper = selectOf([["a4", "A4"], ["letter", "Letter"]]);
  paper.value = st.paper || "a4";
  const check = (label, on) => {
    const l = document.createElement("label");
    l.className = "check";
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.checked = on;
    l.append(cb, document.createTextNode(" " + label));
    return { l, cb };
  };
  const sub = check("the subdivision", st.subdivision !== false);
  const desc = check("the description", st.description !== false);
  const det = check("ends and markings", st.details !== false);
  body.appendChild(row([list.foldAll]));
  body.appendChild(list.el);
  body.appendChild(row([labeled("layout", per), labeled("paper", paper)]));
  body.appendChild(row([sub.l, desc.l, det.l]));
  go.onclick = () => {
    const o = { ids: list.picked(), perPage: +per.value, paper: paper.value,
                subdivision: sub.cb.checked, description: desc.cb.checked, details: det.cb.checked };
    const s2 = loadSettings(); s2.pdf = { perPage: o.perPage, paper: o.paper, subdivision: o.subdivision,
                                         description: o.description, details: o.details };
    saveSettings(s2);
    go.disabled = true; go.textContent = "Making the PDF…";
    setTimeout(() => {                         // let the button say so first
      try {
        const doc = buildTypesPdf(o);
        const one = o.ids.length === 1 ? (nodes.find(n => n.id === o.ids[0]).name || "curve") : null;
        const name = one ? one.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "curve" : `tropical-types-${o.ids.length}`;
        downloadBlob(doc.blob(one || "Tropical curves"), name + ".pdf");
        closeModal();
      } catch (e) { showModalError(e.message); go.disabled = false; go.textContent = "Save PDF"; }
    }, 30);
  };
  body.appendChild(row([go, list.all, list.none]));
  body.appendChild(errBox());
  openModal();
}

function exportFilename(ids, nodes, byId) {
  if (ids.length === nodes.length) return "tropical-workspace.json";
  if (ids.length === 1) {
    const safe = (byId[ids[0]].name || "curve").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "");
    return (safe || "curve") + ".json";
  }
  return `tropical-subset-${ids.length}.json`;
}

// Import a workspace file. Into an empty library it simply loads; otherwise
// the file's types can be added alongside the current ones or replace them.
function importJSON(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => offerImport(reader.result, file.name);
  reader.readAsText(file);
  ev.target.value = "";
}

// Load `text` (a workspace file called `title`) into the library -- asking
// whether to add or replace when the library is not empty. `onLoaded(append)`
// runs once it has loaded.
function offerImport(text, title, onLoaded) {
  const done = append => { if (finishImport(text, append) && onLoaded) onLoaded(append); };
  const have = api("list_nodes").length;
  if (!have) { done(false); return; }
  let count = null;
  try { count = JSON.parse(text).nodes.length; } catch (e) { /* load reports it */ }
  const many = n => `${n} type${n === 1 ? "" : "s"}`;
  const body = dialogHead("import", "Import " + title,
    `${count === null ? "This file" : `This file holds ${many(count)}`}; your library
     has ${many(have)}. Add the file's types to the library, or replace the
     library with them?`);
  const add = document.createElement("button");
  add.className = "primary"; add.id = "import-append";
  add.textContent = "Add to the library";
  add.onclick = () => done(true);
  const replace = document.createElement("button");
  replace.className = "danger"; replace.id = "import-replace";
  replace.textContent = `Replace the library (discards the current ${many(have)})`;
  replace.onclick = () => done(false);
  const note = document.createElement("p");
  note.className = "muted"; note.style.margin = "8px 0 0";
  note.textContent = "Added types keep their derivations. A name already in the library gets a number, e.g. “root (2)”.";
  const box = document.createElement("div");
  box.className = "reslist"; box.style.marginTop = "10px";
  box.append(add, replace);
  body.append(box, note, errBox());
  openModal();
}

// Returns whether the file loaded.
function finishImport(text, append) {
  let added;
  try { added = api("load", text, append); }
  catch (e) {
    const msg = "Import failed: " + e.message;
    if (!document.getElementById("modal").hidden) showModalError(msg); else alert(msg);
    return false;
  }
  if (!document.getElementById("modal").hidden) closeModal();
  refreshAll();
  const nodes = api("list_nodes");
  const first = added.find(id => nodes.some(n => n.id === id)) || (nodes[0] && nodes[0].id);
  if (first) selectNode(first);
  autosave();
  return true;
}

// ---------------------------------------------------------------------------
// Google Drive
//
// The library can be saved to, and opened from, the user's Google Drive. The
// site has no server, so sign-in is Google's browser flow: Google Identity
// Services hands the page a short-lived access token (about an hour), kept
// in memory only -- never stored -- and the page calls the Drive API with it.
// The permission asked for is drive.file: the app sees only the files it
// created (or the user opened with it), nothing else in the Drive.
//
// This browser remembers which Drive file the library is linked to, and that
// file's modification time when it was last saved or loaded here. Saving
// checks it first: if the Drive copy changed since (another device, say), it
// asks before overwriting.
// ---------------------------------------------------------------------------
const DRIVE_CLIENT_ID = "241123548928-gun9itg48t919k874ahn31v3m1hv48mk.apps.googleusercontent.com";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE_KEY = "tropcurves.drive.v1";            // the linked file, per browser
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const drive = { token: null, expires: 0, client: null, pending: null, user: null, gis: null };

function loadDriveLink() {
  try { return JSON.parse(localStorage.getItem(DRIVE_KEY) || "null"); } catch (e) { return null; }
}
function saveDriveLink(link) {
  try {
    if (link) localStorage.setItem(DRIVE_KEY, JSON.stringify(link));
    else localStorage.removeItem(DRIVE_KEY);
  } catch (e) { /* ignore */ }
}

function loadGis() {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  if (!drive.gis) drive.gis = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { drive.gis = null; reject(new Error("could not load Google sign-in (are you offline?)")); };
    document.head.appendChild(s);
  });
  return drive.gis;
}

const driveSignedIn = () => !!drive.token && Date.now() < drive.expires - 60000;

function driveTokenClient() {
  if (!drive.client) {
    const settle = (ok, value) => {
      const p = drive.pending; drive.pending = null;
      if (p) (ok ? p.resolve : p.reject)(value);
    };
    drive.client = google.accounts.oauth2.initTokenClient({
      client_id: DRIVE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: resp => {
        if (!resp || resp.error) { settle(false, new Error((resp && (resp.error_description || resp.error)) || "sign-in failed")); return; }
        drive.token = resp.access_token;
        drive.expires = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
        settle(true);
      },
      error_callback: err => settle(false, new Error(
        err && err.type === "popup_closed" ? "sign-in was cancelled"
        : err && err.type === "popup_failed_to_open" ? "the browser blocked Google's sign-in window; allow pop-ups for this site"
        : (err && err.message) || "sign-in failed")),
    });
  }
  return drive.client;
}

// A token, asking Google for one if there is none. Google's window may open,
// which browsers allow only straight from a click -- so call this directly in
// a click handler, before awaiting anything (Google's script must be loaded).
function ensureDriveToken() {
  if (driveSignedIn()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    drive.pending = { resolve, reject };
    driveTokenClient().requestAccessToken({ prompt: "" });
  });
}

function driveSignOut() {
  const t = drive.token;
  drive.token = null; drive.expires = 0; drive.user = null;
  try { if (t) google.accounts.oauth2.revoke(t, () => {}); } catch (e) { /* ignore */ }
}

async function driveFetch(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: "Bearer " + drive.token } });
  if (r.status === 401) {
    drive.token = null;
    throw new Error("your Google session expired; press the button again to sign back in");
  }
  if (!r.ok) {
    let msg = r.status + " " + r.statusText;
    try { const j = await r.json(); if (j.error && j.error.message) msg = j.error.message; } catch (e) { /* keep */ }
    const err = new Error("Google Drive: " + msg);
    err.status = r.status;
    throw err;
  }
  return r;
}

const FILE_FIELDS = "id,name,modifiedTime";

async function driveWhoAmI() {
  const r = await driveFetch(`${DRIVE_API}/about?fields=user(displayName,emailAddress)`);
  return (await r.json()).user;
}
async function driveListFiles() {
  const q = encodeURIComponent("trashed=false and mimeType='application/json'");
  const r = await driveFetch(`${DRIVE_API}/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=100&spaces=drive&fields=files(${FILE_FIELDS})`);
  return (await r.json()).files || [];
}
async function driveMeta(id) {
  const r = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=${FILE_FIELDS},trashed`);
  return r.json();
}
async function driveDownload(id) {
  const r = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?alt=media`);
  return r.text();
}
async function driveCreate(name, text) {
  const boundary = "tropcurves" + Math.random().toString(36).slice(2);
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name: name, mimeType: "application/json" }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` + text + `\r\n--${boundary}--`;
  const r = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=multipart&fields=${FILE_FIELDS}`, {
    method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: body });
  return r.json();
}
async function driveUpdate(id, text) {
  const r = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=${FILE_FIELDS}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: text });
  return r.json();
}

function fmtWhen(iso) {
  try { return new Date(iso).toLocaleString(); } catch (e) { return iso; }
}

function openDriveDialog() {
  const body = dialogHead("drive", "Google Drive",
    "Save the library to your Google Drive, or open one saved there. The app can " +
    "see only the files it saved itself, nothing else in your Drive.");
  const panel = document.createElement("div");
  panel.className = "drive-panel";
  const status = document.createElement("div");
  status.className = "status";
  body.append(panel, status, errBox());
  openModal();
  const say = (text, warn) => { status.textContent = text || ""; status.className = "status" + (warn ? " warn" : ""); };
  const fail = e => { say(e.message, true); draw(); };
  const button = (text, cls, onclick) => {
    const b = document.createElement("button");
    b.type = "button"; if (cls) b.className = cls;
    b.textContent = text; b.onclick = onclick;
    return b;
  };
  const section = title => {
    const h = document.createElement("h3");
    h.className = "eval-head"; h.textContent = title;
    panel.appendChild(h);
  };
  // every Drive action: token first (from the click itself), then the work
  const act = (work, busyText) => {
    say(busyText || "Working…");
    ensureDriveToken()
      .then(async () => { if (!drive.user) drive.user = await driveWhoAmI(); return work(); })
      .catch(fail);
  };

  const saveTo = async (link, force) => {
    const text = api("save");
    if (!force) {
      let meta = null;
      try { meta = await driveMeta(link.id); }
      catch (e) { if (e.status !== 404) throw e; }
      if (!meta || meta.trashed) {
        saveDriveLink(null);
        await relist();
        say(`“${link.name}” is no longer in your Drive; save the library as a new file instead.`, true);
        draw(); return;
      }
      if (link.modifiedTime && meta.modifiedTime !== link.modifiedTime) {
        confirmOverwrite(link, meta); return;
      }
    }
    const out = await driveUpdate(link.id, text);
    saveDriveLink({ id: out.id, name: out.name, modifiedTime: out.modifiedTime, at: new Date().toISOString() });
    await relist();
    say(`Saved to “${out.name}” in your Drive.`);
    draw();
  };
  const confirmOverwrite = (link, meta) => {
    panel.innerHTML = "";
    const p = document.createElement("p");
    p.className = "drive-warn";
    p.textContent = `“${meta.name}” in your Drive was changed on ${fmtWhen(meta.modifiedTime)}, ` +
      "after this browser last saved or opened it (from another device, perhaps). " +
      "Saving now replaces that version.";
    panel.append(p, row([
      button("Overwrite it", "danger", () => act(() => saveTo(link, true), "Saving…")),
      button("Save as a new file instead", "", () => act(() => saveNew(), "Saving…")),
      button("Cancel", "", () => { say(""); draw(); }),
    ]));
    say("");
  };
  let nameInput = null;
  const saveNew = async () => {
    const raw = (nameInput && nameInput.value.trim()) || "tropical-library";
    const name = /\.json$/i.test(raw) ? raw : raw + ".json";
    const out = await driveCreate(name, api("save"));
    saveDriveLink({ id: out.id, name: out.name, modifiedTime: out.modifiedTime, at: new Date().toISOString() });
    await relist();
    say(`Saved as “${out.name}” in your Drive.`);
    draw();
  };
  const openFile = async f => {
    const text = await driveDownload(f.id);
    say("");
    offerImport(text, f.name, append => {
      // replacing the library makes it this file's; adding to it does not
      if (!append) saveDriveLink({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, at: new Date().toISOString() });
    });
  };
  let files = null;
  const list = async () => { files = await driveListFiles(); say(""); draw(); };
  // after a save, a list already on show is out of date
  const relist = async () => { if (files !== null) files = await driveListFiles(); };

  const draw = () => {
    panel.innerHTML = "";
    if (!driveSignedIn()) {
      const p = document.createElement("p");
      p.className = "muted"; p.style.margin = "0 0 8px";
      p.textContent = "Sign in with the Google account whose Drive you want to use. " +
        "Google asks once for permission; the sign-in lasts about an hour, or until the page is reloaded.";
      panel.append(p, row([button("Sign in with Google", "primary", () => act(list, "Signing in…"))]));
      return;
    }
    const who = document.createElement("div");
    who.className = "drive-who";
    const u = drive.user || {};
    who.textContent = "Signed in as " + (u.displayName ? `${u.displayName} (${u.emailAddress})` : u.emailAddress || "your Google account");
    who.appendChild(button("Sign out", "small", () => { driveSignOut(); files = null; say("Signed out."); draw(); }));
    panel.appendChild(who);

    section("Save the library");
    const link = loadDriveLink();
    if (link) {
      const p = document.createElement("p");
      p.className = "muted"; p.style.margin = "0 0 6px";
      p.textContent = `Linked to “${link.name}”` + (link.at ? `, last saved or opened here ${fmtWhen(link.at)}.` : ".");
      panel.append(p, row([
        button(`Save to “${link.name}”`, "primary", () => act(() => saveTo(link, false), "Saving…")),
        button("Unlink", "small", () => { saveDriveLink(null); say(""); draw(); }),
      ]));
    }
    nameInput = document.createElement("input");
    nameInput.type = "text"; nameInput.id = "drive-name";
    nameInput.value = link ? link.name.replace(/\.json$/i, "") + " copy" : "tropical-library";
    panel.append(labeled(link ? "Or save as a new file" : "File name", nameInput),
                 row([button("Save as a new file", link ? "" : "primary", () => act(saveNew, "Saving…"))]));

    section("Open from Drive");
    if (files === null) {
      panel.appendChild(row([button("Show my files", "", () => act(list, "Loading…"))]));
      return;
    }
    if (!files.length) {
      const p = document.createElement("p");
      p.className = "muted"; p.style.margin = "0";
      p.textContent = "No library files saved by this app yet.";
      panel.appendChild(p);
    }
    const ul = document.createElement("div");
    ul.className = "drive-files";
    files.forEach(f => {
      const r = document.createElement("div");
      r.className = "drive-file";
      const name = document.createElement("span");
      name.className = "tname"; name.textContent = f.name;
      const when = document.createElement("span");
      when.className = "muted"; when.textContent = fmtWhen(f.modifiedTime);
      r.append(name, when, button("Open", "small", () => act(() => openFile(f), "Opening…")));
      ul.appendChild(r);
    });
    panel.append(ul, row([button("Refresh", "small", () => act(list, "Loading…"))]));
  };

  say("Loading Google sign-in…");
  loadGis().then(() => { say(""); draw(); }, e => say(e.message, true));
}

// ---------------------------------------------------------------------------
// GitHub
//
// Open a workspace file from a GitHub repository and commit the library back
// to it. The site has no server, so GitHub's sign-in flows (which need a
// server-side secret) are out; instead the user pastes a fine-grained
// personal access token, kept in this browser until "Forget" and sent only to
// api.github.com. Without a token, public repositories open read-only.
//
// Everything goes through the REST API, whose Contents endpoint makes real
// commits. The library remembers the file it was opened from (the *link*):
// repository, branch, path, the file's blob sha and the commit it was read
// at. Committing to the same branch passes that blob sha, so GitHub refuses
// (409) if the file changed there meanwhile -- the conflict check; a new
// branch starts at the commit the file was read at, so a pull request from it
// shows only this change.
// ---------------------------------------------------------------------------
const GH_TOKEN_KEY = "tropcurves.github.token.v1";
const GH_KEY = "tropcurves.github.v1";            // link and last choices, per browser
const GH_API = "https://api.github.com";
const GH_TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

function ghToken() { try { return localStorage.getItem(GH_TOKEN_KEY) || ""; } catch (e) { return ""; } }
function setGhToken(t) {
  try { if (t) localStorage.setItem(GH_TOKEN_KEY, t); else localStorage.removeItem(GH_TOKEN_KEY); }
  catch (e) { /* ignore */ }
}
function loadGh() { try { return JSON.parse(localStorage.getItem(GH_KEY) || "{}"); } catch (e) { return {}; } }
function saveGh(state) { try { localStorage.setItem(GH_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }

// "owner/repo", or a github.com link to a repository, branch or file
function parseGhRepo(input) {
  let s = (input || "").trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/]+)\/([^/]+)(?:\/(?:blob|tree)\/([^/]+)(?:\/(.+))?)?$/);
  if (m) return { owner: m[1], repo: m[2], branch: m[3] || null, path: m[4] ? decodeURIComponent(m[4]) : null };
  const p = s.match(/^([\w.-]+)\/([\w.-]+)$/);
  return p ? { owner: p[1], repo: p[2], branch: null, path: null } : null;
}
const ghPath = p => p.split("/").map(encodeURIComponent).join("/");
function utf8ToB64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64ToUtf8(b64) {
  const bin = atob((b64 || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function ghFetch(path, opts = {}) {
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(opts.headers || {}) };
  const t = ghToken();
  if (t) headers.Authorization = "Bearer " + t;
  if (opts.body && typeof opts.body !== "string") { headers["Content-Type"] = "application/json"; opts = { ...opts, body: JSON.stringify(opts.body) }; }
  let r;
  try { r = await fetch(GH_API + path, { ...opts, headers }); }
  catch (e) { throw new Error("could not reach GitHub (are you offline?)"); }
  if (r.ok) return r.status === 204 ? null : r.json();
  let msg = r.statusText;
  try { const j = await r.json(); if (j.message) msg = j.message; } catch (e) { /* keep */ }
  let text;
  if (r.status === 401) text = "GitHub rejected the token (expired or mistyped?) — forget it and paste a new one";
  else if (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0") {
    const reset = +r.headers.get("x-ratelimit-reset") * 1000;
    text = "GitHub's rate limit is used up" + (reset ? ` until ${new Date(reset).toLocaleTimeString()}` : "") +
      (t ? "" : "; with a token the limit is much higher");
  } else if (r.status === 403) text = "the token is not allowed to do this here: " + msg +
    " (it needs this repository, with Contents: Read and write" + (path.endsWith("/pulls") ? " and Pull requests: Read and write" : "") + ")";
  else if (r.status === 404) text = "not found on GitHub — check the repository, branch and path" + (t ? "" : " (a private repository needs a token)");
  else text = "GitHub: " + msg;
  const err = new Error(text);
  err.status = r.status;
  throw err;
}

const ghRepoInfo = (o, r) => ghFetch(`/repos/${o}/${r}`);
const ghUser = () => ghFetch("/user");
async function ghBranches(o, r) { return (await ghFetch(`/repos/${o}/${r}/branches?per_page=100`)).map(b => b.name); }
async function ghHead(o, r, branch) { return (await ghFetch(`/repos/${o}/${r}/git/ref/heads/${ghPath(branch)}`)).object.sha; }
async function ghJsonFiles(o, r, ref) {
  const t = await ghFetch(`/repos/${o}/${r}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
  return t.tree.filter(x => x.type === "blob" && /\.json$/i.test(x.path)).map(x => x.path);
}
// the file's text and blob sha at a ref (a branch or a commit)
async function ghGetFile(o, r, path, ref) {
  const f = await ghFetch(`/repos/${o}/${r}/contents/${ghPath(path)}?ref=${encodeURIComponent(ref)}`);
  if (Array.isArray(f) || f.type !== "file") throw new Error(`“${path}” is not a file`);
  let b64 = f.content;
  if (!b64 && f.size > 0) b64 = (await ghFetch(`/repos/${o}/${r}/git/blobs/${f.sha}`)).content;   // over 1 MB
  return { text: b64ToUtf8(b64), sha: f.sha, name: f.name, path: f.path };
}
const ghPutFile = (o, r, path, body) =>
  ghFetch(`/repos/${o}/${r}/contents/${ghPath(path)}`, { method: "PUT", body });
const ghCreateBranch = (o, r, name, sha) =>
  ghFetch(`/repos/${o}/${r}/git/refs`, { method: "POST", body: { ref: "refs/heads/" + name, sha } });
const ghCommits = (o, r, path, branch) =>
  ghFetch(`/repos/${o}/${r}/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(branch)}&per_page=30`);
const ghCreatePR = (o, r, body) => ghFetch(`/repos/${o}/${r}/pulls`, { method: "POST", body });

const shortSha = s => (s || "").slice(0, 7);
const ghLinkText = l => `${l.owner}/${l.repo} · ${l.branch} · ${l.path}`;
function ghBranchName() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `tropical-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function openGitHubDialog() {
  const body = dialogHead("github", "GitHub",
    "Open a workspace file from a GitHub repository, and commit the library back to it.");
  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.add("wide");
  const panel = document.createElement("div");
  panel.className = "gh-panel";
  const status = document.createElement("div");
  status.className = "status";
  body.append(panel, status, errBox());
  openModal();

  const st = loadGh();
  let user = null;                  // the token's account, once checked
  let repoInfo = null;              // the repository being browsed: { owner, repo, default_branch, push }
  let branches = [], files = null, history = null;
  let pending = null;               // a conflict waiting for a decision
  let prOffer = null;               // { head, base } after committing to a new branch
  let lastPR = null;                // the pull request just opened

  const say = (text, warn) => { status.textContent = text || ""; status.className = "status" + (warn ? " warn" : ""); };
  const button = (text, cls, onclick) => {
    const b = document.createElement("button");
    b.type = "button"; if (cls) b.className = cls;
    b.textContent = text; b.onclick = onclick;
    return b;
  };
  const section = title => {
    const h = document.createElement("h3");
    h.className = "eval-head"; h.textContent = title;
    panel.appendChild(h);
  };
  const para = (text, cls = "muted") => {
    const p = document.createElement("p");
    p.className = cls; p.style.margin = "0 0 6px";
    p.textContent = text;
    return p;
  };
  const act = async (work, busy) => {
    say(busy || "Working…");
    try { await work(); }
    catch (e) { say(e.message, true); }
    draw();
  };
  const link = () => loadGh().link || null;
  const setLink = l => { const s = loadGh(); s.link = l; saveGh(s); };
  const remember = (k, v) => { const s = loadGh(); s[k] = v; saveGh(s); };

  // -- operations --------------------------------------------------------
  const loadRepo = async input => {
    const p = parseGhRepo(input);
    if (!p) throw new Error("write the repository as owner/repo, or paste its GitHub link");
    const info = await ghRepoInfo(p.owner, p.repo);
    repoInfo = { owner: p.owner, repo: p.repo, default_branch: info.default_branch,
                 push: !!(info.permissions && info.permissions.push) };
    branches = await ghBranches(p.owner, p.repo);
    const branch = p.branch && branches.includes(p.branch) ? p.branch
      : (st.branch && st.repo === `${p.owner}/${p.repo}` && branches.includes(st.branch) ? st.branch : info.default_branch);
    remember("repo", `${p.owner}/${p.repo}`); remember("branch", branch);
    if (p.path) remember("path", p.path);
    files = await ghJsonFiles(p.owner, p.repo, branch);
    say("");
  };
  const switchBranch = async branch => {
    remember("branch", branch);
    files = await ghJsonFiles(repoInfo.owner, repoInfo.repo, branch);
    say("");
  };
  // read at the branch's head commit, so a new branch can start from it
  const openFile = async (path, version) => {
    const { owner, repo } = repoInfo;
    const branch = loadGh().branch || repoInfo.default_branch;
    const commit = version ? version.sha : await ghHead(owner, repo, branch);
    const f = await ghGetFile(owner, repo, path, commit);
    remember("path", f.path);
    say("");
    offerImport(f.text, f.name, append => {
      // replacing the library links it to the file; adding to it does not
      if (append) return;
      setLink({ owner, repo, branch, path: f.path, sha: f.sha, commit,
                defaultBranch: repoInfo.default_branch, at: new Date().toISOString(),
                version: version ? { sha: version.sha, date: version.date } : null });
      pending = null; prOffer = null; history = null;
    });
  };
  const commit = async (target, message, newBranch, force) => {
    const l = link();
    const { owner, repo } = l;
    let branch = l.branch, sha = l.sha;
    if (target === "new") {
      branch = (newBranch || "").trim();
      if (!branch) throw new Error("name the new branch");
      try { await ghCreateBranch(owner, repo, branch, l.commit); }
      catch (e) { if (e.status === 422) throw new Error(`a branch “${branch}” already exists — choose another name`); throw e; }
    } else if (force) {
      try { sha = (await ghGetFile(owner, repo, l.path, branch)).sha; }
      catch (e) { if (e.status === 404) sha = undefined; else throw e; }
    }
    let out;
    try {
      out = await ghPutFile(owner, repo, l.path, {
        message: message || `Update ${l.path} from Tropical Curves`,
        content: utf8ToB64(api("save")), branch, ...(sha ? { sha } : {}) });
    } catch (e) {
      if ((e.status === 409 || e.status === 422) && target !== "new") {
        pending = { message };
        say(""); return;
      }
      throw e;
    }
    setLink({ ...l, branch, sha: out.content.sha, commit: out.commit.sha, at: new Date().toISOString(), version: null });
    pending = null; history = null;
    prOffer = target === "new" ? { head: branch, base: l.branch } : null;
    say(`Committed ${shortSha(out.commit.sha)} to ${branch}.`);
  };
  const saveNewFile = async (path, message) => {
    if (!repoInfo) throw new Error("load a repository first");
    path = (path || "").trim().replace(/^\/+/, "");
    if (!path) throw new Error("name the file, e.g. tropical-library.json");
    if (!/\.json$/i.test(path)) path += ".json";
    const { owner, repo } = repoInfo;
    const branch = loadGh().branch || repoInfo.default_branch;
    let out;
    try {
      out = await ghPutFile(owner, repo, path, {
        message: message || `Add ${path} from Tropical Curves`, content: utf8ToB64(api("save")), branch });
    } catch (e) {
      if (e.status === 422) throw new Error(`“${path}” already exists on ${branch} — open it to commit to it, or choose another name`);
      throw e;
    }
    setLink({ owner, repo, branch, path: out.content.path, sha: out.content.sha, commit: out.commit.sha,
              defaultBranch: repoInfo.default_branch, at: new Date().toISOString(), version: null });
    files = null; history = null; prOffer = null;
    say(`Committed ${shortSha(out.commit.sha)}: added ${out.content.path} to ${branch}.`);
  };
  const openPR = async (head, base, title, text) => {
    const l = link();
    const pr = await ghCreatePR(l.owner, l.repo, { head, base, title: title || `Update ${l.path}`, body: text || "" });
    prOffer = null;
    say("");
    lastPR = pr;
  };

  // -- drawing -------------------------------------------------------------
  const draw = () => {
    panel.innerHTML = "";
    const token = ghToken();

    // token
    section("Access");
    if (token) {
      const who = document.createElement("div");
      who.className = "drive-who";
      who.textContent = user ? `Token for ${user.login}${user.name ? " (" + user.name + ")" : ""}` : "A token is saved in this browser.";
      who.appendChild(button("Forget token", "small", () => { setGhToken(""); user = null; say("Token forgotten."); draw(); }));
      panel.appendChild(who);
    } else {
      panel.appendChild(para("No token: public repositories open read-only. To commit, paste a fine-grained " +
        "personal access token for the repository, with Contents: Read and write (and Pull requests: Read and " +
        "write for pull requests). It is kept in this browser and sent only to GitHub."));
      const a = document.createElement("a");
      a.href = GH_TOKEN_URL; a.target = "_blank"; a.rel = "noopener";
      a.textContent = "Create a token on GitHub →";
      a.className = "gh-link";
      const inp = document.createElement("input");
      inp.type = "password"; inp.id = "gh-token"; inp.placeholder = "github_pat_…"; inp.autocomplete = "off";
      panel.append(a, labeled("Token", inp), row([button("Save token", "primary", () => act(async () => {
        const t = inp.value.trim();
        if (!t) throw new Error("paste the token first");
        setGhToken(t);
        try { user = await ghUser(); }
        catch (e) { setGhToken(""); throw e; }
        say(`Token saved for ${user.login}.`);
      }, "Checking the token…"))]));
    }

    // the linked file
    const l = link();
    if (l) {
      section("Linked file");
      panel.appendChild(para(ghLinkText(l) + (l.version
        ? ` — an older version (commit ${shortSha(l.version.sha)}, ${fmtWhen(l.version.date)})`
        : ` — at commit ${shortSha(l.commit)}`), ""));
      if (pending) {
        const p = para(`“${l.path}” changed on ${l.branch} after it was opened here (someone else's commit, or ` +
          "another device). Committing now would replace that change.", "drive-warn");
        const nb = document.createElement("input");
        nb.type = "text"; nb.value = ghBranchName();
        panel.append(p, labeled("New branch", nb), row([
          button("Commit to the new branch instead", "primary", () => act(() => commit("new", pending.message, nb.value), "Committing…")),
          button("Overwrite on " + l.branch, "danger", () => act(() => commit("same", pending.message, null, true), "Committing…")),
          button("Cancel", "", () => { pending = null; say(""); draw(); }),
        ]));
      } else if (token) {
        const msg = document.createElement("input");
        msg.type = "text"; msg.id = "gh-message"; msg.value = `Update ${l.path} from Tropical Curves`;
        const radios = document.createElement("div");
        radios.className = "gh-target";
        const mk = (val, label, checked) => {
          const lab = document.createElement("label"); lab.className = "check";
          const r = document.createElement("input"); r.type = "radio"; r.name = "gh-target"; r.value = val; r.checked = checked;
          lab.append(r, document.createTextNode(label));
          return lab;
        };
        const nb = document.createElement("input");
        nb.type = "text"; nb.id = "gh-new-branch"; nb.value = ghBranchName();
        radios.append(mk("same", `Commit to ${l.branch}`, true), mk("new", "Commit to a new branch:", false), nb);
        nb.addEventListener("focus", () => { radios.querySelector('input[value="new"]').checked = true; });
        panel.append(labeled("Commit message", msg), radios, row([button("Commit", "primary", () => {
          const target = radios.querySelector("input[name=gh-target]:checked").value;
          act(() => commit(target, msg.value.trim(), nb.value), "Committing…");
        })]));
      } else {
        panel.appendChild(para("Save a token above to commit."));
      }

      // pull request: after a new-branch commit, or whenever on another branch than the default
      const base = prOffer ? prOffer.base : l.defaultBranch;
      if (token && !pending && l.branch !== base) {
        const title = document.createElement("input");
        title.type = "text"; title.id = "gh-pr-title"; title.value = `Update ${l.path}`;
        const text = document.createElement("textarea");
        text.rows = 2; text.className = "type-desc"; text.placeholder = "Description (optional)";
        panel.append(para(`Open a pull request from ${l.branch} into ${base}:`, ""), labeled("Title", title), text,
          row([button("Open pull request", "", () => act(() => openPR(l.branch, base, title.value.trim(), text.value), "Opening…"))]));
      }
      if (lastPR) {
        const a = document.createElement("a");
        a.href = lastPR.html_url; a.target = "_blank"; a.rel = "noopener"; a.className = "gh-link";
        a.textContent = `Pull request #${lastPR.number} opened →`;
        panel.appendChild(a);
      }

      // history
      if (history === null) {
        panel.appendChild(row([button("Show history", "small", () => act(async () => {
          history = await ghCommits(l.owner, l.repo, l.path, l.branch); say("");
        }, "Loading history…")), button("Unlink", "small", () => { setLink(null); history = null; prOffer = null; pending = null; say(""); draw(); })]));
      } else {
        const list = document.createElement("div");
        list.className = "gh-history";
        if (!history.length) list.appendChild(para("No commits found for this file."));
        history.forEach(c => {
          const r = document.createElement("div");
          r.className = "gh-commit";
          const what = document.createElement("span");
          what.innerHTML = `<b>${escapeHtml(c.commit.message.split("\n")[0])}</b><br>
            <span class="muted">${escapeHtml(shortSha(c.sha))} · ${escapeHtml(c.commit.author ? c.commit.author.name : "")} ·
            ${escapeHtml(fmtWhen(c.commit.author ? c.commit.author.date : ""))}</span>`;
          r.append(what, button("Open this version", "small", () => act(async () => {
            if (!repoInfo || repoInfo.owner !== l.owner || repoInfo.repo !== l.repo) await loadRepo(`${l.owner}/${l.repo}`);
            remember("branch", l.branch);
            await openFile(l.path, { sha: c.sha, date: c.commit.author ? c.commit.author.date : "" });
          }, "Opening…")));
          list.appendChild(r);
        });
        panel.appendChild(list);
      }
    }

    // open / browse
    section("Open from a repository");
    const repoIn = document.createElement("input");
    repoIn.type = "text"; repoIn.id = "gh-repo"; repoIn.placeholder = "owner/repo, or a GitHub link";
    repoIn.value = repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : (st.repo || "");
    panel.append(labeled("Repository", repoIn), row([button("Load", repoInfo ? "small" : "primary",
      () => act(() => loadRepo(repoIn.value), "Loading the repository…"))]));
    if (repoInfo) {
      const cur = loadGh().branch || repoInfo.default_branch;
      const sel = document.createElement("select");
      sel.id = "gh-branch";
      branches.forEach(b => sel.appendChild(new Option(b + (b === repoInfo.default_branch ? " (default)" : ""), b)));
      sel.value = cur;
      sel.onchange = () => act(() => switchBranch(sel.value), "Loading…");
      panel.appendChild(labeled("Branch", sel));
      if (files && files.length) {
        const list = document.createElement("div");
        list.className = "drive-files gh-files";
        files.forEach(path => {
          const r = document.createElement("div");
          r.className = "drive-file";
          const name = document.createElement("span"); name.className = "tname"; name.textContent = path;
          const gap = document.createElement("span");
          r.append(name, gap, button("Open", "small", () => act(() => openFile(path), "Opening…")));
          list.appendChild(r);
        });
        panel.appendChild(list);
      } else if (files) {
        panel.appendChild(para(`No .json files on ${cur}.`));
      }
      if (token) {
        const path = document.createElement("input");
        path.type = "text"; path.id = "gh-new-path"; path.value = "tropical-library.json";
        panel.append(labeled(`Or commit the library as a new file on ${cur}`, path),
          row([button("Commit as a new file", "", () => act(() => saveNewFile(path.value), "Committing…"))]));
      }
    }
  };

  draw();
  if (ghToken()) act(async () => { user = await ghUser(); say(""); }, "Checking the token…");
  if (st.repo) act(() => loadRepo(st.repo), "Loading the repository…");
}

function openNewDialog() {
  const body = document.getElementById("modal-body");
  body.innerHTML = `<h2>New type</h2>
    <p class="muted">Start from a preset:</p>
    <div class="reslist">
      <button data-preset="line">Tropical line (unit triangle)</button>
      <button data-preset="caterpillar_square">4-ended curve (unit square)</button>
    </div>
    <h3 style="margin-top:16px">From a subdivision</h3>
    <div class="reslist"><button id="open-editor" class="primary">Draw a subdivision…</button></div>
    <details class="dbg" style="margin-top:10px">
      <summary>or paste as text</summary>
      <p class="muted">One cell per line, each a list of lattice points, e.g.
        <code>[[0,0],[1,0],[0,1]]</code>. Parallelograms become crossings.</p>
      <textarea id="subdiv-input" rows="5" class="dbg-text"
        placeholder="[[0,0],[1,0],[0,1]]&#10;[[1,0],[1,1],[0,1]]"></textarea>
      <div id="subdiv-err" class="err"></div>
      <div style="margin-top:6px"><button id="subdiv-create">Create from text</button></div>
    </details>`;
  body.querySelectorAll("button[data-preset]").forEach(b => {
    b.onclick = () => {
      const summ = api("add_preset", b.dataset.preset);
      closeModal(); refreshAll(); selectNode(summ.id); autosave();
    };
  });
  document.getElementById("open-editor").onclick = openSubdivisionEditor;
  document.getElementById("subdiv-create").onclick = () => {
    const errEl = document.getElementById("subdiv-err");
    errEl.textContent = "";
    let cells;
    try {
      cells = parseSubdivision(document.getElementById("subdiv-input").value);
    } catch (e) { errEl.textContent = "Could not parse: " + e.message; return; }
    try {
      const summ = api("add_from_subdivision", cells, null);
      closeModal(); refreshAll(); selectNode(summ.id); autosave();
    } catch (e) { errEl.textContent = e.message; }
  };
  attachDialogHelp("new");
  openModal();
}

function openSettingsDialog() {
  const s = loadSettings();
  const hasOverride = isHex6(s.defaultColor);
  const body = document.getElementById("modal-body");
  body.innerHTML = `<h2>Display settings</h2>
    <div class="ctrl-group">
      <label for="" id="set-default-label">Default edge / end / marking color</label>
      <div id="set-default-slot"></div>
      <p class="muted" id="set-default-note" style="margin:4px 0 0"></p>
      <div class="row" style="margin-top:8px">
        <button id="set-default-auto" class="small">Use automatic (theme-based)</button>
      </div>
    </div>
    <h3 style="margin-top:18px">Labels</h3>
    <p class="muted" style="margin:4px 0 8px">Names drawn next to each element.
      They are placed clear of the curve, so hiding them frees up room.</p>
    <label class="check"><input type="checkbox" id="set-edge-labels"> Edge and end names</label>
    <label class="check"><input type="checkbox" id="set-mark-labels"> Marking names</label>
    <h3 style="margin-top:18px">Edges</h3>
    <label class="check"><input type="checkbox" id="set-wide-even"> Draw even edges wider
      (edges and ends of weight 2, 4, …)</label>
    <h3 style="margin-top:18px">Background</h3>
    <p class="muted" style="margin:4px 0 8px">This is the background behind the
      curve — match it to wherever you paste. The page, borders and text are
      derived from it.</p>
    <label>Curve background</label>
    <div id="set-bg-slot"></div>
    <div class="swatches" id="bg-swatches"></div>
    <div class="row" style="margin-top:8px">
      <button id="set-bg-auto" class="small">Use automatic (system light/dark)</button>
    </div>`;

  const note = document.getElementById("set-default-note");
  const setNote = () => {
    note.textContent = isHex6(loadSettings().defaultColor)
      ? "Applies to any edge, end, or marking left at its default color."
      : "Automatic: follows your light/dark theme. Applies to any edge, end, or marking left at its default color.";
  };
  setNote();

  const defaultField = colorField(s.defaultColor, (hex) => {
    const s2 = loadSettings(); s2.defaultColor = hex; saveSettings(s2);
    setNote();
    if (selectedId) renderSelected();
  }, { live: true, fallback: defaultColorHex });
  document.getElementById("set-default-slot").appendChild(defaultField);

  const bindLabelToggle = (id, key) => {
    const box = document.getElementById(id);
    box.checked = loadSettings()[key] !== false;
    box.onchange = () => {
      const s2 = loadSettings();
      if (box.checked) delete s2[key]; else s2[key] = false;
      saveSettings(s2);
      if (selectedId) renderSelected();
    };
  };
  bindLabelToggle("set-edge-labels", "edgeLabels");
  bindLabelToggle("set-mark-labels", "markingLabels");
  const wide = document.getElementById("set-wide-even");
  wide.checked = wideEvenEdges();
  wide.onchange = () => {
    const s2 = loadSettings();
    if (wide.checked) s2.wideEven = true; else delete s2.wideEven;
    saveSettings(s2);
    if (selectedId) renderSelected();
  };

  // the background has its own swatches (BG_PRESETS) right below it
  const bgField = colorField(loadSettings().bgColor, (hex) => setBackground(hex),
    { live: true, fallback: currentBgHex, presets: false });
  document.getElementById("set-bg-slot").appendChild(bgField);

  function setBackground(hex) {
    const s2 = loadSettings();
    if (hex) s2.bgColor = hex; else delete s2.bgColor;
    saveSettings(s2);
    applyBackgroundTheme(hex);
    bgField.setValue(hex || null);
    // the default curve color follows the theme when not overridden
    if (!isHex6(loadSettings().defaultColor)) defaultField.setValue(null);
    if (selectedId) renderSelected();
  }
  const swatches = document.getElementById("bg-swatches");
  BG_PRESETS.forEach(([hex, label]) => {
    const b = document.createElement("button");
    b.className = "swatch";
    b.style.background = hex;
    b.title = label;
    b.setAttribute("aria-label", label);
    b.onclick = () => setBackground(hex);
    swatches.appendChild(b);
  });
  document.getElementById("set-bg-auto").onclick = () => setBackground(null);
  document.getElementById("set-default-auto").onclick = () => {
    const s2 = loadSettings(); delete s2.defaultColor; saveSettings(s2);
    defaultField.setValue(null);
    setNote();
    if (selectedId) renderSelected();
  };
  attachDialogHelp("settings");
  openModal();
}

function parseSubdivision(text) {
  // Accept a JSON array of cells, or one cell per non-empty line.
  const trimmed = text.trim();
  if (!trimmed) throw new Error("empty");
  try {
    const asJson = JSON.parse(trimmed);
    if (Array.isArray(asJson) && asJson.length && Array.isArray(asJson[0]) &&
        asJson[0].length && Array.isArray(asJson[0][0])) {
      return asJson; // already a list of cells
    }
  } catch (e) { /* fall through to line mode */ }
  return trimmed.split("\n").map(l => l.trim()).filter(Boolean).map(l => JSON.parse(l));
}

function openModal() {
  closeHelp();
  document.getElementById("modal").hidden = false;
  if (!document.querySelector("#modal-body .help-btn")) console.warn("dialog without a help button");
}
function closeModal() {
  closeHelp();
  const m = document.getElementById("modal");
  m.hidden = true;
  const card = m.querySelector(".modal-card");
  if (card) card.classList.remove("wide");
  ED = null;
}

// ---------------------------------------------------------------------------
// visual subdivision editor
// ---------------------------------------------------------------------------
const ED_VBW = 680, ED_VBH = 440, ED_PAD = 28;
let ED = null;

// With onCreate, the cells go to it (the moduli page uses the editor so)
// instead of becoming a type of the library.
function openSubdivisionEditor(onCreate) {
  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.add("wide");
  ED = { xmin: 0, xmax: 5, ymin: 0, ymax: 5, cells: [], current: [],
         onCreate: typeof onCreate === "function" ? onCreate : null };
  const body = document.getElementById("modal-body");
  body.innerHTML = `
    <h2>Draw a subdivision</h2>
    <p class="muted">Click lattice points to trace each cell; click the first point again (or “Finish cell”) to close it.
      Parallelograms are detected automatically and become crossings.</p>
    <div class="editor-toolbar">
      <label>x <input id="ed-xmin" type="number" value="0"> to <input id="ed-xmax" type="number" value="5"></label>
      <label>y <input id="ed-ymin" type="number" value="0"> to <input id="ed-ymax" type="number" value="5"></label>
      <button id="ed-resize" class="small">Resize grid</button>
      <span style="flex:1"></span>
      <button id="ed-finish" class="small">Finish cell</button>
      <button id="ed-undo" class="small">Undo point</button>
      <button id="ed-delcell" class="small">Delete last cell</button>
      <button id="ed-clear" class="small danger">Clear</button>
    </div>
    <svg id="editor-svg" viewBox="0 0 ${ED_VBW} ${ED_VBH}"></svg>
    <div class="editor-status" id="ed-status"></div>
    <div id="ed-err" class="err"></div>
    <div class="copy-row">
      <button id="ed-create" class="primary">Create curve</button>
      <button id="ed-text" class="small">Show text</button>
    </div>
    <details class="dbg" id="ed-textwrap">
      <summary style="display:none"></summary>
      <textarea id="ed-textarea" class="dbg-text" rows="4" readonly></textarea>
      <div class="copy-row"><button id="ed-copy" class="small">Copy</button></div>
    </details>`;
  const v = id => document.getElementById(id).value;
  document.getElementById("ed-resize").onclick = () => {
    ED.xmin = Math.round(+v("ed-xmin")); ED.xmax = Math.round(+v("ed-xmax"));
    ED.ymin = Math.round(+v("ed-ymin")); ED.ymax = Math.round(+v("ed-ymax"));
    if (ED.xmax <= ED.xmin) ED.xmax = ED.xmin + 1;
    if (ED.ymax <= ED.ymin) ED.ymax = ED.ymin + 1;
    renderEditor();
  };
  document.getElementById("ed-finish").onclick = edFinish;
  document.getElementById("ed-undo").onclick = () => { ED.current.pop(); renderEditor(); };
  document.getElementById("ed-delcell").onclick = () => { ED.cells.pop(); renderEditor(); };
  document.getElementById("ed-clear").onclick = () => { ED.cells = []; ED.current = []; document.getElementById("ed-err").textContent = ""; renderEditor(); };
  document.getElementById("ed-create").onclick = edCreate;
  document.getElementById("ed-text").onclick = () => {
    const w = document.getElementById("ed-textwrap");
    w.open = !w.open;
    document.getElementById("ed-textarea").value = edCellsText();
  };
  document.getElementById("ed-copy").onclick = () => {
    const ta = document.getElementById("ed-textarea");
    ta.select();
    if (navigator.clipboard) navigator.clipboard.writeText(ta.value);
  };
  renderEditor();
  attachDialogHelp("editor");
  openModal();
}

function edGridToScreen() {
  const { xmin, xmax, ymin, ymax } = ED;
  const spanx = Math.max(xmax - xmin, 1), spany = Math.max(ymax - ymin, 1);
  const s = Math.min((ED_VBW - 2 * ED_PAD) / spanx, (ED_VBH - 2 * ED_PAD) / spany);
  const ox = (ED_VBW - s * spanx) / 2, oy = (ED_VBH - s * spany) / 2;
  return (x, y) => [ox + (x - xmin) * s, ED_VBH - (oy + (y - ymin) * s)];
}

function renderEditor() {
  const svg = document.getElementById("editor-svg");
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const T = edGridToScreen();

  ED.cells.forEach(cell => {
    const isPar = jsIsParallelogram(cell);
    const d = cell.map(([x, y]) => T(x, y));
    svg.appendChild(svgEl("polygon", {
      points: d.map(p => p.join(",")).join(" "),
      fill: isPar ? "color-mix(in srgb, var(--warn) 30%, transparent)"
                  : "color-mix(in srgb, var(--accent) 18%, transparent)",
      stroke: "var(--ink)", "stroke-width": 1.5, "stroke-linejoin": "round",
    }));
    if (isPar) {
      const cx = d.reduce((a, p) => a + p[0], 0) / d.length;
      const cy = d.reduce((a, p) => a + p[1], 0) / d.length;
      svg.appendChild(text(cx, cy + 5, "×", "var(--warn)"));
    }
  });

  if (ED.current.length) {
    const d = ED.current.map(([x, y]) => T(x, y));
    if (d.length >= 2) svg.appendChild(svgEl("polyline", {
      points: d.map(p => p.join(",")).join(" "),
      fill: "none", stroke: "var(--accent)", "stroke-width": 2, "stroke-dasharray": "5 4",
    }));
    d.forEach(p => svg.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: 4, fill: "var(--accent)" })));
  }

  for (let x = ED.xmin; x <= ED.xmax; x++) {
    for (let y = ED.ymin; y <= ED.ymax; y++) {
      const p = T(x, y);
      svg.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: 2.5, fill: "var(--muted)" }));
      const hit = svgEl("circle", { cx: p[0], cy: p[1], r: 12, fill: "transparent", class: "dot-hit" });
      hit.addEventListener("click", () => edClick(x, y));
      svg.appendChild(hit);
    }
  }

  const k = ED.cells.filter(jsIsParallelogram).length;
  document.getElementById("ed-status").textContent =
    `${ED.cells.length} cell(s), ${k} parallelogram(s) → crossings; ${ED.current.length} point(s) in current cell`;
  const tw = document.getElementById("ed-textwrap");
  if (tw && tw.open) document.getElementById("ed-textarea").value = edCellsText();
}

function edClick(x, y) {
  const cur = ED.current;
  if (cur.length >= 3 && x === cur[0][0] && y === cur[0][1]) { edFinish(); return; }
  if (cur.length && x === cur[cur.length - 1][0] && y === cur[cur.length - 1][1]) return;
  document.getElementById("ed-err").textContent = "";
  cur.push([x, y]);
  renderEditor();
}

function edFinish() {
  if (ED.current.length >= 3) { ED.cells.push(ED.current); ED.current = []; }
  else if (ED.current.length) document.getElementById("ed-err").textContent = "a cell needs at least 3 points";
  renderEditor();
}

function edCellsText() { return ED.cells.map(c => JSON.stringify(c)).join("\n"); }

function edCreate() {
  const err = document.getElementById("ed-err");
  err.textContent = "";
  if (ED.current.length) { err.textContent = "finish or clear the current cell first"; return; }
  if (!ED.cells.length) { err.textContent = "draw at least one cell"; return; }
  try {
    if (ED.onCreate) { const f = ED.onCreate, cells = ED.cells; f(cells); closeModal(); return; }
    const summ = api("add_from_subdivision", ED.cells, null);
    closeModal(); refreshAll(); selectNode(summ.id); autosave();
  } catch (e) { err.textContent = e.message; }
}

function jsHull(pts) {
  const uniq = [...new Map(pts.map(p => [p[0] + "," + p[1], p])).values()];
  uniq.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (uniq.length < 3) return uniq;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const p of uniq) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  const up = [];
  for (let i = uniq.length - 1; i >= 0; i--) { const p = uniq[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function jsIsParallelogram(cell) {
  const h = jsHull(cell);
  if (h.length !== 4) return false;
  return (h[0][0] + h[2][0] === h[1][0] + h[3][0]) &&
         (h[0][1] + h[2][1] === h[1][1] + h[3][1]);
}

// ---------------------------------------------------------------------------
// rendering: type list
// ---------------------------------------------------------------------------
function refreshAll() {
  renderTypeList();
  if (selectedId && api("list_nodes").some(n => n.id === selectedId)) {
    renderSelected();
  }
}

// Which types have their derived types folded away. This is how the list is
// being looked at, not part of the workspace, so it lives in this browser only
// and is never exported.
function loadCollapsed() {
  try { return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "[]")); }
  catch (e) { return new Set(); }
}
function saveCollapsed(set) {
  try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...set])); } catch (e) { /* ignore */ }
}

// Selecting a type unfolds whatever it sits under (a new child made from a
// folded parent, say) so the highlight is visible. Only selecting does this: a
// deliberate fold -- "Collapse all" included -- is left as the user made it.
function revealInTypeList(id) {
  const byId = {}; api("list_nodes").forEach(n => byId[n.id] = n);
  const set = loadCollapsed();
  let changed = false;
  for (let cur = byId[id]; cur && cur.parent_id; cur = byId[cur.parent_id]) {
    if (set.delete(cur.parent_id)) changed = true;
  }
  if (changed) saveCollapsed(set);
}

// The types in the order the types menu shows them -- each root followed by
// its derived types, depth first -- with their depth in the tree.
function typeTreeOrder(nodes) {
  const byId = {}; nodes.forEach(n => byId[n.id] = n);
  const out = [];
  const walk = (n, depth) => {
    out.push({ node: n, depth: depth });
    (n.children || []).forEach(cid => { if (byId[cid]) walk(byId[cid], depth + 1); });
  };
  nodes.filter(n => !n.parent_id || !byId[n.parent_id]).forEach(r => walk(r, 0));
  return out;
}

// A list of types (typeTreeOrder's output) whose subtrees fold, as in the
// types menu, for the dialogs that list types. `makeRow(node, depth, lead)`
// builds one row and returns { line, box }: `lead` holds the indent and the
// fold toggle (the row puts its checkbox there too), `line` is the row, and
// `box` its checkbox, if any. Folds start as the menu has them, but folding
// here is the dialog's own business and never changes the menu. A folded row
// says how many types it hides and how many of those are ticked -- they still
// count. Returns { refold, foldAll }: refold() after changing ticks from
// code, and foldAll is a Collapse all / Expand all button to place.
function foldableTypeTree(tree, makeRow) {
  const inTree = new Set(tree.map(t => t.node.id));
  const folded = new Set([...loadCollapsed()].filter(id => inTree.has(id)));
  const parentOf = {}, lines = {}, order = [];
  tree.forEach(({ node, depth }) => {
    parentOf[node.id] = node.parent_id;
    const kids = (node.children || []).filter(cid => inTree.has(cid));
    const lead = document.createElement("span");
    lead.className = "fold-lead";
    const indent = document.createElement("span");
    indent.className = "tree-indent"; indent.style.width = (depth * 14) + "px";
    lead.appendChild(indent);
    let tw = null;
    if (kids.length) {
      tw = document.createElement("button");
      tw.type = "button"; tw.className = "twisty";
      tw.onclick = () => {
        if (folded.has(node.id)) folded.delete(node.id); else folded.add(node.id);
        refold();
      };
      lead.appendChild(tw);
    } else {
      const slot = document.createElement("span"); slot.className = "twisty-slot";
      lead.appendChild(slot);
    }
    const made = makeRow(node, depth, lead);
    lines[node.id] = { kids: kids, tw: tw, line: made.line, box: made.box || null };
    order.push(node.id);
  });
  const subtree = id => lines[id].kids.flatMap(c => [c, ...subtree(c)]);
  const parents = order.filter(id => lines[id].kids.length);

  const foldAll = document.createElement("button");
  foldAll.type = "button"; foldAll.className = "small";
  foldAll.onclick = () => {
    const allFolded = parents.every(id => folded.has(id));
    folded.clear();
    if (!allFolded) parents.forEach(id => folded.add(id));
    refold();
  };
  const refold = () => {
    order.forEach(id => {
      const l = lines[id];
      let hidden = false;
      for (let a = parentOf[id]; a && inTree.has(a); a = parentOf[a]) if (folded.has(a)) { hidden = true; break; }
      l.line.hidden = hidden;
      if (!l.tw) return;
      const isFolded = folded.has(id);
      l.tw.textContent = isFolded ? "▸" : "▾";
      l.tw.title = isFolded ? "Show derived types" : "Hide derived types";
      l.tw.setAttribute("aria-expanded", isFolded ? "false" : "true");
      let badge = l.line.querySelector(".fold-badge");
      if (isFolded) {
        const below = subtree(id);
        const ticked = below.filter(c => lines[c].box && lines[c].box.checked).length;
        if (!badge) {
          badge = document.createElement("span"); badge.className = "badge fold-badge";
          badge.title = "derived types folded away";
          l.line.querySelector(".tname").appendChild(badge);
        }
        badge.textContent = `+${below.length}` + (ticked ? ` (${ticked} ticked)` : "");
      } else if (badge) badge.remove();
    });
    foldAll.hidden = !parents.length;
    foldAll.textContent = parents.length && parents.every(id => folded.has(id)) ? "Expand all" : "Collapse all";
  };
  refold();
  return { refold: refold, foldAll: foldAll };
}

// Hand one type to the moduli page: the type alone (export_subset makes it a
// root, its derivation steps folded in) goes into localStorage under a token
// -- the two pages share an origin -- and the page, opened in a new tab with
// the token in its address, takes it from there.
// The polyhedron page (⬠) takes a type the same way.
const MODULI_HANDOFF_KEY = "tropcurves.walk.handoff";
const POLY_HANDOFF_KEY = "tropcurves.poly.handoff";
function openInTool(nodeId, key, page) {
  const token = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  try {
    localStorage.setItem(key, JSON.stringify({ token, library: api("export_subset", [nodeId]) }));
  } catch (e) { reportError(e); return; }
  window.open(`../${page}/#type=` + token, "_blank");
}
const openInModuli = nodeId => openInTool(nodeId, MODULI_HANDOFF_KEY, "moduli");
const openInPolyhedron = nodeId => openInTool(nodeId, POLY_HANDOFF_KEY, "polyhedron");

function renderTypeList() {
  const nodes = api("list_nodes");
  const byId = {}; nodes.forEach(n => byId[n.id] = n);
  const roots = nodes.filter(n => !n.parent_id);
  const collapsed = loadCollapsed();

  // forget types that no longer exist, or no longer have anything to fold
  let changed = false;
  for (const id of [...collapsed]) {
    if (!byId[id] || !(byId[id].children || []).some(c => byId[c])) { collapsed.delete(id); changed = true; }
  }
  if (changed) saveCollapsed(collapsed);

  const countBelow = n => (n.children || []).reduce(
    (k, cid) => byId[cid] ? k + 1 + countBelow(byId[cid]) : k, 0);
  // a folded row that hides the selected type is marked, so it is not lost
  const hidesSelection = n => {
    for (let cur = byId[selectedId]; cur && cur.parent_id; cur = byId[cur.parent_id]) {
      if (cur.parent_id === n.id) return true;
    }
    return false;
  };

  // A nested list: each type's derived types sit in their own sub-list under
  // it, and every sub-list (and the roots) reorders by dragging a grip -- a
  // type moves among its siblings, carrying its derived types; it never
  // changes parent, which would change its derivation.
  const ul = document.getElementById("type-list");
  ul.innerHTML = "";
  // each list keeps the ids it shows; the roots' list outlives redraws and is
  // made sortable once, so its handler reads the ids of the moment
  const sortableGroup = (list, ids) => {
    list._typeIds = ids;
    if (ids.length < 2) return;
    makeSortable(list, (from, to) => {
      try { api("move_type", list._typeIds[from], to); } catch (e) { alert(e.message); }
      renderTypeList();
      autosave();
    }, { gripOnly: true });
  };
  const walk = (n, depth, into, siblings) => {
    const kids = (n.children || []).filter(cid => byId[cid]);
    const folded = kids.length > 0 && collapsed.has(n.id);
    const node = document.createElement("li");
    node.className = "type-node sort-item";
    node.dataset.id = n.id;
    const li = document.createElement("div");
    li.className = "type-item" + (n.id === selectedId ? " selected" : "")
      + (folded && hidesSelection(n) ? " holds-selection" : "");
    li.onclick = () => selectNode(n.id);
    const warn = n.status !== "ok" ? `<span class="badge warn">needs attention</span>` : "";
    const hidden = folded ? `<span class="badge" title="derived types folded away">+${countBelow(n)}</span>` : "";
    // a description shows as one short line under the counts; all of it on
    // hover (and in the Edit panel)
    const desc = (n.description || "").trim();
    const first = desc.split("\n")[0];
    const shown = first.length > DESC_SHOWN ? first.slice(0, DESC_SHOWN - 1).trimEnd() + "…"
      : first + (desc.includes("\n") ? " …" : "");
    if (desc) li.title = desc;
    li.innerHTML = `<span class="tree-indent" style="width:${depth * 12}px"></span>
      <span class="twisty-slot"></span>
      <span class="tbody">
        <span class="tname">${escapeHtml(n.name)}</span> ${warn} ${hidden}<br/>
        <span class="tmeta">${n.num_ends} ends · ${n.num_bounded} edges · ${n.num_markings} marks${n.parent_id ? (n.follow_parent ? " · follows" : " · detached") : ""}</span>
        ${desc ? `<span class="tdesc">${escapeHtml(shown)}</span>` : ""}
      </span>`;
    if (kids.length) {
      const tw = document.createElement("button");
      tw.className = "twisty";
      tw.textContent = folded ? "▸" : "▾";
      tw.title = folded ? "Show derived types" : "Hide derived types";
      tw.setAttribute("aria-expanded", folded ? "false" : "true");
      tw.onclick = ev => {
        ev.stopPropagation();           // folding is not selecting
        const set = loadCollapsed();
        if (folded) set.delete(n.id); else set.add(n.id);
        saveCollapsed(set);
        renderTypeList();
      };
      li.querySelector(".twisty-slot").replaceWith(tw);
    }
    const del = document.createElement("button");
    del.className = "row-del";
    del.textContent = "🗑";
    del.title = `Delete ${n.name}…`;
    del.setAttribute("aria-label", `Delete ${n.name}`);
    del.onclick = ev => { ev.stopPropagation(); openDeleteDialog(n.id); };
    const toModuli = document.createElement("button");
    toModuli.className = "row-btn row-moduli";
    toModuli.textContent = "↗";
    toModuli.title = `Open ${n.name} in the moduli map (a new tab)`;
    toModuli.setAttribute("aria-label", `Open ${n.name} in the moduli map`);
    toModuli.onclick = ev => { ev.stopPropagation(); openInModuli(n.id); };
    const toPoly = document.createElement("button");
    toPoly.className = "row-btn row-poly";
    toPoly.textContent = "⬠";
    toPoly.title = `Open ${n.name} in the polyhedron of curves (a new tab)`;
    toPoly.setAttribute("aria-label", `Open ${n.name} in the polyhedron of curves`);
    toPoly.onclick = ev => { ev.stopPropagation(); openInPolyhedron(n.id); };
    li.append(toModuli, toPoly, del);
    // the grip, for a type that has siblings to move among
    if (siblings > 1) {
      const grip = sortGrip(n.name);
      grip.addEventListener("click", ev => ev.stopPropagation());   // not a selection
      li.prepend(grip);
    } else {
      const slot = document.createElement("span");
      slot.className = "grip-slot";
      li.prepend(slot);
    }
    node.appendChild(li);
    into.appendChild(node);
    if (!folded && kids.length) {
      const sub = document.createElement("ul");
      sub.className = "type-children";
      node.appendChild(sub);
      kids.forEach(cid => walk(byId[cid], depth + 1, sub, kids.length));
      sortableGroup(sub, kids);
    }
  };
  roots.forEach(r => walk(r, 0, ul, roots.length));
  sortableGroup(ul, roots.map(r => r.id));

  // fold / unfold everything at once
  const parents = nodes.filter(n => (n.children || []).some(c => byId[c])).map(n => n.id);
  const tools = document.getElementById("types-tools");
  if (tools) {
    tools.hidden = parents.length === 0;
    const allFolded = parents.length > 0 && parents.every(id => collapsed.has(id));
    const btn = document.getElementById("types-fold-all");
    btn.textContent = allFolded ? "Expand all" : "Collapse all";
    btn.onclick = () => {
      saveCollapsed(allFolded ? new Set() : new Set(parents));
      renderTypeList();
    };
  }
}

function selectNode(id) {
  if (id !== selectedId && curveZoom) curveZoom.reset(false);
  selectedId = id;
  revealInTypeList(id);
  const details = document.getElementById("sub-details");
  if (details) details.open = false; // each curve's subdivision starts collapsed
  renderTypeList();
  renderSelected();
}

// ---------------------------------------------------------------------------
// zooming a picture
//
// The mouse wheel (or a trackpad pinch, which arrives as a ctrl+wheel) zooms
// about the pointer; two fingers pinch-zoom and move the picture together;
// once zoomed in, dragging moves around. Zoom works on the viewBox, so a
// redraw into the same element (an edit, painting, a dialog re-highlighting)
// keeps the view, and every click target still lines up. A drag that moved
// the picture is not a click, so it never picks or paints. The main curve and
// the pick dialogs' pictures each get their own; choosing another type starts
// the main one from the whole picture, and Copy always copies the whole figure.
// ---------------------------------------------------------------------------
const ZOOM_MIN = 1, ZOOM_MAX = 16;

// Marks that keep their size on screen while the picture zooms (a point, a
// label): `spec` gives the sizes at zoom 1 -- r, fs (font size), sw (stroke
// width) -- and for a label its anchor `at` and offset `d` from it, the offset
// shrinking with the zoom so the label stays beside what it names. Every
// zoom (and a copy, at zoom 1) sets them from the spec.
function keepSize(el, spec) {
  el.setAttribute("data-fix", JSON.stringify(spec));
  return el;
}
function applyKeptSizes(root, k) {
  root.querySelectorAll("[data-fix]").forEach(el => {
    const f = JSON.parse(el.getAttribute("data-fix"));
    if (f.r != null) el.setAttribute("r", f.r / k);
    if (f.fs != null) el.setAttribute("font-size", f.fs / k);
    if (f.sw != null) el.setAttribute("stroke-width", f.sw / k);
    if (f.at) {
      const d = f.d || [0, 0];
      el.setAttribute("x", f.at[0] + d[0] / k);
      el.setAttribute("y", f.at[1] + d[1] / k);
    }
  });
}

// Make `svg` zoomable; `ui` holds the optional level/fit/out/in controls.
// The controller is kept on the element (svg._zoom), where clearSvg finds it.
function makeZoomable(svg, ui = {}) {
  let z = { k: 1, x: 0, y: 0 };                 // viewBox = x y VBW/k VBH/k
  const viewBox = () => `${z.x} ${z.y} ${VBW / z.k} ${VBH / z.k}`;
  const apply = () => {
    svg.setAttribute("viewBox", viewBox());
    applyKeptSizes(svg, z.k);
    const zoomed = z.k > 1.001;
    svg.classList.toggle("zoomable", zoomed);
    if (ui.level) ui.level.textContent = zoomed ? Math.round(z.k * 100) + "%" : "";
    if (ui.fit) ui.fit.hidden = !zoomed;
    if (ui.out) ui.out.disabled = !zoomed;
    if (ui.in) ui.in.disabled = z.k >= ZOOM_MAX - 1e-6;
  };
  // keep at least half of the picture's width/height in view
  const clamp = () => {
    z.k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z.k));
    if (z.k <= 1.001) { z = { k: 1, x: 0, y: 0 }; return; }
    const w = VBW / z.k, h = VBH / z.k;
    z.x = Math.min(VBW - w / 2, Math.max(-w / 2, z.x));
    z.y = Math.min(VBH - h / 2, Math.max(-h / 2, z.y));
  };
  // zoom by `factor`, keeping the picture point `at` ([x, y] in viewBox
  // units) where it is on screen
  const zoomBy = (factor, at) => {
    const k2 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z.k * factor));
    const c = at || [z.x + VBW / z.k / 2, z.y + VBH / z.k / 2];
    z.x = c[0] - (c[0] - z.x) * z.k / k2;
    z.y = c[1] - (c[1] - z.y) * z.k / k2;
    z.k = k2;
    clamp(); apply();
  };
  const reset = (redraw = true) => { z = { k: 1, x: 0, y: 0 }; if (redraw) apply(); };
  // with "meet" the drawing fills the same box at any zoom
  const fitScale = () => {
    const r = svg.getBoundingClientRect();
    return { r, fit: Math.min(r.width / VBW, r.height / VBH) };
  };

  svg.addEventListener("wheel", ev => {
    // pixels, lines or pages; a trackpad pinch comes as small ctrl+wheel steps
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
    const dy = ev.deltaY * unit * (ev.ctrlKey ? 4 : 1);
    // nothing to zoom out of: let the page (or dialog) scroll on past it
    if (dy > 0 && z.k <= 1.001 && !ev.ctrlKey) return;
    ev.preventDefault();
    zoomBy(Math.exp(-dy * 0.0015), svgPoint(svg, ev.clientX, ev.clientY));
  }, { passive: false });

  const pointers = new Map();        // pointerId -> [clientX, clientY]
  let gesture = null, moved = false;
  const begin = () => {
    const pts = [...pointers.values()];
    if (pts.length >= 2) {
      const [a, b] = pts;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      gesture = { kind: "pinch", d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k0: z.k,
                  anchor: svgPoint(svg, mid[0], mid[1]) };
    } else if (pts.length === 1) {
      gesture = { kind: "pan", last: pts[0], start: pts[0] };
    } else gesture = null;
  };
  svg.addEventListener("pointerdown", ev => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (pointers.size === 1) moved = false;
    begin();
  });
  svg.addEventListener("pointermove", ev => {
    if (!pointers.has(ev.pointerId) || !gesture) return;
    pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (gesture.kind === "pinch" && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      z.k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN,
        gesture.k0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / gesture.d0));
      // put the anchor back under the fingers' midpoint (s: px per unit)
      const { r, fit } = fitScale(), sc = fit * z.k;
      z.x = gesture.anchor[0] - (mid[0] - r.left - (r.width - VBW * fit) / 2) / sc;
      z.y = gesture.anchor[1] - (mid[1] - r.top - (r.height - VBH * fit) / 2) / sc;
      moved = true;
      clamp(); apply();
    } else if (gesture.kind === "pan" && z.k > 1.001) {
      const pt = [ev.clientX, ev.clientY];
      if (!moved && Math.hypot(pt[0] - gesture.start[0], pt[1] - gesture.start[1]) < 5) return;
      if (!moved) {
        moved = true; svg.classList.add("panning");
        // only now: capturing at pointerdown would retarget the click itself
        try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      }
      const sc = fitScale().fit * z.k;
      z.x -= (pt[0] - gesture.last[0]) / sc;
      z.y -= (pt[1] - gesture.last[1]) / sc;
      gesture.last = pt;
      clamp(); apply();
    }
  });
  const end = ev => {
    if (!pointers.delete(ev.pointerId)) return;
    svg.classList.remove("panning");
    begin();                         // a pinch left with one finger goes on as a pan
    if (gesture && gesture.kind === "pan") gesture.start = gesture.last;
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  // a drag that moved the picture is not a click on whatever it ended over
  svg.addEventListener("click", ev => {
    if (moved) { ev.stopImmediatePropagation(); ev.preventDefault(); moved = false; }
  }, true);

  if (ui.in) ui.in.onclick = () => zoomBy(1.5);
  if (ui.out) ui.out.onclick = () => zoomBy(1 / 1.5);
  if (ui.fit) ui.fit.onclick = () => reset();
  const ctl = { viewBox, apply, reset, zoomBy, get k() { return z.k; } };
  svg._zoom = ctl;
  apply();
  return ctl;
}

// The level / − / + / Fit controls, as in the curve panel's header.
function zoomControls() {
  const box = document.createElement("span");
  box.className = "zoom-tools";
  box.title = "Zoom: mouse wheel or pinch; drag to move around";
  const level = document.createElement("span");
  level.className = "zoom-level";
  const mk = (text, cls, label) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "small " + cls; b.textContent = text;
    if (label) b.setAttribute("aria-label", label);
    return b;
  };
  const out = mk("−", "zoom-step", "Zoom out"), inn = mk("+", "zoom-step", "Zoom in");
  const fit = mk("Fit", "", null);
  fit.title = "Show the whole curve";
  box.append(level, out, inn, fit);
  return { box, ui: { level, out, in: inn, fit } };
}

// client (screen) point -> viewBox point, under the current zoom
function svgPoint(svg, cx, cy) {
  const pt = svg.createSVGPoint();
  pt.x = cx; pt.y = cy;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse());
  return [q.x, q.y];
}

let curveZoom = null;
function wireZoom() {
  const $ = id => document.getElementById(id);
  curveZoom = makeZoomable($("curve-svg"),
    { level: $("zoom-level"), out: $("zoom-out"), in: $("zoom-in"), fit: $("zoom-fit") });
}

// ---------------------------------------------------------------------------
// painting colors straight onto the curve
//
// Pick a color, then click edges, ends or markings on the figure to give them
// that color -- once, or until Cancel. The bar above the figure (with Cancel)
// shows for either choice, so a change of mind is always one click away.
// While painting, markings are drawn larger and ringed to make them easy to
// hit, and hovering previews the new color. Each click is an ordinary color
// edit: saved, and propagated to derived types like any other.
// ---------------------------------------------------------------------------
let painting = null;              // { color, sticky } while active

// onStart(color, sticky), active: for another page's own painting (the
// polyhedron page); by default the main app's.
function openPaintDialog(onStart, active) {
  if (typeof onStart !== "function") onStart = null;
  const on = onStart ? !!active : !!painting;
  const s0 = loadSettings();
  let color = isHex6(s0.paintColor) ? s0.paintColor : "#e53935";
  const body = dialogHead("paint", "Paint edges and markings",
    "Choose a color, then click edges, ends or markings on the curve to give " +
    "them that color.");
  const field = colorField(color, h => { color = h; }, { live: true });
  body.appendChild(labeled("Color", field));
  const keep = document.createElement("label");
  keep.className = "check";
  keep.innerHTML = `<input type="checkbox" id="paint-sticky"> Keep painting until I press Cancel`;
  body.appendChild(keep);
  const box = keep.querySelector("input");
  box.checked = !!(on && !onStart ? painting.sticky : s0.paintSticky);
  const note = document.createElement("p");
  note.className = "muted"; note.style.margin = "4px 0 10px";
  const sync = () => {
    note.textContent = box.checked
      ? "Every edge or marking you click takes the color, until you press Cancel."
      : "The next edge or marking you click takes the color; then painting stops. " +
        "Cancel is there too if you change your mind.";
  };
  box.onchange = sync; sync();
  body.appendChild(note);
  const go = document.createElement("button");
  go.className = "primary";
  go.textContent = on ? "Use this color" : "Start painting";
  go.onclick = () => {
    const s2 = loadSettings(); s2.paintColor = color; s2.paintSticky = box.checked; saveSettings(s2);
    closeModal();
    (onStart || startPainting)(color, box.checked);
  };
  body.appendChild(row([go]));
  openModal();
}

function startPainting(color, sticky) {
  painting = { color: color, sticky: sticky };
  showPaintBar();
  if (selectedId) renderSelected();
}

function stopPainting() {
  painting = null;
  showPaintBar();
  if (selectedId) renderSelected();
}

function showPaintBar() {
  const bar = document.getElementById("paint-bar");
  const view = document.getElementById("curve-svg").closest(".view");
  if (!bar) return;
  bar.hidden = !painting;
  if (view) view.classList.toggle("painting", !!painting);
  if (!painting) return;
  document.getElementById("paint-chip").style.background = painting.color;
  document.getElementById("paint-hint").textContent = painting.sticky
    ? "Painting: click edges and markings to color them."
    : "Painting: click an edge or marking to color it.";
}

// hover previews the color; a click (or tap) applies it. o.state() and
// o.apply(target): another page's painting (default: the main app's).
function wirePainting(drawn, o = {}) {
  const state = o.state || (() => painting);
  const targets = [...drawn.edgePicks, ...drawn.markPicks];
  targets.forEach(t => {
    const el = t.kind === "edge" ? t.line : t.disc;
    const attr = t.kind === "edge" ? "stroke" : "fill";
    const orig = { col: el.getAttribute(attr), w: el.getAttribute("stroke-width") };
    t.hit.addEventListener("pick-enter", ev => {
      if (ev.detail.pointerType !== "mouse" || !state()) return;
      el.setAttribute(attr, state().color);
      if (t.kind === "edge") el.setAttribute("stroke-width", +orig.w + 2);
    });
    t.hit.addEventListener("pick-leave", () => {
      el.setAttribute(attr, orig.col);
      if (t.kind === "edge") el.setAttribute("stroke-width", orig.w);
    });
    t.hit.addEventListener("pick-click", () => {
      if (!state()) return;
      if (o.apply) { o.apply(t); return; }
      try { api("set_color", selectedId, t.id, painting.color); }
      catch (e) { alert(e.message); return; }
      autosave();
      if (!painting.sticky) stopPainting();       // redraws, without targets
      else renderSelected();
    });
  });
}

document.addEventListener("keydown", ev => {
  if (ev.key === "Escape" && painting && document.getElementById("modal").hidden) stopPainting();
});

function renderSelected() {
  const data = api("render", selectedId);
  document.getElementById("curve-name").textContent = data.name;
  const st = document.getElementById("curve-status");
  st.textContent = ""; st.className = "status";
  if (data.status !== "ok") {
    st.className = "status warn";
    st.textContent = "⚠ needs attention — this type could not be rebuilt from its parent. ";
    const again = document.createElement("button");
    again.className = "small";
    again.textContent = "Try again";
    again.title = "Re-derive this type from its parent as it is now";
    again.onclick = () => {
      try { api("retry", selectedId); refreshAll(); autosave(); }
      catch (e) { st.append(" (" + e.message + ")"); }
    };
    st.appendChild(again);
  }
  if (painting) {
    const drawn = drawCurve(data, { pickEdge: () => true, pickMarking: () => true });
    wirePainting(drawn);
  } else {
    drawCurve(data);
  }
  drawSubdivision(data);
  renderControls();
}

// ---------------------------------------------------------------------------
// SVG helpers
// ---------------------------------------------------------------------------
const SVGNS = "http://www.w3.org/2000/svg";
const VBW = 600, VBH = 400, PAD = 30;
// radius of a marking in the interior of an edge; bigger vertices scale from it
const MARK_UNIT_R = 5;

function fitTransform(points) {
  if (!points.length) return p => [VBW / 2, VBH / 2];
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs);
  const miny = Math.min(...ys), maxy = Math.max(...ys);
  const spanx = Math.max(maxx - minx, 1e-9), spany = Math.max(maxy - miny, 1e-9);
  const s = Math.min((VBW - 2 * PAD) / spanx, (VBH - 2 * PAD) / spany);
  const ox = (VBW - s * spanx) / 2, oy = (VBH - s * spany) / 2;
  const T = ([x, y]) => [ox + (x - minx) * s, VBH - (oy + (y - miny) * s)]; // flip y
  // expose the mapping so callers can invert it (e.g. to find which lattice
  // coordinates are actually on screen)
  T.params = { s, minx, miny, ox, oy };
  return T;
}

// Draw the integer lattice as graph paper behind a subdivision: faint grid
// lines with a dot at each lattice point. Covers the whole viewBox (not just
// the polygon's bounding box) so the panel reads as a lattice, and makes edge
// lattice lengths and interior lattice points easy to judge.
function drawLattice(svg, T) {
  const p = T.params;
  if (!p || !isFinite(p.s) || p.s <= 0) return;
  // invert the transform at the viewBox corners
  const xLo = p.minx + (0 - p.ox) / p.s;
  const xHi = p.minx + (VBW - p.ox) / p.s;
  const yLo = p.miny + (0 - p.oy) / p.s;
  const yHi = p.miny + (VBH - p.oy) / p.s;
  const x0 = Math.ceil(xLo), x1 = Math.floor(xHi);
  const y0 = Math.ceil(yLo), y1 = Math.floor(yHi);
  // a very dense lattice is unreadable (and slow), so skip it instead
  const MAX_LINES = 80;
  if (x1 - x0 > MAX_LINES || y1 - y0 > MAX_LINES) return;

  const g = svgEl("g", { "class": "lattice" });
  for (let x = x0; x <= x1; x++) {
    const a = T([x, yLo]), b = T([x, yHi]);
    g.appendChild(svgEl("line", {
      x1: a[0], y1: a[1], x2: b[0], y2: b[1],
      stroke: "var(--line)", "stroke-width": 1,
    }));
  }
  for (let y = y0; y <= y1; y++) {
    const a = T([xLo, y]), b = T([xHi, y]);
    g.appendChild(svgEl("line", {
      x1: a[0], y1: a[1], x2: b[0], y2: b[1],
      stroke: "var(--line)", "stroke-width": 1,
    }));
  }
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const q = T([x, y]);
      g.appendChild(svgEl("circle", {
        cx: q[0], cy: q[1], r: 1.4, fill: "var(--muted)", opacity: 0.55,
      }));
    }
  }
  svg.appendChild(g);
}

function svgEl(tag, attrs) {
  const el = document.createElementNS(SVGNS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}
function clearSvg(id) {
  const svg = document.getElementById(id);
  svg.setAttribute("viewBox", svg._zoom ? svg._zoom.viewBox() : `0 0 ${VBW} ${VBH}`);
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  return svg;
}

// opts.svgId draws somewhere other than the main panel. Pick mode, for the
// dialogs that ask "which one?": opts.pickEdge(edge) / opts.pickVertex(vertex)
// give those generous click targets (returned with what they belong to), and
// opts.dim fades the rest of the edges and markings. Vertices are not drawn
// normally, so a pickable one gets a small ring to show it is there.
function drawCurve(data, opts = {}) {
  const svg = clearSvg(opts.svgId || "curve-svg");
  const pickEdge = opts.pickEdge || null, pickVertex = opts.pickVertex || null;
  const pickMarking = opts.pickMarking || null;
  const markPicks = [];
  const dim = !!opts.dim;
  const withLabels = opts.labels !== false;   // off for thumbnails too small to read
  const edgePicks = [], vertexPicks = [], lines = {};
  const c = data.curve;
  const pts = [];
  c.edges.forEach(e => { pts.push(e.from); pts.push(e.to); });
  c.vertices.forEach(v => pts.push([v.x, v.y]));
  const T = opts.transform || fitTransform(pts);
  const settings = loadSettings();

  // The picture is drawn first and the labels last, against everything already
  // in it: a label sitting on an edge or on another label reads as part of the
  // drawing rather than as a name for it.
  const segments = [];   // drawn edges, as obstacles
  const discs = [];      // drawn markings, as obstacles
  const wanted = [];     // labels still to place
  const hits = [];       // invisible, generous targets for revealing hidden labels
  const showEdges = showEdgeLabels(settings), showMarks = showMarkingLabels(settings);

  c.edges.forEach(e => {
    const a = T(e.from), b = T(e.to);
    const col = renderColor(e.color);
    const width = edgeWidth(e, settings);
    const line = svgEl("line", {
      x1: a[0], y1: a[1], x2: b[0], y2: b[1],
      stroke: col, "stroke-width": width,
    });
    svg.appendChild(line);
    lines[e.id] = line;
    if (pickEdge && pickEdge(e)) edgePicks.push({ kind: "edge", id: e.id, edge: e, line: line, a: a, b: b });
    else if (dim) line.setAttribute("opacity", "0.3");
    segments.push({ a: a, b: b, half: width / 2 });
    const lbl = e.name + (e.weight > 1 ? " (w" + e.weight + ")" : "");
    if (lbl && withLabels) {
      wanted.push({ text: lbl, color: col, kind: "edge", a: a, b: b,
                    key: "e:" + e.id, hidden: !showEdges });
      if (!showEdges) {
        hits.push(svgEl("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1],
                                  ...HIT_ATTRS, "data-key": "e:" + e.id }));
      }
    }
  });
  // Vertices are not drawn: where edges meet already shows them, and a dot at
  // every one competes with the markings, which are the points that carry
  // meaning. A marking sits exactly on its image, and its radius counts the
  // valence of the vertex it hangs from, less the two directions any point on
  // an edge already has -- so a marking in the interior of an edge (internally
  // a trivalent vertex) is one unit, one at a trivalent vertex is two, and so on.
  // Markings at one point (several on one vertex) would hide one another:
  // they are fanned out a little around it, each tied to it by a thin line.
  const markAt = {}, atPoint = {};
  c.markings.forEach(m => {
    const p = T(m.at), k = Math.round(p[0]) + "," + Math.round(p[1]);
    (atPoint[k] = atPoint[k] || []).push([m, p]);
  });
  Object.values(atPoint).forEach(list => {
    list.forEach(([m, p], i) => {
      if (list.length === 1) { markAt[m.id] = p; return; }
      const ang = -Math.PI / 2 + 2 * Math.PI * i / list.length;
      // apart by their radius (with a gap): the discs touch neither each other nor the point
      const r = Math.max(...list.map(([x]) => MARK_UNIT_R * Math.max(1, (x.valence || 3) - 2)));
      const d = (r + 4) / Math.min(1, Math.sin(Math.PI / list.length)) + 3;
      markAt[m.id] = [p[0] + d * Math.cos(ang), p[1] + d * Math.sin(ang)];
      svg.appendChild(svgEl("line", { x1: p[0], y1: p[1], x2: markAt[m.id][0], y2: markAt[m.id][1],
                                      stroke: "var(--muted)", "stroke-width": 1.5, "pointer-events": "none" }));
    });
  });
  c.markings.forEach(m => {
    const p = markAt[m.id];
    const col = renderColor(m.color);
    const r = MARK_UNIT_R * Math.max(1, (m.valence || 3) - 2);
    const picked = pickMarking && pickMarking(m);
    // a pickable marking is drawn larger and ringed, so it is easy to see and hit
    const rr = picked ? r + 3 : r;
    if (picked) {
      svg.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: rr + 5, fill: "none",
                                        stroke: "var(--accent)", "stroke-width": 1.5,
                                        "stroke-dasharray": "3 3" }));
    }
    const disc = svgEl("circle", {
      cx: p[0], cy: p[1], r: rr, fill: col,
      stroke: "var(--panel)", "stroke-width": 1.5,
      ...(dim && !picked ? { opacity: "0.3" } : {}),
    });
    svg.appendChild(disc);
    if (picked) markPicks.push({ kind: "mark", id: m.id, marking: m, disc: disc, p: p, r: rr });
    discs.push({ p: p, r: picked ? rr + 5 : r });
    if (m.name && withLabels) {
      wanted.push({ text: m.name, color: col, kind: "mark", p: p, r: r,
                    key: "m:" + m.id, hidden: !showMarks });
      if (!showMarks) {
        hits.push(svgEl("circle", { cx: p[0], cy: p[1], r: r + 8,
                                    ...HIT_ATTRS, "data-key": "m:" + m.id }));
      }
    }
  });

  // Hidden labels are still placed -- after the shown ones, so those keep the
  // best spots -- and against everything, so revealing one never lands it on
  // anything else, even with several revealed at once on a touch screen.
  wanted.sort((x, y) => (x.hidden ? 1 : 0) - (y.hidden ? 1 : 0));
  // Edge targets under marking targets: a marking sits on edges and should win.
  hits.sort((x, y) => (x.tagName === "circle") - (y.tagName === "circle"));
  hits.forEach(h => svg.appendChild(h));
  if (pickVertex) {
    c.vertices.filter(v => pickVertex(v)).forEach(v => {
      const p = T([v.x, v.y]);
      const ring = svgEl("circle", { cx: p[0], cy: p[1], r: 6, fill: "var(--panel)",
                                     stroke: "var(--muted)", "stroke-width": 2 });
      svg.appendChild(ring);
      vertexPicks.push({ kind: "vertex", id: v.id, vertex: v, ring: ring, p: p });
      discs.push({ p: p, r: 6 });      // labels keep clear of the ring too
    });
  }
  // pick targets go on top of everything; vertices over edges, since a vertex
  // sits where edges meet and should win there
  edgePicks.forEach(pk => {
    pk.hit = svgEl("line", { x1: pk.a[0], y1: pk.a[1], x2: pk.b[0], y2: pk.b[1],
                             ...HIT_ATTRS, "stroke-width": 20, class: "pick-hit",
                             "data-pick": pk.id });
    svg.appendChild(pk.hit);
  });
  vertexPicks.forEach(pk => {
    pk.hit = svgEl("circle", { cx: pk.p[0], cy: pk.p[1], r: 14, ...HIT_ATTRS,
                               class: "pick-hit", "data-pick-vertex": pk.id });
    svg.appendChild(pk.hit);
  });
  markPicks.forEach(pk => {       // over edges: a marking sits on them
    pk.hit = svgEl("circle", { cx: pk.p[0], cy: pk.p[1], r: pk.r + 9, ...HIT_ATTRS,
                               class: "pick-hit", "data-pick-mark": pk.id });
    svg.appendChild(pk.hit);
  });
  routePicks(svg, [...edgePicks, ...vertexPicks, ...markPicks]);
  placeLabels(svg, wanted, segments, discs);
  return { svg: svg, edgePicks: edgePicks, vertexPicks: vertexPicks, markPicks: markPicks,
           lines: lines, T: T, markAt: markAt };
}

// Pick targets overlap -- a short edge lies inside its neighbours' wide hit
// strips -- so whichever was drawn last would win wherever they do. Instead the
// pointer goes to the nearest target among those under it, and each target's
// hit element receives "pick-enter", "pick-leave" and "pick-click" events
// (detail.pointerType) in place of the native ones. A marking beats the edge
// it sits on, and a vertex the edges meeting there, until the pointer is
// clearly off it.
function routePicks(svg, picks) {
  if (!picks.length) return;
  const byHit = new Map(picks.map(pk => [pk.hit, pk]));
  const score = (pk, x, y) => {
    if (pk.kind === "edge") return segmentDistance([x, y], pk.a, pk.b);
    const d = Math.hypot(x - pk.p[0], y - pk.p[1]);
    return pk.kind === "mark" ? d - pk.r - 6 : d - 8;
  };
  const at = ev => {
    const under = document.elementsFromPoint(ev.clientX, ev.clientY)
      .map(el => byHit.get(el)).filter(Boolean);
    if (under.length < 2) return under[0] || null;
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    return under.reduce((best, pk) => score(pk, q.x, q.y) < score(best, q.x, q.y) ? pk : best);
  };
  const fire = (pk, type, ev) => pk.hit.dispatchEvent(
    new CustomEvent(type, { detail: { pointerType: ev.pointerType || "mouse" } }));
  let current = null;
  const moveTo = (pk, ev) => {
    if (pk === current) return;
    if (current) fire(current, "pick-leave", ev);
    current = pk;
    if (pk) fire(pk, "pick-enter", ev);
  };
  svg.addEventListener("pointermove", ev => moveTo(at(ev), ev));
  svg.addEventListener("pointerleave", ev => moveTo(null, ev));
  svg.addEventListener("click", ev => {
    const pk = at(ev);
    if (!pk) return;
    ev.stopImmediatePropagation();          // not a tap on empty space
    fire(pk, "pick-click", ev);
  });
}

function segmentDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// Draw a curve that does not exist yet -- what an operation would produce --
// with the edge it adds picked out in the accent colour.
function drawPreview(svgId, preview, opts = {}) {
  const drawn = drawCurve({ curve: preview.curve }, { svgId: svgId, labels: opts.labels });
  const ln = drawn.lines[preview.new_edge];
  if (ln) {
    ln.setAttribute("stroke", "var(--accent)");
    ln.setAttribute("stroke-width", +ln.getAttribute("stroke-width") + 2);
  }
  return drawn;
}

// A picture in a dialog whose edges and/or vertices can be pointed at. With a
// mouse, hover highlights and names the target and a click acts on it; touch
// has no hover, so a tap selects and a second tap on the same target acts (or
// the dialog's button does). With clickCommits false, picking is only a first
// step -- the dialog then shows what to do with the target -- so a click, of
// any kind, just selects.
function mountPicker(data, svgId, o) {
  const drawn = drawCurve(data, { svgId: svgId, pickEdge: o.pickEdge,
                                  pickVertex: o.pickVertex, pickMarking: o.pickMarking, dim: o.dim });
  const targets = [...drawn.edgePicks, ...drawn.vertexPicks, ...drawn.markPicks];
  const clickCommits = o.clickCommits !== false;
  let hovered = null, selected = null, lastPointer = "mouse";
  const labelOf = t => t.kind === "edge"
    ? drawn.svg.querySelector(`text[data-label-key="e:${CSS.escape(t.id)}"]`) : null;
  targets.forEach(t => {
    if (t.line) t.orig = { stroke: t.line.getAttribute("stroke"), w: t.line.getAttribute("stroke-width") };
    if (t.kind === "mark") t.orig = { stroke: t.disc.getAttribute("stroke"), w: t.disc.getAttribute("stroke-width") };
  });
  const paint = () => {
    targets.forEach(t => {
      const on = t === hovered || t === selected;
      if (t.kind === "edge") {
        t.line.setAttribute("stroke", on ? "var(--accent)" : t.orig.stroke);
        t.line.setAttribute("stroke-width", on ? +t.orig.w + 3 : t.orig.w);
        const lab = labelOf(t);
        if (lab && lab.hasAttribute("data-label-hidden")) lab.setAttribute("visibility", on ? "visible" : "hidden");
      } else if (t.kind === "mark") {
        t.disc.setAttribute("stroke", on ? "var(--accent)" : t.orig.stroke);
        t.disc.setAttribute("stroke-width", on ? 4 : t.orig.w);
      } else {
        t.ring.setAttribute("r", on ? 8 : 6);
        t.ring.setAttribute("fill", on ? "var(--accent)" : "var(--panel)");
        t.ring.setAttribute("stroke", on ? "var(--accent)" : "var(--muted)");
      }
    });
    if (o.decorate) o.decorate(drawn);           // the dialog's own marks, over the default look
    const shown = selected || hovered;
    if (o.status) o.status.textContent = shown ? o.describe(shown) : (typeof o.idle === "function" ? o.idle() : (o.idle || ""));
    if (o.button) {
      o.button.disabled = !selected;
      o.button.textContent = selected ? o.buttonText(selected) : o.buttonIdle;
    }
  };
  const select = t => {
    selected = t; paint();
    if (o.onSelect) o.onSelect(t);
  };
  drawn.svg.addEventListener("pointerdown", ev => { lastPointer = ev.pointerType || "mouse"; });
  targets.forEach(t => {
    t.hit.addEventListener("pick-enter", ev => {
      if (ev.detail.pointerType === "mouse") { hovered = t; paint(); }
    });
    t.hit.addEventListener("pick-leave", ev => {
      if (ev.detail.pointerType === "mouse" && hovered === t) { hovered = null; paint(); }
    });
    t.hit.addEventListener("pick-click", () => {
      if (clickCommits && (lastPointer === "mouse" || selected === t)) { o.commit(t); return; }
      select(t);
    });
  });
  drawn.svg.addEventListener("click", () => {      // a tap on empty space
    if (clickCommits && lastPointer !== "mouse" && selected) select(null);
  });
  if (o.button) o.button.onclick = () => { if (selected) o.commit(selected); };
  paint();
  return {
    drawn: drawn,
    select: id => select(targets.find(t => t.id === id) || null),
    selected: () => selected,
  };
}

// The picture-or-list frame the pick dialogs share: a toggle, the picture view
// (a hint, the drawing, a status line, an optional button) and the list view.
function pickFrame(body, hintText, withButton) {
  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.add("wide");
  const pickView = document.createElement("div");
  const hint = document.createElement("p");
  hint.className = "muted"; hint.style.margin = "4px 0 6px";
  hint.textContent = hintText;
  const holder = document.createElementNS(SVGNS, "svg");
  holder.id = "pick-svg";
  holder.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const status = document.createElement("div");
  status.className = "pick-status";
  // the hint, with the zoom controls beside it
  const zc = zoomControls();
  const head = document.createElement("div");
  head.className = "pick-head";
  head.append(hint, zc.box);
  pickView.append(head, holder, status);
  makeZoomable(holder, zc.ui);
  let button = null;
  if (withButton) {
    button = document.createElement("button");
    button.className = "primary";
    pickView.appendChild(row([button]));
  }
  const listView = document.createElement("div");
  const toggle = document.createElement("button");
  toggle.className = "small ghost";
  let onSwitch = null;
  const setView = picture => {
    pickView.hidden = !picture; listView.hidden = picture;
    toggle.textContent = picture ? "Choose from a list instead" : "Pick on the curve instead";
    if (onSwitch) onSwitch(picture);
  };
  toggle.onclick = () => setView(pickView.hidden);
  body.append(toggle, pickView, listView);
  setView(true);
  return { pickView, listView, status, button, onSwitch: f => { onSwitch = f; } };
}

// Transparent as attributes, not via the stylesheet: a PNG copy serializes the
// SVG without the stylesheet, and an unstyled circle is filled black.
const HIT_ATTRS = { class: "label-hit", stroke: "transparent", fill: "transparent",
                    "stroke-width": 16, "pointer-events": "all" };

// A hidden label shows while the mouse is over its edge or marking, and a tap
// toggles it on a touch screen, where there is no hover; tapping empty space
// hides whatever was revealed. Visibility is an attribute rather than a CSS
// class so that copying the picture as PNG -- which serializes the SVG away
// from the stylesheet -- leaves hidden labels hidden.
function wireLabelReveal(svg) {
  if (svg.dataset.revealWired) return;
  svg.dataset.revealWired = "1";
  let lastPointer = "mouse";
  const labelFor = t => {
    const key = t && t.getAttribute && t.getAttribute("data-key");
    return key ? svg.querySelector(`text[data-label-key="${CSS.escape(key)}"]`) : null;
  };
  const show = (el, on) => { if (el) el.setAttribute("visibility", on ? "visible" : "hidden"); };
  svg.addEventListener("pointerdown", ev => { lastPointer = ev.pointerType || "mouse"; });
  svg.addEventListener("pointerover", ev => {
    if (ev.pointerType === "mouse") show(labelFor(ev.target), true);
  });
  svg.addEventListener("pointerout", ev => {
    if (ev.pointerType === "mouse") show(labelFor(ev.target), false);
  });
  svg.addEventListener("click", ev => {
    if (lastPointer === "mouse") return;
    const el = labelFor(ev.target);
    if (el) {
      show(el, el.getAttribute("visibility") !== "visible");
    } else {
      svg.querySelectorAll("text[data-label-hidden]").forEach(t => show(t, false));
    }
  });
}

// ---------------------------------------------------------------------------
// label placement
//
// Each label is tried at a series of spots near what it names, nearest first,
// and takes the first that hits nothing: no edge, no marking, no label already
// placed, and nothing over the panel's edge. A crowded picture can leave no
// such spot, and then the least-bad one is used -- a label pushed somewhere
// arbitrary would be worse than one slightly crowded.
// ---------------------------------------------------------------------------
const LBL_PAD = 2;      // breathing room around a label's box
const LBL_EDGE = 3;     // keep labels off the very edge of the panel

function placeLabels(svg, wanted, segments, discs) {
  const placed = [];
  wireLabelReveal(svg);
  wanted.forEach(req => {
    const el = text(0, 0, req.text, req.color);
    el.setAttribute("dominant-baseline", "middle");
    el.setAttribute("pointer-events", "none");
    if (req.key) el.setAttribute("data-label-key", req.key);
    svg.appendChild(el);
    const box = measureLabel(el, req.text);
    const candidates = req.kind === "edge"
      ? edgeLabelSpots(req, box)
      : markLabelSpots(req, box);

    let best = null, bestScore = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const rect = labelRect(candidates[i], box);
      const score = labelPenalty(rect, segments, discs, placed);
      if (score < bestScore) { bestScore = score; best = { at: candidates[i], rect: rect }; }
      if (score === 0) break;
    }
    el.setAttribute("x", best.at[0]);
    el.setAttribute("y", best.at[1]);
    if (req.hidden) {
      el.setAttribute("visibility", "hidden");
      el.setAttribute("data-label-hidden", "1");
    }
    placed.push(best.rect);
  });
}

function labelRect(at, box) {
  return {
    x: at[0] - box.w / 2 - LBL_PAD, y: at[1] - box.h / 2 - LBL_PAD,
    w: box.w + 2 * LBL_PAD, h: box.h + 2 * LBL_PAD,
  };
}

// getBBox needs the element in a rendered document; fall back to an estimate
// when it is not (a hidden panel, a detached clone).
function measureLabel(el, s) {
  try {
    const b = el.getBBox();
    if (b.width > 0 && b.height > 0) return { w: b.width, h: b.height };
  } catch (e) { /* not rendered */ }
  return { w: 0.58 * 13 * s.length, h: 13 };
}

function labelPenalty(rect, segments, discs, placed) {
  let n = 0;
  if (!insideCanvas(rect)) n++;
  for (const s of segments) if (rectHitsSegment(rect, s)) n++;
  for (const d of discs) if (rectHitsDisc(rect, d)) n++;
  for (const p of placed) if (rectsOverlap(rect, p)) n++;
  return n;
}

// Spots along an edge, close in and near the middle first, on both sides.
function edgeLabelSpots(req, box) {
  const ax = req.a[0], ay = req.a[1];
  const dx = req.b[0] - ax, dy = req.b[1] - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;      // unit normal
  const out = [];
  for (const gap of [5, 13, 22, 32]) {
    const off = box.h / 2 + gap;
    for (const t of [0.5, 0.38, 0.62, 0.26, 0.74, 0.14, 0.86]) {
      for (const side of [1, -1]) {
        out.push([ax + dx * t + nx * off * side, ay + dy * t + ny * off * side]);
      }
    }
  }
  return out;
}

// Spots around a marking's disc, closest ring first.
function markLabelSpots(req, box) {
  const dirs = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]];
  const out = [];
  for (const gap of [6, 14, 24, 36]) {
    for (const d of dirs) {
      const n = Math.hypot(d[0], d[1]) || 1;
      const ux = d[0] / n, uy = d[1] / n;
      const reach = req.r + gap + (Math.abs(ux) * box.w + Math.abs(uy) * box.h) / 2;
      out.push([req.p[0] + ux * reach, req.p[1] + uy * reach]);
    }
  }
  return out;
}

function insideCanvas(r) {
  return r.x >= LBL_EDGE && r.y >= LBL_EDGE &&
         r.x + r.w <= VBW - LBL_EDGE && r.y + r.h <= VBH - LBL_EDGE;
}
function rectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
function rectHitsDisc(r, d) {
  const nx = Math.max(r.x, Math.min(d.p[0], r.x + r.w));
  const ny = Math.max(r.y, Math.min(d.p[1], r.y + r.h));
  const dx = d.p[0] - nx, dy = d.p[1] - ny;
  return dx * dx + dy * dy < (d.r + 1) * (d.r + 1);
}
function rectHitsSegment(r, seg) {
  const pad = seg.half + 1;   // the stroke has width, so grow the box by it
  const R = { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad };
  const x2 = R.x + R.w, y2 = R.y + R.h;
  if (pointInRect(seg.a, R) || pointInRect(seg.b, R)) return true;
  return segsCross(seg.a, seg.b, [R.x, R.y], [x2, R.y]) ||
         segsCross(seg.a, seg.b, [x2, R.y], [x2, y2]) ||
         segsCross(seg.a, seg.b, [x2, y2], [R.x, y2]) ||
         segsCross(seg.a, seg.b, [R.x, y2], [R.x, R.y]);
}
function pointInRect(p, r) {
  return p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
}
function segsCross(p1, p2, q1, q2) {
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = side(q1, q2, p1), d2 = side(q1, q2, p2);
  const d3 = side(p1, p2, q1), d4 = side(p1, p2, q2);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

// svgId: another picture to draw into (the PDF export), without touching the
// panel's note, legend and debug text.
function drawSubdivision(data, svgId) {
  const own = !svgId;
  const svg = clearSvg(svgId || "sub-svg");
  const note = own ? document.getElementById("sub-note") : null;
  if (!data.subdivision) {
    if (own) {
      note.textContent = data.subdivision_error || "no subdivision";
      setSubDebug(null);
      setSubLegend(null);
    }
    return false;
  }
  if (own) {
    note.textContent = "";
    setSubDebug(data.subdivision.cells);
  }
  const cells = data.subdivision.cells;
  const pts = [];
  cells.forEach(cell => cell.forEach(v => pts.push(v)));
  if (data.newton) data.newton.forEach(v => pts.push(v));
  const T = fitTransform(pts);
  drawLattice(svg, T); // behind the cells
  // a cell is dual to a vertex of the curve, or (vertex null) to a crossing;
  // cells of marked vertices get their own color
  const owners = data.subdivision.cell_vertices;
  const marked = data.subdivision.marked || [];
  const kinds = new Set();
  cells.forEach((cell, i) => {
    const crossing = owners ? owners[i] === null : (cell.length === 4 && sameSum(cell));
    const kind = marked[i] ? "marked" : crossing ? "crossing" : "vertex";
    kinds.add(kind);
    const d = cell.map(v => T(v));
    const poly = svgEl("polygon", {
      points: d.map(p => p.join(",")).join(" "),
      fill: SUB_FILL[kind],
      stroke: "var(--ink)", "stroke-width": 1.5, "stroke-linejoin": "round",
      "data-kind": kind,
    });
    svg.appendChild(poly);
  });
  if (own) setSubLegend(kinds);
  // each side in the color of the curve edge it is dual to, over the cells'
  // own outline (which shows only where a side has no edge, e.g. older data)
  const colorOf = {};
  data.curve.edges.forEach(e => { colorOf[e.id] = renderColor(e.color); });
  (data.subdivision.edges || []).forEach(s => {
    if (!(s.edge in colorOf)) return;
    const a = T(s.a), b = T(s.b);
    svg.appendChild(svgEl("line", {
      x1: a[0], y1: a[1], x2: b[0], y2: b[1],
      stroke: colorOf[s.edge], "stroke-width": 2, "stroke-linecap": "round",
      "data-edge": s.edge,
    }));
  });
  // lattice points
  const seen = new Set();
  cells.forEach(cell => cell.forEach(v => {
    const k = v.join(",");
    if (seen.has(k)) return; seen.add(k);
    const p = T(v);
    svg.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: 3, fill: "var(--ink)" }));
  }));
  return true;
}

const SUB_FILL = {
  vertex: "color-mix(in srgb, var(--accent) 16%, transparent)",
  marked: "color-mix(in srgb, #8e5bd8 34%, transparent)",
  crossing: "color-mix(in srgb, var(--warn) 28%, transparent)",
};

// what the colors mean, for the kinds of cell present
function setSubLegend(kinds) {
  let box = document.getElementById("sub-legend");
  if (!box) {
    box = document.createElement("div");
    box.id = "sub-legend"; box.className = "sub-legend";
    document.getElementById("sub-svg").after(box);
  }
  box.innerHTML = "";
  if (!kinds || !(kinds.has("marked") || kinds.has("crossing"))) { box.hidden = true; return; }
  box.hidden = false;
  [["vertex", "vertex"], ["marked", "marked vertex"], ["crossing", "crossing"]].forEach(([k, label]) => {
    if (!kinds.has(k)) return;
    const item = document.createElement("span");
    const sw = document.createElement("span");
    sw.className = "sub-swatch"; sw.style.background = SUB_FILL[k];
    item.append(sw, document.createTextNode(label));
    box.appendChild(item);
  });
}

function sameSum(cell) {
  return cell[0][0] + cell[2][0] === cell[1][0] + cell[3][0] &&
         cell[0][1] + cell[2][1] === cell[1][1] + cell[3][1];
}

function setSubDebug(cells) {
  const dbg = document.getElementById("sub-debug");
  if (!cells) { dbg.innerHTML = ""; dbg.hidden = true; return; }
  dbg.hidden = false;
  const body = cells.map(c => JSON.stringify(c)).join("\n");
  dbg.innerHTML = `<summary>subdivision text (debug)</summary>
    <textarea class="dbg-text" rows="4" readonly>${escapeHtml(body)}</textarea>
    <div class="copy-row"><button class="small" id="sub-copy">Copy</button></div>`;
  dbg.querySelector("#sub-copy").onclick = () => {
    const ta = dbg.querySelector("textarea");
    ta.select();
    if (navigator.clipboard) navigator.clipboard.writeText(ta.value);
  };
}

function text(x, y, s, color) {
  const t = svgEl("text", { x, y, "font-size": 13, fill: color || "var(--ink)", "text-anchor": "middle" });
  t.textContent = s;
  return t;
}

// ---------------------------------------------------------------------------
// controls
// ---------------------------------------------------------------------------
function renderControls() {
  const data = api("render", selectedId);
  const summ = api("list_nodes").find(n => n.id === selectedId);
  const c = data.curve;
  const body = document.getElementById("controls-body");
  body.innerHTML = "";

  const parts = {};
  parts.type = () => {
    const wrap = document.createElement("div");
    wrap.className = "ctrl-group";
    const nm = labeled("Name", inputText(summ.name, val => { api("rename_node", selectedId, val); refreshAll(); autosave(); }));
    wrap.appendChild(nm);
    // free text about the type; saved as it is typed (without redrawing the
    // panel, which would take the cursor away) and once more on leaving it
    const desc = document.createElement("textarea");
    desc.id = "type-description";
    desc.className = "type-desc";
    desc.rows = 3;
    desc.placeholder = "Notes about this type (optional)";
    desc.value = summ.description || "";
    const nodeId = selectedId;
    let timer = null, last = desc.value;
    const store = () => {
      clearTimeout(timer); timer = null;
      if (desc.value === last) return;
      last = desc.value;
      try { api("set_description", nodeId, desc.value); } catch (e) { return; }
      renderTypeList();
      autosave();
    };
    desc.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(store, 600); });
    desc.addEventListener("change", store);
    desc.addEventListener("blur", store);
    wrap.appendChild(labeled("Description", desc));
    if (summ.parent_id) {
      const cb = document.createElement("label");
      cb.className = "edge-row";
      const box = document.createElement("input"); box.type = "checkbox"; box.checked = summ.follow_parent;
      box.onchange = () => { api("set_follow", selectedId, box.checked); refreshAll(); autosave(); };
      cb.appendChild(box); cb.appendChild(document.createTextNode(" follow parent (propagate edits)"));
      wrap.appendChild(cb);
    }
    const dup = document.createElement("button");
    dup.className = "small";
    dup.textContent = "Duplicate";
    dup.title = "Make an independent copy of this type as a new root";
    dup.onclick = () => {
      try {
        const copy = api("duplicate", selectedId, null);
        refreshAll(); selectNode(copy.id); autosave();
      } catch (e) { alert(e.message); }
    };
    const del = document.createElement("button");
    del.className = "small danger";
    del.textContent = "Delete…";
    del.title = "Remove this type; anything derived from it moves up to its parent";
    del.onclick = () => openDeleteDialog();
    wrap.appendChild(row([dup, del]));
    return wrap;
  };

  parts.mult = () => {
    const wrap = document.createElement("div");
    wrap.className = "ctrl-group";
    const info = api("refined_multiplicity", selectedId);
    const line = document.createElement("div");
    if (info.defined) {
      line.className = "mult";
      line.textContent = info.text;
      wrap.appendChild(line);
      const how = document.createElement("p");
      how.className = "muted"; how.style.margin = "0"; how.style.fontSize = "12px";
      how.textContent = info.vertices.map(v => v.factor).join(" · ")
        + `  ·  at q = 1: ${info.at_q_1}`;
      wrap.appendChild(how);
    } else {
      line.className = "muted";
      line.textContent = "undefined — " + info.reason;
      wrap.appendChild(line);
    }
    return wrap;
  };

  // actions: each opens a dedicated dialog
  const ends = c.edges.filter(e => e.kind === "end");
  const bounded = c.edges.filter(e => e.kind === "bounded");
  const v4 = Object.entries(summ.valences).filter(([v, k]) => k >= 4).map(([v]) => v);
  parts.actions = () => {
    const g = document.createElement("div"); g.className = "ctrl-group";
    const mk = (label, enabled, why, onclick) => {
      const b = document.createElement("button");
      b.textContent = label;
      if (enabled) b.onclick = onclick;
      else { b.disabled = true; b.title = why; }
      return b;
    };
    g.appendChild(row([
      mk("Edit end slope…", ends.length >= 2,
         "needs at least two ends (one to edit, one to absorb the change)",
         openSlopeDialog),
      mk("Add marking…", c.vertices.length >= 1,
         "this type has no vertices", openMarkingDialog),
      mk("Remove marking…", c.markings.length >= 1,
         "this type has no markings", openRemoveMarkingDialog),
      mk("Contract edge…", bounded.length >= 1,
         "this type has no bounded edges to contract", openContractDialog),
      mk("Resolve vertex…", v4.length >= 1,
         "this type has no vertex of valence 4 or more to resolve", openResolveDialog),
      mk("Evaluation matrix…", c.vertices.length >= 1,
         "this type has no vertices", openEvalDialog),
    ]));
    return g;
  };

  // markings
  parts.markings = () => {
    const g = document.createElement("div"); g.className = "ctrl-group";
    c.markings.forEach(m => {
      const rr = document.createElement("div"); rr.className = "edge-row";
      rr.appendChild(colorControl(m.color, col => { api("set_color", selectedId, m.id, col); refreshAll(); autosave(); }));
      rr.appendChild(nameSpanInput(m.name, val => { api("rename_edge", selectedId, m.id, val); refreshAll(); autosave(); }));
      const del = document.createElement("button"); del.textContent = "✕"; del.className = "small danger";
      del.onclick = () => { api("remove_marking", selectedId, m.id); refreshAll(); autosave(); };
      rr.appendChild(del);
      g.appendChild(rr);
    });
    if (!c.markings.length) {
      const p = document.createElement("p");
      p.className = "muted"; p.style.margin = "0";
      p.textContent = "None yet — use “Add marking…” above.";
      g.appendChild(p);
    }
    return g;
  };

  // edges & ends: rename + color
  parts.edges = () => {
    const g = document.createElement("div"); g.className = "ctrl-group";
    c.edges.forEach(e => {
      const rr = document.createElement("div"); rr.className = "edge-row";
      rr.appendChild(colorControl(e.color, col => { api("set_color", selectedId, e.id, col); refreshAll(); autosave(); }));
      const inp = nameSpanInput(e.name, val => { api("rename_edge", selectedId, e.id, val); refreshAll(); autosave(); });
      rr.appendChild(inp);
      const tag = document.createElement("span"); tag.className = "muted"; tag.style.fontSize = "12px";
      tag.textContent = e.kind === "end" ? "end" : "edge";
      rr.appendChild(tag);
      g.appendChild(rr);
    });
    return g;
  };

  renderPanelParts(body, parts);
}

// ---------------------------------------------------------------------------
// the edit panel's layout
//
// Its parts fold open and shut from their headings, and the Layout dialog
// (from the panel's title line) sets their order and which are shown. All of
// it is how this browser looks at the panel, not part of the workspace, so it
// lives in the settings (panelLayout) and is never exported. A part that is
// hidden or folded is not built at all -- the refined multiplicity is not
// computed until it is opened.
// ---------------------------------------------------------------------------
const PANEL_PARTS = [
  { key: "type", title: "Type" },
  { key: "mult", title: "Refined multiplicity" },
  { key: "actions", title: "Actions" },
  { key: "markings", title: "Markings" },
  { key: "edges", title: "Edges & ends" },
];

function loadPanelLayout() {
  const saved = loadSettings().panelLayout || {};
  const known = PANEL_PARTS.map(p => p.key);
  // saved order first (dropping stale keys), then any part it does not know
  const order = (Array.isArray(saved.order) ? saved.order : []).filter(k => known.includes(k));
  known.forEach(k => { if (!order.includes(k)) order.push(k); });
  const list = v => (Array.isArray(v) ? v : []).filter(k => known.includes(k));
  return { order, hidden: list(saved.hidden), collapsed: list(saved.collapsed) };
}
function savePanelLayout(layout) {
  const s = loadSettings();
  s.panelLayout = layout;
  saveSettings(s);
}

function renderPanelParts(body, builders) {
  const layout = loadPanelLayout();
  const shown = layout.order.filter(k => !layout.hidden.includes(k));
  shown.forEach(key => {
    const part = PANEL_PARTS.find(p => p.key === key);
    const det = document.createElement("details");
    det.className = "panel-part";
    det.dataset.part = key;
    det.open = !layout.collapsed.includes(key);
    const sum = document.createElement("summary");
    const h = document.createElement("h3");
    h.textContent = part.title;
    sum.appendChild(h);
    det.appendChild(sum);
    const fill = () => { if (det.children.length === 1) det.appendChild(builders[key]()); };
    if (det.open) fill();
    det.addEventListener("toggle", () => {
      if (det.open) fill();
      const l = loadPanelLayout();
      l.collapsed = l.collapsed.filter(k => k !== key);
      if (!det.open) l.collapsed.push(key);
      savePanelLayout(l);
    });
    body.appendChild(det);
  });
  if (!shown.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "Every part of this panel is hidden; use Layout above to show some.";
    body.appendChild(p);
  }
}

// ---------------------------------------------------------------------------
// drag-and-drop reordering
//
// The one way the app lets the user put a list in order -- use it for any
// list that needs reordering. Each item carries a grip (sortGrip); dragging
// it moves the item, with a mouse, a finger or a pen alike (Pointer Events).
// The grip does not scroll the page (touch-action: none), so a touch or pen
// drag starts at once, while the rest of a row scrolls as usual; with a mouse,
// a row's empty space works as a grip too. The item follows the pointer, the
// others slide out of its way, and near the top or bottom of the scrolling
// area (a dialog, the page) the area scrolls. Escape, or a cancelled touch,
// puts the item back. The grip is a button: focused, the arrow keys move its
// item, for keyboards and screen readers.
// ---------------------------------------------------------------------------
function sortGrip(label) {
  const g = document.createElement("button");
  g.type = "button";
  g.className = "sort-grip";
  g.textContent = "⠿";
  g.title = "Drag to reorder";
  g.setAttribute("aria-label", `Reorder ${label}: drag, or use the arrow keys`);
  return g;
}

// `list`'s children with class sort-item are the items. `onMove(from, to)`
// moves item `from` to position `to` in the caller's data and redraws; the
// list element itself must stay the same across redraws.
function makeSortable(list, onMove, opts = {}) {
  if (list._sortable) return;
  // gripOnly: rows do something else when clicked (the types list selects),
  // so only the grip starts a drag, even with a mouse
  const gripOnly = !!opts.gripOnly;
  list._sortable = true;
  const items = () => [...list.children].filter(el => el.classList.contains("sort-item"));
  const interactive = el => el.closest("input, select, textarea, button:not(.sort-grip), label, a, .eval-bad");
  let drag = null;

  const scrollParent = el => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
    }
    return document.scrollingElement || document.documentElement;
  };
  const edges = sc => {
    if (sc === document.scrollingElement || sc === document.documentElement) return [0, window.innerHeight];
    const r = sc.getBoundingClientRect();
    return [r.top, r.bottom];
  };
  const setShift = (el, y) => { el.style.transform = y ? `translateY(${y}px)` : ""; };

  // keep the dragged item under the pointer, and let it pass its neighbours
  const place = () => {
    const d = drag, it = d.item;
    const centre = d.y - d.grab + it.offsetHeight / 2;
    let moved = true;
    while (moved) {
      moved = false;
      const next = it.nextElementSibling, prev = it.previousElementSibling;
      const flip = (sib, before) => {
        const top0 = sib.getBoundingClientRect().top;
        if (before) list.insertBefore(it, sib); else list.insertBefore(it, sib.nextSibling);
        const dy = top0 - sib.getBoundingClientRect().top;
        sib.style.transition = "none"; setShift(sib, dy);
        requestAnimationFrame(() => { sib.style.transition = ""; setShift(sib, 0); });
        moved = true;
      };
      if (next && next.classList.contains("sort-item")) {
        const r = next.getBoundingClientRect();
        if (centre > r.top + r.height / 2) { flip(next, false); continue; }
      }
      if (prev && prev.classList.contains("sort-item")) {
        const r = prev.getBoundingClientRect();
        if (centre < r.top + r.height / 2) { flip(prev, true); continue; }
      }
    }
    // where the item sits without its shift, and the shift that puts it under the pointer
    const natural = it.getBoundingClientRect().top - d.shift;
    d.shift = d.y - d.grab - natural;
    setShift(it, d.shift);
  };

  const tick = () => {
    if (!drag) return;
    const [top, bottom] = edges(drag.scroller), zone = 48;
    let v = 0;
    if (drag.y < top + zone) v = -Math.ceil((top + zone - drag.y) / 4);
    else if (drag.y > bottom - zone) v = Math.ceil((drag.y - bottom + zone) / 4);
    if (v) {
      const before = drag.scroller.scrollTop;
      drag.scroller.scrollTop += Math.max(-16, Math.min(16, v));
      if (drag.scroller.scrollTop !== before) place();
    }
    drag.raf = requestAnimationFrame(tick);
  };

  const finish = commit => {
    const d = drag;
    if (!d) return;
    drag = null;
    cancelAnimationFrame(d.raf);
    try { list.releasePointerCapture(d.id); } catch (e) { /* already released */ }
    document.body.classList.remove("sort-dragging");
    document.removeEventListener("keydown", d.onKey, true);
    d.item.classList.remove("sorting");
    items().forEach(el => { el.style.transition = ""; setShift(el, 0); });
    const to = items().indexOf(d.item);
    if (!commit || to === d.from) {
      list.insertBefore(d.item, d.home);        // back where it was
      return;
    }
    onMove(d.from, to);
  };

  list.addEventListener("pointerdown", ev => {
    if (drag || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    const item = ev.target.closest(".sort-item");
    if (!item || item.parentElement !== list) return;
    const grip = ev.target.closest(".sort-grip");
    if (!grip && (gripOnly || ev.pointerType !== "mouse" || interactive(ev.target))) return;
    ev.preventDefault();
    const r = item.getBoundingClientRect();
    drag = { item, id: ev.pointerId, from: items().indexOf(item), y: ev.clientY,
             grab: ev.clientY - r.top, shift: 0, scroller: scrollParent(list),
             home: item.nextSibling };
    drag.onKey = e => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); finish(false); } };
    document.addEventListener("keydown", drag.onKey, true);
    try { list.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    item.classList.add("sorting");
    document.body.classList.add("sort-dragging");
    drag.raf = requestAnimationFrame(tick);
  });
  list.addEventListener("pointermove", ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    ev.preventDefault();
    drag.y = ev.clientY;
    place();
  });
  list.addEventListener("pointerup", ev => { if (drag && ev.pointerId === drag.id) finish(true); });
  list.addEventListener("pointercancel", ev => { if (drag && ev.pointerId === drag.id) finish(false); });
  list.addEventListener("lostpointercapture", ev => { if (drag && ev.pointerId === drag.id) finish(true); });

  // the keyboard: arrows on a focused grip
  list.addEventListener("keydown", ev => {
    const grip = ev.target.closest && ev.target.closest(".sort-grip");
    if (!grip || drag || (ev.key !== "ArrowUp" && ev.key !== "ArrowDown")) return;
    const all = items(), from = all.indexOf(grip.closest(".sort-item"));
    const to = from + (ev.key === "ArrowUp" ? -1 : 1);
    if (from < 0 || to < 0 || to >= all.length) return;
    ev.preventDefault();
    onMove(from, to);
    const g = items()[to] && items()[to].querySelector(".sort-grip");
    if (g) g.focus();
  });
}

// move one element of an array, in place
function moveInArray(arr, from, to) {
  const [x] = arr.splice(from, 1);
  arr.splice(to, 0, x);
  return arr;
}

function openPanelLayoutDialog() {
  const body = dialogHead("layout", "Edit panel layout",
    "Tick the parts the edit panel shows, and drag them by ⠿ into the order you want. " +
    "This is saved in this browser.");
  const list = document.createElement("div");
  list.className = "layout-list";
  const apply = layout => {
    savePanelLayout(layout);
    if (selectedId) renderControls();
    draw();
  };
  const draw = () => {
    const layout = loadPanelLayout();
    list.innerHTML = "";
    layout.order.forEach((key, i) => {
      const part = PANEL_PARTS.find(p => p.key === key);
      const r = document.createElement("div");
      r.className = "layout-row sort-item";
      r.dataset.part = key;
      const lab = document.createElement("label");
      lab.className = "check";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !layout.hidden.includes(key);
      cb.onchange = () => {
        const l = loadPanelLayout();
        l.hidden = l.hidden.filter(k => k !== key);
        if (!cb.checked) l.hidden.push(key);
        apply(l);
      };
      lab.append(cb, document.createTextNode(part.title));
      r.append(sortGrip(part.title), lab);
      list.appendChild(r);
    });
  };
  makeSortable(list, (from, to) => {
    const l = loadPanelLayout();
    moveInArray(l.order, from, to);
    apply(l);
  });
  draw();
  const reset = document.createElement("button");
  reset.className = "small";
  reset.textContent = "Reset to default";
  reset.onclick = () => apply({ order: PANEL_PARTS.map(p => p.key), hidden: [], collapsed: [] });
  body.append(list, row([reset]));
  openModal();
}

// ---------------------------------------------------------------------------
// action dialogs
// ---------------------------------------------------------------------------
function fmtVec(v) { return v ? `(${v[0]}, ${v[1]})` : ""; }

// Vertices carry ids, but nothing in the picture shows them, so a dialog that
// asks the user to pick one names it by what does show: the edges, ends and
// markings that meet there, listed counterclockwise as they are drawn.
function vertexFlags(c, vid) {
  const flags = [];
  c.edges.forEach(e => {
    if (e.tail === vid) flags.push({ id: e.id, name: e.name, dir: [e.to[0] - e.from[0], e.to[1] - e.from[1]] });
    if (e.head === vid) flags.push({ id: e.id, name: e.name, dir: [e.from[0] - e.to[0], e.from[1] - e.to[1]] });
  });
  flags.sort((a, b) => Math.atan2(a.dir[1], a.dir[0]) - Math.atan2(b.dir[1], b.dir[0]));
  // markings have no direction of their own, so they come last
  return flags.concat(c.markings.filter(m => m.tail === vid)
                       .map(m => ({ id: m.id, name: m.name, dir: [0, 0] })));
}
function vertexLabel(c, vid) {
  const names = vertexFlags(c, vid).map(f => f.name);
  return names.length ? names.join(", ") : vid;
}

// A dialog's title (with its help button) and blurb. `helpKey` names its
// entry in HELP (help-tips.js).
function dialogHead(helpKey, title, blurb) {
  const body = document.getElementById("modal-body");
  body.innerHTML = `<h2>${escapeHtml(title)}</h2>
    <p class="muted">${blurb}</p>`;
  attachDialogHelp(helpKey);
  return body;
}

// ---------------------------------------------------------------------------
// help tooltips
//
// Every panel and dialog has a "?" button beside its title. It opens a
// popover explaining the purpose and every feature and button (the text is in
// help-tips.js), with a link to the matching section of the full guide
// (help.html). It is a click, not a hover, so it works on touch screens and
// with the Pencil too; a click elsewhere, the ✕, Escape or the "?" again
// closes it.
// ---------------------------------------------------------------------------
let openHelpPop = null;

function helpEntry(key) {
  return (typeof HELP !== "undefined" && HELP[key]) || null;
}

function helpButton(key) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "help-btn";
  b.textContent = "?";
  b.dataset.help = key;
  const e = helpEntry(key);
  b.title = "What is this?";
  b.setAttribute("aria-label", "Help: " + (e ? e.title : key));
  b.setAttribute("aria-expanded", "false");
  b.addEventListener("click", ev => {
    ev.preventDefault();            // inside a <summary>, do not fold it
    ev.stopPropagation();           // nor select or toggle what the heading belongs to
    toggleHelp(b, key);
  });
  return b;
}

// the first heading of the dialog gets the help button
function attachDialogHelp(key) {
  const h2 = document.querySelector("#modal-body h2");
  if (!h2 || h2.querySelector(".help-btn")) return;
  h2.classList.add("with-help");
  h2.appendChild(helpButton(key));
}

function closeHelp() {
  if (!openHelpPop) return;
  openHelpPop.pop.remove();
  openHelpPop.btn.setAttribute("aria-expanded", "false");
  openHelpPop = null;
}

function toggleHelp(btn, key) {
  const same = openHelpPop && openHelpPop.btn === btn;
  closeHelp();
  if (same) return;
  const e = helpEntry(key) || { title: "Help", html: "<p>No help for this yet.</p>", anchor: "" };
  const pop = document.createElement("div");
  pop.className = "help-pop";
  // what it needs to be seen at all, inline (the stylesheet adds the rest)
  Object.assign(pop.style, {
    position: "fixed", zIndex: "1000", overflow: "auto", boxSizing: "border-box",
    background: "var(--panel, #fff)", color: "var(--ink, #1c1c1e)",
    border: "1px solid var(--line, #ddd)", borderRadius: "12px", padding: "10px 14px 12px",
  });
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", e.title);
  pop.innerHTML = `<div class="help-pop-head"><strong>${escapeHtml(e.title)}</strong>
      <button type="button" class="help-close" aria-label="Close help">✕</button></div>
    <div class="help-pop-body">${e.html}</div>
    <a class="help-more" href="${window.TROP_HELP_BASE || ""}help.html${e.anchor ? "#" + e.anchor : ""}" target="_blank" rel="noopener">Full guide →</a>`;
  document.body.appendChild(pop);
  pop.querySelector(".help-close").onclick = closeHelp;
  pop.addEventListener("click", ev => { ev.helpClick = true; });
  pop.addEventListener("pointerdown", ev => ev.stopPropagation());
  openHelpPop = { pop, btn };
  btn.setAttribute("aria-expanded", "true");
  placeHelp();
}

// beside its button, inside the window: below if it fits, else above, else
// as tall as the window allows (it scrolls)
function placeHelp() {
  if (!openHelpPop) return;
  const { pop, btn } = openHelpPop;
  const m = 8, vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(380, vw - 2 * m);
  pop.style.width = w + "px";
  pop.style.maxHeight = (vh - 2 * m) + "px";
  const r = btn.getBoundingClientRect();
  const visible = r.width > 0 && r.height > 0;
  const h = pop.offsetHeight;
  let left = visible ? r.left + r.width / 2 - w / 2 : (vw - w) / 2;
  left = Math.max(m, Math.min(vw - w - m, left));
  let top;
  if (!visible) top = 56;
  else if (r.bottom + 6 + h <= vh - m) top = r.bottom + 6;
  else if (r.top - 6 - h >= m) top = r.top - 6 - h;
  else top = Math.max(m, vh - m - h);
  pop.style.left = left + "px";
  pop.style.top = top + "px";
}

document.addEventListener("click", ev => { if (!ev.helpClick) closeHelp(); });
document.addEventListener("keydown", ev => {
  if (ev.key === "Escape" && openHelpPop) { ev.stopPropagation(); ev.preventDefault(); closeHelp(); }
}, true);
window.addEventListener("resize", () => placeHelp());
// scrolling carries the popover along with its button, and closes it once
// the button has left the screen (scrolling inside the popover does not count)
document.addEventListener("scroll", ev => {
  if (!openHelpPop || openHelpPop.pop.contains(ev.target)) return;
  const r = openHelpPop.btn.getBoundingClientRect();
  if (r.width && (r.bottom < 0 || r.top > window.innerHeight)) closeHelp();
  else placeHelp();
}, true);

// the panels' help buttons, and the top bar's Help
function wirePanelHelp() {
  const add = (sel, key) => {
    const h = document.querySelector(sel);
    if (!h || h.querySelector(".help-btn")) return;
    h.classList.add("with-help");
    h.appendChild(helpButton(key));
  };
  add("#types .section-head h2", "types");
  add("#views .view:first-child .view-head h2", "curve");
  add("#sub-details summary h2", "subdivision");
  add("#controls .section-head h2", "edit");
  const top = document.getElementById("btn-help");
  // not stopped: the ☰ menu should still close behind it on a phone
  if (top) top.addEventListener("click", ev => { ev.helpClick = true; toggleHelp(top, "topbar"); });
}
function errBox() {
  const d = document.createElement("div");
  d.className = "err"; d.id = "modal-err";
  return d;
}
function showModalError(msg) {
  const el = document.getElementById("modal-err");
  if (el) el.textContent = msg; else alert(msg);
}

function clearViews() {
  document.getElementById("curve-name").textContent = "";
  const st = document.getElementById("curve-status");
  st.textContent = ""; st.className = "status";
  clearSvg("curve-svg");
  clearSvg("sub-svg");
  document.getElementById("sub-note").textContent = "";
  setSubDebug(null);
  document.getElementById("controls-body").innerHTML =
    `<p class="muted">No types yet — use “New” to create one.</p>`;
}

// Deleting is one type only: nothing else goes with it. Its derived types move
// up to its parent, carrying its derivation steps in front of their own, so
// each stays the same derivation expressed from one type further up; the
// children of a root become roots. There is no undo, so it asks first, and
// says where the derived types will end up rather than just warning.
// The refined multiplicity of every type at once, and the question the whole
// thing is for: can these curves be split into two halves that carry the same
// total? Multiplicities are exact (Laurent polynomials in q^(1/2), or a ratio
// of them), so "the same" here means equal on the nose, not numerically.
function openMultiplicityDialog() {
  const rows = api("refined_multiplicities", null);
  const body = dialogHead("multiplicity", "Refined multiplicities",
    "Goettsche-Schroeter: the product of [&mu;(V)]<sub>q</sub><sup>&minus;</sup> " +
    "over the unmarked vertices and [&mu;(V)]<sub>q</sub><sup>+</sup> over the " +
    "marked ones, where &mu;(V) is the lattice area of the vertex's dual triangle. " +
    "It needs every vertex to be trivalent, or trivalent with one marking; a " +
    "marking in the interior of an edge is not a vertex of the curve, so it " +
    "does not count.");
  if (!rows.length) {
    body.insertAdjacentHTML("beforeend", `<p class="muted">No types yet.</p>`);
    openModal(); return;
  }

  // the types menu's order and nesting, with the same folding
  const rowById = {}; rows.forEach(r => rowById[r.id] = r);
  const tree = typeTreeOrder(api("list_nodes")).filter(t => rowById[t.node.id]);
  const list = document.createElement("div");
  list.className = "mult-tree";
  list.style.margin = "6px 0 10px";
  const boxes = [];
  const fold = foldableTypeTree(tree, (node, depth, lead) => {
    const r = rowById[node.id];
    const line = document.createElement("div");
    line.className = "mult-row";
    line.dataset.id = r.id;
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.value = r.id; cb.checked = false; cb.disabled = !r.defined;
    cb.id = "mult-cb-" + r.id;
    lead.appendChild(cb);
    const name = document.createElement("label");
    name.className = "tname"; name.htmlFor = cb.id; name.textContent = r.name;
    const val = document.createElement("span");
    val.className = r.defined ? "mult" : "muted";
    val.textContent = r.defined ? r.text : "undefined — " + r.reason;
    line.append(lead, name, val);
    list.appendChild(line);
    if (r.defined) boxes.push(cb);
    return { line: line, box: cb };
  });
  const refold = fold.refold;
  boxes.forEach(b => b.addEventListener("change", refold));
  body.appendChild(row([fold.foldAll]));
  body.appendChild(list);

  const all = document.createElement("button");
  all.className = "small";
  all.textContent = "Select all";
  all.onclick = () => { boxes.forEach(b => { b.checked = true; }); result.textContent = ""; refold(); };
  const none = document.createElement("button");
  none.className = "small";
  none.textContent = "Select none";
  none.onclick = () => { boxes.forEach(b => { b.checked = false; }); result.textContent = ""; refold(); };
  const go = document.createElement("button");
  go.textContent = "Check for a balanced split";
  const result = document.createElement("div");
  result.style.marginTop = "10px";
  // balance only the values at q = 1 (the Mikhalkin multiplicities)?
  const q1Label = document.createElement("label");
  q1Label.className = "check";
  const q1 = document.createElement("input");
  q1.type = "checkbox"; q1.id = "split-q1";
  q1.checked = !!loadSettings().splitAtQ1;
  q1.onchange = () => {
    const s = loadSettings(); s.splitAtQ1 = q1.checked; saveSettings(s);
    result.textContent = "";
  };
  q1Label.append(q1, document.createTextNode("Only the values at q = 1 have to balance"));

  go.onclick = () => {
    const picked = boxes.filter(b => b.checked).map(b => b.value);
    result.textContent = "";
    if (picked.length < 2) {
      result.className = "muted";
      result.textContent = "Pick at least two types to split.";
      return;
    }
    let out;
    try { out = api("balanced_split", picked, q1.checked); }
    catch (e) { showModalError(e.message); return; }
    if (!out.ok) {
      result.className = "muted";
      result.textContent = out.reason ||
        ("some of these have no multiplicity: " +
         out.undefined.map(u => u.name).join(", "));
      return;
    }
    const nameOf = id => (rows.find(r => r.id === id) || {}).name || id;
    const atOne = out.at_q_1 ? " at q = 1" : "";
    result.className = "";
    if (!out.found) {
      result.innerHTML = `<p class="muted" style="margin:0">No subset balances${atOne}.
        The total${atOne} is <span class="mult">${escapeHtml(out.total)}</span>, and no
        way of splitting these ${picked.length} types gives two halves with the
        same total.</p>`;
      // then: which parts of the ticked set do balance, as large as possible?
      const more = document.createElement("button");
      more.className = "small"; more.id = "find-maximal";
      more.textContent = "Find the maximal balanced sub-collections";
      more.title = "Every largest part of the ticked types that splits into two halves of equal total";
      more.style.marginTop = "8px";
      more.onclick = () => findMaximal(picked, q1.checked, nameOf);
      result.appendChild(more);
      return;
    }
    result.innerHTML = `<p style="margin:0 0 4px">Balanced${atOne}, each half totalling
      <span class="mult">${escapeHtml(out.value)}</span>:</p>
      <p class="muted" style="margin:0">{${out.subset.map(nameOf).map(escapeHtml).join(", ")}}
      &nbsp;|&nbsp; {${out.complement.map(nameOf).map(escapeHtml).join(", ")}}</p>`;
  };
  // The maximal sub-collections of `picked` that balance: none of them is
  // part of a larger balanced one. Listed largest first, each with one
  // balanced split; "Tick only these" makes it the selection.
  const findMaximal = (picked, atQ1, nameOf) => {
    const box = document.createElement("div");
    box.className = "maximal-results";
    const old = result.querySelector(".maximal-results");
    if (old) old.remove();
    const btn = result.querySelector("#find-maximal");
    if (btn) btn.disabled = true;
    box.innerHTML = `<p class="muted" style="margin:8px 0 0">Searching${picked.length > 16 ? " (this can take a few seconds)" : ""}…</p>`;
    result.appendChild(box);
    // let the message show before the search holds the page
    setTimeout(() => {
      let out;
      try { out = api("maximal_balanced_subsets", picked, atQ1); }
      catch (e) { box.innerHTML = ""; showModalError(e.message); if (btn) btn.disabled = false; return; }
      if (btn) btn.disabled = false;
      if (!out.ok) {
        box.innerHTML = `<p class="muted" style="margin:8px 0 0">${escapeHtml(out.reason ||
          ("some of these have no multiplicity: " + out.undefined.map(u => u.name).join(", ")))}</p>`;
        return;
      }
      const atOne = out.at_q_1 ? " at q = 1" : "";
      if (!out.count) {
        box.innerHTML = `<p class="muted" style="margin:8px 0 0">No two or more of these types balance${atOne}.</p>`;
        return;
      }
      box.innerHTML = `<p style="margin:10px 0 4px"><strong>${out.count}</strong> maximal balanced
        sub-collection${out.count > 1 ? "s" : ""}${atOne}, largest first${out.truncated ? ` (showing the first ${out.results.length})` : ""}:</p>`;
      const list = document.createElement("ol");
      list.className = "maximal-list";
      out.results.forEach(r => {
        const li = document.createElement("li");
        const names = ids => ids.map(nameOf).map(escapeHtml).join(", ");
        li.innerHTML = `<div>${r.members.length} types, each half totalling
            <span class="mult">${escapeHtml(r.value)}</span></div>
          <div class="muted">{${names(r.subset)}} &nbsp;|&nbsp; {${names(r.complement)}}</div>`;
        const tick = document.createElement("button");
        tick.className = "small"; tick.textContent = "Tick only these";
        tick.onclick = () => {
          boxes.forEach(b => { b.checked = r.members.includes(b.value); });
          refold();
        };
        li.appendChild(tick);
        list.appendChild(li);
      });
      box.appendChild(list);
    }, 30);
  };

  body.appendChild(q1Label);
  body.appendChild(row([go, all, none]));
  body.appendChild(result);
  body.appendChild(errBox());
  openModal();
}

// ---------------------------------------------------------------------------
// evaluation matrix
//
// The matrix of n linear evaluation functions on the type's cell, whose
// coordinates are the root vertex's position (x0, y0) and the lengths of the
// bounded edges (tropcurves/evaluation.py has the conventions). n is fixed at
// #bounded + 2, and the matrix can only be made with exactly that many. The
// choices made for a type are kept for this session, so reopening the dialog
// picks up where it was left.
// ---------------------------------------------------------------------------
const evalState = new Map();      // node id -> { root, fns }

const EVAL_FORMATS = {
  python: { label: "Python", fmt: m => "[" + m.map(r => "[" + r.join(", ") + "]").join(",\n ") + "]" },
  mathematica: { label: "Mathematica", fmt: m => "{" + m.map(r => "{" + r.join(", ") + "}").join(",\n ") + "}" },
  sage: { label: "Sage", fmt: m => "matrix(ZZ, [" + m.map(r => "[" + r.join(", ") + "]").join(",\n           ") + "])" },
  matlab: { label: "MATLAB / Octave", fmt: m => "[" + m.map(r => r.join(" ")).join(";\n ") + "]" },
  latex: { label: "LaTeX", fmt: m => "\\begin{pmatrix}\n" + m.map(r => "  " + r.join(" & ")).join(" \\\\\n") + "\n\\end{pmatrix}" },
  plain: { label: "Plain (tab-separated)", fmt: m => m.map(r => r.join("\t")).join("\n") },
};

function openEvalDialog() {
  const nodeId = selectedId;
  const setup = api("evaluation_setup", nodeId);
  const card = document.querySelector("#modal .modal-card");
  if (card) card.classList.add("wide");
  const body = dialogHead("evaluation", "Evaluation matrix",
    `The matrix of ${setup.n} evaluation functions on this type's cell (the number
     of bounded edges plus 2). Its coordinates are the position (x0, y0) of the
     root vertex and the length of every bounded edge; an edge of length ℓ and
     direction vector u, weight included, moves its head by ℓ·u from its tail. A
     cross ratio cr(p1, p2, p3, p4) is the signed length of the intersection of
     the path from p1 to p3 with the path from p2 to p4: + where they run the
     same way, − where they run opposite ways (markings count as contracted ends).`);

  const markingName = {}; setup.markings.forEach(m => markingName[m.id] = m.name);
  const legIds = new Set(setup.legs.map(l => l.id));
  const valid = f => f.kind === "cross_ratio"
    ? (f.points || []).length === 4 && f.points.every(p => legIds.has(p))
    : markingName[f.marking] !== undefined;
  const saved = evalState.get(nodeId);
  let root = saved && setup.roots.some(r => r.vertex === saved.root) ? saved.root
           : (setup.roots[0] ? setup.roots[0].vertex : null);
  let fns = (saved ? saved.fns : setup.default_functions)
    .filter(valid).map(f => JSON.parse(JSON.stringify(f)));
  // column order: keys from the setup (x0, y0, bounded edge ids)
  const defaultCols = setup.columns.map(c => c.key);
  const colLabel = {}; setup.columns.forEach(c => colLabel[c.key] = c.label);
  let cols = saved && saved.cols && saved.cols.length === defaultCols.length
             && saved.cols.every(k => colLabel[k] !== undefined) ? saved.cols.slice() : defaultCols.slice();
  // folds: the functions open, the column order shut, unless changed this session
  const folds = Object.assign({ fns: true, cols: false }, saved && saved.folds);
  const remember = () => evalState.set(nodeId, {
    root, fns: JSON.parse(JSON.stringify(fns)), cols: cols.slice(), folds: Object.assign({}, folds) });

  // root: markings first, then the other vertices, each alphabetically
  const rootSel = document.createElement("select");
  rootSel.id = "eval-root";
  const group = (label, items) => {
    if (!items.length) return;
    const og = document.createElement("optgroup"); og.label = label;
    items.forEach(r => og.appendChild(new Option(r.label, r.vertex)));
    rootSel.appendChild(og);
  };
  group("Markings", setup.roots.filter(r => r.kind === "marking"));
  group("Other vertices", setup.roots.filter(r => r.kind === "vertex"));
  if (root) rootSel.value = root;
  rootSel.onchange = () => { root = rootSel.value; remember(); stale(); };
  body.appendChild(labeled("Root vertex", rootSel));

  // a foldable section of the dialog; `key` names its fold state
  const section = (key, title, id) => {
    const det = document.createElement("details");
    det.className = "eval-section"; det.id = id;
    det.open = folds[key];
    const sum = document.createElement("summary");
    const h = document.createElement("h3");
    h.className = "eval-head"; h.textContent = title;
    const note = document.createElement("span");
    note.className = "muted eval-sum-note";
    sum.append(h, note);
    det.appendChild(sum);
    det.addEventListener("toggle", () => { folds[key] = det.open; remember(); });
    return { det, note };
  };
  const fnSec = section("fns", "Evaluation functions", "eval-fns-section");
  const colSec = section("cols", "Column order", "eval-cols-section");
  const list = document.createElement("div");
  list.className = "eval-fns";
  const status = document.createElement("div");
  status.className = "status";
  const add = document.createElement("button");
  add.className = "small"; add.textContent = "+ Add function";
  const reset = document.createElement("button");
  reset.className = "small"; reset.textContent = "Reset to x, y of every marking";
  const go = document.createElement("button");
  go.className = "primary"; go.id = "eval-go";
  go.textContent = "Make the matrix";
  const result = document.createElement("div");
  result.className = "eval-result";

  const legSelect = (value, onchange) => {
    const s = document.createElement("select");
    const mk = setup.legs.filter(l => l.kind === "marking"), en = setup.legs.filter(l => l.kind === "end");
    [["Markings", mk], ["Ends", en]].forEach(([label, items]) => {
      if (!items.length) return;
      const og = document.createElement("optgroup"); og.label = label;
      items.forEach(l => og.appendChild(new Option(l.name, l.id)));
      s.appendChild(og);
    });
    s.value = value;
    s.onchange = () => onchange(s.value);
    return s;
  };
  const newFunction = () => {
    if (setup.legs.length >= 4) return { kind: "cross_ratio", points: setup.legs.slice(0, 4).map(l => l.id) };
    return setup.markings.length ? { kind: "x", marking: setup.markings[0].id } : null;
  };
  const problem = f => f.kind === "cross_ratio" && new Set(f.points).size !== 4
    ? "a cross ratio needs four different markings or ends" : null;

  const draw = () => {
    list.innerHTML = "";
    fns.forEach((f, i) => {
      const r = document.createElement("div");
      r.className = "eval-fn sort-item";
      const num = document.createElement("span");
      num.className = "muted eval-num"; num.textContent = (i + 1) + ".";
      const kind = document.createElement("select");
      kind.className = "eval-kind";
      [["x", "x of marking"], ["y", "y of marking"], ["cross_ratio", "cross ratio"]].forEach(([v, t]) => {
        const o = new Option(t, v);
        if (v !== "cross_ratio" && !setup.markings.length) o.disabled = true;
        if (v === "cross_ratio" && setup.legs.length < 4) o.disabled = true;
        kind.appendChild(o);
      });
      kind.value = f.kind;
      kind.onchange = () => {
        const k = kind.value;
        if (k === "cross_ratio") fns[i] = newFunction();
        else fns[i] = { kind: k, marking: f.marking || setup.markings[0].id };
        changed();
      };
      const args = document.createElement("span");
      args.className = "eval-args";
      if (f.kind === "cross_ratio") {
        args.append("(");
        f.points.forEach((p, j) => {
          if (j) args.append(", ");
          args.appendChild(legSelect(p, v => { f.points[j] = v; changed(); }));
        });
        args.append(")");
      } else {
        const s = document.createElement("select");
        setup.markings.forEach(m => s.appendChild(new Option(m.name, m.id)));
        s.value = f.marking;
        s.onchange = () => { f.marking = s.value; changed(); };
        args.appendChild(s);
      }
      const btn = (t, label, fn, disabled) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "small"; b.textContent = t;
        b.setAttribute("aria-label", label); b.title = label;
        b.disabled = !!disabled; b.onclick = fn;
        return b;
      };
      const tools = document.createElement("span");
      tools.className = "eval-tools";
      tools.append(btn("✕", "Remove", () => { fns.splice(i, 1); changed(); }));
      r.append(sortGrip(`function ${i + 1}`), num, kind, args, tools);
      const bad = problem(f);
      if (bad) {
        const w = document.createElement("span");
        w.className = "eval-bad"; w.textContent = bad;
        r.appendChild(w);
      }
      list.appendChild(r);
    });
    const k = fns.length, n = setup.n;
    const bad = fns.some(problem);
    status.className = "status" + (k === n && !bad ? "" : " warn");
    status.textContent = k === n
      ? (bad ? "Fix the functions marked above." : `${k} of ${n} functions — ready.`)
      : k < n ? `${k} of ${n} functions — add ${n - k} more.` : `${k} of ${n} functions — remove ${k - n}.`;
    go.disabled = !(k === n && !bad && root);
    add.disabled = !newFunction();
    fnSec.note.textContent = `${k} of ${n}`;
  };
  // the column order: drag the coordinates into place
  const colList = document.createElement("div");
  colList.className = "eval-cols";
  const colsDefault = document.createElement("button");
  colsDefault.className = "small"; colsDefault.textContent = "Default order";
  colsDefault.title = "x0, y0, then the bounded edges by name";
  const drawCols = () => {
    colList.innerHTML = "";
    cols.forEach((key, i) => {
      const r = document.createElement("div");
      r.className = "eval-col sort-item";
      r.dataset.key = key;
      const num = document.createElement("span");
      num.className = "muted eval-num"; num.textContent = (i + 1) + ".";
      const name = document.createElement("span");
      name.className = "eval-col-name"; name.textContent = colLabel[key];
      const what = document.createElement("span");
      what.className = "muted";
      what.textContent = key === "x0" ? "x of the root" : key === "y0" ? "y of the root" : "edge length";
      r.append(sortGrip(`column ${colLabel[key]}`), num, name, what);
      colList.appendChild(r);
    });
    const custom = cols.some((k, i) => k !== defaultCols[i]);
    colSec.note.textContent = custom ? cols.map(k => colLabel[k]).join(", ") : "default";
    colsDefault.disabled = !custom;
  };
  const stale = () => { result.innerHTML = ""; };
  const changed = () => { remember(); stale(); draw(); };
  const colsChanged = () => { remember(); stale(); drawCols(); };
  makeSortable(list, (from, to) => { moveInArray(fns, from, to); changed(); });
  makeSortable(colList, (from, to) => { moveInArray(cols, from, to); colsChanged(); });
  colsDefault.onclick = () => { cols = defaultCols.slice(); colsChanged(); };
  add.onclick = () => { const f = newFunction(); if (f) { fns.push(f); changed(); } };
  reset.onclick = () => { fns = JSON.parse(JSON.stringify(setup.default_functions)); changed(); };
  go.onclick = () => {
    let out;
    try { out = api("evaluation_matrix", nodeId, root, fns, cols); }
    catch (e) { showModalError(e.message); return; }
    showModalError("");
    renderEvalResult(result, out);
  };

  fnSec.det.append(list, row([add, reset]));
  const colHint = document.createElement("p");
  colHint.className = "muted"; colHint.style.margin = "0 0 6px";
  colHint.textContent = "Drag the coordinates by ⠿ into the order the matrix's columns should have.";
  colSec.det.append(colHint, colList, row([colsDefault]));
  body.append(fnSec.det, colSec.det, status, row([go]), result, errBox());
  draw();
  drawCols();
  openModal();
}

function renderEvalResult(box, out) {
  box.innerHTML = "";
  const table = document.createElement("table");
  table.className = "eval-table";
  const thead = document.createElement("tr");
  thead.appendChild(document.createElement("th"));
  out.columns.forEach(c => { const th = document.createElement("th"); th.textContent = c; thead.appendChild(th); });
  table.appendChild(thead);
  out.matrix.forEach((r, i) => {
    const tr = document.createElement("tr");
    const th = document.createElement("th"); th.className = "eval-rowlabel"; th.textContent = out.rows[i];
    tr.appendChild(th);
    r.forEach(v => { const td = document.createElement("td"); td.textContent = fmtEntry(v); tr.appendChild(td); });
    table.appendChild(tr);
  });
  const wrap = document.createElement("div");
  wrap.className = "eval-table-wrap";
  wrap.appendChild(table);
  const det = document.createElement("p");
  det.className = "eval-det";
  det.innerHTML = out.det === 0
    ? `det = 0 &nbsp;<span class="muted">(singular: rank ${out.rank} of ${out.matrix.length})</span>`
    : `det = ${fmtEntry(out.det)} &nbsp;<span class="muted">(|det| = ${Math.abs(out.det)})</span>`;

  // text for code
  const s0 = loadSettings();
  const fmtSel = document.createElement("select");
  fmtSel.id = "eval-format";
  Object.entries(EVAL_FORMATS).forEach(([k, f]) => fmtSel.appendChild(new Option(f.label, k)));
  fmtSel.value = EVAL_FORMATS[s0.evalFormat] ? s0.evalFormat : "python";
  const text = document.createElement("textarea");
  text.className = "eval-text"; text.readOnly = true; text.spellcheck = false;
  const fill = () => {
    text.value = EVAL_FORMATS[fmtSel.value].fmt(out.matrix);
    text.rows = Math.min(14, out.matrix.length + (fmtSel.value === "latex" ? 2 : 0) + 1);
  };
  fmtSel.onchange = () => { const s = loadSettings(); s.evalFormat = fmtSel.value; saveSettings(s); fill(); };
  fill();
  const copyText = document.createElement("button");
  copyText.className = "small"; copyText.textContent = "Copy text";
  copyText.onclick = async () => {
    try { await navigator.clipboard.writeText(text.value); flashButton(copyText, "Copied ✓"); }
    catch (e) { text.select(); flashButton(copyText, "Press Ctrl/⌘+C"); }
  };

  // image for pasting (Notability and the like)
  const labels = document.createElement("label");
  labels.className = "check";
  const withLabels = document.createElement("input");
  withLabels.type = "checkbox"; withLabels.checked = s0.evalImageLabels !== false;
  withLabels.onchange = () => { const s = loadSettings(); s.evalImageLabels = withLabels.checked; saveSettings(s); };
  labels.append(withLabels, document.createTextNode("Row and column labels"));
  const copyImg = document.createElement("button");
  copyImg.className = "small"; copyImg.textContent = "Copy image";
  copyImg.id = "eval-copy-image";
  copyImg.onclick = () => copyBlobPng(matrixPngBlob(out, withLabels.checked), copyImg, "evaluation-matrix.png");
  const saveImg = document.createElement("button");
  saveImg.className = "small"; saveImg.textContent = "Download image";
  saveImg.onclick = async () => {
    try { downloadBlob(await matrixPngBlob(out, withLabels.checked), "evaluation-matrix.png"); }
    catch (e) { flashButton(saveImg, "Failed"); }
  };

  const textHead = document.createElement("h3"); textHead.className = "eval-head"; textHead.textContent = "As text";
  const imgHead = document.createElement("h3"); imgHead.className = "eval-head"; imgHead.textContent = "As an image";
  box.append(wrap, det, textHead, row([fmtSel, copyText]), text, imgHead, labels, row([copyImg, saveImg]));
}

// a true minus sign reads better than a hyphen
function fmtEntry(v) { return v < 0 ? "−" + (-v) : String(v); }

// The matrix drawn on a canvas: white background, black entries in brackets,
// labels (optional) in grey above the columns and left of the rows.
function matrixPngBlob(out, withLabels) {
  const S = 2;                                       // pixel scale, for crispness
  const cv = document.createElement("canvas");
  const ctx = cv.getContext("2d");
  const numFont = `${18 * S}px "Latin Modern Math", "STIX Two Math", "Cambria Math", Georgia, serif`;
  const labFont = `${13 * S}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  const m = out.matrix, rows = m.length, cols = out.columns.length;
  const width = (font, t) => { ctx.font = font; return ctx.measureText(t).width; };
  const gap = 18 * S, rowH = 30 * S, margin = 16 * S, bracket = 10 * S, inset = 12 * S;
  const colW = out.columns.map((c, j) => Math.max(
    ...m.map(r => width(numFont, fmtEntry(r[j]))),
    withLabels ? width(labFont, c) : 0));
  const labelW = withLabels ? Math.max(...out.rows.map(t => width(labFont, t))) + 14 * S : 0;
  const headH = withLabels ? 24 * S : 0;
  const bodyW = colW.reduce((a, b) => a + b, 0) + gap * (cols - 1);
  cv.width = Math.ceil(margin * 2 + labelW + bracket * 2 + inset * 2 + bodyW);
  cv.height = Math.ceil(margin * 2 + headH + rowH * rows + 8 * S);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, cv.width, cv.height);
  const top = margin + headH, left = margin + labelW + bracket + inset;
  const xs = []; let x = left;
  colW.forEach(w => { xs.push(x + w); x += w + gap; });   // right edges
  ctx.textBaseline = "middle";
  if (withLabels) {
    ctx.fillStyle = "#6b6b70"; ctx.font = labFont; ctx.textAlign = "center";
    out.columns.forEach((c, j) => ctx.fillText(c, xs[j] - colW[j] / 2, margin + headH / 2));
    ctx.textAlign = "right";
    out.rows.forEach((t, i) => ctx.fillText(t, margin + labelW - 14 * S, top + 4 * S + rowH * (i + 0.5)));
  }
  ctx.fillStyle = "#111111"; ctx.font = numFont; ctx.textAlign = "right";
  m.forEach((r, i) => r.forEach((v, j) => ctx.fillText(fmtEntry(v), xs[j], top + 4 * S + rowH * (i + 0.5))));
  // square brackets
  ctx.strokeStyle = "#111111"; ctx.lineWidth = 1.6 * S;
  const bTop = top, bBot = top + rowH * rows + 8 * S;
  const bl = margin + labelW + bracket, br = left + bodyW + inset;
  ctx.beginPath();
  ctx.moveTo(bl, bTop); ctx.lineTo(bl - bracket * 0.6, bTop); ctx.lineTo(bl - bracket * 0.6, bBot); ctx.lineTo(bl, bBot);
  ctx.moveTo(br, bTop); ctx.lineTo(br + bracket * 0.6, bTop); ctx.lineTo(br + bracket * 0.6, bBot); ctx.lineTo(br, bBot);
  ctx.stroke();
  return new Promise((resolve, reject) =>
    cv.toBlob(b => b ? resolve(b) : reject(new Error("could not draw the matrix")), "image/png"));
}

// Copy a PNG (given as a promise, so the clipboard write starts while the
// click still counts as a user gesture -- Safari insists) or, failing that,
// save it.
async function copyBlobPng(blobPromise, btn, filename) {
  try {
    if (!navigator.clipboard || !window.ClipboardItem) throw new Error("no clipboard");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
    flashButton(btn, "Copied ✓");
  } catch (e) {
    try { downloadBlob(await blobPromise, filename); flashButton(btn, "Saved ↓"); }
    catch (e2) { flashButton(btn, "Failed"); }
  }
}

function downloadBlob(blob, filename) {
  const a = document.getElementById("download-anchor");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Delete a type -- by default alone, its derived types moving up to take its
// place; a checkbox (off unless ticked) removes every derived type with it.
function openDeleteDialog(id = selectedId) {
  const nodes = api("list_nodes");
  const summ = nodes.find(n => n.id === id);
  if (!summ) return;
  const kids = (summ.children || []).length;
  const below = api("descendants", id).length;
  const parent = summ.parent_id ? nodes.find(n => n.id === summ.parent_id) : null;
  const name = `<strong>${escapeHtml(summ.name)}</strong>`;

  let fate = "";
  if (kids) {
    const many = kids > 1 ? "s" : "";
    fate = parent
      ? ` Its ${kids} derived type${many} will move up to
         <strong>${escapeHtml(parent.name)}</strong>, keeping the same derivation.`
      : ` Its ${kids} derived type${many} will become
         ${kids > 1 ? "independent roots" : "an independent root"}, since nothing
         would be left to derive ${kids > 1 ? "them" : "it"} from.`;
  }
  const body = dialogHead("delete", "Delete this type", "");
  const blurb = body.querySelector("p");

  const go = document.createElement("button");
  go.className = "danger";
  let all = null;
  const describe = () => {
    const withAll = !!(all && all.checked);
    blurb.innerHTML = withAll
      ? `${name} will be removed from the workspace together with all
         ${below} type${below > 1 ? "s" : ""} derived from it. This cannot be undone.`
      : `${name} will be removed from the workspace, and nothing else.${fate}
         This cannot be undone.`;
    go.textContent = withAll
      ? `Delete ${summ.name} and ${below} derived type${below > 1 ? "s" : ""}`
      : "Delete " + summ.name;
  };
  if (below) {
    const lab = document.createElement("label");
    lab.className = "check"; lab.style.margin = "4px 0";
    all = document.createElement("input");
    all.type = "checkbox"; all.id = "delete-all";
    all.onchange = describe;
    lab.append(all, document.createTextNode(
      `Also delete all ${below} derived type${below > 1 ? "s" : ""} (and theirs, all the way down)`));
    body.appendChild(lab);
  }
  describe();
  go.onclick = () => {
    let removed;
    try {
      removed = api("delete", id, !!(all && all.checked)).removed;
    } catch (e) { showModalError(e.message); return; }
    // check it really went, before saying so
    const remaining = api("list_nodes");
    const still = remaining.filter(n => removed.includes(n.id));
    if (still.length) {
      showModalError("Could not delete " + still.map(n => n.name).join(", ") + ". Please report this.");
      return;
    }
    closeModal();
    autosave();
    let next = null;
    if (selectedId && !removed.includes(selectedId)) next = selectedId;
    else if (summ.parent_id && remaining.some(n => n.id === summ.parent_id)) next = summ.parent_id;
    else if (remaining.length) next = remaining[0].id;
    // the list must not stay stale even if drawing the next type fails
    try {
      if (next) selectNode(next);
      else { selectedId = null; renderTypeList(); clearViews(); }
    } catch (e) {
      reportError(e);
      selectedId = next;
      try { renderTypeList(); } catch (e2) { reportError(e2); }
    }
  };
  const box = document.createElement("div");
  box.className = "reslist"; box.style.marginTop = "10px";
  box.appendChild(go);
  body.appendChild(box);
  body.appendChild(errBox());
  openModal();
}

// The end being changed and the dependent end that absorbs the change are
// picked on the picture (the end in violet, the dependent end dashed orange),
// as on the moduli page; the list view has the same two choices as menus.
const SLOPE_COLOR = "#8e5bd8";
function openSlopeDialog() {
  const data = api("render", selectedId);
  const ends = data.curve.edges.filter(e => e.kind === "end");
  const body = dialogHead("slope", "Edit an end's slope",
    "Changing one end alone would break global balancing, so a second " +
    "<em>dependent</em> end absorbs the change; every bounded edge is then " +
    "re-derived. All other ends stay fixed.");
  if (ends.length < 2) {
    body.insertAdjacentHTML("beforeend", `<p class="muted">This type needs at least two ends.</p>`);
    openModal(); return;
  }
  const st = { edit: null, dep: null };
  const byId = id => ends.find(e => e.id === id) || null;
  const desc = e => `${e.name} ${fmtVec(e.vec)}`;
  const frame = pickFrame(body, "Click the end to change, then (if not the next one) the dependent end.", false);

  // the list view: the same two choices as menus
  const choose = "— choose —";
  const editSel = selectOf([["", choose], ...ends.map(e => [e.id, `${e.name}  ${fmtVec(e.vec)}`])]);
  const depSel = selectOf([["", choose], ...ends.map(e => [e.id, `${e.name}  ${fmtVec(e.vec)}`])]);
  frame.listView.appendChild(row([labeled("end to edit", editSel), labeled("dependent end", depSel)]));

  // the new direction and Apply, under either view
  const xin = numInput(), yin = numInput();
  const what = document.createElement("div");
  what.className = "slope-what";
  const apply = document.createElement("button");
  apply.className = "primary"; apply.textContent = "Apply";
  body.appendChild(what);
  body.appendChild(row([labeled("new x", xin), labeled("new y", yin), apply]));
  body.appendChild(errBox());

  let picker = null;
  const setEdit = id => {
    st.edit = id || null;
    st.dep = st.edit ? (ends.find(e => e.id !== st.edit) || {}).id : null;
    const e = byId(st.edit);
    if (e && e.vec) { xin.value = e.vec[0]; yin.value = e.vec[1]; }
    show();
  };
  const setDep = id => { st.dep = id && id !== st.edit ? id : st.dep; show(); };
  const show = () => {
    const e = byId(st.edit), d = byId(st.dep);
    editSel.value = st.edit || ""; depSel.value = st.dep || "";
    what.innerHTML = e
      ? `<b style="color:${SLOPE_COLOR}">${escapeHtml(e.name)}</b> ${escapeHtml(fmtVec(e.vec))} → the new direction below; ` +
        `dependent end <b class="slope-dep">${escapeHtml(d ? desc(d) : "—")}</b>`
      : `<span class="muted">Choose the end to change.</span>`;
    apply.disabled = !e || !d;
    xin.disabled = yin.disabled = !e;
    showModalError("");
    if (picker) picker.select(null);              // repaint, the roles drawn
  };
  editSel.onchange = () => setEdit(editSel.value);
  depSel.onchange = () => {
    if (depSel.value && depSel.value === st.edit) { showModalError("the edited end and the dependent end must be different"); show(); return; }
    setDep(depSel.value);
  };
  apply.onclick = () => {
    showModalError("");
    try {
      api("edit_slopes", selectedId, st.edit,
          [parseInt(xin.value || "0", 10), parseInt(yin.value || "0", 10)], st.dep);
      closeModal(); refreshAll(); autosave();
    } catch (e) { showModalError(e.message); }
  };
  openModal();
  picker = mountPicker(data, "pick-svg", {
    pickEdge: e => e.kind === "end",
    clickCommits: false,
    status: frame.status,
    idle: () => byId(st.edit) ? `Changing ${desc(byId(st.edit))}; dependent ${byId(st.dep) ? desc(byId(st.dep)) : "—"}`
                              : "Click the end whose direction to change.",
    describe: t => {
      const e = t.edge;
      if (e.id === st.edit) return `end ${desc(e)}: the one being changed — click to start again`;
      if (e.id === st.dep) return `end ${desc(e)}: the dependent end`;
      return `end ${desc(e)}: click to ` + (st.edit ? "make it the dependent end" : "change its direction");
    },
    onSelect: t => {
      if (!t) return;
      if (!st.edit) setEdit(t.id);
      else if (t.id === st.edit) setEdit(null);
      else setDep(t.id);
    },
    decorate: drawn => {
      ends.forEach(e => {
        const ln = drawn.lines[e.id];
        if (!ln) return;
        if (e.id === st.edit) { ln.setAttribute("stroke", SLOPE_COLOR); ln.setAttribute("stroke-width", 6); }
        if (e.id === st.dep) { ln.setAttribute("stroke", "var(--warn)"); ln.setAttribute("stroke-width", 6); }
        if (e.id === st.dep) ln.setAttribute("stroke-dasharray", "10 6");
        else ln.removeAttribute("stroke-dasharray");
      });
    },
  });
  show();
}

// A marking goes at a vertex or part-way along an edge; both are picked on the
// picture by default. Rings mark the vertices, which are otherwise not drawn.
function openMarkingDialog() {
  const data = api("render", selectedId);
  const summ = api("list_nodes").find(n => n.id === selectedId) || {};
  const val = summ.valences || {};
  const body = dialogHead("marking", "Add a marking",
    "A marking is a contracted end (direction 0). Attach it at an existing " +
    "vertex, or part-way along an edge or end, which subdivides the edge, " +
    "putting a new vertex between the two pieces and hanging the marking there.");
  body.insertAdjacentHTML("beforeend",
    `<label>Name (optional) <input id="mk-name" type="text" placeholder="auto"></label>`);

  const mkName = () => (document.getElementById("mk-name").value || "").trim();
  const run = (method, target) => {
    try {
      api(method, selectedId, target, mkName(), "");
      closeModal(); refreshAll(); autosave();
    } catch (e) { showModalError(e.message); }
  };
  const atVertexText = id => `at the vertex where ${vertexLabel(data.curve, id)} meet`
    + (val[id] ? ` (valence ${val[id]})` : "");
  const onEdgeText = e => `on ${e.name || e.id} (${e.kind === "end" ? "end" : "edge"}, ` +
    `direction ${fmtVec(e.vec)}), subdividing it`;

  const frame = pickFrame(body, wantPresetSwatches()
    ? "Click a vertex (ringed) or a point on an edge or end."
    : "Tap a vertex (ringed) or an edge or end, then tap it again or press Add.",
    true);

  const section = (title) => {
    const h = document.createElement("h3");
    h.textContent = title;
    h.style.margin = "14px 0 6px";
    h.style.fontSize = "14px";
    frame.listView.appendChild(h);
    const list = document.createElement("div");
    list.className = "reslist";
    frame.listView.appendChild(list);
    return list;
  };
  const atVertex = section("At a vertex");
  data.curve.vertices.forEach(v => {
    const b = document.createElement("button");
    b.textContent = `where ${vertexLabel(data.curve, v.id)} meet`
      + (val[v.id] ? `  (valence ${val[v.id]})` : "");
    b.onclick = () => run("add_marking", v.id);
    atVertex.appendChild(b);
  });
  const onEdge = section("On an edge or end (subdivides it)");
  data.curve.edges.forEach(e => {
    const b = document.createElement("button");
    b.textContent = `on ${e.name || e.id}  (${e.kind}, direction ${fmtVec(e.vec)})`;
    b.onclick = () => run("add_marking_on_edge", e.id);
    onEdge.appendChild(b);
  });

  body.appendChild(errBox());
  openModal();
  mountPicker(data, "pick-svg", {
    pickEdge: () => true, pickVertex: () => true,
    status: frame.status, button: frame.button,
    describe: t => t.kind === "vertex" ? atVertexText(t.id) : onEdgeText(t.edge),
    buttonText: t => t.kind === "vertex" ? "Add marking at this vertex" : `Add marking on ${t.edge.name}`,
    buttonIdle: "Add marking",
    commit: t => t.kind === "vertex" ? run("add_marking", t.id) : run("add_marking_on_edge", t.id),
  });
}

// Removing picks a marking on the picture (or from the list). The point it
// leaves inside an edge merges back into the edge, unless a derived type's
// steps need it; derived types lose the marking too.
function openRemoveMarkingDialog() {
  const data = api("render", selectedId);
  const marks = data.curve.markings;
  const body = dialogHead("removeMarking", "Remove a marking",
    "The marking goes from this type and from the types derived from it. A marking " +
    "inside an edge leaves a point there, which merges back into the edge (unless a " +
    "derived type's steps depend on it, then it stays as a plain point).");
  if (!marks.length) {
    body.insertAdjacentHTML("beforeend", `<p class="muted">This type has no markings.</p>`);
    openModal(); return;
  }
  const run = id => {
    try { api("remove_marking", selectedId, id); closeModal(); refreshAll(); autosave(); }
    catch (e) { showModalError(e.message); }
  };
  const where = m => `${m.name || m.id}, at the vertex where ${vertexLabel(data.curve, m.tail)} meet`;
  const frame = pickFrame(body, wantPresetSwatches()
    ? "Click the marking to remove."
    : "Tap a marking, then tap it again or press Remove.", true);
  const list = document.createElement("div");
  list.className = "reslist";
  marks.forEach(m => {
    const b = document.createElement("button");
    b.textContent = where(m);
    b.onclick = () => run(m.id);
    list.appendChild(b);
  });
  frame.listView.appendChild(list);
  body.appendChild(errBox());
  openModal();
  mountPicker(data, "pick-svg", {
    pickMarking: () => true,
    status: frame.status, button: frame.button,
    describe: t => where(t.marking),
    buttonText: t => `Remove ${t.marking.name || t.marking.id}`,
    buttonIdle: "Remove",
    commit: t => run(t.id),
  });
}

// Contracting picks an edge. The default is to pick it on a picture of the
// curve -- the natural way to say "that one" -- with the list one click away.
function openContractDialog() {
  const data = api("render", selectedId);
  const bounded = data.curve.edges.filter(e => e.kind === "bounded");
  const body = dialogHead("contract", "Contract an edge",
    "Contracting merges the edge's two endpoints into a single vertex, " +
    "creating a derived type that follows this one. Only bounded edges " +
    "can be contracted.");
  if (!bounded.length) {
    body.insertAdjacentHTML("beforeend", `<p class="muted">This type has no bounded edges.</p>`);
    openModal(); return;
  }
  const contract = e => {
    try {
      const child = api("contract", selectedId, e.id);
      closeModal(); refreshAll(); selectNode(child.id); autosave();
    } catch (err) { showModalError(err.message); }
  };
  const frame = pickFrame(body, wantPresetSwatches()
    ? "Click the edge to contract. Faded parts cannot be contracted."
    : "Tap the edge to contract, then tap it again or press Contract. Faded parts cannot be contracted.",
    true);
  const list = document.createElement("div"); list.className = "reslist";
  bounded.forEach(e => {
    const b = document.createElement("button");
    b.textContent = `${e.name}   direction ${fmtVec(e.vec)}` +
      (e.weight > 1 ? `, weight ${e.weight}` : "");
    b.onclick = () => contract(e);
    list.appendChild(b);
  });
  frame.listView.appendChild(list);
  body.appendChild(errBox());
  openModal();
  // drawn once the dialog shows, so labels can be measured
  mountPicker(data, "pick-svg", {
    pickEdge: e => e.kind === "bounded", dim: true,
    status: frame.status, button: frame.button,
    describe: t => `${t.edge.name}, direction ${fmtVec(t.edge.vec)}` +
      (t.edge.weight > 1 ? `, weight ${t.edge.weight}` : ""),
    buttonText: t => `Contract ${t.edge.name}`, buttonIdle: "Contract",
    commit: t => contract(t.edge),
  });
}

// The vertex to resolve is picked on the picture by default (ringed: vertices
// are not drawn otherwise), with a list one click away. Picking is only the
// first step -- the vertex's resolutions then appear below -- so a click just
// selects, and the ticked side of a big vertex is shown on the picture too.
function openResolveDialog() {
  const summ = api("list_nodes").find(n => n.id === selectedId) || {};
  const data = api("render", selectedId);
  const valences = summ.valences || {};
  const big = Object.entries(valences).filter(([, k]) => k >= 4).map(([v]) => v);
  const body = dialogHead("resolve", "Resolve a vertex",
    "Resolving splits a vertex in two, joined by a new bounded edge whose " +
    "direction balancing forces. Each one is an adjacent maximal cell of the " +
    "tropical moduli space. A split whose forced edge comes out zero realizes " +
    "as a parallelogram, not an edge, and cannot be applied.");
  if (!big.length) {
    body.insertAdjacentHTML("beforeend", `<p class="muted">This type has no vertex of valence 4 or more.</p>`);
    openModal(); return;
  }
  const frame = pickFrame(body, big.length > 1
    ? (wantPresetSwatches() ? "Click a ringed vertex to resolve it." : "Tap a ringed vertex to resolve it.")
    : "The only vertex that can be resolved is ringed.", false);
  const sel = selectOf(big.map(v => [v, `where ${vertexLabel(data.curve, v)} meet`]));
  frame.listView.appendChild(labeled("vertex", sel));
  const listWrap = document.createElement("div");
  listWrap.style.marginTop = "10px";
  body.appendChild(listWrap);
  body.appendChild(errBox());
  let picker = null;
  let current = null;         // the vertex whose resolutions are shown
  let edgeHits = [];          // its edges' click targets on the picture
  const describeVertex = id => `where ${vertexLabel(data.curve, id)} meet (valence ${valences[id]})`;

  const commit = (fn) => {
    try {
      const child = fn();
      closeModal(); refreshAll(); selectNode(child.id); autosave();
    } catch (err) { showModalError(err.message); }
  };

  // Valence 4 has only three splits, so each is shown as the curve it makes:
  // click the one you want. Hovering one also shows, on the picture above,
  // which edges it pairs up.
  const fillList = (vertex) => {
    let list;
    try { list = api("list_resolutions", selectedId, vertex); }
    catch (e) { showModalError(e.message); return; }
    listWrap.insertAdjacentHTML("beforeend",
      `<p class="muted" style="margin:0 0 6px">Each resolution, as the curve it
       produces (the new edge highlighted). Pick one.</p>`);
    const box = document.createElement("div");
    box.className = "res-thumbs";
    const toDraw = [];
    list.forEach(r => {
      const b = document.createElement("button");
      b.className = "res-thumb";
      b.disabled = r.is_crossing;
      if (r.is_crossing) {
        b.title = "crossing pairing — realizes as a parallelogram";
        b.innerHTML = `<div class="res-thumb-x">crossing<br><span class="muted">realizes as a
          parallelogram, not an edge</span></div>`;
      } else {
        const svg = document.createElementNS(SVGNS, "svg");
        svg.id = "res-thumb-" + r.index;
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        b.appendChild(svg);
        toDraw.push([svg.id, r]);
      }
      const cap = document.createElement("div");
      cap.className = "res-thumb-cap";
      cap.textContent = r.label.replace(/\s*\((edge|crossing)\)$/, "");
      b.appendChild(cap);
      b.onclick = () => commit(() => api("resolve", selectedId, vertex, r.index));
      b.addEventListener("pointerenter", () => showSplit(vertex, r.side_a));
      b.addEventListener("pointerleave", () => showSplit(vertex, []));
      box.appendChild(b);
    });
    listWrap.appendChild(box);
    toDraw.forEach(([id, r]) => {
      try { drawPreview(id, api("render_resolution", selectedId, vertex, r.side_a), { labels: false }); }
      catch (e) { /* leave that thumbnail blank rather than break the dialog */ }
    });
  };

  // Past that the list grows fast (25 splits at valence 6), so choose a side
  // instead: everything ticked goes to one new vertex, the rest to the other.
  const fillPicker = (vertex) => {
    const flags = vertexFlags(data.curve, vertex);
    const d = flags.length;
    listWrap.insertAdjacentHTML("beforeend",
      `<p class="muted" style="margin:0 0 6px">Tick the edges to gather on one side
       (at least 2, at most ${d - 2} of ${d}); the rest go on the other.</p>`);
    listWrap.insertAdjacentHTML("beforeend",
      `<p class="muted" style="margin:0 0 6px">You can also click the edges on the picture.</p>`);
    const boxes = [];
    flags.forEach(f => {
      const lab = document.createElement("label");
      lab.className = "check";
      const cb = document.createElement("input");
      cb.type = "checkbox"; cb.value = f.id;
      lab.append(cb, document.createTextNode(f.name));
      listWrap.appendChild(lab);
      boxes.push(cb);
    });
    // the vertex's edges on the picture toggle the same boxes
    if (picker) {
      const svg = picker.drawn.svg;
      flags.forEach(f => {
        const ln = picker.drawn.lines[f.id];
        const cb = boxes.find(b => b.value === f.id);
        if (!ln || !cb) return;
        const hit = svgEl("line", { x1: ln.getAttribute("x1"), y1: ln.getAttribute("y1"),
                                    x2: ln.getAttribute("x2"), y2: ln.getAttribute("y2"),
                                    ...HIT_ATTRS, "stroke-width": 20, class: "pick-hit" });
        hit.addEventListener("click", ev => {
          ev.stopPropagation();
          cb.checked = !cb.checked;
          update();
        });
        svg.appendChild(hit);
        edgeHits.push(hit);
      });
      // keep the vertex's own target on top, so it can still be clicked
      picker.drawn.vertexPicks.forEach(v => svg.appendChild(v.hit));
    }
    const note = document.createElement("p");
    note.className = "muted"; note.style.margin = "8px 0";
    const preview = document.createElementNS(SVGNS, "svg");
    preview.id = "res-preview";
    preview.classList.add("res-preview");
    preview.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const go = document.createElement("button");
    go.className = "primary";
    go.textContent = "Resolve"; go.disabled = true;
    const chosen = () => boxes.filter(b => b.checked).map(b => b.value);
    const update = () => {
      const pick = chosen();
      let res;
      try { res = api("preview_resolution", selectedId, vertex, pick); }
      catch (e) { res = { ok: false, reason: e.message }; }
      if (res.ok) {
        const rest = flags.filter(f => !pick.includes(f.id)).map(f => f.name).join(", ");
        const side = flags.filter(f => pick.includes(f.id)).map(f => f.name).join(", ");
        note.textContent = `{${side}} | {${rest}}, joined by a new edge ${fmtVec(res.new_edge_vec)}`;
      } else {
        note.textContent = res.reason;
      }
      go.disabled = !res.ok;
      showSplit(vertex, pick);
      // what resolving would give, drawn as you choose (an SVG element has no
      // .hidden property, so the attribute is set directly)
      preview.toggleAttribute("hidden", !res.ok);
      if (res.ok) {
        try { drawPreview("res-preview", api("render_resolution", selectedId, vertex, pick)); }
        catch (e) { preview.setAttribute("hidden", ""); }
      }
    };
    boxes.forEach(b => { b.onchange = update; });
    go.onclick = () => commit(() => api("resolve_subset", selectedId, vertex, chosen(), null));
    listWrap.append(note, preview, row([go]));
    update();
  };

  // the ticked side in the accent colour, the rest as drawn
  const showSplit = (vertex, pick) => {
    if (!picker) return;
    const lines = picker.drawn.lines;
    vertexFlags(data.curve, vertex).forEach(f => {
      const ln = lines[f.id];
      if (!ln) return;                         // a marking: nothing to colour
      if (!ln.dataset.origStroke) {
        ln.dataset.origStroke = ln.getAttribute("stroke");
        ln.dataset.origWidth = ln.getAttribute("stroke-width");
      }
      const on = pick.includes(f.id);
      ln.setAttribute("stroke", on ? "var(--accent)" : ln.dataset.origStroke);
      ln.setAttribute("stroke-width", on ? +ln.dataset.origWidth + 2 : ln.dataset.origWidth);
    });
  };

  const fill = vertex => {
    if (current && current !== vertex) showSplit(current, []);
    edgeHits.forEach(h => h.remove());
    edgeHits = [];
    current = vertex;
    sel.value = vertex;
    listWrap.innerHTML = "";
    showModalError("");
    if (!vertex) return;
    if (valences[vertex] === 4) fillList(vertex); else fillPicker(vertex);
  };
  sel.onchange = () => { fill(sel.value); if (picker) picker.select(sel.value); };
  openModal();
  picker = mountPicker(data, "pick-svg", {
    pickVertex: v => (valences[v.id] || 0) >= 4,
    clickCommits: false,
    status: frame.status, idle: "",
    describe: t => describeVertex(t.id),
    onSelect: t => fill(t ? t.id : null),
  });
  // one choice, or coming back to the list, means a vertex is already chosen
  if (big.length === 1) picker.select(big[0]);
  frame.onSwitch(picture => {
    if (!picture && !current) fill(sel.value);
  });
}

// ---- small DOM helpers ----
function labeled(txt, el) {
  const l = document.createElement("label"); l.textContent = txt; l.appendChild(el); return l;
}
function row(children) {
  const d = document.createElement("div"); d.className = "row"; children.forEach(c => d.appendChild(c)); return d;
}
function selectOf(pairs) {
  const s = document.createElement("select");
  pairs.forEach(([val, label]) => { const o = document.createElement("option"); o.value = val; o.textContent = label; s.appendChild(o); });
  return s;
}
function numInput() { const i = document.createElement("input"); i.type = "number"; i.value = "0"; i.style.width = "72px"; return i; }
function inputText(val, onchange) {
  const i = document.createElement("input"); i.type = "text"; i.value = val;
  i.onchange = () => onchange(i.value); return i;
}
function nameSpanInput(val, onchange) {
  const i = document.createElement("input"); i.type = "text"; i.value = val; i.className = "en";
  i.onchange = () => { try { onchange(i.value); } catch (e) { alert(e.message); i.value = val; } };
  return i;
}
// Accepts "#rrggbb", "rrggbb", "#rgb" or "rgb"; returns a normalized
// "#rrggbb", or null if it isn't a colour code.
function normalizeHex(v) {
  if (typeof v !== "string") return null;
  let s = v.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) s = s.split("").map(c => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  return "#" + s.toLowerCase();
}

// A colour swatch paired with a hex-code box, kept in sync, so a colour can be
// picked visually OR typed/pasted exactly (e.g. to match another app).
// `live`: commit on every valid keystroke (good for dialogs that preview
// instantly) vs only on Enter/blur (needed where committing rebuilds the
// surrounding DOM and would yank the field out from under the typist).
// Preset colors for curve elements. Phone colour pickers offer swatches of
// their own; desktop ones open a bare spectrum, so the app supplies these there.
const COLOR_PRESETS = [
  ["#000000", "Black"], ["#616161", "Grey"], ["#6d4c41", "Brown"], ["#ffffff", "White"],
  ["#e53935", "Red"], ["#fb8c00", "Orange"], ["#f9a825", "Amber"], ["#43a047", "Green"],
  ["#00897b", "Teal"], ["#00acc1", "Cyan"], ["#1e88e5", "Blue"], ["#3949ab", "Indigo"],
  ["#8e24aa", "Purple"], ["#ff00ff", "Magenta"], ["#d81b60", "Pink"], ["#7cb342", "Lime"],
];
// only where the platform's own picker has no swatches: a mouse or trackpad
const wantPresetSwatches = () => {
  try { return window.matchMedia("(pointer: fine)").matches; } catch (e) { return true; }
};

let openPresetPop = null;
function closePresetPop() {
  if (openPresetPop) { openPresetPop.remove(); openPresetPop = null; }
}
document.addEventListener("mousedown", ev => {
  if (openPresetPop && !openPresetPop.contains(ev.target) &&
      !ev.target.closest(".preset-btn")) closePresetPop();
});
document.addEventListener("keydown", ev => { if (ev.key === "Escape") closePresetPop(); });

// Fixed-position, so a scrolling dialog cannot clip it; placed under the
// button and kept on screen.
function showPresetPop(anchor, current, onPick) {
  closePresetPop();
  const pop = document.createElement("div");
  pop.className = "preset-pop";
  pop.setAttribute("role", "listbox");
  COLOR_PRESETS.forEach(([hex, name]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch" + (current && current.toLowerCase() === hex ? " on" : "");
    b.style.background = hex;
    b.title = `${name} ${hex}`;
    b.setAttribute("aria-label", name);
    b.onclick = () => { closePresetPop(); onPick(hex); };
    pop.appendChild(b);
  });
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let left = Math.min(r.left, window.innerWidth - w - 8);
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
  pop.style.left = Math.max(8, left) + "px";
  pop.style.top = top + "px";
  openPresetPop = pop;
}

function colorField(value, onSet, { live = true, fallback = defaultColorHex,
                                    presets = true } = {}) {
  const wrap = document.createElement("span");
  wrap.className = "color-field";
  const sw = document.createElement("input");
  sw.type = "color";
  sw.value = isHex6(value) ? value : fallback();
  if (!value) sw.title = "Using the default color";
  const hex = document.createElement("input");
  hex.type = "text";
  hex.className = "hexfield";
  hex.spellcheck = false;
  hex.autocapitalize = "off";
  hex.autocomplete = "off";
  hex.placeholder = isHex6(value) ? "#rrggbb" : fallback();
  hex.value = isHex6(value) ? value : "";
  hex.setAttribute("aria-label", "colour code");

  const apply = (h) => { sw.value = h; hex.classList.remove("bad"); onSet(h); };
  sw.oninput = () => { hex.value = sw.value; apply(sw.value); };
  hex.oninput = () => {
    const n = normalizeHex(hex.value);
    if (n) { sw.value = n; hex.classList.remove("bad"); if (live) onSet(n); }
    else hex.classList.add("bad");
  };
  const commit = () => {
    const n = normalizeHex(hex.value);
    if (n) { hex.value = n; apply(n); }
    else if (!hex.value.trim()) hex.classList.remove("bad"); // left blank: keep as is
    else hex.classList.add("bad");
  };
  hex.onchange = commit;
  hex.onblur = commit;
  hex.onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); commit(); hex.blur(); } };

  wrap.append(sw);
  if (presets && wantPresetSwatches()) {
    const pb = document.createElement("button");
    pb.type = "button";
    pb.className = "preset-btn small ghost";
    pb.textContent = "▾";
    pb.title = "Preset colors";
    pb.setAttribute("aria-label", "Preset colors");
    pb.onclick = () => {
      if (openPresetPop) { closePresetPop(); return; }
      showPresetPop(pb, sw.value, h => { hex.value = h; apply(h); });
    };
    wrap.append(pb);
  }
  wrap.append(hex);
  wrap.setValue = (h) => {
    sw.value = isHex6(h) ? h : fallback();
    hex.value = isHex6(h) ? h : "";
    hex.placeholder = isHex6(h) ? "#rrggbb" : fallback();
    hex.classList.remove("bad");
  };
  return wrap;
}
// A color picker plus a "reset to default" button, shown only once an edge/
// marking has an explicit color of its own (an empty color means "inherit").
function colorControl(val, onSet) {
  const wrap = document.createElement("span"); wrap.className = "edge-row";
  wrap.style.gap = "4px";
  // not live: each commit re-renders the controls panel, which would destroy
  // the field mid-typing
  wrap.appendChild(colorField(val, onSet, { live: false }));
  if (val) {
    const reset = document.createElement("button");
    reset.type = "button"; reset.className = "small ghost"; reset.textContent = "⟲";
    reset.title = "Reset to default color";
    reset.onclick = () => onSet("");
    wrap.appendChild(reset);
  }
  return wrap;
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch])); }

if (!LIBRARY_MODE) boot().catch(err => {
  document.getElementById("boot-msg").innerHTML =
    '<span class="err">Failed to start: ' + escapeHtml(err.message) + "</span>";
  console.error(err);
});
