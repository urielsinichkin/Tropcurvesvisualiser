"""The browser loads the package file by file, so that list must stay honest."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_the_loader_lists_every_module_and_no_others():
    app = (ROOT / "web" / "app.js").read_text()
    block = re.search(r"const PKG_FILES = \[(.*?)\]", app, re.S)
    assert block, "PKG_FILES not found in web/app.js"
    listed = set(re.findall(r'"([^"]+\.py)"', block.group(1)))
    on_disk = {p.name for p in (ROOT / "tropcurves").glob("*.py")}
    assert listed == on_disk, (
        f"web/app.js is out of step with the package: "
        f"missing {sorted(on_disk - listed)}, stale {sorted(listed - on_disk)}"
    )


def test_every_help_entry_points_at_a_guide_section():
    """Each "?" in the app has text in help-tips.js linking to help.html."""
    tips = (ROOT / "web" / "help-tips.js").read_text()
    guide = (ROOT / "web" / "help.html").read_text()
    ids = set(re.findall(r'id="([^"]+)"', guide))
    entries = re.findall(r'^  (\w+): \{\s*\n\s*title: "[^"]+",\s*\n\s*anchor: "([^"]+)",\s*\n\s*html: `',
                         tips, re.M)
    keys = re.findall(r"^  (\w+): \{", tips, re.M)
    assert len(entries) == len(keys), "every entry needs a title, an anchor and html"
    missing = [(k, a) for k, a in entries if a not in ids]
    assert not missing, f"help entries pointing nowhere in help.html: {missing}"
    toc = re.findall(r'href="#([^"]+)"', guide)
    assert all(t in ids for t in toc), "a contents link in help.html is broken"


def test_every_dialog_and_panel_has_help():
    """Dialogs go through dialogHead(helpKey, ...) or attachDialogHelp(key),
    panels through add/panelHelp (the moduli and polyhedron pages); each key
    must exist in help-tips.js."""
    app = (ROOT / "web" / "app.js").read_text() + (ROOT / "moduli" / "moduli.js").read_text() \
        + (ROOT / "polyhedron" / "poly.js").read_text() + (ROOT / "bridges" / "bridges.js").read_text()
    tips = (ROOT / "web" / "help-tips.js").read_text()
    keys = set(re.findall(r"^  (\w+): \{", tips, re.M))
    used = set(re.findall(r'dialogHead\("(\w+)"', app))
    used |= set(re.findall(r'attachDialogHelp\("(\w+)"\)', app))
    used |= set(re.findall(r'add\("[^"]+", "(\w+)"\)', app))
    used |= set(re.findall(r'toggleHelp\(top, "(\w+)"\)', app))
    used |= set(re.findall(r'panelHelp\("[^"]+", "(\w+)"\)', app))
    assert used <= keys, f"help keys used but not written: {sorted(used - keys)}"
    unused = keys - used
    assert not unused, f"help written for nothing: {sorted(unused)}"
    # no dialog built without a key
    assert "dialogHead(title" not in app.replace("function dialogHead(helpKey, title", "")



def test_styles_version_matches_index():
    """app.js re-links the stylesheet when a cached index.html names an old
    one, so its STYLES_VERSION must be the version index.html links."""
    app = (ROOT / "web" / "app.js").read_text()
    index = (ROOT / "web" / "index.html").read_text()
    js = re.search(r'const STYLES_VERSION = "(\d+)"', app).group(1)
    html = re.search(r'styles\.css\?v=(\d+)', index).group(1)
    assert js == html, f"STYLES_VERSION {js} in app.js but styles.css?v={html} in index.html"


def test_moduli_page_shares_the_stylesheet_version():
    """The moduli and polyhedron pages link the main app's stylesheet, at the
    same version."""
    index = (ROOT / "web" / "index.html").read_text()
    v = re.search(r'styles\.css\?v=(\d+)', index).group(1)
    for page in ("moduli/index.html", "polyhedron/index.html", "bridges/index.html"):
        assert f"../web/styles.css?v={v}" in (ROOT / page).read_text(), page


def test_scripts_and_package_are_revalidated_not_refetched():
    """Both pages fetch their scripts, and app.js the Python package, with
    cache "no-cache": a refresh always gets a changed file, and an unchanged
    one costs a 304 instead of a download ("no-store" would download it every
    time; a time token in the URL, after every minute)."""
    app = (ROOT / "web" / "app.js").read_text()
    assert 'cache: "no-cache"' in app and "no-store" not in app
    for page, names in [("web/index.html", ['"help-tips.js"', '"app.js"']),
                        ("moduli/index.html", ['"../web/help-tips.js"', '"../web/app.js"', '"moduli.js"']),
                        ("polyhedron/index.html", ['"../web/help-tips.js"', '"../web/app.js"', '"poly.js"']),
                        ("bridges/index.html", ['"../web/help-tips.js"', '"../web/app.js"', '"search.js"', '"bridges.js"'])]:
        html = (ROOT / page).read_text()
        assert html.rstrip().endswith("</script>\n</body>\n</html>"), f"{page}: the loader is not complete"
        loader = html[html.rindex("<script>"):]
        assert 'fetch(name, { cache: "no-cache" })' in loader, page
        assert "[" + ", ".join(names) + "]" in loader, page
