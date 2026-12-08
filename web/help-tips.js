// The in-app help: one entry per panel and dialog, shown by its "?" button
// (helpButton in app.js). Each gives the purpose and every feature and button,
// and links to the matching section of the full guide (help.html#anchor).
// Keep it in step with help.html when a panel or dialog changes.
const HELP = {
  topbar: {
    title: "The top bar",
    anchor: "topbar",
    html: `<p>The app's main menu. (On a narrow screen these buttons sit behind ☰.)</p>
      <ul>
        <li><b>New</b> — a new type: preset, drawn subdivision, or subdivision pasted as text.</li>
        <li><b>🎨 Display</b> — default colors, labels on/off, background.</li>
        <li><b>Multiplicity</b> — refined multiplicities of all types; search for balanced splits.</li>
        <li><b>Moduli map…</b> — a second page: draw a type, then walk its curve through the moduli space, across walls.</li>
        <li><b>Export…</b> — save the library, or a chosen part, as a JSON file.</li>
        <li><b>PDF…</b> — chosen types, drawn (curve and subdivision), in a PDF.</li>
        <li><b>Import</b> — load a JSON file: add to the library or replace it.</li>
        <li><b>☁ Drive…</b> — save to / open from your Google Drive.</li>
        <li><b>⑂ GitHub…</b> — open a file from a GitHub repository and commit the library back (branches, history, pull requests).</li>
        <li><b>? Help</b> — this overview.</li>
        <li><i>saved …</i> — when the library was last saved in this browser (it saves itself); <i>v…</i> — the app version.</li>
      </ul>
      <p>Every panel and dialog has its own <b>?</b>.</p>`,
  },
  types: {
    title: "Types",
    anchor: "types",
    html: `<p>The library: every type, with derived types indented under the type they came from.</p>
      <ul>
        <li><b>Click</b> a type to show and edit it.</li>
        <li>Each row: name; counts of ends, bounded edges, markings; <i>follows</i> / <i>detached</i> for derived types; its description, if any, cut to one short line (hover for all of it, or see the Edit panel).</li>
        <li><b>▾ / ▸</b> folds a type's derived types; a folded row shows <b>+N</b>. <b>Collapse all / Expand all</b> folds everything. A dashed border means the selected type is folded inside.</li>
        <li><b>needs attention</b> — the type could not be rebuilt after its parent changed (open it and press <i>Try again</i>).</li>
        <li><b>↗</b> — open that type in the moduli map (a new tab).</li>
        <li><b>⬠</b> — open that type in the polyhedron of curves (a new tab).</li>
        <li><b>🗑</b> — delete that type (asks first; its derived types move up unless you choose to delete them too).</li>
        <li><b>⠿</b> — drag to reorder a type among its siblings (its derived types come along; it never changes parent). Saved with the library.</li>
      </ul>`,
  },
  curve: {
    title: "The curve view",
    anchor: "curve",
    html: `<p>The selected type drawn as a plane tropical curve.</p>
      <ul>
        <li>Vertices are not drawn; <b>markings</b> are dots at their points, bigger where more edges meet. Labels name edges, ends and markings (weights above 1 as <i>(w4)</i>); hidden labels show on hover or tap.</li>
        <li>Derived types are drawn to look like their parent.</li>
        <li><b>Zoom</b>: mouse wheel, trackpad or two-finger pinch; drag to move around; <b>− / +</b>, the level, and <b>Fit</b> to see everything.</li>
        <li><b>🖌 Paint</b> — pick a color, then click edges and markings to color them (once, or until Cancel).</li>
        <li><b>Copy</b> — the whole curve as a PNG with a transparent background (downloaded if the clipboard refuses).</li>
        <li>A ⚠ line with <b>Try again</b> appears if the type needs attention.</li>
      </ul>`,
  },
  subdivision: {
    title: "Dual subdivision",
    anchor: "subdivision",
    html: `<p>The subdivision of the Newton polygon dual to the curve: a cell per vertex, an interior edge per bounded edge. It matches the lengths the curve is drawn with.</p>
      <ul>
        <li>Folded by default — click the heading to open it.</li>
        <li>Cell colors: green — a vertex; <b>violet — a marked vertex</b>; orange — a crossing (a parallelogram). A legend names those present.</li>
        <li>Each edge has the color of the curve edge it is dual to (perpendicular to it).</li>
        <li><b>Copy</b> — the picture as a PNG including its background.</li>
        <li><b>subdivision text (debug)</b> — the cells as text, with <b>Copy</b>, reusable in <i>New → paste as text</i>.</li>
      </ul>`,
  },
  edit: {
    title: "The edit panel",
    anchor: "edit",
    html: `<p>Everything about the selected type. Click a part's heading to fold it (a folded part is not computed).</p>
      <ul>
        <li><b>Type</b> — name; description (free text, saved as you type); <i>follow parent</i> (whether the parent's edits reach this type); <b>Duplicate</b> (independent copy as a new root); <b>Delete…</b>.</li>
        <li><b>Refined multiplicity</b> — the Göttsche–Schroeter multiplicity, each vertex's factor and the value at q = 1 (or why it is undefined).</li>
        <li><b>Actions</b> — Edit end slope…, Add marking…, Contract edge…, Resolve vertex…, Evaluation matrix… (disabled, with the reason on hover, when not possible).</li>
        <li><b>Markings</b> / <b>Edges &amp; ends</b> — color (swatch, ▾ presets, hex code, ⟲ back to default) and name of each; ✕ removes a marking.</li>
        <li><b>⚙ Layout</b> — choose the order of these parts and which are shown.</li>
      </ul>
      <p>Edits pass on to derived types that follow this one.</p>`,
  },
  new: {
    title: "New type",
    anchor: "new",
    html: `<p>Create an independent root type.</p>
      <ul>
        <li><b>Tropical line (unit triangle)</b> — one vertex, three ends.</li>
        <li><b>4-ended curve (unit square)</b> — two vertices joined by a bounded edge.</li>
        <li><b>Draw a subdivision…</b> — draw cells on a lattice; the curve is its dual.</li>
        <li><b>or paste as text</b> — one cell per line, each a list of lattice points like <code>[[0,0],[1,0],[0,1]]</code>; then <b>Create from text</b>. Parallelograms become crossings.</li>
      </ul>`,
  },
  editor: {
    title: "Draw a subdivision",
    anchor: "editor",
    html: `<p>Draw a subdivision of a lattice polygon; the new type is the curve dual to it.</p>
      <ul>
        <li>Click lattice points to trace a cell; click the first point again or <b>Finish cell</b> to close it. Parallelograms (marked ×) become crossings.</li>
        <li><b>x … to …, y … to …</b> + <b>Resize grid</b> — the lattice window.</li>
        <li><b>Undo point</b>, <b>Delete last cell</b>, <b>Clear</b>.</li>
        <li><b>Create curve</b> — build the type. <b>Show text</b> — the cells as text, with <b>Copy</b>.</li>
      </ul>`,
  },
  settings: {
    title: "Display settings",
    anchor: "settings",
    html: `<p>How curves look, in this browser.</p>
      <ul>
        <li><b>Default edge / end / marking color</b> — for everything without its own color; <b>Use automatic</b> follows light/dark mode.</li>
        <li><b>Labels</b> — show edge and end names, marking names. Hidden ones still appear on hover or tap.</li>
        <li><b>Draw even edges wider</b> — edges and ends of even weight (2, 4, …) drawn thicker.</li>
        <li><b>Background</b> — the color behind the curve (pick, swatch, or <b>Use automatic</b>); the page adapts. Match it to where you paste pictures.</li>
      </ul>`,
  },
  export: {
    title: "Export",
    anchor: "export",
    html: `<p>Save types as a JSON file, to keep, share or move to another device.</p>
      <ul>
        <li>Nothing is ticked at first — tick the types to save.</li>
        <li><b>Select with N derived</b> — tick a type and everything derived from it (<b>Unselect…</b> when all are ticked).</li>
        <li><b>▾ / ▸</b>, <b>Collapse all</b> — fold subtrees; ticked types are saved even when folded.</li>
        <li><b>Select all</b> / <b>Select none</b>.</li>
        <li><b>Export</b> — download the file. A type whose parent is left out re-attaches to its nearest included ancestor (or becomes a root), so the file reads back as the same curves.</li>
      </ul>`,
  },
  pdf: {
    title: "Export as PDF",
    anchor: "pdf",
    html: `<ul>
        <li>Tick the types (as in Export).</li>
        <li>Each is drawn as on screen — the curve and, if ticked, the subdivision — with its name and counts, and if ticked its description and its ends and markings.</li>
        <li><b>Layout</b> one, two or four a page; <b>paper</b> A4 or Letter. <b>Save PDF</b> downloads it (vector pictures).</li>
      </ul>`,
  },
  import: {
    title: "Import",
    anchor: "import",
    html: `<p>The file holds types; your library already has some.</p>
      <ul>
        <li><b>Add to the library</b> — keep yours and add the file's types (with their derivations). Names already in use get a number, e.g. "root (2)".</li>
        <li><b>Replace the library</b> — discard the current types and load the file's.</li>
        <li><b>Close</b> — do neither.</li>
      </ul>`,
  },
  drive: {
    title: "Google Drive",
    anchor: "drive",
    html: `<p>Save the library to your Google Drive and open it there — also from other devices. The app sees only files it saved itself.</p>
      <ul>
        <li><b>Sign in with Google</b> — lasts about an hour or until reload; nothing is stored. <b>Sign out</b> ends it.</li>
        <li><b>Save as a new file</b> — under the name you type; this browser then links the library to it.</li>
        <li><b>Save to "name.json"</b> — update the linked file. If it changed elsewhere since, you are asked: <b>Overwrite it</b>, <b>Save as a new file instead</b>, or <b>Cancel</b>. <b>Unlink</b> forgets the link.</li>
        <li><b>Open from Drive</b> — the app's files, newest first: <b>Open</b> (then add to or replace the library), <b>Refresh</b>.</li>
      </ul>
      <p>If sign-in does not open, allow pop-ups for this site.</p>`,
  },
  github: {
    title: "GitHub",
    anchor: "github",
    html: `<p>Work on a workspace file in a GitHub repository: open it, then commit the library back to it.</p>
      <ul>
        <li><b>Access</b> — without a token, public repositories open read-only. To commit, paste a fine-grained personal access token for the repository (Contents: Read and write; Pull requests: Read and write for pull requests); <b>Save token</b> keeps it in this browser, <b>Forget token</b> removes it.</li>
        <li><b>Open from a repository</b> — <i>owner/repo</i> or a GitHub link, <b>Load</b>, pick the <b>Branch</b>, then <b>Open</b> a .json file (add to or replace the library). Replacing links the library to that file. <b>Commit as a new file</b> adds the library as a new file.</li>
        <li><b>Commit</b> — a message, then to the same branch (default) or <b>a new branch</b>. If the file changed on GitHub since you opened it, you choose: commit to a new branch, <b>Overwrite</b>, or <b>Cancel</b>.</li>
        <li><b>Open pull request</b> — from the linked branch into the default branch (offered after committing to a new branch).</li>
        <li><b>Show history</b> — the file's commits; <b>Open this version</b> loads an older one. <b>Unlink</b> forgets the link.</li>
      </ul>`,
  },
  paint: {
    title: "Paint",
    anchor: "paint",
    html: `<p>Color edges, ends and markings by clicking them on the curve.</p>
      <ul>
        <li>Choose a color (picker, presets or hex code).</li>
        <li><b>Keep painting until I press Cancel</b> — unticked: the next click paints and painting stops; ticked: every click paints.</li>
        <li><b>Start painting</b> — a bar above the curve shows the color, <b>Change color</b> and <b>Cancel</b> (Escape works too). Markings are enlarged and ringed; hovering previews.</li>
      </ul>`,
  },
  layout: {
    title: "Edit panel layout",
    anchor: "layout",
    html: `<p>Arrange the edit panel.</p>
      <ul>
        <li><b>Tick</b> the parts to show; untick to hide.</li>
        <li>Drag by <b>⠿</b> to reorder (or focus a grip and use ↑ / ↓).</li>
        <li><b>Reset to default</b> — original order, all shown and unfolded.</li>
      </ul>
      <p>Saved in this browser only.</p>`,
  },
  multiplicity: {
    title: "Refined multiplicities",
    anchor: "multiplicity",
    html: `<p>The refined multiplicity of every type, and a search for balanced splits.</p>
      <ul>
        <li>Types in the Types panel's order; <b>▾ / ▸</b> and <b>Collapse all</b> fold subtrees (a folded row shows how many it hides and how many are ticked).</li>
        <li>Nothing is ticked at first; tick types (or click names), or <b>Select all</b> / <b>Select none</b>. Undefined ones cannot be ticked.</li>
        <li><b>Check for a balanced split</b> — is there a way to split the ticked types into two groups with equal total multiplicity? Shows the groups and the common value (2 to 26 types).</li>
        <li><b>Find the maximal balanced sub-collections</b> — when the ticked set does not balance: every largest part of it that does, with its two halves; <b>Tick only these</b> selects one (up to 22 types).</li>
        <li><b>Only the values at q = 1 have to balance</b> — compare the classical multiplicities only.</li>
      </ul>`,
  },
  evaluation: {
    title: "Evaluation matrix",
    anchor: "evaluation",
    html: `<p>The matrix of n = #bounded edges + 2 evaluation functions on the type's cell, whose coordinates are the root's position (x0, y0) and the edge lengths (an edge of length ℓ and direction u, weight included, moves by ℓ·u).</p>
      <ul>
        <li><b>Root vertex</b> — markings first, then the other vertices (named by their edges).</li>
        <li><b>Evaluation functions</b> — x / y of a marking, or a cross ratio cr(p1,p2,p3,p4): the signed length of the intersection of the paths p1→p3 and p2→p4. <b>+ Add function</b>, <b>✕</b> remove, drag <b>⠿</b> to reorder, <b>Reset to x, y of every marking</b>.</li>
        <li><b>Column order</b> (folded) — drag the columns into order; <b>Default order</b>.</li>
        <li><b>Make the matrix</b> — only with exactly n functions. Shows the matrix and its exact determinant.</li>
        <li><b>As text</b> — Python, Mathematica, Sage, MATLAB, LaTeX or plain; <b>Copy text</b>. <b>As an image</b> — <b>Copy image</b> (for Notability etc.) or <b>Download image</b>, with or without labels.</li>
      </ul>`,
  },
  delete: {
    title: "Delete a type",
    anchor: "delete",
    html: `<p>Remove a type from the library. There is no undo.</p>
      <ul>
        <li>By default only this type goes: its derived types move up to its parent, keeping the same derivation (or become roots).</li>
        <li><b>Also delete all N derived types</b> — delete everything derived from it too, all the way down.</li>
        <li><b>Delete …</b> confirms; <b>Close</b> cancels.</li>
      </ul>`,
  },
  slope: {
    title: "Edit an end's slope",
    anchor: "slope",
    html: `<p>Change the direction of one end. Another end has to absorb the change to keep the curve balanced.</p>
      <ul>
        <li>Click the <b>end to edit</b> on the picture (violet), then type its <b>new x</b>, <b>new y</b>.</li>
        <li>The <b>dependent end</b> (dashed orange) changes to compensate: the next end, or click another. Click the violet end again to start over; or choose both from a list.</li>
        <li><b>Apply</b> — the bounded edges are solved again; other ends stay; derived types follow.</li>
      </ul>`,
  },
  marking: {
    title: "Add a marking",
    anchor: "marking",
    html: `<p>Add a marked point (a contracted end) to this type.</p>
      <ul>
        <li>Pick a <b>ringed vertex</b> to put it there, or a point on an <b>edge or end</b> to split it and hang the marking on the new vertex.</li>
        <li>Mouse: hover shows, click adds. Touch: tap selects, tap again or <b>Add marking</b> adds.</li>
        <li><b>Name (optional)</b> — empty for an automatic name.</li>
        <li><b>Choose from a list instead</b> — pick from lists of vertices and edges. The picture zooms (wheel / pinch).</li>
      </ul>`,
  },
  removeMarking: {
    title: "Remove a marking",
    anchor: "remove-marking",
    html: `<p>Take a marking off this type and the types derived from it.</p>
      <ul>
        <li>Pick the marking on the picture (mouse: click; touch: tap, then tap again or <b>Remove</b>), or from the list.</li>
        <li>A point it leaves inside an edge merges back into the edge, unless a derived type's steps depend on it.</li>
      </ul>`,
  },
  contract: {
    title: "Contract an edge",
    anchor: "contract",
    html: `<p>Merge a bounded edge's endpoints into one vertex, making a new derived type that follows this one.</p>
      <ul>
        <li>Only bounded edges can be picked; the rest is faded.</li>
        <li>Mouse: hover shows, click contracts. Touch: tap selects, tap again or <b>Contract</b>.</li>
        <li><b>Choose from a list instead</b> — a list of the bounded edges. The picture zooms (wheel / pinch).</li>
      </ul>`,
  },
  resolve: {
    title: "Resolve a vertex",
    anchor: "resolve",
    html: `<p>Split a vertex of valence ≥ 4 in two, joined by a new edge forced by balancing — a new derived type.</p>
      <ul>
        <li>Pick a <b>ringed vertex</b> (or <b>Choose from a list instead</b>).</li>
        <li><b>Valence 4</b> — the three possible results as small pictures; hover to see the pairing, click to apply. <i>Crossing</i> ones cannot be applied.</li>
        <li><b>Valence 5+</b> — tick the edges for one side (or click them on the picture); a note and a preview show the result; <b>Resolve</b> applies it.</li>
        <li>The picture zooms (wheel / pinch).</li>
      </ul>`,
  },
  moduliTop: {
    title: "The moduli map",
    anchor: "moduli",
    html: `<p>Walk the curve of one type through its moduli space, across walls: with k markings fixed at points of the plane and five legs giving a point of M<sub>0,5</sub>, move that point and watch the curve change.</p>
      <ul>
        <li>1 — draw the type, put markings on it, choose the legs and the evaluated markings.</li>
        <li>2 — the curve, and its cell of M<sub>0,5</sub>: drag the point; at a wall, choose how the curve regenerates.</li>
        <li><b>↺ New type</b> — forget this type and draw another. <b>Main app</b> — back to the editor.</li>
      </ul>
      <p>The page keeps its state in this browser. Every panel has its own <b>?</b>.</p>`,
  },
  moduliType: {
    title: "The type",
    anchor: "moduli-type",
    html: `<p>The combinatorial type to walk with, and the map.</p>
      <ul>
        <li>Bring a type from the main app with <b>↗</b> on its row, or <b>Draw a subdivision…</b> — the main app's editor; the curve is its dual (or paste the cells as text).</li>
        <li><b>Markings</b> — click an edge or end to put a marking inside it, a ringed vertex to put one on it, a marking to take it off.</li>
        <li><b>Move</b> — click a marking, then another marking or a vertex to put it on that vertex (two markings on one vertex), or an edge to put it inside it.</li>
        <li><b>Legs of M₀,₅</b> — click five ends or markings (thick / ringed in green).</li>
        <li><b>Evaluated</b> — click the markings fixed at points of the plane (orange squares).</li>
        <li><b>Same point</b> — click two markings to require them to be one point of the plane (green rings), e.g. on two edges that cross: the walk is then on the cycle where they agree. Click a linked marking to free it.</li>
        <li><b>Slopes</b> — click an end (violet), then a dependent end (dashed orange), type the new direction and <b>Apply</b>; the dependent end absorbs the change.</li>
        <li>The line under the picture says what is still needed: |Δ| + n − 1 = 2k + 2, and the map must be invertible on the type (else it says why). Then <b>Start →</b>.</li>
        <li>The picture zooms (wheel / pinch).</li>
      </ul>`,
  },
  moduliCurve: {
    title: "The curve",
    anchor: "moduli-curve",
    html: `<p>The curve over the current point, placed in the plane: its evaluated markings sit at their fixed points (orange squares).</p>
      <ul>
        <li>The two <b>skeleton paths</b>, in red and blue: the edges whose lengths add up to the two coordinates of the point of M<sub>0,5</sub> (the line below gives them).</li>
        <li><b>← Type</b> — back to step 1. <b>Copy</b> — the picture as a PNG.</li>
        <li>Zoom: wheel / pinch.</li>
      </ul>`,
  },
  moduliCell: {
    title: "The cell of M0,5",
    anchor: "moduli-cell",
    html: `<p>The cell of M<sub>0,5</sub> the type maps to: a quadrant (its axes in the colours of the two paths), a line or a point.</p>
      <ul>
        <li>Shaded: where the type has a curve through the points. Lines: its <b>walls</b>, each where an edge shrinks to 0.</li>
        <li><b>Drag the point</b> (or tap where it should go): it moves until it meets a wall, and stops there.</li>
        <li>On a wall the curve has a vertex of valence 4; the small pictures are its <b>regenerations</b> — <i>back</i>, or <i>go on</i> into a new type, a little way in.</li>
        <li>Zoom: wheel / pinch (away from the point); the point and the labels keep their size. <b>Copy</b> — the picture as a PNG.</li>
      </ul>`,
  },
  polyTop: {
    title: "The polyhedron of curves",
    anchor: "poly",
    html: `<p>The curves of one type through constraints: points for markings, lines for ends. They form a polyhedron; walk in it, across degenerations.</p>
      <ul>
        <li>1 — fix points and lines, and drag them; the curve follows.</li>
        <li>2 — the curve and the polyhedron: drag the point (dimension ≤ 2) or choose a direction (higher); where an edge reaches 0, choose how it regenerates.</li>
        <li><b>Export…</b> — the session, the types reached, the curve as data, the pictures. <b>Open…</b> — a saved session.</li>
        <li><b>Main app</b> — back to the editor; <b>⬠</b> on a type's row there opens it here.</li>
      </ul>
      <p>The page keeps its state in this browser. Every panel has its own <b>?</b>.</p>`,
  },
  polyConstraints: {
    title: "Constraints",
    anchor: "poly-constraints",
    html: `<ul>
        <li><b>Type</b> — edit the type: <b>Add / remove markings</b> (click an edge, end or ringed vertex; a marking to take it off) or <b>Move a marking</b> (click it, then where it goes).</li>
        <li><b>Points</b> — click a marking to fix its image (orange square); drag the square (near another point it snaps onto it: one point, green ring); tap it to free it.</li>
        <li><b>Lines</b> — click an end to fix the line it lies on (dashed violet); drag the diamond; tap it to free it.</li>
        <li><b>🖌 Paint</b> — color edges, ends and markings by clicking them; the colors stay as the walk changes type.</li>
        <li>The curve follows while there is one of this type; the line under the picture gives the polyhedron's dimension (each point −2, each line −1). Then <b>Start →</b>.</li>
      </ul>`,
  },
  polyCurve: {
    title: "The curve",
    anchor: "poly-curve",
    html: `<ul>
        <li>The current curve with its points and lines, and its lengths underneath.</li>
        <li>Dimension above 2: click edges to choose a direction — once to lengthen (green), again to shorten (red), again to leave alone.</li>
        <li><b>🖌 Paint</b> — color edges, ends and markings by clicking them.</li>
        <li><b>← Constraints</b> — back to step 1 on the current type. <b>Copy</b> — the picture as a PNG.</li>
      </ul>`,
  },
  polyCell: {
    title: "The polyhedron",
    anchor: "poly-cell",
    html: `<ul>
        <li>Dimension 1 or 2: the polyhedron in its free coordinates (edge lengths), with its walls. Drag the point or tap where it should go; it stops at a wall, and a new press moves on from there.</li>
        <li>Higher: the slider moves along the chosen direction, projected to the polyhedron, up to the first edge reaching 0.</li>
        <li>At a degeneration (or any vertex of valence ≥ 4): <b>Regenerate…</b> — pick the vertex, then a regeneration — or keep moving in the degenerate type.</li>
      </ul>`,
  },
  polyRegen: {
    title: "Regenerate a vertex",
    anchor: "poly-regen",
    html: `<ul>
        <li>Pick a ringed vertex (valence 4 or more) on the picture, or from the list.</li>
        <li>Its regenerations show below, the new edge highlighted; hovering one highlights the edges going to the new vertex.</li>
        <li>Click one the curve can enter (<i>back</i>: the type you came from). The others are folded away, each saying why not.</li>
      </ul>`,
  },
  bridgesTop: {
    title: "Bridges & broccoli",
    anchor: "bridges",
    html: `<p>The genus-1 plane tropical curves with a conjugation σ (h ∘ σ = h) through thin points (fixed by σ) and fat points (a conjugate pair, on vertices or conjugate edges) form a one-parameter family; this page shows it whole.</p>
      <ul>
        <li>1 — choose the degree and the number of fat points, place the points, <b>Find the family</b>.</li>
        <li>2 — the family as a graph: edges are families of one type, dots where they end and meet, squares where the cycle shrinks to a point, ∞ where it goes off to infinity.</li>
        <li>Click an edge to move along it with a slider, a dot to see that curve.</li>
        <li><b>Export…</b> — degree, points and the family as JSON; <b>Open…</b> — such a file back.</li>
      </ul>
      <p>The page keeps its degree and points in this browser. Every panel has its own <b>?</b>.</p>`,
  },
  bridgesSetup: {
    title: "Degree and points",
    anchor: "bridges-setup",
    html: `<ul>
        <li><b>Degree</b> — projective plane (degree d), P¹ × P¹ (bidegree a, b), or a custom list of ends like <code>(-1,0)*3, (0,-1)*3, (1,1)*3</code>. <b>Draw polygon…</b> — draw the Newton polygon (or a subdivision of it) instead: its edges give the ends. The picture is the Newton polygon.</li>
        <li><b>fat points s</b> — then |Δ| − 2s − 1 thin points are needed (the line under the form counts them).</li>
        <li>Drag a point to move it (mouse, finger, Pencil); <b>Random points</b>, <b>Fit view</b>; <b>Coordinates</b> to type exact values, and each point's lift: the leading coefficients <b>ξ</b>, <b>η</b> (real for a thin point; for a fat point those of <i>p</i>, the other point being its conjugate).</li>
        <li><b>cycles through the points</b> — also find the rigid curves whose cycle passes through a point (more starting curves for the walk); without it parts of the family may be missed.</li>
        <li><b>search after each move</b> — search again when a point is let go.</li>
        <li><b>Find the family</b> — finds the rigid curves, then follows the families out of them (conics at once, cubics 8 to 20 s); <b>Stop</b> keeps what was found.</li>
      </ul>`,
  },
  bridgesResults: {
    title: "The family",
    anchor: "bridges-results",
    html: `<ul>
        <li>An <b>edge</b>: curves of one type moving with one parameter — red: the cycle is a bridge; blue: real; teal: flat.</li>
        <li>A <b>dot</b>: a curve where cells end or meet (an edge shrunk to 0, a point on a vertex, a node where a real end becomes a conjugate pair reaching the end's vertex). A <b>square</b>: the cycle shrunk to a point — the family ends. <b>∞</b> (dashed): it goes off to infinity. A dot on one edge: the family turns back. A dot on no edge: a curve the conjugation holds still.</li>
        <li>The line above counts them, and the loops; several components are listed. Click an edge or a dot to see its curve. <b>Copy</b> — a PNG.</li>
      </ul>`,
  },
  bridgesCurve: {
    title: "One curve",
    anchor: "bridges-curve",
    html: `<ul>
        <li>A cell: the <b>slider</b> (or <b>▶</b>) moves along it; the buttons at its ends show the curve there.</li>
        <li>A dot: the cells ending there are listed under the picture; click one.</li>
        <li>Real edges one line; a conjugate pair of edges two orange strands; the bridge red; a cycle blue; a cycle shrunk to a point a dashed ring.</li>
        <li>Under it: the kind of cycle, the conjugate parts and where they attach, how each point lies, and (folded) the vertices' valence in Γ. <b>Copy</b> — a PNG.</li>
      </ul>`,
  },
  bridgesLifts: {
    title: "Lifts",
    anchor: "bridges-lifts",
    html: `<ul>
        <li>Each point is lifted to <i>x</i> = ξ t<sup>−X</sup>, <i>y</i> = η t<sup>−Y</sup> over Puiseux series; ξ, η are under <b>Coordinates</b>.</li>
        <li><b>Lift the family</b> — once the whole family is found: every curve over Puiseux series in each cell, at leading order. The line beside it counts the families of curves and those with real members; the list counts the cells by outcome.</li>
        <li>A cell: <b>lifted</b>; <b>no lift</b> (a fat point would have to meet a real even edge); <b>needs second order</b>. Click a cell to see its families and their parameter.</li>
        <li><b>Download families…</b> — everything, tropical and algebraic, as one JSON file.</li>
      </ul>`,
  },
  polyExport: {
    title: "Export",
    anchor: "poly-export",
    html: `<ul>
        <li><b>Session</b> — everything here, to open again with <b>Open…</b>.</li>
        <li><b>Types reached</b> — a library to import in the main app.</li>
        <li><b>This curve</b> — type, constraints and exact position, as JSON.</li>
        <li><b>Pictures</b> — the curve and the polyhedron, as SVG or PNG.</li>
      </ul>`,
  },
};
