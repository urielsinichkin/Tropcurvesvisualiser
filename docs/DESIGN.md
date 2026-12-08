# Tropical Curves Visualiser — Design

A tool for working with **combinatorial types of rational (genus 0) plane
parametrized tropical curves**: input them, view their dual subdivision, edit
them, and derive new types by contracting edges or resolving vertices, with
edits propagating through the derivation tree.

This document is the living design of record. Deferred items live in
`POSTPONED.md`.

## 1. Scope (v1)

- Genus 0 (parametrizing graph is a **tree**), plane curves only.
- Arbitrary Newton polygon, possibly different per curve in one workspace.
- No multiplicities, no curve counting.

## 2. Core objects

### 2.1 Abstract curve (the "combinatorial type")

The object of record is **tree + slopes + markings**, plus presentation
(names, colors). Concretely:

- **Vertices** `V`: the internal nodes of the tree.
- **Flags / half-edges**: each edge end attached to a vertex. The tree is
  encoded by flags so we can talk about "the 4 flags at a vertex" (needed for
  resolution).
- **Bounded edges** `E`: connect two vertices. Each carries an integer
  **direction vector** `v = w*u` (`w = gcd(v)` the weight, `u` primitive),
  oriented; balancing uses the outgoing orientation at each endpoint.
- **Ends** (unbounded edges): attached to one vertex, carry an integer
  direction vector (weight * primitive), pointing outward.
- **Markings**: contracted ends (direction 0) attached at a vertex. Invisible
  in the Newton polygon. Named, colored. A marking can also be placed *on* an
  edge or end: the edge is subdivided at a new vertex, both pieces keeping the
  original direction vector, and the marking hangs at that vertex. The new
  vertex is then balanced automatically (the two pieces leave it in opposite
  directions and the marking contributes zero), the curve stays a tree, and the
  dual subdivision is unchanged.
- **Presentation**: every end, marking, and edge has a **name** (unique within
  the type) and a **display color**.

Genus 0 invariant: `#E = #V - 1` and the graph is connected and acyclic.

### 2.2 Balancing and the slope solver

At every vertex, `sum of (outgoing weight*primitive vectors) = 0`. Global
consequence: `sum over ends of w_i u_i = 0` (the Newton polygon closes).

The slope solver is written **generally**: given a partition of edges into
*free* (values fixed by the user) and *dependent* (solved), it solves the
per-vertex balancing linear system for the dependent edges and reports if the
partition is over/under-determined.

- **v1 exposes only "ends" editing** through the *two-ends* mechanism: the user
  designates one end to **edit** and one **dependent** end; on an edit, the
  dependent end is set to `u_dep = -(sum of all other ends)` to restore global
  balancing, all other ends stay fixed, and all bounded edges are re-derived by
  the solver (for a tree, prune cherries inward — always uniquely determined).
- Validation rejects edits that make the dependent end or any edge degenerate
  to the zero vector, with a clear message.

### 2.3 Newton polygon

Derived from the ends: each end `(w, u)` contributes a boundary edge of lattice
length `w` and outer normal `u`; sorting the end vectors by angle assembles the
convex polygon (well-defined because they sum to zero).

### 2.4 Dual subdivision (display only)

The combinatorial type is the record; the subdivision is a way to *show* it.
To build it we pick an **arbitrary maximal-dimensional (generic) chamber**:

1. Assign generic edge lengths (the layout pass, section 2.5).
2. Compute the image of the tree in the plane.
3. Find transverse crossings of edge images (4-valent points of the image).
4. Emit the **dual mixed subdivision** of the Newton polygon: trivalent
   image-vertices -> triangles, crossings -> parallelograms, higher-valent /
   higher-weight -> general (mixed) cells.

The subdivision model therefore allows triangles, parallelograms, and general
polygons/mixed cells — not just triangulations.

On **import from a subdivision** (secondary feature, no markings created): build
the dual graph (2-cells -> vertices, interior edges -> bounded edges, boundary
edges -> ends, direction = 90-degree primitive normal, weight = lattice length),
resolve parallelograms as crossings, and validate the **parametrizing curve is a
tree** (genus 0) — rather than rejecting interior vertices outright.

Each cell records the curve vertex it is dual to (`SubdivisionCell.vertex`;
None for a crossing's parallelogram), and the render data passes it on
(`cell_vertices`, plus `marked` for vertices carrying a marking). The view
colors cells by that: ordinary vertex, marked vertex (violet), crossing
(orange) -- a 4-valent vertex's parallelogram is a vertex, not a crossing --
with a legend when marked or crossing cells are present.

Each side records the curve edge it is dual to (`Subdivision.edges`): the
arrangement's darts carry their edge id, and a dart at a real vertex is dual
to the segment between `phi` of the faces on its two sides. The render data
passes these on (`edges`: `{a, b, edge}`), and the view draws every side in
its edge's color -- the same `renderColor` the curve uses, so painting an edge
recolors its dual sides too. Pieces of one edge split by crossings are dual to
parallel translates, all in that color.

### 2.5 Layout (readability is a first-class goal)

Slopes are fixed, so only **lengths** and a root position are free. The layout
pass chooses positive lengths (and root) to make the drawing legible.

What a readable picture needs, in order (`display_lengths` in `layout.py`):

1. **Edges of comparable drawn length.** Lengths used to be chosen in lattice
   units -- L = 1 along the primitive direction -- which draws an edge in
   direction (3,4) five times as long as one in direction (1,0); on a real
   workspace the drawn lengths spread 7-fold for no reason. Targets are now
   Euclidean: every edge of the underlying curve aims at drawn length 1, and an
   edge cut into pieces by interior markings shares that 1 between its pieces,
   so marking a point on an edge does not stretch it.
2. **Nothing touching that does not meet** -- `min_clearance`, the distance
   from the nearest vertex to anything it is not part of, as a fraction of the
   picture; ends are tested well past the length they are drawn at, and the
   measure is scale-invariant. Coincidences are artifacts of the lengths (a
   measure-zero set) so they can always be removed, except for a type with no
   generic embedding at all, which is reported as 0.
3. **Few crossings**, where lengths can avoid them -- for a type drawn on its
   own. Crossings forced by the slopes are real (they dualize to parallelograms).
4. **A derived type looks like its parent.** Vertices the two share keep their
   places as far as the lengths allow. Positions are linear in the lengths, so
   this is a least-squares fit, solved by coordinate descent with lengths
   bounded below (pure Python); the pull toward target lengths is only a
   tie-breaker, so it settles what the parent leaves free without ever
   competing with an exact match -- a contract-then-resolve that recreates an
   edge gives it a fresh id, and it must still land where the old one was. A
   child is held only to the clearance its parent achieved, so a type that
   differs from its parent by nothing but a marking comes out *identical*.
   Layouts are computed down the derivation tree and cached on the geometry of
   the whole chain.

When the fitted or even lengths are not good enough, a deterministic greedy
climb changes one edge at a time -- the change that lowers the cost most --
where the cost is a clearance shortfall plus crossings and unevenness (on its
own) or displacement from the parent (derived). A bottleneck is usually one or
two edges; changing only those keeps the rest even. Over random curves every
non-degenerate type reaches the clearance goal, the median has no crossings,
and the typical type keeps exactly even lengths.

The **dual subdivision** is built in the chamber that is drawn (falling back to
generic seeds if those lengths are not generic), so its parallelograms are the
crossings in the picture, and a derived type's subdivision stays like its
parent's too.

Still open: tuning the aspect ratio to the viewport, and making a type's own
picture stable across its own edits (an edit re-lays the type out from its
parent, or from scratch for a root).

**Drawing.** Vertices are not drawn: where edges meet already shows them.
Markings are drawn as discs exactly at their image, with radius proportional to
`valence - 2` of the vertex they hang from -- one unit for a marking in the
interior of an edge (internally a trivalent vertex), two for a marked trivalent
vertex, and so on. Several markings at one point (on one vertex) would hide one
another, so they are fanned out a little around it, each tied to it by a thin
line (`drawCurve` returns the drawn positions as `markAt`).

**Labels.** Names are drawn last, against everything already in the picture. A
label that lands on an edge, a marking or another label reads as part of the
drawing rather than as a name for it, so each one is tried at a series of spots
near what it names -- along its edge on both sides, or around its disc --
nearest first, and takes the first that hits nothing and stays inside the panel.
A picture crowded enough to have no clear spot falls back to the least-bad one
rather than flinging the label somewhere unattached. Edge names and marking
names can each be turned off in Display settings (stored per browser, like the
colors). A hidden label is still placed -- after the shown ones, and clear of
everything -- so it can be revealed without landing on anything: while the
mouse is over its edge or marking, or by a tap on a touch screen (tap again, or
on empty space, to hide). Generous invisible targets make thin edges easy to
hit. Hidden labels stay out of a PNG copy.

The curve takes the full width of the middle column, with the dual subdivision
below it (on every screen size), and is taller on a desktop. It can be
**zoomed**: the mouse wheel (or a trackpad pinch) zooms about the pointer, two
fingers pinch-zoom on a touch screen, and once zoomed a drag moves around; -/+
buttons (desktop), a zoom level and **Fit** sit in the header. Zoom rewrites
the viewBox, so redraws of the same type (edits, painting) keep the view and
every click target lines up; a drag that moved the picture is never taken as a
click. At full view a downward wheel scrolls the page instead of being
swallowed. Choosing another type starts from the whole picture, and Copy
always copies the whole figure. The pictures in the Add marking, Contract edge
and Resolve vertex dialogs zoom the same way (`makeZoomable`, one controller
per picture, with the same level / -/+ / Fit controls beside the hint); each
dialog opens at full view, and re-highlighting after a pick keeps the zoom.

The **edit panel**'s parts (Type, Refined multiplicity, Actions, Markings,
Edges & ends) fold open and shut from their headings, and **Layout** on the
panel's title line opens a dialog to reorder them (drag and drop) and show or hide
each, with a reset. Like the other view preferences this is per browser
(`panelLayout` in the settings), never exported; a folded or hidden part is not
built, so the refined multiplicity is only computed while its part is open.

