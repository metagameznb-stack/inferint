# Machines

Build-ready specification for machine-level ownership, startup, recovery, isolation, desktop co-work, inference control, deployment, and native acceptance in Inferint.

This document is the contract an implementation (human or AI) must satisfy. Existing documents describe current Windows behavior; this document defines the target machine model and the gaps that must be closed.

Related current documents:
- `docs/RECOVERY_AND_STARTUP.md` — Windows supervisor, heartbeat, bounded retries
- `docs/SECURITY.md` — current Electron isolation and credential boundaries
- `docs/COWORK.md` — Windows UI Automation and isolated browser
- `docs/CONFIGURED_DEPLOYMENT.md` — Windows-to-Windows package
- `docs/ARCHITECTURE.md` — durability, capability model, runner schema
- `docs/GITHUB_BACKUP.md` — private snapshot backup

## Risk priorities (must be addressed first)

| Priority | Risk | Why it blocks | Required evidence before shipping the capability |
|----------|------|---------------|--------------------------------------------------|
| 1 | Desktop control | Observation or action outside harness boundary | Stale-observation rejection test + reviewed-action audit log |
| 2 | Isolation (coding / filesystem / Git) | Model or tool escapes workspace | Path-traversal suite + supervised-Git allow-list test |
| 3 | Credentials before login | Pre-login expands secret surface | Explicit pre-login design + credential-unavailable qualification |

## Shared vocabulary

| Term | Definition |
|------|------------|
| Profile | One Inferint data directory. One interactive session owns it at a time. |
| Owned process | Process whose executable path, creation time, and parent relationship are recorded in the ownership ledger and match a reviewed launch. |
| Supervisor | Independent native process (`InferintSupervisor` or platform equivalent) that holds the profile lock and performs recovery. |
| Heartbeat | File written by the harness every 5 s containing PID, creation-time estimate, profile id, and monotonic sequence. |
| Needs review | Terminal state that requires explicit user action before further automatic recovery. |
| Scoped identity | Distinct filesystem/Git identity bound to one coding task or project; recorded in the action log. |
| Stale observation | Desktop observation older than the configured bound or whose window identity has changed. |
| GPU lane | Named, enumerated accelerator (device index + driver identity) with independent resource accounting. |

## File layout (data profile)

```
<data-profile>/
  state.json                          # working conversations, settings, task projections
  runtime/                            # protected runtime state, capability queue, keys
  lifecycle/
    config.json                       # supervision policy (enabled, runners, pins)
    heartbeat.json                    # current harness heartbeat
    monitor-state.json                # retry count, resume token
    status.json                       # monitor state, explanation, launch count
    monitor.lock                      # exclusive supervisor lease
    ownership.json                    # owned process tree ledger
  recovery-report.json                # human-readable recovery evidence
  sessions/
  session-cache/
  diagnostics/
  project-code/                       # coding workspace metadata
  projects/                           # project records
```

All lifecycle files are written atomically (write temp + rename). The supervisor is the only writer of `monitor-state.json`, `status.json`, and `monitor.lock`.

## 1. Startup and recovery

### 1.1 Current Windows behavior (baseline)

- Opt-in current-user Task Scheduler start after sign-in.
- `InferintSupervisor.exe` holds exclusive lock, checks every ~2 s, verifies SHA-256 pins of harness executable, app archive/source entry, and itself.
- Harness writes heartbeat every 5 s. Heartbeat > 30 s is unresponsive evidence; supervisor does not kill a live process or start a duplicate solely on a late heartbeat.
- At most two crash-recovery retries with bounded delay. Exhaustion → Needs review. Ten minutes of continuous healthy operation replenishes the allowance.
- Minimum 512 MiB free RAM required to launch harness.
- Session-end notification holds relaunch 30 s and records a fresh allowance for next sign-in.
- Pause stops future monitor launches only; does not kill harness, runners, or tasks.
- Pre-sign-in / system-service operation is explicitly out of scope.
- A port already occupied is usable for connection but never grants process ownership.
- Reused PID is never sufficient for ownership.

### 1.2 Target supervisor contract

The supervisor is a native executable independent of Electron and of any model.

