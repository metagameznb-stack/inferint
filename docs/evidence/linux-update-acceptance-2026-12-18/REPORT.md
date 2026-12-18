# Linux desktop-app update acceptance — Strix Halo (Ubuntu 24.04)

Updated: 2026-12-18

Bounded engineering evidence for the **updated** Linux core-preview desktop app
on the native AMD Strix Halo host (Ryzen AI MAX+ 395, gfx1151, 96 GB unified
LPDDR5X), kernel 7.3.7-zabbly+, source `aaa3e90` (main, 0.54.4), built and
installed 2026-12-18. This supersedes the installed 2026-12-16 build (source
`585af4d`), which predates 22 commits: the secrets vault + data-leakage
hardening pass, runtime memory budget, Linux adapter parity M1–M6c, the theme
system, workspace features (conversation sorting / projects / artifact
registry), `cap_ui_help`, the credential-state UI pass, and the conditional
web-research skill. It does not change Windows production and does not qualify
physical boot/login, keyring unlock dialogs, or in-app generation/mic on a real
desktop session (owner-attended, still open since 2026-12-16).

## What was done

1. **Release build** — `build-platform-release.cjs` (profile `core-preview`,
   formats deb+tar.gz) from clean current main on the pinned toolchain
   (node 24.14.0, .NET SDK 10.0.404, Electron 45.0.0). Worker/supervisor
   provenance receipts emitted by the build; artifact hashes recorded in
   `build-provenance.json`. The packaged asar was marker-checked to contain the
   new code (theme/chameleon, `cap_ui_help`, wallpaper backend).
2. **In-place update** — `apt-get install` of the new `.deb` over the
   2026-12-16 install: dpkg unpacked over cleanly, update-alternatives,
   desktop entry and all triggers (desktop-file-utils, icon theme, gnome-menus,
   bamfdaemon) processed. Owner profile
   (`~/.local/share/inferint-core-preview`, 7.8 MB) fully preserved.
3. **Live-desktop launch acceptance** — launched via the dependency-checked
   portable launcher on the active GNOME Wayland session (seat0 tty2). Full
   process tree observed: sandboxed zygotes (no `--no-sandbox` injected),
   GPU process on `/dev/dri/renderD128` with `ozone-platform=wayland`,
   renderer on the new asar, network/node/audio services. App journal shows
   `app.open` and three `environment.reconnected` entries auto-discovering the
   local loom-serve lifeline at `127.0.0.1:8084`. Orderly shutdown (only the
   documented benign closing-mode IPC races); lifeline LISTEN and healthy
   before/after; zero stray processes.
4. **Platform gate** — `build-native.cjs --test-fixtures` +
   `ci-platform-gate.cjs` green: **1655 tests, 1633 pass, 0 fail, 0 cancelled,
   22 platform skips** (baseline 2026-12-16: 1582/1560/0/22 — +73 tests from
   the 22 commits since that build, identical skip inventory, no drift).
   `check-platform-parity.cjs`: valid, 24 requirements, 14 workflows,
   `parityComplete: false` (later milestones still required).

## Not re-run (deliberate, with reasons)

- **GPU acceptance smoke** — this update contains zero media-adapter or ROCm
  code changes (renderer/main-process features only). The 2026-12-16 12/12
  frame ROCm acceptance on gfx1151 remains the standing GPU qualification;
  re-running it would burn shared-GPU time for no new information.
- **Remove/reinstall lifecycle** — package structure, scripts and maintainer
  paths are unchanged from the 2026-12-16 package that passed the
  remove/reinstall cycle; an in-place unpack-over is the update path actually
  exercised here. Purge remains forbidden as part of acceptance (owner profile).

## Results

| Acceptance item | Result | Receipt |
|---|---|---|
| Pinned toolchain rebuild from current main (`aaa3e90`) | Passed | `build-provenance.json` |
| In-place .deb update over Dec-16 install, profile preserved | Passed | `install-update.json` |
| Live GNOME Wayland launch + auto-discovery + orderly shutdown | Passed | `launch-acceptance.json` |
| Platform gate (1633/0/0/22) + parity checker | Passed | `gate-results.json` |
| Environment manifest (host, toolchain, display, lifeline) | Recorded | `env-manifest.json` |
| GPU smoke / remove-reinstall | Not re-run (see above) | — |

## Still open (carried from 2026-12-16, unchanged)

- Physical boot/login acceptance (owner no-reboot directive).
- Keyring unlock dialogs (owner consent).
- In-app GUI generation / mic qualification on a real desktop session (M5
  owner-attended step).
- P7 owned launch on Linux.