## 3. Operations

- **Contract edge** (bounded edges only): merge the two endpoints; dually erase
  the shared subdivision edge and merge the two cells. Ends/markings can't be
  contracted. The edge is picked on a picture of the curve by default (a list is
  one click away): with a mouse, hover highlights and a click contracts; on a
  touch screen a tap selects and a second tap, or the button, confirms. The same
  picture-first picker serves **Resolve** (the ringed vertices of valence >= 4;
  a click selects, the vertex's resolutions appear below, and the ticked side of
  a big vertex is coloured on the picture) and **Add marking** (a ringed vertex,
  or any point on an edge or end). The resolution itself is chosen from
  pictures too: at valence 4 each of the three is shown as the curve it
  produces, new edge highlighted, and clicked; beyond, the vertex's edges are
  clicked on the picture to choose a side, with the resulting curve drawn live
  (`Session.render_resolution` renders a resolution without creating it).
  Where pick targets overlap (a short edge lies inside its neighbours' wide hit
  strips) the pointer goes to the *nearest* target under it, not the one drawn
  last; a marking beats the edge it sits on, a vertex the edges meeting there.
- **Resolve a vertex** of valence `d >= 4`: split its flags into two groups,
  each with at least 2 (so neither new vertex is 2-valent, which would say
  nothing), joined by a new bounded edge whose direction is forced by balancing
  -- minus the sum of one group's outgoing vectors. A group forcing a zero
  vector is the crossing case: it realizes as a parallelogram rather than an
  edge and cannot be applied. At `d = 4` the only splits are 2+2, both new
  vertices come out trivalent, and the (up to 3) pairings are listed to choose
  from. Beyond that the count grows fast -- 10 splits at `d = 5`, 25 at `d = 6`
  -- so the UI has you tick one side instead, showing the forced edge as you go;
  the pieces may need resolving in turn.
- **Remove a marking** (`Workspace.remove_marking`; Remove marking… picks it with
  `mountPicker`, which now also takes markings, or ✕ in the list): from the type
  and its derived types (taken off them first, since a rebuild keeps a derived
  type's own markings); its point inside an edge merged back (`smooth_vertex`)
  unless that breaks a derived type, which then keeps the point.
- **Edit slopes**: the two-ends mechanism (2.2). Both ends are picked on the
  picture (`pickFrame` + `mountPicker` with `clickCommits: false` and a
  `decorate` hook that draws the two roles: the end violet, the dependent end
  dashed orange), as on the moduli page; the list view has them as menus.
- **Add / remove markings**: contracted ends at a chosen vertex, or on a
  chosen edge/end (subdividing it as in 2.1). Subdividing an end keeps the
  original id and name on the unbounded piece, so slope editing and the Newton
  polygon are unaffected.
- **Rename**: ends, markings, edges (uniqueness enforced within a type).
- **Describe**: a type has a free-text description (`TypeNode.description`,
  `Session.set_description`), empty by default, edited under its name in the
  edit panel and saved as it is typed. It is written to the workspace file
  only when non-empty, kept by duplicates, imports and subset exports, and
  not inherited by derived types. The types list shows its first line under
  the type's counts, and all of it on hover.
- **Recolor**: any end, marking, or edge -- from its row in the side panel, or
  painted on the picture: **Paint** opens a color dialog (presets on a fine
  pointer too) with a "keep painting until I press Cancel" checkbox. Unticked,
  the next edge or marking clicked takes the color and painting ends; ticked,
  every click paints until **Cancel** (or Escape). A bar over the picture shows
  the color, a hint, **Change color** and **Cancel** in both modes. While
  painting, markings are drawn larger with a dashed ring so they are easy to
  hit, hovering previews the color, and copying the picture as PNG copies the
  plain figure. The last color and checkbox state are remembered.

### 3.1 Refined multiplicity (Goettsche-Schroeter)

For a trivalent curve,

    mult_q(C) = prod_{V unmarked} [mu(V)]_q^-  *  prod_{V marked} [mu(V)]_q^+,
    [a]_q^{+-} = (q^{a/2} +- q^{-a/2}) / (q^{1/2} +- q^{-1/2}),

with `mu(V)` the Mikhalkin multiplicity: the lattice area of the dual triangle,
computed as `|v1 ^ v2|` for two of the three outgoing vectors. A vertex counts
as **marked** when it carries a marking -- internally 4-valent with one
contracted end, i.e. a marked trivalent vertex.

A marking in the **interior of an edge** does not count: it is not a vertex of
the curve. Balancing makes its two edge directions opposite, so their wedge --
and `mu` -- vanishes, and the factor is 1, leaving the multiplicity exactly as
it was before the edge was subdivided. A bare two-valent vertex with no marking
is likewise a subdivision point rather than a vertex, and also contributes 1.
Neither comes from the formula, which at `a = 0` gives `[0]^- = 0` and
`[0]^+ = 2/(q^(1/2) + q^(-1/2))`; the factor is 1 identically.

It is **undefined** for anything else, and says which vertex and why: a vertex
of another shape, or a trivalent one whose dual triangle is degenerate.

Arithmetic is exact. Values are Laurent polynomials in `t = q^(1/2)` over the
integers, except that `[a]^+` for even `a` is genuinely not a polynomial;
nothing but `1 + t^2` can ever appear in a denominator, so a value is carried as
`num / (1 + t^2)^k` in lowest terms. Equality is then exact and addition closed
-- which is what lets a set of curves be searched for a **balanced split**: a
subset whose total multiplicity equals its complement's. Both halves are equal
exactly when one half is half of everything, so the search halves the total (no
subset can work if some coefficient is odd) and meets in the middle, `2^(n/2)`
work rather than `2^n`. A checkbox in the dialog (remembered per browser)
restricts the check to the values at q = 1, the Mikhalkin multiplicities
(`Session.balanced_split(ids, at_q_1=True)`, `balanced_split_numbers`): the
same search over plain numbers, so a set can balance there without its refined
multiplicities balancing.

When the ticked set does not balance, the dialog can list its **maximal
balanced sub-collections** (`maximal_balanced_subsets`,
`Session.maximal_balanced_subsets`): the subsets that split into halves of
equal total (some choice of signs sums to zero) and lie in no larger such
subset, largest first, each with one split. Values are encoded exactly as
integers (common denominator; coefficients as digits of a balanced base too
large for any signed sum to carry), each half's 3^(n/2) signed sums are
tabled, and for each sum only the half-supports maximal among those with that
sum are kept -- a maximal balanced set's part in each half must be one --
before pairing opposite sums and keeping the inclusion-maximal unions. Up to
22 types; at most 200 listed.

The Multiplicity dialog lists the types in the types menu's order (each root
followed by its derived types, depth first; `typeTreeOrder`, also used by the
Export dialog) and nested the same way. Subtrees fold, starting as they are
folded in the menu; folding in the dialog does not change the menu. A folded
row shows how many types it hides and how many of those are ticked -- ticked
types count in the split check whether or not they are showing. Nothing is
ticked when the dialog opens.

