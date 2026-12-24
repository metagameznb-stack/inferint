#!/usr/bin/env bash
# Headless Electron proof for research digest delivery to channels
# (master doc item 13). Boots the real renderer + preload in an isolated data
# root; passes on exit 0 with result.json written to the proof dir.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${1:-$(mktemp -d /tmp/web-deliver-proof.XXXXXX)}"
mkdir -p "$ROOT"
cd "$REPO"
exec dbus-run-session -- env "INFERINT_WEB_DELIVER_APP_DIR=$ROOT" \
  ./node_modules/.bin/electron \
  --ozone-platform=headless --disable-gpu --in-process-gpu --disable-dev-shm-usage \
  test/web-deliver-app.cjs