**Startup sequence**
1. Acquire exclusive lock on `<profile>/lifecycle/monitor.lock`.
2. Load and verify pins from `lifecycle/config.json`.
3. If policy disabled → exit cleanly.
4. Check free RAM ≥ 512 MiB (configurable).
5. If harness not running or heartbeat stale and retries remain → launch harness with verified pins.
6. Enter poll loop (~2 s).

**Heartbeat schema** (`lifecycle/heartbeat.json`)
```json
{
  "profileId": "string",
  "pid": 12345,
  "creationTime": "ISO-8601",
  "sequence": 42,
  "writtenAt": "ISO-8601",
  "version": "0.54.4"
}
```

**Ownership ledger** (`lifecycle/ownership.json`)
```json
{
  "processes": [
    {
      "role": "harness" | "runner" | "capability",
      "pid": 12345,
      "creationTime": "ISO-8601",
      "executablePath": "absolute path",
      "executableSha256": "hex",
      "parentPid": 1000,
      "launchedAt": "ISO-8601",
      "launchId": "uuid"
    }
  ]
}
```

Ownership is established only by a reviewed launch that records the above fields. Discovery of a listening port never creates an ownership record.

**Recovery state machine**

```
Idle
  → Launching (on policy + missing/stale harness)
  → Running (heartbeat fresh)
  → Unresponsive (heartbeat > 30 s)
  → Recovering (retry count < 2)
  → NeedsReview (retries exhausted or pin mismatch or resource failure)
  → Paused (explicit user pause)
```

Transitions:
- Unresponsive → Recovering only if retry count < 2 and pins still valid and RAM sufficient.
- Recovering → Running on fresh heartbeat.
- Any pin mismatch, resource failure, or external policy change → NeedsReview.
- User Resume clears NeedsReview and resets retry count only after explicit confirmation.

**Owned-process cleanup**
- On supervisor shutdown, harness quit, or explicit stop: walk ownership ledger and send graceful stop then force-kill only to processes whose path + creation time still match.
- Never kill a PID that has been reused.
- Never adopt a foreign process.
- Runner cleanup is separate and also bounded (max two retries, recheck port and resources).

**Login startup**
- Registration is an explicit, reviewed operation.
- Before writing the platform startup entry (Task Scheduler, systemd user unit, launchd, etc.):
  - Re-verify current pins.
  - Show planned effects (what will start, under which user, after which event).
  - Preview expires after 5 minutes or on any pin/policy change.
- Failure to register leaves policy disabled.
- Disabling supervision removes only this profile’s startup entry.

### 1.3 Explicitly designed pre-login operation

Pre-login is not the default and is a separate reviewed capability.

Requirements:
- Distinct process identity and logging channel from the interactive session.
- No access to Electron safeStorage or OS credential store until a user session exists, or an explicitly provisioned machine-level secret with its own rotation story.
- No desktop control, no coding workspace, no Git.
- Allowed surface is limited to: health endpoint (loopback), owned-runner keep-alive (if previously reviewed), and writing of diagnostics.
- Qualification must include: power cut during pre-login start, credential store unavailable, failed boot, and transition to interactive session without credential leakage.

If the capability is not implemented, the documentation and UI must state “pre-login operation is not available.”

### 1.4 Acceptance tests

- Power cut during harness start leaves NeedsReview, not a second owner.
- Heartbeat delayed 35 s does not kill a still-running process.
- PID reuse after crash does not cause the supervisor to treat the new process as owned.
- Pin change invalidates pending recovery.
- Pause does not terminate running runners.
- Pre-login (if implemented) cannot read interactive-session credentials.

## 5. Coding security

### 5.1 Threat model addition

Coding tools are an additional attack surface. The model may attempt path traversal, symlink races, or Git commands that mutate remotes or rewrite config.

### 5.2 Linux filesystem protection

Application-level scoping (not a kernel sandbox):

- Every coding task is bound to a workspace root recorded at task start.
- All path operations are resolved and checked against the workspace root before use.
- Reject:
  - Absolute paths outside the workspace.
  - `..` components that escape.
  - Symlinks whose target is outside the workspace.
  - Overwrites of files marked protected (source control metadata, ownership ledger, lifecycle files).
