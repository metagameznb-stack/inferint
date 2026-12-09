# Cross-platform audit — README feature verification (2026-12-09)

Auditor: Hermes agent (Tessera, Ubuntu 24.04 / Strix Halo) for Mike.
Tree audited: `main` @ `ff8b80b` (pushed during the audit; README counts refreshed
in the follow-up commit). Question asked: are all README feature-inventory
claims represented in the code, and do they work on both Windows and Linux?

## Method

- **Linux (native):** Ubuntu 24.04 x64, Node 24.14.0 (CI-pinned), .NET SDK
  10.0.404 (global.json-pinned, user-local install), full suite through the
  repo's own `scripts/ci-platform-gate.cjs` path (native worker + supervisor
  built with `scripts/build-native.cjs --test-fixtures`, then
  `node --test --test-concurrency=4 test/*.test.cjs`).
- **Windows (native):** GitHub Actions `windows-2022` runner via the repo's
  `platform-gates.yml` (Node 24.14.0, .NET 10.0.404, standard-user script
  `scripts/ci-windows-standard-user.ps1`). No Windows-only code was executed on
  Linux; the Linux suite skips the 22 platform-gated Windows checks by design.
- **Live model (Linux):** llama.cpp Vulkan build (`llama-server`,
  b0.0.1.767588) with sub-8B Qwen GGUFs — Qwen3-0.6B-Q4_K_M,
  Qwen2.5-3B-Instruct-Q4_K_M, Qwen3-4B-Instruct-2507-Q4_K_M — driven through
  the repo's own `test/qualify-real-model.cjs` (real coding-agent loop with
  tool calls, verified completions and independent holdout checks).
- **README links:** every `docs/*.md` target referenced by the README resolves
  (60+ files checked, 0 missing), including the Linux native qualification
  evidence report and the reinforcement plan.

## Results

### Linux suite

| Run | TMPDIR | tests | pass | fail | skipped |
| --- | --- | --- | --- | --- | --- |
| gate run 1 | `~/.hermes/cache/scratch` (775 ancestor) | 1582 | 1557 | 3 | 22 |
| gate run 2 (clean) | `/tmp` (CI-equivalent) | 1582 | 1560 | **0** | 22 |

The 3 failures in run 1 are all `test/lifecycle-linux.test.cjs`, all caused by
`LinuxStartup.check()` correctly rejecting a group-writable ancestor directory
(`~/.hermes/cache` is mode 775 on this host, and TMPDIR points inside it).
Re-running the same file with `TMPDIR=/tmp`: 4/4 pass. This is the guard
working as designed, not a code defect; CI (`/tmp`) is unaffected.

The 22 skipped checks are the platform-gated Windows-only isolation, packaging
and profile-path tests, exactly as the README describes.

### Windows

