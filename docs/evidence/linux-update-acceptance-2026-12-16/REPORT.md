# Linux desktop-app update acceptance — Strix Halo (Ubuntu 24.04)

Updated: 2026-12-16

Bounded engineering evidence for the **updated** Linux core-preview desktop app
on the native AMD Strix Halo host (Ryzen AI MAX+ 395, gfx1151, 96 GB unified
LPDDR5X), kernel 7.3.7-zabbly+, source `585af4d` (main, 0.54.4), built and
installed 2026-12-16. This supersedes the installed 2026-12-08 build, which
predated 22 commits (expression-sheet workflow, sprite-postprocess frame-order
fix, headless sprite tools, Vulkan sd-cli qualification, MOSS/ROCm 10.3
research). It does not change Windows production and does not qualify physical
boot/login, keyring unlock dialogs, or in-app image generation on Linux.

## What was done

1. **Toolchain re-provision** — the pinned Node 24.14.0 and .NET SDK 10.0.404
   had been pruned from scratch cache; both re-downloaded and SHA-verified by
   `prepare-build-tools.cjs` against `resources/build-toolchain.json` pins.
2. **Release build** — `npm run dist` path (`build-platform-release.cjs`,
   profile `core-preview`, formats deb+tar.gz) from clean current main.
   Worker/supervisor provenance receipts verified by the build script;
   artifact hashes in `build-provenance.json`.
3. **In-place update** — `apt-get install` of the new `.deb` over the
   2026-12-08 install: dpkg upgraded cleanly, update-alternatives
   (`/usr/bin/inferint-core-preview`), desktop entry, icon sizes and all
   triggers processed. Owner profile (`~/.local/share/inferint-core-preview`,
   7.4 MB, Dec 6-8 data) fully preserved.
4. **Live-desktop launch acceptance** — launched via the dependency-checked
   portable launcher on the active GNOME Wayland session (seat0). Full process
   tree observed (sandboxed zygotes, GPU process on `/dev/dri/renderD128`,
   ozone Wayland platform, renderer, network/node services). App journal shows
   `app.open` and three `environment.reconnected` entries auto-discovering the
   local loom-serve lifeline at `127.0.0.1:8084`. Orderly shutdown; lifeline
   unaffected. Only known-benign logs: safeStorage deprecation warnings
   (2026-12-08 finding 2, pending Electron 46 migration) and closing-mode IPC
   races during shutdown.
5. **Remove/reinstall lifecycle** — `dpkg -r` removed app + desktop entry with
   user data intact; reinstall restored everything. Purge (`-P`) not exercised
   (would delete the owner's live profile; purge semantics qualified 2026-12-08
   on the same package/scripts).
6. **Platform gate** — `build-native.cjs --test-fixtures` +
   `ci-platform-gate.cjs` green: **1582 tests, 1560 pass, 0 fail, 22 platform
   skips** (baseline 2026-12-08: 1568/1546/0/22 — +14 tests from post-Dec-08
   commits, identical skip inventory, no drift vs the audited plan mapping).
   `check-platform-parity.cjs`: valid, 24 requirements, 14 workflows,
   `parityComplete: false` (later milestones still required).
7. **GPU acceptance smoke (closes a 2026-12-08 open item)** — the repo
   12-frame avatar recipe on the source-built ROCm/HIP sd-cli
   (`--backend rocm0`) on gfx1151, concurrent with the 53 GB-resident lifeline:
   **12/12 frames in 104.9 s (~7.2 s/frame)**, all outputs 263-279 KB (no
   blank-corruption pattern), frame 0 vision-inspected clean, no GPU resets,
   lifeline healthy before/after. Note: this build rejects `vulkan`/`cuda0`
   backend names; the Dec-08 qualification used a Vulkan (RADV) build that is
   no longer on this host — the ROCm path is what qualifies today.

## Results

| Acceptance item | Result | Receipt |
|---|---|---|
| Pinned toolchain rebuild from current main | Passed | `build-provenance.json` |
| In-place .deb update, profile preserved | Passed | `install-update.json` |
| Live GNOME Wayland launch + auto-discovery + orderly shutdown | Passed | `launch-acceptance.json` |
| Remove with data preservation + reinstall | Passed | `remove-reinstall.json` |
| Platform gate (1582 tests) | Passed (0 fail, 22 known skips) | `gate-results.json` |
| GPU generation acceptance (ROCm backend, co-resident lifeline) | Passed | `gpu-acceptance.json` |
| Environment record | Recorded | `env-manifest.json` |

## Still open for Linux parity (unchanged, explicit)

- Physical boot/login, power events, any reboot (owner directive: no reboots).
- Real-user keyring unlock dialog and executable-trust selection (owner-consent).
- In-app image generation on Linux: the `klein-local` adapter pins the Windows
  runtime (`sd-cli.exe` + PowerShell process watch). The qualified Linux path
  remains the headless `scripts/{avatar,motion,expression}-sheet.cjs` tools;
  an in-app Linux branch needs a pinned Linux runtime archive + adapter work.
- P7 owned launch/restart/rollback on Linux (the 2+2 settings-process/runtime
  skips remain open by design).
- safeStorage async migration before the Electron 46 bump (finding 2).
- GPU headroom/routing must not trust gfx1151 sysfs dedicated-VRAM figures
  (finding 1, re-observed in today's rocm-smi output).