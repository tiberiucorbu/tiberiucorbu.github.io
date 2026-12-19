#!/usr/bin/env bash
#
# The one place WebAssembly gets built in this repo.
#
# Every Go module here compiles to wasm the same way, with the same toolchain,
# and each output is written next to a copy of the `wasm_exec.js` that came out
# of that same toolchain. The two are a matched pair: a wasm binary loaded by a
# wasm_exec.js from a different Go release gives a blank page and a console
# error about a missing import. Never copy one without the other.
#
# Usage:
#   ./scripts/build-wasm.sh            # build every module
#   ./scripts/build-wasm.sh gozxing    # build one module
#   ./scripts/build-wasm.sh --test     # run the Go tests, build nothing
#   ./scripts/build-wasm.sh --list     # show the module table
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# name | module dir (relative to repo root) | package to build | output .wasm
#
# The wasm_exec.js for each module is written beside its .wasm output.
MODULES=(
  "gozxing|gozxing-wasm-binding|.|shared-assets/wasm/gozxing-binding.wasm"
  "oripa|oripa-web/math-core|./cmd/wasm|oripa-web/main.wasm"
)

# dotspeak/dotspeak.wasm is deliberately absent too: its Go source lives only in the sibling
# `dotspeak` project, which publishes the .wasm + wasm_exec.js pair with its ./deploy-web.sh.
#
# lasers-and-atoms/game.wasm is deliberately absent from this table. It is built
# and published by a sibling project (see lasers-and-atoms/CLAUDE.md); this repo
# only carries the artifact.

die() { echo "error: $*" >&2; exit 1; }

field() { echo "$1" | cut -d'|' -f"$2"; }

require_go() {
  command -v go >/dev/null 2>&1 || die "go is not on PATH — install Go to build wasm"
}

wasm_exec_source() {
  local goroot; goroot="$(go env GOROOT)"
  # Go moved wasm_exec.js from misc/wasm to lib/wasm in 1.24.
  for candidate in "$goroot/lib/wasm/wasm_exec.js" "$goroot/misc/wasm/wasm_exec.js"; do
    [ -f "$candidate" ] && { echo "$candidate"; return; }
  done
  die "no wasm_exec.js under $goroot (looked in lib/wasm and misc/wasm)"
}

build_one() {
  local entry="$1"
  local name dir pkg out
  name="$(field "$entry" 1)"
  dir="$(field "$entry" 2)"
  pkg="$(field "$entry" 3)"
  out="$(field "$entry" 4)"

  local abs_out="$ROOT/$out"
  mkdir -p "$(dirname "$abs_out")"

  echo "==> $name: $dir -> $out"
  ( cd "$ROOT/$dir" && GOOS=js GOARCH=wasm go build -ldflags="-s -w" -o "$abs_out" "$pkg" )

  local exec_js="$(dirname "$abs_out")/wasm_exec.js"
  cp "$(wasm_exec_source)" "$exec_js"
  echo "    $(basename "$abs_out") $(du -h "$abs_out" | cut -f1)  +  $(realpath --relative-to="$ROOT" "$exec_js")"
}

test_one() {
  local entry="$1"
  local name dir
  name="$(field "$entry" 1)"
  dir="$(field "$entry" 2)"
  echo "==> $name: go test ./..."
  ( cd "$ROOT/$dir" && go test ./... )
}

case "${1:-}" in
  --list)
    printf '%-10s %-24s %s\n' NAME MODULE OUTPUT
    for entry in "${MODULES[@]}"; do
      printf '%-10s %-24s %s\n' "$(field "$entry" 1)" "$(field "$entry" 2)" "$(field "$entry" 4)"
    done
    exit 0
    ;;
  --test)
    require_go
    for entry in "${MODULES[@]}"; do test_one "$entry"; done
    exit 0
    ;;
esac

require_go
go version

if [ $# -gt 0 ]; then
  for want in "$@"; do
    found=
    for entry in "${MODULES[@]}"; do
      [ "$(field "$entry" 1)" = "$want" ] && { build_one "$entry"; found=1; }
    done
    [ -n "$found" ] || die "unknown module '$want' (try --list)"
  done
else
  for entry in "${MODULES[@]}"; do build_one "$entry"; done
fi

echo
echo "done. Commit the .wasm and wasm_exec.js pairs together."
