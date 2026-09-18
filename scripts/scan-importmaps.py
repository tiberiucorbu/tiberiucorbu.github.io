#!/usr/bin/env python3
"""
Scans HTML files for import maps, extracts node_modules references,
adds gitignore exceptions, reads package.json metadata, and generates licenses.html.
"""

import json
import os
import re
import glob
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NODE_MODULES = ROOT / "node_modules"
GITIGNORE = ROOT / ".gitignore"
LICENSES_HTML = ROOT / "licenses.html"

GITIGNORE_MARKER_START = "# -- import-map node_modules exceptions (auto-generated) --"
GITIGNORE_MARKER_END = "# -- end import-map exceptions --"


def find_html_files():
    """Find all HTML files, excluding node_modules."""
    for path in ROOT.rglob("*.html"):
        if "node_modules" not in path.parts:
            yield path


def find_js_files():
    """Find all JS files we author, excluding node_modules."""
    for path in ROOT.rglob("*.js"):
        if "node_modules" not in path.parts:
            yield path


def extract_js_paths(js_path):
    """
    Extract /node_modules/... paths written directly in JS.

    Import maps do not apply inside workers, and es-module-shims cannot
    intercept a native dynamic import(), so those two cases address
    node_modules by URL. Those URLs still have to be published, so they
    count exactly like an import map entry.
    """
    text = js_path.read_text(encoding="utf-8", errors="replace")
    paths = set()
    for m in re.finditer(r'''["'`](/node_modules/[^"'`\s?]+)''', text):
        paths.add(m.group(1))
    return paths


def extract_importmap_paths(html_path):
    """Extract all /node_modules/... paths from import maps and script src in an HTML file."""
    text = html_path.read_text(encoding="utf-8", errors="replace")
    paths = set()
    # Also capture <script src="...node_modules/..."> references (e.g. es-module-shims)
    for m in re.finditer(r'<script[^>]+src=["\']?(/node_modules/[^"\'>\s]+)', text):
        paths.add(m.group(1))
    for m in re.finditer(r'<script[^>]+src=["\']?(?:\.\./?)*(node_modules/[^"\'>\s]+)', text):
        paths.add("/" + m.group(1))
    for match in re.finditer(
        r'<script\s+type=["\']importmap["\']>(.*?)</script>', text, re.DOTALL
    ):
        try:
            importmap = json.loads(match.group(1))
        except json.JSONDecodeError:
            print(f"  WARNING: malformed importmap in {html_path}")
            continue
        for section in ("imports", "scopes"):
            mapping = importmap.get(section, {})
            if section == "scopes":
                # scopes is { scope: { specifier: path } }
                for scope_map in mapping.values():
                    for key, val in scope_map.items():
                        if val.startswith("/node_modules/"):
                            paths.add(val)
                        if key.startswith("/node_modules/"):
                            paths.add(key)
            else:
                for key, val in mapping.items():
                    if val.startswith("/node_modules/"):
                        paths.add(val)
                    if key.startswith("/node_modules/"):
                        paths.add(key)
    return paths


def resolve_package_name(nm_path):
    """
    Given a path like /node_modules/@foo/bar/dist/index.js,
    return the package name (@foo/bar) and its directory on disk.
    """
    # Strip leading / and split
    rel = nm_path.lstrip("/")
    parts = rel.split("/")
    # parts[0] == "node_modules", parts[1] might be @scope
    if len(parts) < 2:
        return None, None
    idx = 1  # skip "node_modules"
    if parts[idx].startswith("@") and len(parts) > idx + 1:
        pkg_name = parts[idx] + "/" + parts[idx + 1]
        pkg_dir = NODE_MODULES / parts[idx] / parts[idx + 1]
    else:
        pkg_name = parts[idx]
        pkg_dir = NODE_MODULES / parts[idx]
    return pkg_name, pkg_dir


