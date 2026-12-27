#!/usr/bin/env bash
# Headless Electron proof for the two-layer split (master doc item 19):
# a clean simple session and a full advanced session on one installation.
# Boots the real renderer + preload in an isolated data root; passes on
# exit 0 with result.json written to the proof dir.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${1:-$(mktemp -d /tmp/two-layer-proof.XXXXXX)}"
mkdir -p "$ROOT"
cd "$REPO"
exec dbus-run-session -- env "INFERINT_TWO_LAYER_APP_DIR=$ROOT" \
  ./node_modules/.bin/electron \
  --ozone-platform=headless --disable-gpu --in-process-gpu --disable-dev-shm-usage \
  test/two-layer-app.cjs