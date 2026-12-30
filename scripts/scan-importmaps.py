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
    - Corresponding sourcemap (.map) files
    - package.json (always needed)
    - LICENSE* files
    """
    needed = set()

    for p in nm_paths_for_pkg:
        rel = p.lstrip("/")
        full = ROOT / rel
        if full.is_file():
            needed.add(full)
            # Check for direct .map file (e.g. index.js -> index.js.map)
            map_file = full.with_name(full.name + ".map")
            if map_file.is_file():
                needed.add(map_file)
            # Check for sourceMappingURL reference inside file
            if full.suffix in (".js", ".mjs", ".css"):
                try:
                    txt = full.read_text(encoding="utf-8", errors="ignore")
                    for m in re.finditer(r'/[/*]#\s*sourceMappingURL=([^\s*]+)', txt):
                        map_url = m.group(1).strip()
                        target = (full.parent / map_url).resolve()
                        if target.is_file():
                            needed.add(target)
                except Exception:
                    pass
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


def get_gitignore_exceptions(pkg_names):
    """
    Compute clean !node_modules/... exception patterns for referenced browser packages.
    Un-ignores each referenced package tree (so internal relative ESM imports, WASM binaries,
    cmaps and standard fonts all ship cleanly on GitHub Pages) while re-ignoring dev/server/
    sourcemap bloat inside those packages.
    """
    exceptions = ["!node_modules/"]
    scopes = set()
    for pkg in sorted(pkg_names):
        if pkg.startswith("@"):
            scope = pkg.split("/")[0]
            if scope not in scopes:
                scopes.add(scope)
                exceptions.append(f"!node_modules/{scope}/")
                exceptions.append(f"node_modules/{scope}/*")
        exceptions.append(f"!node_modules/{pkg}/")
        exceptions.append(f"!node_modules/{pkg}/**")
    # Re-ignore dev/server/sourcemap bloat inside the un-ignored browser packages
    exceptions += [
        "node_modules/**/node_modules/",
        "node_modules/**/*.map",
        "node_modules/**/*.d.ts",
        "node_modules/**/*.d.mts",
        "node_modules/**/*.d.cts",
        "node_modules/@huggingface/transformers/dist/*.node.*",
        "node_modules/onnxruntime-web/dist/ort.node.*",
        "node_modules/onnxruntime-web/dist/ort.js",
        "node_modules/onnxruntime-web/dist/ort.mjs",
        "node_modules/onnxruntime-web/dist/ort.all.js",
        "node_modules/onnxruntime-web/dist/ort.all.mjs",
        "node_modules/onnxruntime-web/dist/ort.webgl.js",
        "node_modules/onnxruntime-web/dist/ort.webgl.mjs",
        "node_modules/onnxruntime-web/dist/ort.webgpu.js",
        "node_modules/onnxruntime-web/dist/ort.webgpu.mjs",
        "node_modules/onnxruntime-web/dist/ort.wasm.js",
        "node_modules/onnxruntime-web/dist/ort.wasm.mjs",
        "node_modules/onnxruntime-web/dist/ort.jspi.js",
        "node_modules/onnxruntime-web/dist/ort.jspi.mjs",
        "node_modules/monaco-editor/dev/",
        "node_modules/monaco-editor/min-maps/",
    ]
    return exceptions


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


MIT_TEMPLATE = """MIT License