def collect_file_tree(pkg_dir, nm_paths_for_pkg):
    """
    Collect the minimal set of files/dirs needed for a package:
    - All files explicitly referenced in import maps
    - package.json (always needed)
    - LICENSE* files
    """
    needed = set()

    for p in nm_paths_for_pkg:
        rel = p.lstrip("/")
        full = ROOT / rel
        if full.is_file():
            needed.add(full)
        elif full.is_dir():
            needed.add(full)

    # Always include package.json and LICENSE
    pkg_json = pkg_dir / "package.json"
    if pkg_json.is_file():
        needed.add(pkg_json)

    for f in pkg_dir.iterdir() if pkg_dir.is_dir() else []:
        if f.name.upper().startswith("LICENSE") or f.name.upper().startswith("LICENCE"):
            needed.add(f)

    return needed


def get_gitignore_exceptions(all_nm_paths):
    """
    Compute minimal !node_modules/... exception patterns.
    For each referenced path, we need to un-ignore every ancestor directory
    from node_modules/ down, plus the file itself.
    """
    exceptions = set()
    for p in sorted(all_nm_paths):
        rel = p.lstrip("/")  # e.g. node_modules/@lit/reactive-element/reactive-element.js
        parts = rel.split("/")
        # Build ancestor un-ignores: !/node_modules/, !/node_modules/@lit/, etc.
        for i in range(1, len(parts)):
            ancestor = "/".join(parts[:i]) + "/"
            exceptions.add("!" + ancestor)
        # The file itself
        exceptions.add("!" + rel)
    return sorted(exceptions)


def update_gitignore(exceptions):
    """Update .gitignore with the exception block."""
    text = GITIGNORE.read_text(encoding="utf-8")

    # Remove old auto-generated block if present
    pattern = re.compile(
        re.escape(GITIGNORE_MARKER_START) + r".*?" + re.escape(GITIGNORE_MARKER_END),
        re.DOTALL,
    )
    text = pattern.sub("", text).rstrip("\n") + "\n"

    block = "\n".join(
        [GITIGNORE_MARKER_START] + exceptions + [GITIGNORE_MARKER_END]
    )
    text += "\n" + block + "\n"
    GITIGNORE.write_text(text, encoding="utf-8")
    print(f"Updated {GITIGNORE} with {len(exceptions)} exception lines")


def find_readme_license_links(pkg_dir):
    """Scan README files for markdown links in a License/Licence section."""
    links = []
    for f in pkg_dir.iterdir() if pkg_dir.is_dir() else []:
        if f.name.upper().startswith("README") and f.is_file():
            try:
                text = f.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue
            # Find a license/licence section heading and extract links from it
            for m in re.finditer(
                r'(?:^|\n)#{1,4}\s*Licen[cs]e.*?\n(.*?)(?=\n#{1,4}\s|\Z)',
                text, re.DOTALL | re.IGNORECASE,
            ):
                section = m.group(1)
                for link in re.finditer(r'\[([^\]]*)\]\((https?://[^)]+)\)', section):
                    links.append({"text": link.group(1), "url": link.group(2)})
    return links


def read_package_info(pkg_dir, pkg_name):
    """Read package.json and LICENSE for a package."""
    info = {
        "name": pkg_name, "version": "", "license": "", "author": "",
        "homepage": "", "license_text": "", "license_links": [],
    }
    pkg_json = pkg_dir / "package.json"
    if pkg_json.is_file():
        try:
            data = json.loads(pkg_json.read_text(encoding="utf-8", errors="replace"))
            info["version"] = data.get("version", "")
            lic = data.get("license", "")
            if isinstance(lic, dict):
                lic = lic.get("type", "")
            info["license"] = lic
            author = data.get("author", "")
            if isinstance(author, dict):
                parts = [author.get("name", "")]
                if author.get("email"):
                    parts.append(f"<{author['email']}>")
                if author.get("url"):
                    parts.append(f"({author['url']})")
                author = " ".join(parts)
            info["author"] = author
            info["homepage"] = data.get("homepage", data.get("repository", {}).get("url", "") if isinstance(data.get("repository"), dict) else "")
        except json.JSONDecodeError:
            pass

    # Read LICENSE file
    for f in pkg_dir.iterdir() if pkg_dir.is_dir() else []:
        if f.name.upper().startswith("LICENSE") or f.name.upper().startswith("LICENCE"):
            try:
                info["license_text"] = f.read_text(encoding="utf-8", errors="replace")
            except Exception:
                pass
            break

    # If no LICENSE file, look for license links in the README
    if not info["license_text"]:
        info["license_links"] = find_readme_license_links(pkg_dir)

    return info


