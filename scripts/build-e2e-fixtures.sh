#!/bin/sh
set -eu

root="$(cd "$(dirname "$0")/.." && pwd)"
source="$root/src/e2e/scripts/escape-group.c"
cache="$root/.cache/e2e-fixtures"
binary="$cache/escape-group"
stamp="$cache/escape-group.sha256"
compiler="${CC:-cc}"

checksum() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$source" "$0" | sha256sum | cut -d" " -f1
  else
    shasum -a 256 "$source" "$0" | shasum -a 256 | cut -d" " -f1
  fi
}

if [ -x "$binary" ] && [ -f "$stamp" ] && [ "$(checksum)" = "$(cat "$stamp")" ]; then
  exit 0
fi

if ! command -v "$compiler" >/dev/null 2>&1; then
  if [ -n "${CI:-}" ]; then
    echo "error: no C compiler ($compiler) found and no cached e2e fixture; CI requires one" >&2
    exit 1
  fi
  echo "warning: no C compiler ($compiler) found; the escape-group e2e will be skipped" >&2
  exit 0
fi

mkdir -p "$cache"
tmp="$binary.tmp.$$"
if ! "$compiler" -O2 -o "$tmp" "$source"; then
  rm -f "$tmp"
  echo "error: failed to compile $source" >&2
  exit 1
fi
chmod 755 "$tmp"
mv -f "$tmp" "$binary"
checksum >"$stamp"

if [ ! -x "$binary" ]; then
  echo "error: e2e fixture $binary was not produced" >&2
  exit 1
fi