### 3.2 Evaluation matrix

The cell of the moduli space of parametrized rational curves of a type has
coordinates `(x0, y0, l_e for each bounded edge e)`: the root vertex's image
and the edge lengths, so dimension `#bounded + 2`. An edge of length `l` with
direction vector `u` (weight included -- `Edge.vec`) moves its head by `l*u`
from its tail. The evaluation matrix (`evaluation.py`, `Session.evaluation_*`)
is the matrix of `n = #bounded + 2` linear functions on the cell, one row each,
columns `x0, y0` then the bounded edges by name:

- `x(m)`, `y(m)` of a marking: `x0` (or `y0`) plus `u_e` along the path from
  the root to the marking, `u_e` taken in the direction of travel;
- a cross ratio `cr(p1, p2, p3, p4)` of four markings/ends (markings being
  contracted ends), as in Tyomkin (arXiv:1509.07453): the signed length of the
  intersection of the oriented path `p1 -> p3` with the oriented path
  `p2 -> p4`, `+l_e` where they cross `e` the same way, `-l_e` otherwise.

The dialog (Actions -> Evaluation matrix...) picks the root from a list of the
markings, then the unmarked vertices (named by the edges meeting there), each
sorted by name, the first marking by default; the functions start as x and y
of every marking and can be added, removed, reordered (drag and drop) and changed. The
columns can be reordered too (drag and drop; `columns=` in
`evaluation_matrix`, a permutation of `x0, y0` and the edge ids), in a
"Column order" section that starts folded, while the functions' section
starts open; both fold, and the choice holds for the session. The matrix
can only be made with exactly `n` functions (and cross ratios of four different
legs). It shows with its exact determinant, and exports as text (Python,
Mathematica, Sage, MATLAB, LaTeX, plain) or as a PNG image with optional
row/column labels, copied to the clipboard for pasting into e.g. Notability
or downloaded. The choices for a type are kept for the session.

### 3.2a The moduli map page (`moduli/`)

A second page (the top bar's **Moduli map…** opens it) for walking the curve
of one type through its moduli space, across walls. (It replaced an earlier,
larger explorer of whole libraries -- Petersen-graph charts, regions of every
type, path animation -- which went further than needed.)

**Map.** One type, `k` evaluated markings and five legs:
`ev x ft : M_{0,n}(R^2, Delta) -> (R^2)^k x M_{0,5}`, required square
(`|Delta| + n - 1 = 2k + 2`). On the type's cell (coordinates as in 3.2, root
the first vertex) the ev rows are `evaluation.row_of`; ft is the tree spanned
by the legs: every bounded edge splits them, a 2|3 split is a ray of M_0,5
(named by its two-element side), its length the sum of the `l_e` inducing it
-- those edges form a path, the *skeleton* drawn in that ray's colour. The
splits of a tree are compatible, so the type maps to a cone (two rays), a ray
or the apex. *Full-dimensional* = square, invertible, two rays; otherwise
`explain` says why in words (lower dimension; the points tied; one or no inner
edge; the points fixing a combination of the M_0,5 lengths, read off a
left-kernel vector of [ev; ft]).

**Core (`moduli.py`, exact).** `start`: the curve at generic lengths gives
the fixed points and the starting point. `region`: with the points fixed,
`z = A^{-1}(p, a, b)` is affine in the cone coordinates; the quadrant
`[0, R]^2` clipped by `l_e >= 0` (Sutherland-Hodgman on `Fraction`s, each side
labelled by its constraint) is where the type has a curve, its sides on
`l_e = 0` the walls. `move`: along a straight segment the lengths are linear,
so the first edge to reach 0 and the exact point are found directly; the
point stops there. `contract_at_wall` / `regenerations`: the main app's
`contract_edge`, then every non-crossing resolution of the merged vertex
(one of them is the way back; `type_key` -- each bounded edge's leg split by
name with its direction, plus the ends -- recognises it, and reuses equal
types in the library). `step_into`: from the wall point, a short step along
the direction that lengthens the new edge(s) (the gradient of their length
forms in the new type's cone coordinates, continued across a ray when the
wall was one), at most half way to the next length reaching 0 -- so the new
edge is short and every length positive. A wall type is drawn by solving its
(overdetermined, consistent) system at the wall point.

**One point for several markings.** Groups of evaluated markings may be
required to be one point of the plane (`same`, a trailing argument of every
`moduli_*` call). The domain is then the cycle where their evaluations agree
(the pullback of the diagonal), taken as the closure of its part in the
top-dimensional cells: on a type's cell the linear space `E z = 0` (`E`: the
differences of the ev rows of each marking and the first of its group, two
per marking), and the codomain the diagonal of the points. Both lose 2 per
such marking, so the count stays `|Delta| + n - 1 = 2k + 2`, and the map on
the cycle is invertible exactly when `A = [ev; ft]` is (`E` is a combination
of ev rows); its multiplicity is `|det A|` (the pullback weight times the
degree onto the diagonal). A type counts only if its open cell meets the
space -- some positive lengths with `E l = 0` -- decided by
`positive_kernel_point` (exact phase-one simplex on `l >= 1`, the set being a
cone, then a small step along the kernel off the faces `l = 1`); that point
is also where the walk starts, so the group's points are equal. Otherwise
`explain` says the markings are never one point there (kind `apart`), and at
a wall those regenerations cannot be entered. Markings of a group on one
vertex give zero rows of `E`: the whole cell is in the cycle. In general the
map on the cell's part of the cycle is `[ev of one marking per group; ft;
the independent rows of E]` (square when the part has the codomain's
dimension), whose determinant is `+-det A` when `E` has full rank and the
deduplicated map's when it is zero. The walk itself is unchanged:
with the group's points equal, `A^{-1}(p, a, b)` stays on the space. On the
page, the **Same point** mode links two markings (only the choice; the type
is not changed), rings them green and keeps the groups in the saved state.
Markings on a vertex are limited to fewer than the vertex's other edges, by
`moduli_add_marking` and by `moduli_move_marking` (the **Move** mode: a
marking onto another marking's vertex, a vertex or into an edge, through the
workspace's `move_marking`). An unlinked pair of evaluated markings sharing a
vertex makes a lower-dimensional cell, and `explain` suggests linking them.

**From the main app.** Each type row has ↗ (`openInModuli`): the type
alone (`export_subset`, so a derived type becomes a root with its steps
folded in) is put in localStorage under `tropcurves.walk.handoff` with a
token, and the page is opened in a new tab at `moduli/#type=<token>`. The
page (`mwTakeHandoff`, after restoring its own state) takes the type when the
token matches, asking before it replaces a type it has, and clears the
address and the stored copy.