- Residual risk must be documented: a hostile local process can race path changes. Stronger isolation (user namespaces, seccomp, container) is a separate optional capability, not required for the base implementation.

**Scoped identity**
```json
{
  "identityId": "uuid",
  "taskId": "string",
  "projectId": "string",
  "workspaceRoot": "absolute path",
  "createdAt": "ISO-8601",
  "gitAllowList": ["status", "diff", "log", "add", "commit"]
}
```
The identity is written into every coding action log entry.

### 5.3 Supervised Git

Git is an explicit tool, not a free shell.

Allow-list (base):
- `git status`
- `git diff` (with path limits)
- `git log` (bounded)
- `git add` (only paths inside workspace)
- `git commit` (message from user or reviewed template; no `--amend` unless separately allowed)

Forbidden without a separate reviewed capability:
- `push`, `pull`, `fetch` that mutate
- `config` rewrite
- `reset --hard`, `clean -fd`
- force options
- submodule or hook installation

Every invocation records: identityId, exact argv, cwd, exit code, and a truncated stdout/stderr digest.

Private backup (`GITHUB_BACKUP.md`) remains a separate user-initiated flow that never places credentials in model context.

### 5.4 Acceptance tests

- Path traversal (`../../outside`) is rejected.
- Symlink escape is rejected.
- `git push` is rejected by the tool layer.
- Action log contains the scoped identity for every write.
- Two concurrent coding tasks cannot see each other’s workspace roots.

## 6. Local AI runtimes

### 6.1 Resource coordinator

A single admission service in the main process tracks:

- System RAM headroom
- Per-GPU-lane VRAM / compute budget
- Disk budget for model files and caches

Each runtime (speech, vision, embeddings, avatar generation, inference server) declares:

```json
{
  "runtimeId": "string",
  "kind": "speech" | "vision" | "embeddings" | "avatar" | "inference",
  "minRamMiB": 512,
  "minVramMiB": 0,
  "preferredLane": "gpu0" | null,
  "diskMiB": 1024
}
```

Admission fails closed if headroom is insufficient. Failure of one runtime does not release another runtime’s reservation until that runtime explicitly releases or is cleaned up.

### 6.2 Acceptance tests

- Two runtimes that together exceed VRAM are not both admitted.
- Avatar generation uses the same accounting as an inference server.
- A crashed runtime releases its reservation within the cleanup bound.

## 7. Desktop co-work

### 7.1 Current Windows baseline

- UI Automation bound to specific windows; password controls masked.
- Isolated Chromium co-browser (HTTPS only, fresh session, cleared on close).
- Sampled observations (2–30 s intervals, max 10 min session).
- No global keyboard/mouse injection; actions require human review.
- Linux native control not implemented.

### 7.2 Target platform adapters

**Capture**
- Windows: existing UI Automation + PrintWindow.
- Linux Wayland: xdg-desktop-portal ScreenCast (or equivalent), session-scoped.
- Linux X11: explicit X11 capture with visible indicator.
- All capture shows a persistent visible indicator while active.
- No silent or background recording.

**Accessibility / action**
- Actions are always reviewed.
- Observation carries:
  ```json
  {
    "observationId": "uuid",
    "windowId": "platform-specific stable id",
    "processId": 1234,
    "capturedAt": "ISO-8601",
    "bounds": { "x": 0, "y": 0, "w": 100, "h": 100 }
  }
  ```
- Action request must include the observationId. If `now - capturedAt > staleBound` (default 5 s) or windowId has changed, the action is rejected and the user is shown the rejection reason.

**Input permissions**
- Microphone, camera, and input injection are separate permissions tied to the interactive session.
- Revoked on hide, minimize, quit, or explicit user action.
- Co-browser cannot request device permissions.

### 7.3 Acceptance tests

- Action on observation older than stale bound is rejected.
- Window identity change between observation and action is rejected.
- Capture indicator is visible for the entire session.
- Linux portal denial fails closed with a clear message.

## 8. Inference control

### 8.1 Ownership and restart

- Only processes present in the ownership ledger may be restarted or stopped.
- Settings apply follows the existing runner schema: validate → archive → stop owned → launch → health/model verification → commit, with revert on failure.
- Optimization tests (quantization, context length, speculative decoding) run against a staging configuration and do not replace the production configuration until the user accepts the result.

