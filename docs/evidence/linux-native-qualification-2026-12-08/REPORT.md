# Native Linux qualification — Strix Halo (Ubuntu 24.04)

Updated: 2026-12-08

Bounded engineering evidence from a native AMD Strix Halo (Ryzen AI MAX+ 395, gfx1151,
96 GB unified LPDDR5X) Ubuntu 24.04 host, kernel 7.3.7-zabbly+, runtime source
`b68b18c94b9d45bcae9c158c77e646e345718e13`, app version 0.54.4. This is a
hardware-specific qualification of the shared background core and packaging on
real Linux desktop hardware. It does not change production, does not qualify
physical boot/login, GPU acceptance, AMD UMA inference, or any Windows behavior.

## Method

- Full regression suite run natively with CI-matched toolchain (Node 24.14.0,
  .NET SDK 8.0.428 via `dotnet-install.sh`, `TMPDIR=/tmp`):
  1568 tests — 1546 pass, 0 fail, 22 platform skips. Skip inventory audited
  against `docs/plans/2026-12-04-windows-linux-parity.md` §3: exact match
  (native worker 13, isolated executor 3, native settings process 2, settings
  runtime ownership 2, project batch reader 1, alpha launcher 1).
- Platform release script produced `.deb` and `.tar.gz` natively.
- Isolated keyring lab (extracted `gnome-keyring-daemon` .deb, synthetic
  password, private XDG dirs at 0700): create/reopen/locked/reopen sequence
  passed with ciphertext preserved; never touched a real keyring or profile.
- Headless background-core harnesses (pinned dev Electron binary, real session
  D-Bus): smoke, lock-wait, and second-process takeover all passed. See raw
  receipts in this directory.
- Real GNOME Wayland desktop session (owner-enabled autologin): installed
  `.deb` via dpkg, launched the packaged app on the desktop, verified window
  render and XDG profile creation, orderly shutdown, `dpkg -r` and `dpkg -P`
  removal with user data preserved across the cycle.
- Portal feasibility probe on the real desktop: grant path exercised with an
  owner-clicked dialog (pointer+keyboard devices granted, authorized
  zero-motion, post-close rejection confirmed); deny path exercised with a
  denial-observed result (agent-clicked under owner authorization).
- Read-only discovery probe against a live local llama.cpp server: listener
  endpoint, PID + executable + args resolution, and HTTP `/props`, `/models`,
  `/health` readbacks all resolved natively. The installed app also
  auto-discovered the same server on first launch.
- cgroup v2 delegation confirmed on the user slice (controllers: cpu, memory,
  pids) as supporting evidence for containment work.

## Results by milestone

| Milestone | Native result | Notes |
|---|---|---|
| P0 review gates | Passed | 1546/0/22 native suite; platform gate green |
| P1 packaging/install | Passed | .deb install, desktop launch, shutdown, remove, purge; data preserved |
| P2 protected storage | Passed (lab) | Full keyring sequence in isolated lab; real-desktop unlock dialog interaction remains owner-gated |
| P3 shared background core | Passed (headless) | Smoke + lock-wait + takeover receipts; physical boot/login NOT qualified (owner directive: no reboots on this host) |
| P4 sandbox feasibility | Passed (spike) | bubblewrap feasibility; cgroup delegation present; deeper provider work not implemented |
| P6 portal feasibility | Passed | Owner-clicked grant; owner-authorized agent-clicked deny; revocation whitelist gap found (finding 5) |
| P7 server discovery | Passed (discovery only) | Read-only probe vs live llama.cpp; owned launch/readback/rollback not implemented for Linux |

## Findings worth routing upstream

1. `src/platform.cjs` gpuReadings under-reports unified-memory APUs: on gfx1151
   it surfaces a phantom 2 GiB dedicated VRAM figure and no product name, while
   the real unified pool is up to 48 GB configurable. Headroom/routing logic
   must not treat APU sysfs numbers as dedicated VRAM.
2. Electron `safeStorage` sync APIs (`isEncryptionAvailable`, `encryptString`,
   `decryptString`) emit deprecation warnings on every real run; they are
   removed in Electron 46. Migrate to async variants before the bump.
3. Packaged/renamed Electron binaries silently ignore script-path arguments and
   launch the full app; harnesses must use `node_modules/electron/dist/electron`.
   Worth a loud failure or a doc note.
4. Flaky retry race: first headless smoke run recorded `modelCalls=2`
   (duplicate `/v1/chat/completions`); immediate rerun passed with 1. Suggests a
   portal/client retry can double-fire a generation under some timing.
5. `scripts/parity/portal-feasibility.py` revocation whitelist misses
   `org.freedesktop.DBus.Error.AccessDenied`, which is what
   xdg-desktop-portal-gnome actually returns for post-close motion requests;
   a successful grant+revoke cycle reports `revocation-unverified`.

## Not qualified here (explicit)

- Physical boot/login, power events, or any reboot on this host (owner directive).
- GPU compute acceptance, AMD UMA inference quality, MoE/YaRN/SSD-KV behavior.
- Real-user keyring unlock dialog interaction and executable-trust selection
  (owner-consent actions).
- Ollama and LM Studio server families; owned launch/restart/rollback on Linux
  (P7 implementation gap — the two settings-runtime and two settings-process
  platform skips remain open by design).
- Any production installation; only the preview package (`inferint-core-preview`)
  was installed, and it was removed after testing.

## Raw receipts

Receipts live under `resources/parity/linux-native-qualification-2026-12-08/`:

- `env-manifest.json` — environment record (platform, kernel, toolchains, doesNotProve)
- `p3-headless-smoke.json`, `p3-headless-lock.json`, `p3-headless-takeover.json` — background-core harness receipts
- `p2-keyring-create.json`, `p2-keyring-reopen.json`, `p2-keyring-locked.json` — isolated keyring lab sequence results
- `portal-grant.json`, `portal-deny.json` — portal probe receipts (grant: owner-clicked; deny: owner-authorized agent click)

`skip-audit.md` in this directory records the 22-skip inventory audit vs the parity plan.
