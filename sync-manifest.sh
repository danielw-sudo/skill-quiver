#!/usr/bin/env bash
# sync-manifest.sh — rebuild skills.json + MANIFEST.md (same as: quiver build)
# Kept as a shim so existing docs and habits still work; the logic lives in
# the Node CLI (cli/). Requires Node 18+.
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/cli/bin/quiver.js" build --root "$(cd "$(dirname "$0")" && pwd)" "$@"
