# Inferint Linux parity implementation plan

21 December 2026 · Base e0f1e78 plus the local Linux audit changes · Proposed work

## Release decision

Keep Core Preview available. Build a separate full Linux candidate and qualify it on Ubuntu 24.04 x64 GNOME Wayland using a fresh account. The installed preview passed a desktop smoke test through X11. That proves launch, renderer isolation and profile writes. It does not prove native Wayland control or model availability. Compare the candidate with the same source revision on Windows x64. Preserve the existing Windows installer, protocol and data formats.

This is the execution companion to the [P0–P9 plan](2026-12-04-windows-linux-parity.md) and [adapter plan](2026-12-16-linux-adapter-parity.md). Use the [24 requirements and 14 workflows](../../resources/parity/requirements.json) as the acceptance contract. The [local audit](../../resources/parity/linux-audit-2026-12-21.json) records the actual installed build. A test marked unknown means evidence is missing. A skipped Windows check requires a Linux counterpart or a documented OS-specific reason.

## What to implement first

Start with work package 1 and the isolated-worker prototype in 2. Prove a clean machine can load one verified native helper and an isolated task can edit a disposable project safely. These two results determine the packaging and permission design used by the remaining work. Start measuring runner support in 4 in parallel. Do not wait for the full asset download to test process ownership.

| Package | Depends on | Main deliverable | Requirement coverage |
|---|---|---|---|
| 1. Release and profile foundation | Existing P0–P3 | Clean install and verified helper manifest | PAR-006, PAR-007, PAR-008 |
| 2. Coding and identity | 1 for packaged tests | Isolated workspaces and revocable accounts | PAR-001, PAR-002, PAR-003, PAR-004 |
| 3. Media and memory | 1 | Same default models, device workflows and protected recall | PAR-009, PAR-010, PAR-011, PAR-012, PAR-013, PAR-014, PAR-015 |
| 4. Runner control and optimization | 1 for packaged tests | Verified changes and safe rollback | PAR-019, PAR-020 |
| 5. Desktop and browser | 1, 3 for capture | Native consent and selected-window actions | PAR-016, PAR-017, PAR-018 |
| 6. Background and remote operation | 1, then 3 and 5 for handoff | Recovery, mobile access and maintenance | PAR-005, PAR-023, PAR-024 |
| 7. Deployment and recovery | 1 for schema, 2–6 for completeness | Linux setup, cross-OS transfer and restore | PAR-021, PAR-022 |
| 8. Release qualification | 1–7 | Independent Windows and Linux results | All 24 |

## 1. Ship a reproducible full installation

**Finding.** `scripts/release/platform.cjs` explicitly rejects Linux full-assets. The preview unpacks the command worker and supervisor. Other binaries present inside an archive do not establish that the OS can execute them. The December 16 adapter receipts came from staged assets.

1. Extend `scripts/build-platform-release.cjs`, `scripts/release/platform.cjs` and `src/native/artifacts.cjs` with a target-specific inventory of helpers, loaders, shared libraries, models, notices, permissions and hashes. Use explicit file lists. Build from a clean tree without developer caches. Stage executables outside ASAR, verify architecture and executable bits, and test the packaged paths.
2. Keep shared model weights and engine revisions pinned. Provide a verified offline bundle and a resumable installer for distributable assets. For restricted assets, require the authorized source and show exactly what is missing. Block full qualification until required assets resolve. Retain preview as a separate profile.
3. Exercise XDG paths, profile selection, terminal and desktop launchers, keyring lock/unlock, migration, low disk, interrupted installation and rollback. Keep secrets out of plaintext fallback storage. Record commit, local diff digest, toolchain, package and resource hashes so equal version strings cannot hide stale builds.

**Exit.** Fresh unprivileged users reach first chat from the Debian and portable builds without repository files, development paths or sandbox overrides. A missing or modified helper is rejected before launch with an actionable repair option.

## 2. Match Windows isolated coding and scoped accounts

**Finding.** Linux already supervises Git and commands using systemd and cgroups. `src/tasks/workspace.cjs` still selects Windows native file operations and blocks AppContainer and scoped-account use on Linux. Resource limits alone leave host file and network access unresolved.

1. Define shared capabilities for scoped files, network denial, isolated processes and separate identity in `src/execution/policy.cjs`. Preserve Windows policy decoding. Bind approvals to the selected project, identity, executable digest, dependencies, environment and policy revision. Show unavailable capabilities before approval.
2. Extend `src/native/WorkerLinux.cs` with directory-handle-relative file operations and transactional write receipts. Reject traversal, linked or replaced targets and writes outside approved roots. Protect verification commands and keep Git hooks, filters and skill execution inside the same policy.
3. Prototype a Linux isolation provider using a private mount view, separate network namespace, explicit read-only tools, writable project staging, clean descriptors and the existing cgroup limits. Validate against the target desktop security policy. If the host cannot enforce a requested boundary, refuse the task. Never retry as the unrestricted user.
4. Add narrowly authorized provisioning for a dedicated UID in `src/execution/account-manager.cjs`. Require native confirmation for grants, support inspection and revocation, reconcile active work before removal, and remove only owned resources. Keep the Electron UI unprivileged.