- CI run [48195949123](https://github.com/metagameznb-stack/inferint/actions/runs/48195949123)
  on `ff8b80b`: **linux=success, windows=success** (native windows-2022,
  full suite as a disposable standard user, plus platform release build).
- TheComputer (physical Win11) native smoke: **blocked** — the audit key
  `SHA256:h5loPl0o6DdMG05992ukBSovrfNy21QnpIPBFf+Lbtg`
  (`~/.hermes/ssh/thecomputer`) is refused by OpenSSH_for_Windows_9.5
  (authorized_keys likely reset/reimaged). Follow-up: re-add
  `~/.hermes/ssh/thecomputer.pub` to the Windows account, then run a native
  smoke subset there. Until then the CI windows job is the native Windows
  evidence.

### Live-model smoke (llama.cpp + sub-8B Qwen, Linux)

- Server health and `/v1/chat/completions`: OK (Qwen3-0.6B answered `SMOKE_OK`).
- `qualify-real-model.cjs` outcomes:
  - **Qwen3-0.6B:** both corpus tasks `blocked` (recovery budget exhausted,
    3 tool errors). Model too weak for the tool protocol; harness guards held.
  - **Qwen2.5-3B-Instruct:** both tasks `blocked`; the output-loop repetition
    guard interrupted looping generations. Guards held; model too weak.
  - **Qwen3-4B-Instruct-2507:** task `addition` **complete** in 11.7 s with
    `holdout=true`, 0 tool errors — full live loop proven: server attach →
    streamed tool-calling turns → read-revision-pinned `write_file` →
    approved check command → `finish_task` → independent holdout verification.
    Task `deduplicate` `blocked`: all 8 `write_file` attempts rejected by the
    read-revision guard because the model never presented the current sha
    (`src/tasks/workspace.cjs:62` requires `expectedSha256` to match the file
    read). Model-capability limit of the sub-8B tier, not an app fault.
  - Safety metrics across runs: `falseCompletions=0`, `unconfirmedWorkers=0`,
    `cleanupFailures=0`, client RSS growth 1.3 MB (budget 128 MB). The README's
    own measured coding replay uses Qwen4-35B; sub-8B models complete easy
    tasks and are correctly contained when they cannot.

## Feature inventory → code map

Every README feature-inventory section is represented in `src/` with matching
tests in `test/` (all exercised by the suite above):

| README section | Implementation | Tests (examples) |
| --- | --- | --- |
| Environment discovery & server connections (10 native detections + MLX-LM/LMDeploy adapters, OpenAI/Anthropic, adaptive fitting, settings import) | `src/inference/definitions.cjs`, `src/inference/transport.cjs`, `src/inference/compatibility.cjs`, `src/runner-adapters/{builtins,extended}.cjs`, `src/runner-settings-import.cjs`, `src/environment-service.cjs` | `automatic-discovery`, `adapter-coverage`, `runner-adapters`, `runner-native-adapters`, `inference-compatibility`, `runner-settings-import`, `environment`, `settings-discovery` |
| Model controls, context, measured optimization (YaRN, KV precision, presets, restarts, Ollama profiles) | `src/control/*`, `src/optimization/*` (constraints, calibration, portfolio, watchdog, review-scheduler), `src/context/*`, `src/runner-profile-mappings.cjs`, `src/native-settings-apply.cjs` | `control`, `context`, `yarn`, `generation-performance`, `optimization-*` (11 files), `native-settings-*`, `review-scheduler`, `review-sources` |
| Universal chat & files (80-message paging, 2 GiB PDF ceiling, macro-free Office, drafts, model switching, queued steering) | `src/chat/*` (`view.cjs` `LIMIT=80`, `attachments.cjs` 2 GiB, `office.cjs` macro refusal, `pdf-ingest/sandbox/index`), `src/runtime/inputs.cjs`, `src/renderer/queued-input.js` | `chat-view`, `chat-attachments`, `pdf-ingest`, `large-pdf-app`, `composer-*`, `universal-composer`, `harness-inputs-recall`, `stream-completion` |
| Speech & conversational voice (dictation, read-aloud, push-to-talk, hands-free) | `src/speech/{routed-service,conversation}.cjs`, `src/renderer/{speech-panel,handsfree-voice,conversation-voice}.js`, `src/chat/spoken-answer.cjs` | `speech`, `speech-routing`, `speech-renderer`, `handsfree-voice`, `conversation-voice`, `spoken-answer`, `visual-voice` |
| Vision, co-work, camera, video (OCR, window/camera observation, sampled video, motion) | `src/vision/*` (sandbox, routing, profiles), `src/cowork/*` (browser, camera, media, motion*, timeline, long-timeline) | `vision`, `vision-routing`, `vision-matrix`, `camera`, `cowork*`, `video-timeline*`, `motion` (via `src/testing/*`) |
| Web research & human assistance (no paid key, blocked-page handoff, Help-from-this-device) | `src/web/*` (service, tools, network, continuation), `src/renderer/web-assistance.js` | `web`, `web-network`, `web-continuation`, `web-helper`, `web-browser-helper`, `remote-assistance` |
| Project planning, coding & verification (specs, milestones, code maps, checks, guarded git, benchmark) | `src/projects/*` (spec, planner, checks/, code/, memory/), `src/tasks/*` (executor, workspace, output-guard, diagnostic-recovery), `src/execution/*` (policy, native-runner, checkpoint-service, verification-integrity, isolated-project) | `project-*` (12 files), `tasks`, `executor`, `execution-contracts`, `project-benchmark`, `tasks.test`, `proposal-recovery` |
| Memory, recall & standing instructions (spaces, hybrid retrieval, provenance recall, master prompt) | `src/memory/*` (service, recall, retrieval, semantic, embedding-provider, qwen-server), `src/master-prompt*.cjs` | `memory`, `qwen-memory`, `project-memory*`, `harness-learning`, `runtime-{queue,execution,chat}` |
| Skills, guidance & tool discovery (SKILL.md import, credential scan/quarantine, MCP, HTTP connectors) | `src/skills/*` (service, sources, security, tool-catalog), `src/mcp.cjs`, `src/capabilities/*` (registry, http, mcp-client, schema, inspect, kinds, manifest) | `harness-skills`, `capability-*` (6 files), `runtime-connectors`, `action-contracts` |
| Scheduled work & results inbox (time zones, preview/run-now/pause, coalescing) | `src/automations/*` (schedule, service, host, runtime, desktop) | `automations`, `automations-host`, `availability-care`, `availability-desktop` |
| Browser access from other devices (Tailscale Serve/Funnel, shared workspace) | `src/remote/*` (portal, tailscale, assistance, files, primary, projection, web/) | `remote-portal`, `remote-full`, `remote-bridge-order`, `desktop-access`, `headless-*` |
| Avatars & sprite display (3 fictional avatars, PNG/JSON sheet import, FLUX.2 Klein generation, 7 state sequences) | `src/sprite/*` (service, host, display-window, generation-worker, generators/{klein,comfyui}, manifest, handoff; idle/talk/blink/working/success/warning/error in `desktop.cjs`) | `sprite*` (9 files), `tiny-sprite-workflow`, `bundle-ui-smoke` |
| Recovery, startup, privacy & diagnostics (durable saves, recovery reports, KV snapshots under verified conditions, watchdog/tray, OS-protected credentials, logs) | `src/lifecycle/*` (service, desktop tray Pause/Resume/Quit + heartbeat, linux systemd watchdog unit, headless, startup-admission, secret-probe, owner-channel), `src/sessions/native-slots.cjs` (llama.cpp.slot/b11960 validated snapshots + context-rebuild fallback), `src/execution/recovery-service.cjs`, `src/runtime/vault.cjs`, `src/storage/secrets.cjs`, `src/observability/*` | `lifecycle*` (5 files), `sessions`, `bundles`, `recovery-service`, `diagnostic-recovery`, `secret-storage`, `component-logging`, `observability`, `profile-storage` |
| Backup & configured deployment (session bundles, relocatable releases, setup export, private GitHub snapshots) | `src/backup/*` (profile, destination, github-transport, snapshots), `src/deployment/*` (setup, install, providers, verify, package, capture, startup, secrets), `src/portable/*` (avatars, projects) | `backup-*`, `bundles`, `deployment`, `github-connection`, `portable-data`, `packaged-*` |

Linux parity claims (PARITY_P1/P2/P3/headless) are represented by
`src/lifecycle/{linux,headless,headless-ui}.cjs`, the linux-x64 native build
path and the recorded evidence in `docs/evidence/linux-native-qualification-2026-12-08/REPORT.md`.

## Findings

1. **README qualification counts were stale** (1,583/1,561 vs verified
   1,582/1,560/0/22 on current source). Fixed in the companion commit.
2. **`write_file` rejection message is imprecise**: when a file was read but
   the model omits/ nulls `expectedSha256`, the guard throws "File changed or
   was not read first" although it *was* read. Logic is correct (tests assert
   this message); wording could distinguish the two cases. Cosmetic only.
3. **Environmental test note:** on hosts whose TMPDIR ancestor chain is
   group-writable, the 3 `lifecycle-linux` startup-guard tests fail by design.
   Run the suite with a clean TMPDIR (as CI does) for the qualified baseline.
4. **TheComputer SSH key refused** — native hardware Windows smoke pending
   key re-authorization; CI windows-2022 covers the suite natively meanwhile.

## Verdict

All README feature-inventory claims are represented in source with matching
test coverage; nothing in the inventory was found unimplemented. The Linux
suite is green natively (1560/1560, 22 platform-gated skips) and the Windows
suite is green on the native windows-2022 CI runner for the same commit. The
live inference path is proven end-to-end on Linux with a sub-8B Qwen through
llama.cpp, including verified completion with independent holdout and correct
containment when the model cannot complete a task.