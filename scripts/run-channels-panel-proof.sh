#!/usr/bin/env bash
# Headless Electron proof for the Channels panel (master doc item 6).
# Boots the real renderer + preload + channels desktop wiring in an isolated
# data root; passes on exit 0 with result.json written to the proof dir.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${1:-$(mktemp -d /tmp/channels-panel-proof.XXXXXX)}"
mkdir -p "$ROOT"
cd "$REPO"
exec dbus-run-session -- env "INFERINT_CHANNELS_APP_DIR=$ROOT" \
  ./node_modules/.bin/electron \
  --ozone-platform=headless --disable-gpu --in-process-gpu --disable-dev-shm-usage \
  test/channels-panel-app.cjs