**Page.** Step 1: `openSubdivisionEditor(onCreate)` (the main app's editor,
handing the cells to the page) or pasted cells; markings put on and taken off
on the picture (`moduli_remove_marking` merges the point left inside an edge
back, `operations.smooth_vertex`); slopes changed as in the main app
(`edit_slopes`: an end, a dependent end absorbing the change, the new
vector); legs and evaluated markings clicked on the picture; the check line
says what is missing. Step 2: the curve (`drawCurve`
on the placed picture, skeleton edges recoloured) beside the cell -- a
quadrant with axes in the paths' colours, region shaded, walls labelled; a
line; or a point. The point is dragged from itself (its pointer handlers are
registered before `makeZoomable`'s and stop the event, so the drag is not a
pan; elsewhere a pinch or wheel zooms and a tap walks the point there),
coalesced to one `moduli_move` per frame. The cell's point, lines and labels keep their size
on screen as it zooms (`keepSize`: their sizes at zoom 1 and, for a label,
its anchor and offset; `makeZoomable` divides them by the zoom on every
change, and a copy draws them at zoom 1). At a wall the current type becomes
the wall type and its regenerations show as small pictures; choosing one
calls `moduli_regenerate`. The view grows (`R`) when the point nears its
edge. State (library text, choices, current type, points, point, wall) is
kept under `tropcurves.walk.v1`. web/app.js is loaded in library mode
(`TROP_LIBRARY_MODE`) for Python, drawing, the editor, zoom, export and help.

### 3.2b The polyhedron page (`polyhedron/`)

A third page for the curves of one type satisfying constraints in the plane
(⬠ on a type's row: `openInTool`, as for the moduli page, under
`tropcurves.poly.handoff`).

**Core (`polyhedron.py`, exact).** `Cell(curve, points, lines)`: the cell's
coordinates `z = (x_0, y_0, l_e)` (the root vertex; lengths as in 3.2); a
marking's point gives its vertex's two position rows (`vertex_row`), an end's
line one row `det(v, P)` for its vertex `P`; `C z = b`. The polyhedron is
`{C z = b, l >= 0}`; its dimension `n - rank C` when consistent. `lp_min` is a
small two-phase simplex (Bland's rule) on `Fraction`s: `interior` maximizes
the smallest length (capped at 1) -- > 0 means curves of the precise type
exist; `fit` then finds the curve nearest (L1) the previous one with every
length at least half that margin, so the curve follows a dragged constraint
smoothly. Up to dimension 2 the chart uses the free columns of `rref(C)`
(columns `x_0, y_0, l_e` in order, so the free ones are lengths when they can
be), each length an affine form in them; the region is the box (`[0, R]` along
a length, grown only towards its far end since near 0 the point is near a
wall; around the point otherwise) clipped by `l_e >= 0` as in the moduli
page, a side where a charted length is 0 a wall of that edge. `move` and `go`
stop at the first length reaching 0. Above dimension 2, `project` projects a
direction of lengths orthogonally onto `ker C` (`N (N^T N)^{-1} N^T d`, `N` a
basis) and reports how far it goes. At a degeneration `contract` uses
`contract_edge` (which keeps the tail vertex and every other id) and carries
`z` over by vertex positions; `regenerate` lists every resolution of the
merged vertex (`apply_resolution` keeps the vertex and adds one vertex and
edge, so positions carry over again, the new edge at length 0) and, by a
small LP, whether some direction of the new polyhedron lengthens the new edge
without shortening one already at 0 -- if so the point steps a little way in.
Types reached are kept in the page's library, an existing one reused only
when its curve is identical (ids included), since `z` is indexed by ids.

**Editing the type.** Step 1's Type tab holds editing tools (markings for
now: add on an edge / at a vertex, remove, move -- `poly_edit(node, z, op,
arg)`, one entry point for more operations later). The edit goes through the
workspace (`add_marking_on_edge`, `moduli_add_marking`,
`moduli_remove_marking`, `moduli_move_marking`, with the rule that a vertex
keeps more other edges than markings), then `polyhedron.carry` places the new
curve from the old one's vertex positions: kept vertices stay, a new point
goes half way along the edge it cut (half a typical length along an end), and
the lengths are read off the positions -- so the curve does not jump; the fit
then restores the constraints. A dragged point within 12 px of another fixed
point snaps onto it (its exact coordinates), giving markings with one point.

**Page.** Step 1 draws the curve in the plane with a fixed transform while
a handle is dragged (`drawCurve(..., {transform})`, inverted through
`T.params`); a tap on a handle frees it. Step 2: the curve (direction edges
recoloured), and the chart (keepSize marks, as in the moduli cell; a drag
of its point ends when the type changes -- the held press is spent, its
moves and its click ignored -- so only a new press goes on) or the
direction panel with a slider (`poly_at` per frame, the curve's transform
kept; letting go commits). After any move, a type with a vertex of valence
>= 4 says so, with Regenerate…: a dialog as the main app's Resolve a vertex
(`pickFrame` + `mountPicker` on the current curve, the vertex picked first),
listing that vertex's regenerations (`poly_regenerations`: the new edge and
the flags moved to the new vertex, for the highlights; the type walked from
marks the way back), those the curve can enter first and the others folded
away with the reason. Export… saves the session (`pcState`, what is also
kept in localStorage, re-read by Open…), the library (`save`, importable in
the main app), the curve as exact data (`poly_export`) and the pictures
(`standaloneSvg` / `svgToPngBlob`). Painting reuses the main app's dialog and
hover preview (`openPaintDialog(onStart, active)`, `wirePainting(drawn,
{state, apply})`); the page keeps the colors by name (`PC.colors`) and lays
them over every picture it draws, since names survive contraction and
resolution while each type reached is a separate curve in the library.

### 3.2c The bridges & broccoli page (`bridges/`)