Copyright (c) {holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE."""

APACHE2_SUMMARY = """Apache License, Version 2.0 (Apache-2.0)

Copyright {holder}

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    https://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License."""

BSD3_GO = """BSD 3-Clause License

Copyright (c) 2009 The Go Authors. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google Inc. nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE."""

# Known copyright holders for npm packages whose tarball omits a LICENSE file
KNOWN_HOLDERS = {
    "onnxruntime-web": "Microsoft Corporation",
    "onnxruntime-common": "Microsoft Corporation",
    "@tensorflow/tfjs": "The TensorFlow Authors",
    "paddleocr": "x3zvawq (wrapping Baidu PaddlePaddle / PaddleOCR, Apache-2.0)",
    "qrcode-generator": "2009 Kazuhiko Arase",
}


def read_vendored_components():
    """Return license & attribution records for non-npm vendored runtimes, models, and datasets."""
    def read_local(rel):
        p = ROOT / rel
        return p.read_text(encoding="utf-8", errors="replace").strip() if p.is_file() else ""

    apache2_full = read_local("licenses/Apache-2.0.txt")
    gpl2_full = read_local("licenses/GPL-2.0.txt")
    gpl3_full = read_local("licenses/GPL-3.0.txt")
    ofl11_full = read_local("licenses/OFL-1.1.txt")
    unicode3_full = read_local("licenses/Unicode-3.0.txt")

    def apache2_with_holder(holder):
        header = APACHE2_SUMMARY.format(holder=holder)
        return f"{header}\n\n{apache2_full}" if apache2_full else header

    bosl2_license = ""
    scad_zip = ROOT / "openscad-wasm" / "scad-libraries.zip"
    if scad_zip.is_file():
        import zipfile
        try:
            with zipfile.ZipFile(scad_zip) as zf:
                bosl2_license = zf.read("BOSL2\\LICENSE").decode("utf-8", errors="replace").strip()
        except Exception:
            pass

    return [
        {
            "name": "Phonon WASM / Fusor & Gradium Phonon Model (in TTS)",
            "version": "wasm runtime",
            "license": "MIT / CC-BY-NC-4.0 (weights)",
            "author": "Fusor / Gradium",
            "homepage": "https://github.com/fusor-rs/phonon-wasm",
            "license_text": (read_local("tts/phonon/LICENSE") or MIT_TEMPLATE.format(holder="2026 Fusor"))
            + "\n\nNote: Phonon TTS runtime (fusor-rs/phonon-wasm) is MIT-licensed. Gradium Phonon model weights are downloaded on demand by the user and licensed for non-commercial use (CC-BY-NC-4.0; this website is a non-commercial personal project).",
        },
        {
            "name": "Piper TTS, piper-wasm & eSpeak-ng (in TTS & Kid Games)",
            "version": "v1.0.0",
            "license": "MIT / GPL-3.0 (eSpeak-ng)",
            "author": "Rhasspy / Diffusion Studio / Mintplex Labs / eSpeak-ng",
            "homepage": "https://github.com/rhasspy/piper",
            "license_text": (read_local("tts/piper/LICENSE") or "Piper TTS runtime (MIT).")
            + "\n\nCorresponding Source (GPL-3.0 Sec. 6(d)) for piper_phonemize.wasm / eSpeak-ng:"
            + "\n- piper-wasm (MIT): https://github.com/diffusion-studio/piper-wasm"
            + "\n- piper-tts-web (MIT): https://github.com/Mintplex-Labs/piper-tts-web"
            + "\n- piper-phonemize (MIT): https://github.com/rhasspy/piper-phonemize"
            + "\n- eSpeak-ng (GNU GPL v3.0): https://github.com/espeak-ng/espeak-ng"
            + "\nAll curated voice models offered for download from rhasspy/piper-voices are verified CC0, Public Domain, Unlicense, Apache-2.0, CC-BY, or CC-BY-SA (see each voice's MODEL_CARD on Hugging Face)."
            + (f"\n\n--- Full GNU GPL v3.0 License Text ---\n\n{gpl3_full}" if gpl3_full else ""),
        },
        {
            "name": "OpenSCAD WebAssembly (in STL Viewer)",
            "version": "openscad-wasm",
            "license": "GPL-2.0",
            "author": "OpenSCAD Authors & openscad-wasm Contributors",
            "homepage": "https://github.com/openscad/openscad-wasm",
            "license_text": (
                "OpenSCAD and openscad-wasm are licensed under the GNU General Public License v2.0 (GPL-2.0).\n"
                "Used as an isolated WebAssembly worker binary (/openscad-wasm/openscad.js).\n"
                "Corresponding Source (GPL-2.0 Sec. 3): https://github.com/openscad/openscad-wasm and https://github.com/openscad/openscad\n"
                + (f"\n--- Full GNU GPL v2.0 License Text ---\n\n{gpl2_full}" if gpl2_full else "")
            ),
        },
        {
            "name": "BOSL2 OpenSCAD Library (in openscad-wasm/scad-libraries.zip)",
            "version": "bundled",
            "license": "BSD-2-Clause",
            "author": "Revar Desmera & BOSL2 Contributors",
            "homepage": "https://github.com/BelfrySCAD/BOSL2",
            "license_text": bosl2_license or "BSD 2-Clause License, Copyright (c) 2017-2019, Revar Desmera.",
        },
        {
            "name": "NopSCADlib OpenSCAD Library (in openscad-wasm/scad-libraries.zip)",
            "version": "bundled",
            "license": "GPL-3.0",
            "author": "Chris Palmer (nophead) & Contributors",
            "homepage": "https://github.com/nophead/NopSCADlib",
            "license_text": (
                "NopSCADlib is bundled in source form inside /openscad-wasm/scad-libraries.zip (including NopSCADlib/COPYING).\n"
                "Corresponding Source: https://github.com/nophead/NopSCADlib\n"
                + (f"\n--- Full GNU GPL v3.0 License Text ---\n\n{gpl3_full}" if gpl3_full else "")
            ),
        },
        {
            "name": "Go Standard Library, golang.org/x/* & WebAssembly Runtime (wasm_exec.js)",
            "version": "Go 1.26",
            "license": "BSD-3-Clause",
            "author": "The Go Authors",
            "homepage": "https://go.dev/",
            "license_text": "Applies to the Go standard library, wasm_exec.js, and golang.org/x/image, golang.org/x/text, golang.org/x/xerrors compiled into Go WebAssembly modules.\n\n" + BSD3_GO,
        },
        {
            "name": "gozxing (in Barcode / QR WASM)",
            "version": "0.1.1",
            "license": "MIT (ported from ZXing Apache-2.0)",
            "author": "makiuchi-d / ZXing Authors",
            "homepage": "https://github.com/makiuchi-d/gozxing",
            "license_text": MIT_TEMPLATE.format(holder="2018 makiuchi-d") + "\n\nPorted from ZXing (Apache License 2.0).",
        },
        {
            "name": "Ebitengine (in Lasers & Atoms)",
            "version": "compiled wasm",
            "license": "Apache-2.0",
            "author": "Hajime Hoshi & Ebitengine Contributors",
            "homepage": "https://ebitengine.org/",
            "license_text": apache2_with_holder("2013 Hajime Hoshi"),
        },
        {
            "name": "SQLite WebAssembly (sqlite3.wasm) & sql.js (sql-wasm.wasm)",
            "version": "3.51 / sql.js",
            "license": "Public Domain / MIT",
            "author": "SQLite Authors / sql.js Contributors / Emscripten",
            "homepage": "https://sqlite.org/wasm/",
            "license_text": "SQLite source code is dedicated to the Public Domain (https://sqlite.org/copyright.html).\nsql.js wrapper & Emscripten runtime glue are licensed under the MIT License.",
        },
        {
            "name": "PaddleOCR v4/v5 Mobile ONNX Models",
            "version": "PP-OCRv4 / v5",
            "license": "Apache-2.0",
            "author": "Baidu PaddlePaddle Authors",
            "homepage": "https://github.com/PaddlePaddle/PaddleOCR",
            "license_text": apache2_with_holder("PaddlePaddle Authors"),
        },
        {
            "name": "U²-Net-P Background Removal Model (u2netp.onnx)",
            "version": "u2netp",
            "license": "Apache-2.0",
            "author": "Xuebin Qin et al.",
            "homepage": "https://github.com/xuebinqin/U-2-Net",
            "license_text": apache2_with_holder("2020 Xuebin Qin"),
        },
        {
            "name": "SAM 2.1 Hiera-Tiny Interactive Segmentation Model (ONNX)",
            "version": "sam2.1-hiera-tiny",
            "license": "Apache-2.0",
            "author": "Meta AI / onnx-community",
            "homepage": "https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX",
            "license_text": apache2_with_holder("Meta Platforms, Inc. and affiliates")
            + "\n\nDownloaded on demand in the browser by /components/sam2/ for interactive region selection; weights are not committed to this repository.",
        },
        {
            "name": "multilingual-e5-small & multilingual-e5-base (Xenova ONNX)",
            "version": "int8 quantized",
            "license": "MIT",
            "author": "Microsoft / intfloat / Xenova",
            "homepage": "https://huggingface.co/intfloat/multilingual-e5-small",
            "license_text": MIT_TEMPLATE.format(holder="Microsoft / intfloat"),
        },
        {
            "name": "Bootstrap Reboot CSS",
            "version": "v5",
            "license": "MIT",
            "author": "The Bootstrap Authors",
            "homepage": "https://getbootstrap.com/",
            "license_text": MIT_TEMPLATE.format(holder="2011-2024 The Bootstrap Authors"),
        },
        {
            "name": "Self-Hosted Fonts (Monoton, Orbitron, Noto Color Emoji)",
            "version": "OFL-1.1",
            "license": "SIL OFL-1.1",
            "author": "Vernon Adams / Matt McInerney / Google Noto Fonts",
            "homepage": "https://openfontlicense.org/",
            "license_text": (
                "Font Copyright Notices:\n"
                "- Monoton (/website-commons/fonts/Monoton-Regular.woff2): Copyright (c) 2011 Vernon Adams\n"
                "- Orbitron (/website-commons/fonts/Orbitron-Regular.woff2): Copyright (c) 2009 Matt McInerney\n"
                "- Noto Color Emoji (/website-commons/fonts/NotoColor/NotoColorEmoji-Regular.ttf): Copyright 2013-2024 Google LLC\n\n"
                + (ofl11_full or "Licensed under SIL Open Font License, Version 1.1 (https://openfontlicense.org/open-font-license-official-text/).")
            ),
        },
        {
            "name": "Unicode Emoji / CLDR Library (emoji-lib.json)",
            "version": "Unicode CLDR",
            "license": "Unicode-3.0",
            "author": "Unicode, Inc.",
            "homepage": "https://unicode.org/license.txt",
            "license_text": unicode3_full or "Unicode® Copyright and Terms of Use (Unicode License v3): https://www.unicode.org/license.txt",
        },
    ]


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

    # Fallback to standard SPDX license text when npm tarball omits LICENSE file
    if not info["license_text"]:
        holder = KNOWN_HOLDERS.get(pkg_name) or info["author"] or pkg_name
        lic_u = (info["license"] or "").upper()
        if lic_u == "MIT":
            info["license_text"] = MIT_TEMPLATE.format(holder=holder)
        elif lic_u in ("APACHE-2.0", "APACHE 2.0"):
            info["license_text"] = APACHE2_SUMMARY.format(holder=holder)
        else:
            info["license_links"] = find_readme_license_links(pkg_dir)

    return info


def render_license_rows(items):
    rows = ""
    for pkg in sorted(items, key=lambda p: p["name"].lower()):
        escaped_name = pkg["name"].replace("<", "&lt;").replace(">", "&gt;")
        escaped_author = (pkg.get("author") or "").replace("<", "&lt;").replace(">", "&gt;")
        if pkg.get("homepage"):
            homepage_link = f'<a href="{pkg["homepage"]}" target="_blank" rel="noopener noreferrer">{escaped_name}</a>'
        else:
            homepage_link = escaped_name

        license_text_escaped = (
            (pkg.get("license_text") or "")
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
        )

        if license_text_escaped.strip():
            detail_body = f'<pre class="license-text">{license_text_escaped.strip()}</pre>'
        elif pkg.get("license_links"):
            links_html = "".join(
                f'<li><a href="{lk["url"]}" target="_blank" rel="noopener noreferrer">{lk["text"] or lk["url"]}</a></li>'
                for lk in pkg["license_links"]
            )
            detail_body = (
                f'<div class="license-text manual-action">'
                f'<p>No LICENSE file found in the npm package. License link(s) found in README:</p>'
                f'<ul>{links_html}</ul>'
                f'</div>'
            )
        else:
            detail_body = (
                '<div class="license-text manual-action">'
                '<p>No LICENSE file or license link found in the npm package.</p>'
                '</div>'
            )

        rows += f"""
    <details{' class="needs-action"' if not license_text_escaped.strip() else ''}>
      <summary>
        <strong>{homepage_link}</strong>
        <span class="version">{pkg.get("version", "")}</span>
        <span class="license-badge">{pkg.get("license", "")}</span>
        {f'<span class="author">{escaped_author}</span>' if escaped_author else ''}
        {'<span class="action-badge">MANUAL UPDATE NEEDED</span>' if not license_text_escaped.strip() else ''}
      </summary>
      {detail_body}
    </details>"""
    return rows


def generate_licenses_html(packages):
    """Generate licenses.html from npm packages + vendored runtimes/models."""
    vendored = read_vendored_components()
    npm_rows = render_license_rows(packages)
    vendored_rows = render_license_rows(vendored)
    site_license = (ROOT / "LICENSE").read_text(encoding="utf-8", errors="replace").strip() if (ROOT / "LICENSE").is_file() else ""
    site_license_esc = site_license.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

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
  <h1>Third-Party Licenses &amp; Open-Source Notices</h1>
  <p class="intro">
    This purely static website runs entirely in your browser and uses the following open-source packages, WebAssembly runtimes, AI models, and datasets.
    <span class="count">{len(packages)} npm packages · {len(vendored)} vendored runtimes, models &amp; datasets</span>
  </p>

  <h2>Site License</h2>
  <details>
    <summary>
      <strong>tiberiucorbu.github.io</strong>
      <span class="license-badge">MIT</span>
      <span class="author">Imre-Tiberiu CORBU</span>
    </summary>
    <pre class="license-text">{site_license_esc}</pre>
  </details>

  <h2>JavaScript / npm Packages ({len(packages)})</h2>
{npm_rows}

  <h2>Vendored WebAssembly Runtimes, AI Models &amp; Assets ({len(vendored)})</h2>
{vendored_rows}

  <h2>Trademark, AI-Assisted Development &amp; Dataset Disclaimers</h2>
  <p class="intro" style="margin-top:8px">
    All trademarks, product names, and logos mentioned in tools on this site (including Google, Anthropic, Microsoft, Meta, and Apple) are the property of their respective owners. This website is an independent personal, non-commercial project and is not affiliated with or endorsed by any of those organizations.
  </p>
  <p class="intro" style="margin-top:8px">
    Tools on this site are built with a mix of hand-written code and AI coding assistants. Everything runs locally in your browser with no server-side data collection and is provided <strong>as-is</strong> under the MIT License without warranty of any kind.
  </p>

  <p style="margin-top:24px"><a href="/" style="color:#6cb4ee">&larr; Back to Home</a></p>

  <div style="position: fixed; bottom: 8px; right: 8px; font-size: 12px; gap: 16px; display: flex; z-index: 9999; background: rgba(20,20,20,0.88); padding: 4px 10px; border-radius: 4px; border: 1px solid #333;">
    <a href="/privacy.html" style="color: #aaa; text-decoration: none;">Privacy Policy</a>
    <a href="/impressum.html" style="color: #aaa; text-decoration: none;">Impressum</a>
    <a href="/licenses.html" style="color: #aaa; text-decoration: none;">Licenses</a>
  </div>
</body>
</html>
"""
    LICENSES_HTML.write_text(html, encoding="utf-8")
    print(f"Generated {LICENSES_HTML} with {len(packages)} npm packages and {len(vendored)} vendored components")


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
    exceptions = get_gitignore_exceptions(pkg_to_paths.keys())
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
