#!/bin/sh
# Opt-in private D-Bus/GNOME lab. No real keyring, tunnel or startup task changes.
set -eu
: "${INFERINT_P2_STORAGE_DIR:?Choose the existing marked disposable keyring lab}"
: "${INFERINT_QA_ELECTRON:?Choose the pinned Electron executable}"
: "${INFERINT_P2_KEYRING_ROOT:?Choose the extracted Ubuntu GNOME package root}"
: "${INFERINT_HEADLESS_QA_ROOT:?Choose a fresh absolute smoke directory}"
test -f "$INFERINT_P2_STORAGE_DIR/.p2-storage-lab"
test ! -e "$INFERINT_HEADLESS_QA_ROOT"
export HOME="$INFERINT_P2_STORAGE_DIR/home"
export XDG_DATA_HOME="$INFERINT_P2_STORAGE_DIR/data"
export XDG_CONFIG_HOME="$INFERINT_P2_STORAGE_DIR/config"
export XDG_CACHE_HOME="$INFERINT_P2_STORAGE_DIR/cache"
export XDG_RUNTIME_DIR="$INFERINT_P2_STORAGE_DIR/run"
export XDG_CURRENT_DESKTOP=GNOME
export GNOME_KEYRING_CONTROL="$INFERINT_P2_STORAGE_DIR/control"
export LD_LIBRARY_PATH="$INFERINT_P2_KEYRING_ROOT/usr/lib/x86_64-linux-gnu"
unset DISPLAY WAYLAND_DISPLAY
printf '%s' 'P2-synthetic-lab-password' | "$INFERINT_P2_KEYRING_ROOT/usr/bin/gnome-keyring-daemon" --foreground --components=secrets --unlock --control-directory="$GNOME_KEYRING_CONTROL" > "$INFERINT_P2_STORAGE_DIR/p3-keyring.log" 2>&1 &
daemon=$!
trap 'test -z "${app_pid:-}" || kill "$app_pid" 2>/dev/null || true; test -z "${desktop_pid:-}" || kill "$desktop_pid" 2>/dev/null || true; kill "$daemon" 2>/dev/null || true' EXIT
sleep 1
INFERINT_P2_STORAGE_PHASE=reopen "$INFERINT_QA_ELECTRON" scripts/parity/p2-storage.cjs --password-store=gnome-libsecret --ozone-platform=headless
if test "${INFERINT_HEADLESS_LOCK_TEST:-0}" = 1 || test "${INFERINT_HEADLESS_TAKEOVER:-0}" = 1; then
 "$INFERINT_QA_ELECTRON" test/headless-app.cjs --password-store=gnome-libsecret --ozone-platform=headless &
 app_pid=$!
 if test "${INFERINT_HEADLESS_LOCK_TEST:-0}" = 1; then
  count=0
  while test ! -f "$INFERINT_HEADLESS_QA_ROOT/waiting.json"; do
   count=$((count + 1)); test "$count" -le 30; sleep 1
  done
  # Simulate external unlock of only this lab's original protected store.
  kill "$daemon"; wait "$daemon" || true
  printf '%s' 'P2-synthetic-lab-password' | "$INFERINT_P2_KEYRING_ROOT/usr/bin/gnome-keyring-daemon" --foreground --components=secrets --unlock --control-directory="$GNOME_KEYRING_CONTROL" >> "$INFERINT_P2_STORAGE_DIR/p3-keyring.log" 2>&1 &
  daemon=$!
  sleep 1
  touch "$INFERINT_HEADLESS_QA_ROOT/unlocked.marker"
 fi
 if test "${INFERINT_HEADLESS_TAKEOVER:-0}" = 1; then
  count=0
  while test ! -f "$INFERINT_HEADLESS_QA_ROOT/ready-for-takeover.json"; do
   count=$((count + 1)); test "$count" -le 70; sleep 1
  done
  export INFERINT_DATA_DIR="$INFERINT_HEADLESS_QA_ROOT/data"
  "$INFERINT_QA_ELECTRON" test/headless-takeover.cjs --password-store=gnome-libsecret --ozone-platform=headless --disable-gpu &
  desktop_pid=$!
  wait "$app_pid"; app_pid=
  wait "$desktop_pid"; desktop_pid=
  cat "$INFERINT_HEADLESS_QA_ROOT/desktop-takeover.json"
 else
  wait "$app_pid"; app_pid=
  cat "$INFERINT_HEADLESS_QA_ROOT/result.json"
 fi
else
 "$INFERINT_QA_ELECTRON" test/headless-app.cjs --password-store=gnome-libsecret --ozone-platform=headless
 cat "$INFERINT_HEADLESS_QA_ROOT/result.json"
fi