A fourth page (the top bar's **Bridges & broccoli…**) for inspecting the
correspondence theorem for bridge and broccoli curves: a degree Δ (P² degree
d, P¹×P¹ bidegree (a, b), or a custom list of ends) and s; |Δ| − 2s − 1 thin
and s fat points, dragged in the plane (mouse, touch, Pencil: the handles'
pointer handlers come before `makeZoomable`'s, as on the polyhedron page);
**Find the family** computes the one-parameter family of genus-1 curves
h : Γ → ℝ² of degree Δ
with an isometric involution σ, h∘σ = h, thin points fixed by σ, fat points a
conjugate pair on vertices (two swapped legs at a fixed vertex, or a pair of
conjugate vertices) or on conjugate edges.

**Model (`bridges.py`).** σ fixes an edge pointwise or swaps it (a flipped
edge is contracted), so the quotient Γ/σ is a plane tropical curve with real
and conjugate edges (a conjugate edge has image direction 2v; a conjugate pair
of ends v is one end 2v), and b₁(Γ) = b₁(Γ/σ) + Σ(|A| − 1) over conjugate
components (each a tree, A its attachments at fixed nodes, |A| ≥ 1). Genus 1:
a **bridge** (quotient a tree, one component attached twice -- a broccoli part
with one floret), a **real cycle** (the quotient's cycle, real, through
points), or a **flat cycle** (a genus-0 curve with a real bounded edge of
weight ≥ 2 split into parallel edges w₁ + w₂; thin points on it go on either).

**Search for rigid curves (`bridges/search.js`).** Cut the quotient at the
marked points: for a rigid curve through generic points each piece has one
end and is a flow of rays merging pairwise ahead of both. Dynamic programming
over sets of points builds an AND-OR graph rooted at point 0: a piece hangs
from its parent point by an *open* leaf; its other leaves are *closed* -- a
child point's ray with a complete sub-curve below (`Q(q, up, mask)`), shared
by every way of building it. Directions are subset sums of Δ. Pruning: the
image has V₃ = |Δ| − s + ex + b₁ − 2 trivalent vertices (ex = Σ(rays − 2)
over the points) dual to disjoint cells, so Σ(|det| − 1) + ex ≤ 2·Area(P) −
(|Δ| − s − 2) − b₁, and ex ≤ s + b₁. A cycle through the points (b₁ = 1) is
found by one more run per point c, cut in two: c keeps all but one ray, a copy
carries that ray as a free leaf, and the two must make a valid point. The
tree run takes ~0.5 s for cubics, the cycle runs up to ~15 s (s = 0); quartics
work only with many fat points. Moving this search to JavaScript was forced:
the same DP in Python took 87 s for cubics' tree run alone (Pyodide is
slower still), JavaScript 0.4 s. It works in floating point and only
*proposes* flows (merge trees of point indices and directions, no positions).

**Exactness (`Curves`).** Python rebuilds each flow with Fractions (rays must
meet strictly ahead of both, directions add up, every point's rays balance,
ends make up Δ, area bound, pieces and points connected with ≤ 1 cycle) and
rejects any that fails; then enumerates labellings (even edges real or
conjugate; an all-conjugate node fixed or a conjugate pair; thin points
fixed, fat points not on a real edge) and keeps genus 1 (and genus 0, listed
for comparison). Check: with s = 0 the all-real genus-0 curves through 8
points have Mikhalkin multiplicities summing to 12; tests build Γ explicitly
for every listed curve (b₁ = 1, connected, balanced, ends = Δ).

**The one-parameter family (`Family`).** The points impose |Δ| − 1
conditions on genus-1 curves, so the solutions form a 1-dimensional complex,
and the page computes it whole. A 1-cell is the set of curves of one type
(convex, so one cell per type): node positions affine in a parameter u on an
interval. Cutting at the points, each piece contributes (ends − 1 + genus), so
a cell's freedom comes from exactly one of: a piece with two ends (an end
sliding along a ray); a piece whose cycle breathes (pieces may also be closed
polygons with no end, hanging on rays -- the old "each piece is a flow" lemma
fails in genus 1); or a 2-valent node of Γ/σ sliding along an end.

*Rule (b), transitions.* A 2-valent unmarked node of Γ/σ (a real edge turning
into a conjugate pair) is allowed only along an end (`label`: one incident
edge must be an end; `_transitions`: ends only). Every bounded edge is wholly
real or wholly a conjugate pair.

*Seeds: the rigid search.* `search.js` without `family` finds the rigid curves
(tree run plus one run per point for cycles through it). A point may meet four
edges (ν = 4: two lines of the curve crossing at it; `valid` accepts it if no
two rays are positively parallel; its cost `pointCost` counts the two
triangles of the dual quadrilateral plus excess 2); step "3b" of the DP adds
these alternatives (`nu4`) when the budget allows ex ≥ 2, and the root tries
4-ray combinations. Python's `_point_dets` matches. Times (node, cubics):
s = 4 0.7 s, s = 3 2.4 s, s = 2 6.8 s.

*The walk (`Family.walk`, resumable: `walk(steps)` returns walked / pending /
done).* Starting 0-cells: rigid genus-1 curves, rigid genus-0 curves with a
real chain of weight ≥ 2 doubled (flat), and -- via `_seed_births` -- each
fixed node of a rigid genus-0 curve as a vertex of genus 1. From a 0-cell D,
`_regenerate` tries every regeneration: `_splits_at` pulls a subset of the
edge-ends at a node v off to a new node w along a new edge (direction the sum
of the moved ones; w must be a vertex or a point of label change); at a vertex
of genus 1, `_births` replaces it by a polygon (each cyclic order of the
edge-ends, each first-side direction from the direction set; a point at any
corner, or on a side as a corner of its own) and `_splits_at` grows a bridge
(a new conjugate edge). `_try_cell`: the float kernel of the type's edge
equations must have dimension 1, then the exact nullspace (`moduli._nullspace`)
gives the velocities; the new edges must grow (sign fixed so), every old
length must be > 0 at D, the cell ends (hi) where the first old edge reaches
0 (or at ∞). Labels: D's on the old edges and nodes, anything on the new ones
consistent with the split node's fixedness; genus 1 kept (genus 0 with D's
flat choice). The far end is contracted (`_contract`) to a new 0-cell, which
the walk regenerates in turn. 0-cell keys must be canonical: `_curve_key`
sorts nodes by position and data and writes each bounded edge from the lower
node, *reversing its direction when it flips the edge* (a missing reversal made
the same cell appear under two keys, which looked like gaps in the walk).

*Flat cycles opening.* A flat chain's two strands meet at both ends, so no
single split parts them; `_unflatten` writes the chain as its two strands and
`_try_splits` splits both end nodes at once (at each, exactly one strand moves:
`_split_options(..., parting)`), a thin quadrilateral whose two new edges grow
together. Splits in the flat form (both strands together) are tried as usual.

*Isolated 0-cells.* Some curves are on no cell, and the tests check each is
held by the conjugation: a bridge with an unmarked vertex where real and
conjugate edges meet (σ-equivariant resolutions would need a bounded transition
edge, excluded by rule (b)), or a flat cycle ending at a fat point where the
doubled edge goes on as a conjugate pair (a node taking one strand would be
fixed, so would take both conjugate edges).

*Coverage.* `search.js` with `family` (every floating flow: sliding ends,
breathing cycles) is kept as an independent check, far slower (cubics s = 4
130 s) and incomplete (it misses polygon pieces). Cubics with four fat points:
the walk gives 165 cells / 130 0-cells in 3 s, containing all 99 of the
exhaustive search's cells; the 66 extra cells pass the independent checks.
Walk times (CPython, cubics): s = 2 1.4 s, s = 1 1.7 s, s = 0 1.2 s, the rigid
search 7-15 s before it; on the page (Pyodide) cubics take 8 s (s = 4) to
15 s (s = 0) in all.

Python (`Family.add`/`result`) rebuilds each flow exactly (`_build`: each
merge adds t, s > 0, each slide u > 0, each bounded edge its length > 0),
labels it and makes a cell of each genus-1 labelling (and of each genus-0
labelling with a real chain of weight ≥ 2 doubled). A cell is identified by its
curve at the midpoint (invariant under affine reparametrization; a ray: its
start and normalized velocities). Each finite end is contracted (`_contract`):
zero-length edges merged, a cycle of Γ among them becoming genus at the vertex
(a *collapse* 0-cell), two parallel real edges between the same nodes
rewritten as one flat edge. `result` gives degrees and components (vertices,
cells, rays, independent loops). A 0-cell on a single cell is a *fold* (the
family turns back), e.g. two identical ends at one vertex.