def generate_licenses_html(packages):
    """Generate licenses.html from package info list."""
    rows = ""
    for pkg in sorted(packages, key=lambda p: p["name"].lower()):
        escaped_name = pkg["name"].replace("<", "&lt;").replace(">", "&gt;")
        escaped_author = pkg["author"].replace("<", "&lt;").replace(">", "&gt;")
        homepage_link = ""
        if pkg["homepage"]:
            homepage_link = f'<a href="{pkg["homepage"]}" target="_blank" rel="noopener">{escaped_name}</a>'
        else:
            homepage_link = escaped_name

        license_text_escaped = (
            pkg["license_text"]
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
        )

        # Build the body of the <details> element
        if license_text_escaped.strip():
            detail_body = f'<pre class="license-text">{license_text_escaped.strip()}</pre>'
        elif pkg.get("license_links"):
            links_html = "".join(
                f'<li><a href="{lk["url"]}" target="_blank" rel="noopener">{lk["text"] or lk["url"]}</a></li>'
                for lk in pkg["license_links"]
            )
            detail_body = (
                f'<div class="license-text manual-action">'
                f'<p>No LICENSE file found in the npm package. '
                f'License link(s) found in README:</p>'
                f'<ul>{links_html}</ul>'
                f'<p><strong>ACTION NEEDED:</strong> Please review the link above and paste the license text here manually.</p>'
                f'</div>'
            )
        else:
            detail_body = (
                '<div class="license-text manual-action">'
                '<p>No LICENSE file or license link found in the npm package.</p>'
                '<p><strong>ACTION NEEDED:</strong> Please locate the license text manually and paste it here.</p>'
                '</div>'
            )

        rows += f"""
    <details{' class="needs-action"' if not license_text_escaped.strip() else ''}>
      <summary>
        <strong>{homepage_link}</strong>
        <span class="version">{pkg["version"]}</span>
        <span class="license-badge">{pkg["license"]}</span>
        {f'<span class="author">{escaped_author}</span>' if escaped_author else ''}
        {'<span class="action-badge">MANUAL UPDATE NEEDED</span>' if not license_text_escaped.strip() else ''}
      </summary>
      {detail_body}
    </details>"""

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Third-Party Licenses</title>
  <link rel="stylesheet" href="/website-commons/style/styles.css">
  <link rel="icon"
        href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>&#x1f43b;</text></svg>">
  <meta name="theme-color" content="#000000">
  <style>
    body {{
      max-width: 900px;
      margin: 0 auto;
      padding: 24px 16px;
      font-family: system-ui, -apple-system, sans-serif;
      background: #151515;
      color: #e0e0e0;
    }}
    h1 {{
      border-bottom: 2px solid #333;
      padding-bottom: 12px;
    }}
    .intro {{
      color: #999;
      margin-bottom: 24px;
    }}
    details {{
      border: 1px solid #333;
      border-radius: 8px;
      margin-bottom: 8px;
      background: #1a1a1a;
    }}
    summary {{
      cursor: pointer;
      padding: 12px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }}
    summary:hover {{
      background: #222;
      border-radius: 8px;
    }}
    summary strong a {{
      color: #6cb4ee;
      text-decoration: none;
    }}
    summary strong a:hover {{
      text-decoration: underline;
    }}
    .version {{
      color: #888;
      font-size: 0.85em;
    }}
    .license-badge {{
      background: #2a4a2a;
      color: #6fcf6f;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 0.8em;
      font-weight: 600;
    }}
    .author {{
      color: #999;
      font-size: 0.85em;
    }}
    .license-text {{
      margin: 0;
      padding: 16px;
      background: #111;
      border-top: 1px solid #333;
      font-size: 0.8em;
      line-height: 1.5;
      white-space: pre-wrap;
      word-break: break-word;
      color: #bbb;
      max-height: 400px;
      overflow-y: auto;
    }}
    .count {{
      color: #888;
      font-size: 0.9em;
    }}
    .action-badge {{
      background: #4a2a2a;
      color: #cf6f6f;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 0.8em;
      font-weight: 600;
    }}
    details.needs-action {{
      border-color: #4a2a2a;
    }}
    .manual-action {{
      padding: 16px;
      background: #1a1111;
      border-top: 1px solid #4a2a2a;
      color: #bbb;
      font-size: 0.85em;
    }}
    .manual-action a {{
      color: #6cb4ee;
    }}
    .manual-action ul {{
      margin: 8px 0;
      padding-left: 20px;
    }}
    .manual-action p {{
      margin: 8px 0;
    }}
  </style>
