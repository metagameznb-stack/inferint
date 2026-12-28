#!/usr/bin/env bash
# Runner for the item-10 live acceptance proof (scripts/qualify-skills-acceptance.cjs).
# The driver owns the platform environment (real session bus + Wayland, hidden
# window via --web-ui-test) and boots a DEDICATED runner on a scratch port;
# the resident lifeline server is never touched.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
exec node scripts/qualify-skills-acceptance.cjs --run "$@"