**Exit.** Port each relevant Windows-only check to the Linux provider. Test a real build, review, apply and undo plus denied host access, denied network, changed binaries, concurrent file replacement, inherited descriptors, controller death, timeouts and uncertain writes. Confirm descendants are gone and uncertain mutations require review.

## 3. Finish media, avatars and memory

**Finding.** The December 16 records under `resources/parity/linux-*` cover speech M1/M2, Klein M3 on ROCm, vision M4 and Qwen CPU memory M6a. Reuse these results as component baselines. The current Qwen server explicitly limits GPU mode to Windows. A working image-generation backend does not qualify an embedding backend.

1. Run the existing speech and vision staging scripts against shipped resources. Connect the .NET 10 hosts to supervised interactive transport. Verify voice selection, sample playback, transcription, VAD, interruption, OCR, visual answers and cancellation. Match Windows weights, quantization, wire formats and fixture quality.
2. Exercise microphone, camera, motion, video and audio in Electron. Preserve timestamps, source attribution and resource budgets. Stop on revocation, device loss, session lock or client handoff. Require two automatic voice turns and interruption without duplicate capture.
3. Validate static, reference and generated avatars in all three display modes. Exercise successful and cancelled Klein jobs and restore the original model and context after unloading conflicting resources.
4. In `src/memory/qwen-server.cjs` select runtime manifests by OS, architecture and backend. Qualify the local AMD GPU first, then other supported Windows GPU families on matching Linux hardware. Verify every library, pooling, vector dimensions, ranking, memory pressure and CPU/GPU agreement. Make CPU selection explicit when GPU is unavailable. Test encrypted recall after restart, stale sources, missing keys and cross-project separation.

**Exit.** Repeat the staged fixtures on a cache-free installed candidate, then record attended device tests. Keep the same thread, model identity and evidence through cancellation, restart and handoff.

## 4. Complete runner controls and optimization

**Finding.** [llama.cpp](../evidence/r01-llama-linux-2026-12-19.md), [Ollama](../evidence/r02-ollama-linux-2026-12-19.md) and [LM Studio](../evidence/r03-lmstudio-linux-2026-12-19.md) have Linux routing or control evidence. Local calibration now fingerprints Linux shared libraries. `src/optimization/portfolio-policy.cjs` still requires Windows and `portfolio-native.cjs` still calls PowerShell and scans DLLs.

1. Move process discovery behind `src/platform.cjs`. Resolve Linux listener, parent chain, UID, executable, argument vector, boot identity and process start ticks. Revalidate immediately before mutation. Test PID reuse, ambiguous workers, wrappers, redacted arguments and externally managed servers.
2. Share dependency collection across calibration and portfolio. Include versioned shared objects and backend subdirectories. Resolve approved runtime links during staging to verified regular files. Reject unknown dependencies and invalidate cached results on driver, model, runtime or device changes.
3. Replace the platform condition with provider capabilities only after readback and rollback tests pass. Keep the existing dedicated-GPU constraints until an independent unified-memory policy accounts for shared RAM and VRAM without double counting. Verify the local Strix Halo machine separately from discrete GPUs.
4. Run three shared servers against three pinned models including dense and MoE on both OSes. Measure time to first token, prefill, decode, usable context, peak memory and quality. Exercise supported KV, offload, batch, threads and speculative options. Qualify Strata separately. Track each control as observed, writable, applied and verified.

**Exit.** A controlled failed start restores the previous working profile. Never stop an unrelated server. Demonstrate incremental admission under pressure without host OOM. Publish unsupported combinations and their reasons. Do not infer engine support from an editable field.

## 5. Complete native desktop and browser workflows

**Finding.** The M6c probe verified X11 EWMH discovery, AT-SPI, capture, click, type, masking and stale-observation rejection. `src/cowork/pc.cjs` reports availability by OS. A Wayland session hosting an X11 window does not prove control of a native Wayland application.

1. Add separate session probes in `src/native/DesktopHost.Linux.cs` and the co-work adapter. Use desktop portals for explicit screen and input grants, PipeWire for the selected stream and AT-SPI for accessible controls. Retain the X11 path for qualified targets. Expose observe-only mode if a grant cannot be bound to the requested target.
2. Bind observations to grant, window, focus, scale and monitor geometry. Reject stale actions, mask protected fields and terminate control on revoke, lock, target loss or session change. Test native Wayland and XWayland separately, including mixed-DPI displays.
3. Verify notification activation opens the correct profile and conversation. Provide Stop and Quit without a tray. Exercise browser assistance with human handoff, expired sessions, budget preservation and evidence validation before resuming research.

