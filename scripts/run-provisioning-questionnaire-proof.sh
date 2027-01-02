#!/usr/bin/env bash
# Headless Electron proof for the install-time capability questionnaire:
# the 10-Mbps download-time estimate on each capability plus the Windows-style
# download progress bar. Boots the real renderer + preload in an isolated data
# root; passes on exit 0 with result.json written to the proof dir.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${1:-$(mktemp -d /tmp/provisioning-questionnaire-proof.XXXXXX)}"
mkdir -p "$ROOT"
cd "$REPO"
exec dbus-run-session -- env "INFERINT_PROV_APP_DIR=$ROOT" \
  ./node_modules/.bin/electron \
  --ozone-platform=headless --disable-gpu --in-process-gpu --disable-dev-shm-usage \
  test/provisioning-questionnaire-app.cjs