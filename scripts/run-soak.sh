#!/usr/bin/env bash
# Headless runner for the 8-hour endurance / 100-request soak.
# The driver (scripts/qualify-soak.cjs) owns the platform environment:
# it boots the real app hidden (--web-ui-test) on the machine's real
# session bus + Wayland session (the configuration proven stable for
# days on this box) against a DEDICATED runner on a scratch port.
# The resident lifeline server is never touched.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
exec node scripts/qualify-soak.cjs --run "$@"