Checks (tests): every cell's type has a solution space of dimension exactly 1
and every non-collapse 0-cell dimension 0 (rank of the edge equations, exact);
every curve listed has Γ of genus 1 (built explicitly), balanced, with the
degree's ends and the point rules; no cell has a 4-valent vertex or a thin
point on a vertex; on conics the walk contains the exhaustive complex; a
curve's key does not depend on how its edges are stored.

**Page.** Find the family runs the rigid search in a Web Worker, a run at a
time (the tree run, then one per point for cycles through it), each batch
added in Python (`bridges_family_start/add`); then walks in steps of 15 0-cells
(`bridges_family_walk`, between setTimeouts so the page stays live and Stop
works), and draws `bridges_family`.
The complex is drawn as a graph (force layout per component; edges coloured by
the cell's kind, dashed to ∞; dots for 0-cells, squares for collapses); a cell
shows its curve with a slider along u (and ▶), a ray up to where its motion is
visible, the picture's frame fixed over the whole cell; the ends jump to their
0-cells; a 0-cell lists its cells. Determinants are not shown. Curves are drawn
as before (conjugate pairs as two strands, the bridge red, cycles blue, a
collapsed cycle a dashed ring), and the chosen one faintly behind the points.
State under `tropcurves.bridges.v1`; Export / Open a JSON session with the family.

### 3.2d Leading-order lifts of genus-1 families (`tropcurves/families.py`, in progress)

Lifts the cells of `bridges.Family` to curves over Puiseux series, given the
points' leading coefficients (`xi`, `eta`, Gaussian rationals; a fat point is
`p`, `conj(p)`). Gamma is built from the cell (fixed nodes once, others as a
conjugate pair). Each vertex of valence >= 3 gets a phase
`phi_V(z) = (A prod (z - z_m)^-a_m, B prod (z - z_m)^-b_m)`, punctures normalized
to inf, 0, 1. Every condition is monomial (edge cosets agree, a point lies in its
edge's coset, a point at a vertex is `phi_V(z_p)`). So the torus part is solved
exactly by Smith normal form, and what is left is a polynomial system in at most
two unknown punctures (resultant, then roots). `leading_polynomial` assembles
`(nu_m, c_m)` for every lattice point from the local curves and crossing
binomials, and it checks that neighbouring cells agree. Cells with a vertex whose
edges are all parallel, and flat cycles, are reported as `second_order` (or `empty` when a fat point lies in the
coset of such a vertex: a pair with non-real leading coefficients cannot); their
models are written up in the research repository
(notes/real-family-pipeline/second-order-models.md). A real weight-2 end that
splits into two ends (the bridges page's sliding node) is lifted at second
order: the rest of the curve is the cell with the end unsplit (rigid), and the
family's parameter is `kappa0`, the leading coefficient of the gap between the
two ends' cosets (`rho +- sqrt(-kappa)`).

`export` writes the family as JSON (`format: tropcurves-families`, version 1):
the input, every cell exactly, its lifts, and the leading-order polynomial at
the cell's middle (`nu_m` with its slope in u, `c_m = gamma_m p^k_m`).
`python3 -m tropcurves.families input.json -o out.json` runs the search in node.
The Bridges & broccoli page uses it: each point carries its lift (`xi`, `eta`,
Gaussian rationals; real for thin points, validated by `Session.families_number`),
typed under Coordinates; *Lift the family* calls `Session.families_lift`, which
runs `export` on the family already found (no new search), shows the counts per
status and each cell's families in its details, and *Download families…* saves
the JSON. *Draw polygon…* takes the degree from the subdivision editor (the
hull's edges give the ends). A session restored from a file must be searched
again before lifting.

### Wide even edges (display setting)

Display settings → Edges → *Draw even edges wider* (`settings.wideEven`,
per browser with the other display settings): `drawCurve` takes each edge's
width from `edgeWidth(e, settings)` -- 3 for a bounded edge, 2 for an end, 4
more when the weight is even and the setting is on. Everything that draws
through `drawCurve` follows it (the main picture, thumbnails, PDF export, which
reads the computed stroke width, and the moduli and polyhedron pages); label
placement uses the same width for its obstacles.

### Figures from Python (`tropcurves/figure.py`)

Scripts (e.g. the research repository that uses this one as its figure tool)
draw a type without a browser: `figure.svg(session, node_id, ...)`,
`figure.save(..., path)` (`.svg`; `.png`/`.pdf` through the optional
`cairosvg`, extra `[figures]`; `.tex`), `figure.tikz(...)`, and the command line
`python3 -m tropcurves.figure workspace.json [--node ...] [--all] -o out`. A
stable interface: other repositories call it, so names are kept if it changes.

It reproduces `drawCurve` and `drawSubdivision` from the same data,
`Session.render(node_id)`, in the light theme (`:root` of `styles.css`, copied
into `THEME`): one 600 × 400 panel per picture (`VBW`, `VBH`, `PAD`, the same
`fitTransform`); bounded edges 3, ends 2 (+4 for even weight with
`wide_even`), in the edge's colour or the ink; markings as discs of radius 5 ×
max(1, valence − 2), white-rimmed, fanned out when several share a point;
labels (`name (wN)`) placed by the same search as `placeLabels` (the same spots,
penalties and order), measured with Helvetica widths instead of `getBBox`;
the subdivision with its lattice (lines `--line`, dots), cells filled as
`SUB_FILL` (accent 16 %, marked #8e5bd8 34 %, crossings warn 28 %), each side
in its dual edge's colour, lattice points. The curve panel is on the left, the
subdivision 24 px to its right, the title (bold, 16) in a 34 px band above. The
drawing is a list of items (lines, discs, dots, polygons, texts) written by
both the SVG and the TikZ writer, so the two agree.

Deterministic output: coordinates rounded to 2 decimals and written one way
(`_num`), elements in the order of the render data, no ids or dates; a test
checks two renderings (and one from a reloaded workspace) are identical.

**A change to the app's drawing style (`drawCurve`, `drawSubdivision`,
`placeLabels`, the light theme's colours) should be mirrored in `figure.py`.**

### PDF export (main app)

PDF… writes the chosen types to a PDF in the browser, with no library: a
small writer (`PdfDoc` / `PdfPage`: objects, an xref table, uncompressed
content streams, the standard Helvetica fonts in WinAnsi with their width
tables for centring and wrapping, ExtGState for transparency). Each type is
drawn off screen (`#pdf-stage`, given the light theme's custom properties,
since paper is white) by the app's own `drawCurve` and `drawSubdivision(data,
svgId)`, and `pdfDrawSvg` turns every line, polyline, polygon, circle and
label into the same PDF operation from the elements' computed styles
(skipping pick targets and hidden labels), clipped to its box. The type list
is `typeChecklist`, shared with Export.

### Stale cached pages

Phones restore old tabs from cache, so `index.html` can be an old copy naming
an old `styles.css?v=` and lacking newer scripts and buttons, while `app.js`
(revalidated on every load) is current. `app.js` repairs the page at load
(`ensureFreshPage`): it links the stylesheet version it expects
(`STYLES_VERSION`, kept equal to index.html's by a test) when the page names
another, loads `help-tips.js` if missing, and adds the top bar's Help button.
The help popover also carries the layout it needs inline, so it shows even
under an old stylesheet.

### Caching

GitHub Pages serves every file with `Cache-Control: max-age=600` and an
ETag. The pages' loaders fetch their scripts (`help-tips.js`, `app.js`,
`moduli.js`) with `cache: "no-cache"` and run them in order (as inline
scripts named with `//# sourceURL`), and `bootCore` fetches the Python
package the same way, all files at once. "no-cache" means *revalidate*: the
browser sends the ETag and gets a `304` with no body when the file is
unchanged. So a refresh always runs the latest code, and an unchanged file
costs a tiny round trip instead of a download. (Before: the package was
fetched one file at a time with "no-store", downloading ~215 KB on every load,
and the scripts carried a per-minute token, downloading ~235 KB again after
any minute -- yet a refresh within the deploy's minute could still run the old
app.js.) Measured against a local server with the same headers: a refresh or
a later visit went from ~220-450 KB to ~8 KB. `styles.css` keeps its
`?v=`, which `ensureFreshPage` relies on; `file:` pages fall back to script
tags with the minute token. Pyodide comes from its CDN under a versioned URL
and is cached by the browser for long.

### 3.3 Reordering lists

Every list the user puts in order uses one component, `makeSortable` (with
`sortGrip` and `moveInArray`) in `app.js` -- the edit-panel layout and the
evaluation functions today, and any such list added later. Each item has a
grip (⠿); dragging it moves the item with a mouse, a finger or a pen alike
(Pointer Events, one code path). The grip has `touch-action: none`, so a touch
or Pencil drag starts at once while the rest of each row still scrolls; with a
mouse a row's empty space is a grip too. The item follows the pointer, the
others slide aside (a short FLIP animation), the scrolling area (dialog or
page) scrolls when the pointer nears its top or bottom edge, and Escape or a
cancelled touch puts the item back. The grip is a focusable button, and the
arrow keys move its item. The caller only supplies `onMove(from, to)`, which
moves the item in its data and redraws; the list element stays the same.

The types list is the third user of the component: nested lists, one per
group of siblings (the roots; each type's children), each sortable with
`gripOnly` (a click on a row selects it). A type moves only among its
siblings, with its subtree, through `Workspace.move_type`: children are
ordered by the parent's `children` list, roots by the order of `nodes`
(rebuilt root by root), so the order is saved in the file.

### Columns that scroll by themselves

In the side-by-side layout (above 900px) `#app` fills the window under the top
bar (`--topbar-h`, kept current by a ResizeObserver) and the Types, curve and
Edit columns each scroll on their own; the page does not scroll. The stacked
layout scrolls as one page, as before.

In the list, a description shows as its first line, cut to `DESC_SHOWN` (80)
characters with an ellipsis (the row clips it too, to its own width). The
line has `width: 0; min-width: 100%`, so it adds nothing to the row's
intrinsic width: otherwise one long unbroken line sized the list (a grid
with an auto column) and, on a phone, the whole page. The one-column phone
layout also uses `minmax(0, 1fr)`, since a plain `1fr` track grows to its
content's min-content width.

### 3.4 Help and documentation

`web/help.html` is the user guide: every feature, by panel and dialog, with a
section anchor each. In the app, every panel title and dialog title carries a
"?" button (`helpButton`); it opens a popover with the purpose and all the
features and buttons of that panel or dialog (text in `web/help-tips.js`, keyed
by panel/dialog), linking to the guide's section. The popover is click/tap
based (works with touch and the Pencil), stays beside its button while
scrolling, and closes on an outside click, its ✕, Escape or the "?" again. The
top bar's "? Help" gives an overview of the top bar. Dialogs get their button
through `dialogHead(helpKey, ...)`/`attachDialogHelp`; `openModal` warns if a
dialog has none, and tests check that every key has text and a guide anchor.

## 4. Derivation tree and propagation

Types form a **forest**: contraction/resolution create a **child** with a
recorded operation and an **element map** to the parent (child = parent minus
contracted edge; or parent plus new resolution edge(s)). A child records its
derivation as an ordered list of such steps, normally one.

- Each type has a **`follow_parent`** flag (default true).
- Propagation is **transitive**: an edit to a type flows to following children,
  then their following children, stopping at any `follow_parent = false`.
- A following child is **re-derived** by replaying its recorded operation on the
  updated parent. Edits to surviving mapped elements (rename/recolor/reslope)
  carry across the map; elements introduced by a resolution are local. If a
  replay no longer applies, the child is flagged **needs attention** rather than
  guessed. If an edit makes a child unbalanced/degenerate, it is flagged
  **invalid** with an explanation.
- A marking put on a derived type **survives** re-derivation. It is not in that
  type's recorded steps (the parent knows nothing about it), so a plain replay
  would drop it -- and a marking is part of the curve, not presentation: losing
  one turns a marked vertex into a plain one and changes the refined
  multiplicity. It is re-attached at the same vertex. Renames and recolors made
  directly on a derived type are still overwritten by the parent's, which is
  what all-or-nothing propagation means.
- An operation names its elements **by id**, so an edit that changes *which* id
  sits at a flag has to update the records it invalidates. Only subdivision (a
  marking placed on an edge) does this, and it is precise: at the far endpoint
  the flag that was the edge is now the new stub, so a resolution there has that
  id substituted, and a contraction of the subdivided edge gains the new piece
  and contracts both -- the child keeps identifying the same two vertices, with
  the marking landing on the merged vertex. Fresh ids also avoid every id the
  derived types already claim, so a parent edit can never collide with a child's
  own resolution edge. A record that went stale anyway (a workspace saved before
  this) is repaired on replay when the correspondence is forced -- exactly one
  recorded flag gone and one unaccounted for -- and loading a workspace retries
  everything marked needs attention.
- **Deleting** a type (from its details panel, or the 🗑 on its row in the
  types list) by default removes that type and nothing else. It asks once to
  confirm (there is no undo), saying where the derived types will end up. The
  dialog has a checkbox, unticked by default, to delete every type derived from
  it as well, transitively (`Session.delete(id, with_descendants=True)`); the
  dialog's text and button then say how many go. Unticked, the derived types
  take its place: each moves up to the deleted type's
  parent with the deleted type's steps prepended to its own, so it is still the
  same derivation, expressed from one type further up, and edits keep reaching
  it. The children of a deleted **root** become roots, there being nothing left
  to derive them from; a `follow_parent = false` break is kept rather than
  silently healed. Edits made directly to the deleted type (a marking added on
  it, a recolor) are not part of any step, so a later re-derivation of its
  children no longer carries them.
- The propagation engine is built as a **per-element/per-attribute rule set**
  that currently resolves to all-or-nothing (the single flag), so **selective
  propagation** can be enabled later without reworking the model.


### Tree consistency

`parent_id` is the record of the derivation forest; each `children` list only
orders it. `Workspace.normalize()` makes the two agree -- children lists hold
exactly the types naming that parent (existing order kept, duplicates and
strays dropped, missing ones appended); a type whose parent is missing, or on
a cycle of parents, becomes a root. It runs on every load, merge and delete.
Without it, a file whose lists disagreed showed a types list (built from
`children`) different from the core's tree, so a deleted type could seem to
stay. The delete dialog also checks the type is gone before closing, and
redraws inside a guard; errors anywhere in the page that would otherwise only
reach the console are shown as a dismissible notice (`reportError`).

## 5. Workspace and persistence

- A **workspace** holds many types, the derivation forest, and presentation.
- **Continuous autosave** to browser storage (localStorage + IndexedDB), plus
  **JSON export/import** to move a workspace between devices.
- Import into a non-empty library asks whether to **add** the file's types or
  **replace** the library (`Session.load(text, append=True)` /
  `Workspace.merge`). Added types keep their derivations; one whose id is taken
  is renumbered with its links rewritten, and one whose name is taken gets a
  suffix ("root (2)"). Together with subset export this moves chosen types
  between workspaces.
- Export can save **a subset** of the types rather than all of them. A subset is
  not a truncation: it is the workspace with everything unselected deleted
  (section 4), so a kept type re-attaches to its nearest kept ancestor carrying
  the skipped steps in front of its own, or becomes a root when it has none.
  What comes out reads back as the same curves, still derived from one another
  wherever both ends were included. The dialog starts with nothing ticked (as
  does the Multiplicity dialog), lists the types in the types menu's order with
  the same folding as the Multiplicity dialog (`foldableTypeTree`, shared by
  both), and each type with derived types has a "Select with N derived" button
  that ticks it and its whole subtree (or, when all of those are ticked,
  unticks them). Folded types that are ticked are still exported.
- **Google Drive** (menu: Drive...): the library can be saved to and opened
  from the user's Drive. There is no server, so sign-in is Google Identity
  Services' browser token flow (client ID in `app.js`, registered for the
  `https://urielsinichkin.github.io` origin); the access token lasts about an
  hour and is kept in memory only. The scope is `drive.file`, so the app sees
  only files it created or was given. Saving writes the same JSON as Export to
  one Drive file that this browser remembers as *linked*, with its
  modification time when last saved or opened here; if the Drive copy changed
  since (another device), saving asks before overwriting (or saves a new file).
  Opening lists the app's files and goes through the same Add / Replace
  choice as Import; replacing links the library to that file. A 401 (expired
  session) asks the user to press again, which signs back in from the click.
- **GitHub** (menu: GitHub...): open a workspace file from a repository and commit
  the library back, through the REST API (`api.github.com`, CORS-enabled; its
  Contents endpoint makes real commits, so no git client is needed). GitHub's
  OAuth and device flows need a server-side exchange, so the user pastes a
  fine-grained personal access token (Contents read/write; Pull requests for
  PRs), kept in localStorage until "Forget" and sent only to GitHub; without
  one, public repositories open read-only. The *link* records owner, repo,
  branch, path, the file's blob sha and the commit it was read at (files are
  read at the branch head's commit). Committing to the same branch passes the
  blob sha, so GitHub answers 409 if the file changed there meanwhile -- the
  conflict check offers a new branch, overwrite (re-reading the current sha)
  or cancel. A new branch is created at the linked commit, so a pull request
  from it (into the default branch) shows only this change. History lists the
  file's commits and opens any older version (linked at that commit).
- A versioned JSON schema is the single source of truth for save/load.

## 6. Architecture

- **Core (pure Python, exact integer arithmetic)** — no SageMath, and no
  `numpy` in the combinatorial/lattice core: lattice vectors are pairs of
  `int`, so gcd/primitive/balancing/Newton-polygon carry no floating-point
  error. Covers lattice geometry, the curve model, the balancing solver,
  operations, propagation, subdivision, and the JSON schema. `numpy` is reserved
  for the later float-based **layout** pass only. Fully unit-tested headless.
- **Runtime: Pyodide** — the same Python core runs in the browser; no server.
- **Frontend: HTML + JS + SVG**, responsive for phone / iPad / PC, visually
  polished. SVG for crisp scaling; a thin JS layer for interaction (menus, the
  resolution picker, color pickers, drag, autosave) calling into the Python core.
- **Deployable as a static site** (e.g. GitHub Pages).

## 7. Repo layout (planned)

```
tropcurves/                 # pure-Python core package
  geometry.py               # lattice vectors, gcd/primitive, hulls
  curve.py                  # abstract curve: vertices, flags, edges, ends, markings
  balancing.py              # general free/dependent slope solver
  newton.py                 # Newton polygon from ends
  subdivision.py            # generic-chamber dual mixed subdivision
  layout.py                 # display layout: even lengths, clearance, likeness to parent
  operations.py             # contract, resolve, edit slopes, markings, rename, color
  refined.py                # Goettsche-Schroeter refined multiplicity, balanced splits
  evaluation.py             # evaluation matrix: x/y of markings, cross ratios
  moduli.py                 # walking a type across walls: ev x ft to (R^2)^k x M_0,5
  polyhedron.py             # the curves of one type through constraints
  bridges.py                # genus-1 real curves through thin/fat points: exact checks, labelling
  workspace.py              # forest of types + propagation engine
  schema.py                 # versioned JSON (de)serialization
tests/                      # headless unit tests for the core
web/                        # static site (HTML/CSS/JS/SVG) + Pyodide bootstrap
moduli/                     # the moduli map page (uses web/app.js in library mode)
polyhedron/                 # the polyhedron of curves page
bridges/                    # bridges & broccoli page; search.js is the flow search
docs/                       # DESIGN.md, POSTPONED.md
```

## 8. Phased roadmap

- **P1 — Core model + balancing** (headless, tested): curve data model, geometry,
  the two-ends slope solver, Newton polygon, JSON schema. **[done — 44 tests]**
- **P2 — Subdivision + layout**: readable layout, generic-chamber mixed
  subdivision, subdivision import. **[done: exact-rational embedding +
  generic-chamber mixed subdivision (triangles + parallelograms); subdivision
  *import* (`subdivision_import.py`) dualizes cells, opens parallelograms as
  crossings, validates a genus-0 tree, and is wired into the API/GUI (New → From
  subdivision); clearance-seeking length choice so no vertex is drawn on an edge
  it does not meet.]**
- **P3 — Operations + propagation**: contract, resolve a vertex of any valence
  >= 4, markings,
  rename/color; the derivation forest and transitive propagation. **[done —
  operations + Workspace forest with transitive all-or-nothing propagation and
  needs-attention flagging; 65 tests total]**
- **P4 — Web GUI**: Pyodide bootstrap, SVG rendering of curve + subdivision,
  responsive layout, the resolution-picker menu and edit controls. **[done —
  `web/` static site; JSON `Session` facade; SVG curve + mixed-subdivision
  rendering (parallelograms highlighted); contract/resolve/slope/marking/
  rename/color controls; UI verified headless in Chromium against a mocked
  backend. Live Pyodide load requires CDN access (blocked in the build sandbox
  but fine in a normal browser).]**
- **P5 — Persistence**: continuous browser autosave, export/import. **[done —
  localStorage autosave after every edit + JSON export/import in `app.js`.]**
- **P6 — Polish**: aesthetics, mobile/tablet interaction, accessibility.
  **[done: visual click-to-draw subdivision editor (parallelograms auto-detected
  and shown as crossings) + subdivision text output for debug; theme-adaptive
  default edge/end/marking color (an unset color now renders as `var(--ink)`,
  fixing dark-background readability) with a Colors settings dialog to override
  the default and a per-element reset-to-default control; the dual-subdivision
  panel is collapsed by default per curve; vertices undrawn and markings drawn
  on their image, sized by valence; lengths chosen for clearance; the top bar's
  actions collapse behind a hamburger below 720px, since the row does not fit a
  phone; the types list folds: each type with derived types has a toggle and a
  count of what it hides, plus Collapse all / Expand all (view state, per
  browser, never exported). Selecting a type unfolds what it sits under, but a
  deliberate fold is otherwise left alone; the side panels resize by dragging
  the splitters between the columns (mouse, pen or finger; arrow keys when
  focused; double-click resets), remembered per browser and shrunk to fit a
  narrower window without losing the saved widths. Remaining:
  custom (graph/ends) curve entry, further aesthetic and a11y passes. Layout:
  even drawn lengths, fewer crossings, derived types drawn like their parents,
  the subdivision in the drawn chamber.]**

Each phase keeps the core independently testable before the GUI depends on it.
