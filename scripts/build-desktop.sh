#!/bin/sh
# Download and run the official source builder on macOS or Linux.
set -eu

case "${1:-}" in
  -h|--help) echo "Usage: sh build-desktop.sh [--download-only]"; exit 0 ;;
  ''|--download-only) ;;
  *) echo "Usage: sh build-desktop.sh [--download-only]" >&2; exit 2 ;;
esac
[ "$#" -le 1 ] || { echo "Expected at most one argument." >&2; exit 2; }
command -v node >/dev/null || { echo "Install Node.js 22.13 or newer first." >&2; exit 1; }
scratch=$(mktemp -d "${TMPDIR:-/tmp}/s3dock-builder.XXXXXX")
trap 'rm -f "$scratch/build-from-source.mjs"; rmdir "$scratch"' EXIT
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  https://s3dock.3am.engineer/source/build-from-source.mjs -o "$scratch/build-from-source.mjs"
node "$scratch/build-from-source.mjs" "$@"
