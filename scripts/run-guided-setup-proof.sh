#!/usr/bin/env bash
# Headless Electron proof for the guided runtime install/upgrade surface
# (master doc item 2, steps 1 & 6). Boots the real renderer + preload in an
# isolated data root; passes on exit 0 with result.json written to the proof dir.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${1:-$(mktemp -d /tmp/guided-setup-proof.XXXXXX)}"
mkdir -p "$ROOT"
cd "$REPO"
exec dbus-run-session -- env "INFERINT_GUIDED_SETUP_APP_DIR=$ROOT" \
  ./node_modules/.bin/electron \
  --ozone-platform=headless --disable-gpu --in-process-gpu --disable-dev-shm-usage \
  test/guided-setup-app.cjs