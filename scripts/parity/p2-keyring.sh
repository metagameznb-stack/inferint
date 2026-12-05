#!/bin/sh
# Controller for a private D-Bus/keyring lab. Run inside dbus-run-session.
# No desktop/user keyring, installed service, login setting or real secret used.
set -eu
: "${INFERINT_P2_STORAGE_DIR:?Set the disposable marked lab directory}"
: "${INFERINT_QA_ELECTRON:?Set the pinned Electron executable}"
: "${INFERINT_P2_KEYRING_ROOT:?Set the extracted Ubuntu package root}"
test -f "$INFERINT_P2_STORAGE_DIR/.p2-storage-lab"
export HOME="$INFERINT_P2_STORAGE_DIR/home"
export XDG_DATA_HOME="$INFERINT_P2_STORAGE_DIR/data"
export XDG_CONFIG_HOME="$INFERINT_P2_STORAGE_DIR/config"
export XDG_CACHE_HOME="$INFERINT_P2_STORAGE_DIR/cache"
export XDG_RUNTIME_DIR="$INFERINT_P2_STORAGE_DIR/run"
export XDG_CURRENT_DESKTOP=GNOME
export GNOME_KEYRING_CONTROL="$INFERINT_P2_STORAGE_DIR/control"
export LD_LIBRARY_PATH="$INFERINT_P2_KEYRING_ROOT/usr/lib/x86_64-linux-gnu"
mkdir -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$GNOME_KEYRING_CONTROL"
chmod 700 "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$GNOME_KEYRING_CONTROL"
printf '%s' 'P2-synthetic-lab-password' | "$INFERINT_P2_KEYRING_ROOT/usr/bin/gnome-keyring-daemon" --foreground --components=secrets --unlock --control-directory="$GNOME_KEYRING_CONTROL" > "$INFERINT_P2_STORAGE_DIR/keyring.log" 2>&1 &
daemon=$!
trap 'kill "$daemon" 2>/dev/null || true' EXIT
sleep 1
first=create
if test -f "$INFERINT_P2_STORAGE_DIR/synthetic-ciphertext"; then first=reopen; fi
for phase in "$first" reopen; do
 INFERINT_P2_STORAGE_PHASE="$phase" "$INFERINT_QA_ELECTRON" scripts/parity/p2-storage.cjs --password-store=gnome-libsecret --ozone-platform=x11
done
gdbus call --session --dest org.freedesktop.secrets --object-path /org/freedesktop/secrets --method org.freedesktop.Secret.Service.Lock "['/org/freedesktop/secrets/collection/login']"
INFERINT_P2_STORAGE_PHASE=locked "$INFERINT_QA_ELECTRON" scripts/parity/p2-storage.cjs --password-store=gnome-libsecret --ozone-platform=x11
# Re-login equivalent: restart only this lab daemon, then unlock the original
# persisted collection with the same password. Native unlock dialogs stay a
# separate physical-desktop acceptance check.
kill "$daemon"
wait "$daemon" || true
printf '%s' 'P2-synthetic-lab-password' | "$INFERINT_P2_KEYRING_ROOT/usr/bin/gnome-keyring-daemon" --foreground --components=secrets --unlock --control-directory="$GNOME_KEYRING_CONTROL" >> "$INFERINT_P2_STORAGE_DIR/keyring.log" 2>&1 &
daemon=$!
sleep 1
INFERINT_P2_STORAGE_PHASE=reopen "$INFERINT_QA_ELECTRON" scripts/parity/p2-storage.cjs --password-store=gnome-libsecret --ozone-platform=x11
if test "${INFERINT_P2_DESKTOP_CHECK:-0}" = 1; then
 node scripts/parity/p2-desktop.cjs
fi
