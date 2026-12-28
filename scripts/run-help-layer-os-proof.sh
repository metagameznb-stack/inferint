#!/usr/bin/env bash
# Runner for the item-20 OS-level help-layer proof
# (scripts/qualify-help-layer-os-proof.cjs). Boots the REAL app VISIBLE under
# XWayland and injects real OS key events via xdotool; the resident lifeline
# server is never touched. Requires an active desktop session (DISPLAY).
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
exec node scripts/qualify-help-layer-os-proof.cjs --run "$@"