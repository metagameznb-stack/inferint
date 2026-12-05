#!/bin/sh
# Portable preview launcher. Check the package before the app creates user data.
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APP="$HERE/inferint-core-preview"
WORKER="$HERE/resources/app.asar.unpacked/src/native/InferintWorker"
if [ ! -x "$APP" ] || [ ! -s "$HERE/resources/app.asar" ] || [ ! -x "$WORKER" ]; then
  printf '%s\n' 'This package is incomplete. Extract the entire archive before launching Inferint.' >&2
  exit 1
fi
if command -v ldd >/dev/null 2>&1; then
  DEPS=$(ldd "$APP" 2>&1) || { printf '%s\n' "$DEPS" >&2; exit 1; }
  if printf '%s\n' "$DEPS" | LC_ALL=C grep -q 'not found'; then
    printf '%s\n' 'Missing desktop libraries. Install the documented Ubuntu dependencies:' "$DEPS" >&2
    exit 1
  fi
fi
# Chromium's sandbox stays enabled. Never inject --no-sandbox here.
exec "$APP" "$@"