### 8.2 Qualification matrix

Minimum coverage before claiming multi-server support:

| Server       | Dense model | MoE model |
|--------------|-------------|-----------|
| llama.cpp    | required    | required  |
| Strata       | required    | optional  |
| One of vLLM / SGLang / Ollama | required | required |

For each cell: discovery, owned launch, health check, settings rollback, and resource-admission failure must be demonstrated.

### 8.3 Acceptance tests

- Unowned process is never restarted.
- Failed health check after settings apply triggers automatic revert.
- Optimization staging does not alter the production config until accepted.

## 9. Remote access and deployment

### 9.1 Current baseline

- Windows-to-Windows package with hash verification, versioned install, and rollback.
- Credentials and source identities are not transferred.
- No Linux provider or fleet controller.

### 9.2 Target

**Portal / remote browser**
- Explicit reviewed capability.
- Isolated session; destination provisions its own credentials.
- No automatic re-authentication using source credentials.

**Backup**
- Follows `GITHUB_BACKUP.md` rules: no credentials, no conversations unless explicitly selected, checksum verification, private repo only.

**Reproduction**
- Same-OS: hash-verified binaries and configuration.
- Cross-OS: requires platform adapter; resource re-validation on destination; GPU topology differences must be surfaced, not silently ignored.

### 9.3 Acceptance tests

- Export package contains no credential material.
- Restore on clean machine produces a working harness without manual path fixes (same OS).
- Cross-OS restore either succeeds with re-validation or fails with an explicit unsupported message.

## 10. Native acceptance

### 10.1 Packaged application

- Install creates versioned user directories.
- Uninstall removes startup entries created by Inferint unless the user chooses to retain data.
- Upgrade preserves previous version for rollback.
- Code signing where the platform supports it (Windows Authenticode, Linux equivalent when available).

### 10.2 Physical devices and GPU lanes

- GPU lanes are enumerated at startup and on device-change events.
- Each lane has a stable name (`gpu0`, `gpu1`, …) plus driver identity.
- Device removal mid-inference is detected; the affected runtime is marked failed and its reservation released.
- USB cameras and other devices used by co-work or vision are permissioned explicitly and re-checked before use.

### 10.3 Failure / recovery qualification suite

Must be executed on real hardware (not only simulated):

- Power cut during harness start.
- Supervisor heartbeat timeout while harness is actually dead.
- Disk full during model load.
- GPU disappearance mid-inference.
- Credential store unavailable at interactive login.
- Stale observation action (must be rejected).
- Path traversal in coding workspace (must be rejected).
- Pin mismatch after binary update (must force NeedsReview).

Each test records: initial state, injected failure, observed final state, and whether it matches the required outcome (NeedsReview, clean reject, or successful bounded recovery).

## Implementation notes for an AI

1. Start with the ownership ledger and supervisor state machine; they are the foundation for every other section.
2. Do not implement pre-login until sections 1.2, 5, and 7 have passing acceptance tests.
3. Keep all new lifecycle files under `<profile>/lifecycle/` and make the supervisor the sole writer of monitor state.
4. Every new capability must declare its resource requirements and be admitted through the coordinator in section 6.
5. Desktop actions must carry and validate an observationId; there is no “current screen” shortcut.
6. Git and filesystem tools must resolve and check paths before any syscall that could be affected by a symlink race.
7. Add qualification evidence under `docs/qualification-machines/` as Markdown summaries; keep raw logs local.
8. Update `DOCUMENTATION_MAP.md` and add cross-links from `RECOVERY_AND_STARTUP.md` and `SECURITY.md` when the corresponding sections are implemented.

## Open implementation choices (decide before coding)

- Stale-observation bound: 5 s default, user-configurable?
- Pre-login secret story: machine key in OS keyring vs no secrets at all?
- Linux isolation baseline: application scoping only, or require bubblewrap/user-namespace from day one?
- GPU lane naming on mixed NVIDIA/AMD: by PCI address or by enumeration order?

Record the chosen answers in `docs/decisions/` before implementing the corresponding section.
