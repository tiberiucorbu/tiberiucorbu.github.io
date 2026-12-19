#!/usr/bin/env python3
"""
Walks every page's module graph the way the browser would, straight off disk.

For each index.html it reads the page's import map, follows every
<script type="module">, and then every static import inside those modules,
resolving bare specifiers through that page's map. It reports anything the
browser would fail to fetch: a missing file, or a bare specifier the page
never mapped.

No server and no build — the same files a static host would hand out.

    python scripts/check-modules.py
"""

import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parent.parent

IMPORTMAP_RE = re.compile(r'<script type="importmap">\s*(\{.*?\})\s*</script>', re.DOTALL)
MODULE_SCRIPT_RE = re.compile(
    r'<script(?=[^>]*\btype=["\']?module)[^>]*\bsrc=["\']?([^"\'>\s]+)'
    r'|<script(?=[^>]*\bsrc=)[^>]*\bsrc=["\']?([^"\'>\s]+)["\']?[^>]*\btype=["\']?module'
)
IMPORT_RE = re.compile(
    r'^\s*import\s+(?:[^\'"]*?\sfrom\s+)?["\']([^"\']+)["\']'
    r'|^\s*export\s+[^\'"]*?\sfrom\s+["\']([^"\']+)["\']',
    re.MULTILINE,
)

SKIP_DIRS = {"node_modules", ".git", ".idea", ".claude"}
# Generated bundles that inline their own dependencies.
SKIP_PAGES = {
    "activity-tracker/src/index.html",                      # generated bundle
    "shared-assets/wasm/sqlite-wasm-3510300/index.html",    # vendored demo page
}


def to_path(url):
    """Map a site-absolute URL onto a file in the repo."""
    return ROOT / url.lstrip("/").split("?")[0].split("#")[0]


def resolve(spec, referrer, imap):
    """Return a site-absolute URL, or None for something the browser fetches remotely."""
    if spec.startswith(("http://", "https://", "data:", "blob:")):
        return None
    if spec.startswith("/"):
        return spec
    if spec.startswith((".", "..")):
        return urljoin(referrer, spec)
    if spec in imap:
        return imap[spec]
    for prefix in sorted((k for k in imap if k.endswith("/")), key=len, reverse=True):
        if spec.startswith(prefix):
            return imap[prefix] + spec[len(prefix):]
    return ("UNMAPPED", spec)


def check_page(page):
    rel = "/" + page.relative_to(ROOT).as_posix().replace("index.html", "")
    html = page.read_text(encoding="utf-8", errors="replace")

    match = IMPORTMAP_RE.search(html)
    imap = json.loads(match.group(1)).get("imports", {}) if match else {}

    referrer = "/" + page.relative_to(ROOT).as_posix()
    problems, seen = [], set()
    queue = []

    for a, b in MODULE_SCRIPT_RE.findall(html):
        src = a or b
        queue.append((src if src.startswith(("/", ".", "http")) else "./" + src, referrer))

    while queue:
        spec, from_url = queue.pop()
        target = resolve(spec, from_url, imap)
        if target is None:
            continue
        if isinstance(target, tuple):
            problems.append(f"{from_url}: bare specifier '{spec}' is not in this page's import map")
            continue
        if target in seen:
            continue
        seen.add(target)

        path = to_path(target)
        if not path.is_file():
            problems.append(f"{from_url}: {spec} -> {target} (no such file)")
            continue
        if path.suffix != ".js":
            continue
        for a, b in IMPORT_RE.findall(path.read_text(encoding="utf-8", errors="replace")):
            queue.append((a or b, target))

    return rel, len(seen), problems


def main():
    all_problems = []
    pages = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        if "index.html" in filenames:
            pages.append(Path(dirpath) / "index.html")
    for page in sorted(pages):
        posix = page.relative_to(ROOT).as_posix()
        if posix in SKIP_PAGES:
            continue
        rel, count, problems = check_page(page)
        print(f"{rel:<34} {count:>4} modules{'' if not problems else '  <-- ' + str(len(problems))}")
        all_problems += problems

    print()
    if all_problems:
        print("PROBLEMS")
        for p in sorted(set(all_problems)):
            print("  -", p)
        return 1
    print("every module graph resolves")
    return 0


if __name__ == "__main__":
    sys.exit(main())