</head>
<body>
  <h1>Third-Party Licenses</h1>
  <p class="intro">
    This page lists the open-source packages used on this website via import maps.
    <span class="count">{len(packages)} packages</span>
  </p>
{rows}
</body>
</html>
"""
    LICENSES_HTML.write_text(html, encoding="utf-8")
    print(f"Generated {LICENSES_HTML} with {len(packages)} packages")


def main():
    all_nm_paths = set()
    pkg_to_paths = {}

    def record(source, paths):
        if paths:
            print(f"  {source.relative_to(ROOT)}: {len(paths)} node_modules refs")
        for p in paths:
            all_nm_paths.add(p)
            pkg_name, pkg_dir = resolve_package_name(p)
            if pkg_name:
                pkg_to_paths.setdefault(pkg_name, {"dir": pkg_dir, "paths": set()})
                pkg_to_paths[pkg_name]["paths"].add(p)

    print("Scanning HTML files for import maps...")
    for html_path in find_html_files():
        record(html_path, extract_importmap_paths(html_path))

    print("Scanning JS files for direct node_modules URLs...")
    for js_path in find_js_files():
        record(js_path, extract_js_paths(js_path))

    if not all_nm_paths:
        print("No node_modules references found.")
        return

    print(f"\nFound {len(all_nm_paths)} unique node_modules paths across {len(pkg_to_paths)} packages")

    # Compute and collect all files needed (referenced files + package.json + LICENSE)
    all_needed_paths = set(all_nm_paths)
    for pkg_name, info in pkg_to_paths.items():
        needed = collect_file_tree(info["dir"], info["paths"])
        for f in needed:
            try:
                rel = "/" + f.relative_to(ROOT).as_posix()
                all_needed_paths.add(rel)
            except ValueError:
                pass

    # Update .gitignore
    print("\nUpdating .gitignore...")
    exceptions = get_gitignore_exceptions(all_needed_paths)
    update_gitignore(exceptions)

    # Read package info and generate licenses.html
    print("\nCollecting license info...")
    packages = []
    needs_manual = []
    for pkg_name, info in sorted(pkg_to_paths.items()):
        pkg_info = read_package_info(info["dir"], pkg_name)
        packages.append(pkg_info)
        if pkg_info["license_text"]:
            status = "OK"
        elif pkg_info["license_links"]:
            status = "NO LICENSE FILE - found README link(s)"
            needs_manual.append(pkg_info)
        else:
            status = "NO LICENSE FILE - no links found"
            needs_manual.append(pkg_info)
        print(f"  {pkg_name}@{pkg_info['version']} [{pkg_info['license']}] - {status}")
        for lk in pkg_info.get("license_links", []):
            print(f"    -> {lk['url']}")

    generate_licenses_html(packages)

    if needs_manual:
        print(f"\n{'='*60}")
        print(f"  MANUAL ACTION NEEDED for {len(needs_manual)} package(s):")
        print(f"{'='*60}")
        for pkg in needs_manual:
            print(f"\n  {pkg['name']}@{pkg['version']} [{pkg['license']}]")
            if pkg["license_links"]:
                print(f"  License link(s) found in README:")
                for lk in pkg["license_links"]:
                    print(f"    {lk['url']}")
                print(f"  -> Please review the link(s) and paste the license text")
                print(f"     into licenses.html under this package's <details> entry.")
            else:
                print(f"  No LICENSE file or README license link found.")
                print(f"  -> Please locate the license manually and paste it")
                print(f"     into licenses.html under this package's <details> entry.")
        print()

    print("Done!")


if __name__ == "__main__":
    main()