**Exit.** An attended test succeeds on the selected application and cannot act on a second target after a focus change. Record grant, denial, revocation and recovery on each display backend.

## 6. Prove startup, remote access and maintenance

1. Retain the existing Linux user service, watchdog and protected-storage gate in `src/lifecycle`. Test cold boot, login, logout, locked keyring, unlock, desktop takeover and crashes of the UI, core, worker and runner. Distinguish a running monitor from a usable chat service. Preserve exactly one owner and reconcile uncertain actions without replay.
2. Test `src/remote/tailscale.cjs` against an existing installation and a clean setup. Track only Inferint-owned routes and settings. Verify authenticated HTTPS, device revocation, scoped files, reconnect and explicit takeover on iOS Safari and Android Chrome. Keep model administration desktop-only.
3. Verify scheduled work respects permissions, resource budgets, cancellation and sleep/resume. Exercise repair and uninstall with unrelated services present. Preserve user data and remove only owned startup and network registrations.

**Exit.** Record a real reboot and mobile reconnect in a disposable environment. Confirm locked storage stays closed, revoked devices lose access and no duplicate processes or scheduled writes survive recovery.

## 7. Implement configured deployment and restoration

**Finding.** `src/deployment/capture.cjs` labels exports win32, `contract.cjs` accepts only Windows, and package, launch, verification and runner adapters depend on Windows executable names. First-run Linux setup does not implement configured export.

1. Version the manifest with separate source and target OS/architecture, logical component IDs, executable modes, dependencies, hashes, required versus optional assets and target-specific launch recipes. Continue reading legacy Windows manifests as Windows artifacts. Reject incompatible binaries before writing.
2. Add Linux capture, bootstrap, verification and launcher support in `src/deployment`. Implement native recipes for llama.cpp, Ollama, LM Studio and Strata. Resolve pinned target artifacts online with approval or from an offline bundle. Rebuild Python environments on the destination. Check case collisions, loader dependencies, disk, ports and memory before staging.
3. Transfer prompts, workflows, projects, skills, conversations, avatars and authorized memory. Generate fresh machine identity, rebind secrets and grants, and enroll remote access separately. Reuse KV only with proven model, runtime and ABI compatibility. Otherwise rebuild context and disclose it.
4. Stage into a new release directory, verify first chat and required components, then switch atomically. Preserve the last working release. Test cancellation, corrupted archives, failed health checks and interrupted updates.

**Exit.** Reproduce one reviewed setup on five isolated Linux destinations. Separately test Windows-to-Linux, Linux-to-Windows and Windows-to-Windows regression. Produce a per-component report showing restored, rebound, rebuilt, missing and blocked items. Any missing required item prevents success.

## 8. Verify the release and keep parity measurable

Use `.github/workflows/platform-gates.yml` and `scripts/ci-platform-gate.cjs` on both OSes. Extend existing tests and the parity inventory. Keep native device and reboot evidence separate from hosted CI. Record each candidate hash, OS, display backend, hardware, model and runtime pins, test command, expected result, actual result and redacted receipt. Mark untested combinations unknown. Require a repeatable Windows baseline before claiming equal output or speed.

| Acceptance workflow | Required proof |
|---|---|
| install-chat | Fresh account, no developer cache, complete first reply |
| discover-optimize-apply | Measured configuration, readback and failed-start rollback |
| composer-routing | Every supported input reaches the intended service and thread |
| hands-free-voice | Two turns, selected voice, interruption and single capture owner |
| coding-review | Isolated edit, verification, review, apply and undo |
| memory-restart | Encrypted scoped recall after restart, denied foreign scope |
| desktop-actions | Fresh selected-target action and immediate revocation |
| avatar-handoff | Generation or cancellation restores model and context |
| crash-recovery | One owner after failure, no replay of uncertain effects |
| boot-remote | Real reboot, protected unlock and authenticated reconnect |
| web-assistance | Human handoff resumes the original task with its remaining budget |
| portal-takeover | Mobile files and chat survive reconnect and authorized takeover |
| five-destinations | Five independently verified installations with fresh identities |
| upgrade-repair-remove | Interrupted upgrade, rollback, repair and clean removal |

Run the seven contract workloads on comparable hardware. Agree quality and performance tolerances before collecting candidate results. Keep functional correctness, quality and performance results separate. Block promotion on failed required workflows, unverified permissions, lost data, silent model changes or missing rollback. Restrict claims to tested OS, display and hardware combinations.

**First review checkpoint.** Demonstrate a clean full-candidate helper launch, a denied isolated-task host read, and read-only Linux runner discovery with stable process identity. Use these results to resolve packaging, OS policy and hardware blockers before expanding the release matrix.
