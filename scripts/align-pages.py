#!/usr/bin/env python3
"""
Keeps every page's module plumbing identical.

Rewrites, in each page that has an import map:

  * the es-module-shims tag  -> one root-absolute <script async src=...> form,
    inserted just above the import map if the page was missing it
  * the import map           -> the shared core entries first, in a fixed order,
    then whatever that page adds, then the path-prefix entries

Everything else in the page is left alone. Idempotent: run it after editing an
import map by hand and it snaps back into the house style.

    python scripts/align-pages.py           # rewrite
    python scripts/align-pages.py --check   # exit 1 if anything is out of line
"""

import json
import os
import re
import sys
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SHIMS = "/node_modules/es-module-shims/dist/es-module-shims.js"

# Present on every page, so any shared component can be dropped into any page.
CORE = OrderedDict([
    ("lit", "/node_modules/lit/index.js"),
    ("lit-html", "/node_modules/lit-html/lit-html.js"),
    ("lit-html/is-server.js", "/node_modules/lit-html/is-server.js"),
    ("lit-element/lit-element.js", "/node_modules/lit-element/lit-element.js"),
    ("@lit/reactive-element", "/node_modules/@lit/reactive-element/reactive-element.js"),
])

# Trailing-slash prefixes, so `import 'components/toast/toast.js'` resolves.
# These sort last in every map.
PREFIXES = OrderedDict([
    ("components/", "/components/"),
    ("shared-assets/", "/shared-assets/"),
    ("website-commons/", "/website-commons/"),
])

# Superseded by the entries above; dropped wherever they turn up.
STALE = {
    "components", "shared-assets", "website-commons",
    "lit-element", "lit-html/", "lit-element/", "@lit/reactive-element/",
    "website-commons/js/scad-model.js", "website-commons/js/stl-model.js",
    "sticker-manager", "sticker-store", "onnxruntime-web",
}

IMPORTMAP_RE = re.compile(
    r'([ \t]*)<script type="importmap">\s*\n(.*?)\n\s*</script>\n',
    re.DOTALL,
)
SHIMS_RE = re.compile(r'[ \t]*<script async src=[^>]*es-module-shims\.js[^>]*></script>\n')


def render(imports, indent):
    body = json.dumps({"imports": imports}, indent=4)
    body = "\n".join(indent + "    " + line for line in body.splitlines())
    return f'{indent}<script type="importmap">\n{body}\n{indent}</script>\n'


def align(path):
    text = path.read_text(encoding="utf-8")
    match = IMPORTMAP_RE.search(text)
    if not match:
        return text, False

    indent, raw = match.group(1), match.group(2)
    try:
        existing = json.loads(raw).get("imports", {})
    except json.JSONDecodeError as exc:
        print(f"  !! {path}: unreadable import map ({exc})", file=sys.stderr)
        return text, False

    imports = OrderedDict(CORE)
    for key, value in existing.items():
        if key in CORE or key in PREFIXES or key in STALE:
            continue
        imports[key] = value
    imports.update(PREFIXES)

    out = text[:match.start()] + render(imports, indent) + text[match.end():]

    # One shims tag, root-absolute, immediately above the map.
    out = SHIMS_RE.sub("", out)
    anchor = out.index(f'{indent}<script type="importmap">')
    out = (out[:anchor]
           + f'{indent}<script async src="{SHIMS}"></script>\n'
           + out[anchor:])

    return out, out != text


def main():
    check = "--check" in sys.argv
    stale = []
    pages = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in {"node_modules", ".git", ".idea", ".claude"}]
        if "index.html" in filenames:
            pages.append(Path(dirpath) / "index.html")
    for path in sorted(pages):
        out, changed = align(path)
        if not changed:
            continue
        stale.append(path.relative_to(ROOT).as_posix())
        if not check:
            path.write_text(out, encoding="utf-8")

    if check and stale:
        print("out of line:\n  " + "\n  ".join(stale))
        return 1
    for name in stale:
        print(f"aligned {name}")
    if not stale:
        print("all pages already aligned")
    return 0


if __name__ == "__main__":
    sys.exit(main())
