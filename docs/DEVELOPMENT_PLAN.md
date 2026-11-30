# Inferint development plan

2026-11-30 adaptive compatibility increment: source candidate 0.48.0 adds included
adapter selection, offline OpenAI/Anthropic behavioral fitting and optional
source-grounded local-model proposals. Accepted data definitions are persisted and
used by chat; native ownership/version gates remain separate. See the
[guide](ADAPTIVE_INFERENCE_ADAPTERS.md) and [architecture](plans/2026-11-30-adaptive-inference-adapters.md).
Production remains 0.40.0.

2026-11-30 coverage increment: source candidate 0.47.0 expands catalogs and complex
validation, adds three detected and two declared launch families, and introduces
reviewed full launch-array restart for owned generic/core servers. Research covers
16 families, including native reload alternatives. Broader native controllers,
effect verification and native Linux/macOS qualification remain open. Production
remains 0.40.0. See [research and implemented scope](INFERENCE_SERVER_COVERAGE.md).

2026-11-30 native-apply increment: source candidate 0.46.0 connects saved native
drafts to mapped request presets, managed startup/config/environment transactions
and separate Ollama model profiles. Individual effect verification and broader
catalog coverage remain separate. Production remains 0.40.0. See the
[guide](NATIVE_SETTINGS_APPLY.md) and [qualification](qualification-0.46.0/REPORT.md).

2026-11-29 Strata/Ollama increment: the 0.45.0 source candidate adds pinned
Strata flag/config and Ollama request/model catalogs to the shared adapter system.
Validation and staging coverage expand; existing native control authority does
not change. Production remains 0.40.0. See the
[qualification](qualification-0.45.0/REPORT.md) and
[maintenance guide](ADAPTER_MAINTENANCE.md).

2026-11-29 adapter-maintenance increment: the 0.44.0 source candidate imports
pinned upstream setting catalogs and migrates core shared server consumers to
adapter-owned contracts. Native protocol/qualification and resident media/embedding
exceptions remain explicit. Production is still 0.40.0. See the
[architecture and outcome](plans/2026-11-29-adapter-maintenance.md).

2026-11-29 source increment: the 0.43.0 candidate implements an editable global
master prompt with history, rollback and backup/deployment portability. Backend
and simulated-service source-app checks now cover the feature; production remains
0.40.0. This supersedes
the older statements below that the configurable prompt is unimplemented, without
claiming acceptance. See [the guide](MASTER_PROMPT.md).

2026-11-28 current status: production is **0.38.0**, with configured deployment
and native backend reproduction within the [documented coverage](CONFIGURED_DEPLOYMENT.md).
The **0.40.0 candidate** completes recovery reporting/reconciliation and adds
opt-in Windows after-sign-in supervision with separately approved runner startup.
956 backend checks, real desktop/runtime recovery/startup UI, native process/task,
web-regression and candidate integrity/startup checks pass. Complete user/feature/
developer documentation and annotated core flows are included. See
[current evidence](qualification-0.40.0/REPORT.md),
[design](plans/2026-11-28-crash-recovery.md) and [the user guide](USER_GUIDE.md).
Pre-sign-in headless service, real reboot/power-cut and native Linux acceptance
remain open. Selected-page browser continuation from 0.39.0 is retained; live
browser/site qualification remains open. Dated entries below retain their
historical scope; use the current tracker for release state.

2026-11-27 configured-deployment implementation: the separate **0.37.0 candidate** now includes a Windows export/setup flow, local llama.cpp and owned Ollama providers, streamed/hash-verified payloads, destination planning, fresh identities and credentials, native verification, restart, retry and rollback. [Usage and current limits](CONFIGURED_DEPLOYMENT.md); [qualification evidence](qualification-0.37.0/deployment-qualification.json). The 0.36.0 production launcher is retained. Full cross-PC and additional-provider acceptance remains open.

2026-11-27 reconciliation: **0.36.0** passed Windows qualification and the workspace
launchers were promoted; its first production launch is pending. The historical assessment below describes the
original baseline, not today's feature inventory. See [the current acceptance
tracker](milestones.json), [execution evidence](EXECUTION_STATUS.md), and the
[accepted Windows release convergence plan](plans/2026-11-27-release-convergence.md).
No stage has full Windows-and-Linux acceptance. Current source includes modular
server attachment/staging, selected native controls and bounded optimization,
universal Chat/Coding inputs, local speech/vision, hybrid memory, and durable
conversation restore/export. Full configured-deployment portability, a configurable
master prompt, general adapter-only consumers and native Linux remain open.
Earlier statements that all optimization measurement workers are unimplemented
are superseded by the 2026-11-24–27 portfolio evidence. The retained reference DOCX
is corrupt; use this maintained plan for the working acceptance mapping.

2026-11-27 owner clarification: deployment export must produce a reusable installer
for the complete connected setup: runners, models, dependencies, workflows/skills
and settings. One package must install onto multiple employee/client-office PCs,
resolve destination hardware/paths/accounts, and verify the resulting workflows.
The [configured-deployment installer requirement](specs/2026-11-27-configured-deployment-installer.md)
defines capture completeness, package contents, installation, private-data choices
and multi-destination acceptance. Implementation is pending.

2026-11-18 corroboration extension: [source-aware local model review](MODEL_CORROBORATION.md) joins authorized evidence classes and provides a separately labeled supports/challenges/insufficient signal. Source references, gaps and model/check provenance remain inspectable and durable without duplicating private excerpts in diagnostic logs. Empirical qualification and shared safety gates retain final authority; no model-driven apply or invented validation is permitted.

2026-11-17 scheduling extension: [recurring idle evidence reviews](SCHEDULED_REVIEWS.md) replace the short-lived polling review loop with a configurable durable job. Default cadence is 15 minutes while the application runs, with exclusive leases, restart catch-up, target rotation, history and optional validated staging. It neither applies changes nor launches benchmarks/models. An operating-system service/task for running while InferInt is closed remains outside this increment.

2026-11-17 observability extension: [durable activity evidence](OBSERVABILITY.md) is now the source foundation for incremental configuration inference. Model/embedding requests, resource snapshots, telemetry, audit/runtime transitions and exposed engine allocations are linked to durable identities. Suggestions retain their evidence and validation state; qualified single-lever records may stage through fresh constraints without automatic application. Real benchmark/quality/stability workers remain open.

2026-11-17 extension: the owner's hardware-aware optimization specification adds a shared constraint foundation before automated tuning. The [P0 source implementation and limits](HARDWARE_OPTIMIZATION.md) and [acceptance mapping](specs/2026-11-17-hardware-optimization.md) are now recorded. P1 controlled benchmarks, allocation/quality/stability qualification and one-click optimization remain open. This extends the platform direction below; it does not certify additional operating systems or mark existing stages accepted.

Updated 2026-10-28. This plan folds the supplied six-stage specification into Inferint 0.3.0. The source document is retained unchanged in `reference/universal_local_ai_harness_6_stage_spec.docx`. Its implementation protocol is recorded here as project requirements, not treated as authority to execute commands, download services, or change the running installation.

## Platform direction

Development stays on Windows, as clarified by the owner after supplying the specification. The product targets Windows and Linux using a shared core and frontend, platform-specific adapters, and separate distribution packages. Ubuntu on Strix Halo is a Linux hardware reference, not the required development machine or a universal Linux assumption. The document's Linux-first implementation ordering is superseded by this clarification. macOS and additional CPU architectures are outside the initial acceptance target.

The current Electron desktop shell can be retained. Extract service contracts from Electron IPC so runner control, tools, logs, and context management can operate independently of the frontend. Choosing the service transport, packaging, and service identity mechanism requires a reviewed decision before implementation. Use native Linux CI, a Linux VM, or a real Linux machine for Linux-specific verification; a Windows build alone cannot prove Linux process permissions or GPU behavior. No VM, WSL, Docker, cloud service, or paid dependency is installed by this planning update.

## Shared architectural requirements

- One common OpenAI-compatible chat client; runner-specific mappings should be declarative where practical.
- Atomic capability operations: discover, read, validate, write, apply, verify, and restart-required reporting. Render controls from predefined toggle, choice, number, slider, and text/status widgets, grouped by capability.
- Keep requested configuration, observed runtime state, and independently verified behavior distinct. Existing inferred defaults and user overrides remain useful provenance, not proof of active settings.
- The baseline dashboard and configuration flows must work without an LLM generating UI or code.
- Local-first, zero unexpected paid-service usage; no silent downloads, permissions, dependencies, or code changes. Define a low-privilege service identity and scoped workspace for each platform before deployment.
- Begin with one approved runner per machine. Discovery does not itself grant process ownership; management needs captured evidence and explicit confirmation.
- Archive changes, maintain a known-good state, and expose logs from Stage 1. A verified configuration is not proof of semantic model quality or exact loaded weights.
- Keep memory, extension-specific workarounds, and operational audit logs as separate stores and policies.

## Historical 0.3.0 implementation assessment

No stage is fully accepted across target platforms yet. Inferint 0.3.0 implements the Stage 1 Windows workflow; 37 automated tests and native Electron fixture checks are recorded in `STAGE1.md`. Real loaded llama.cpp on Windows is now validated; native Linux acceptance remains pending. Earlier 0.2.0 results in `VALIDATION.md` are historical evidence.

| Stage | Existing foundation | Remaining gate |
|---|---|---|
| 1 | Explicit discovery/confirmation, process/config evidence, independent telemetry, Prompt/Dashboard baseline, persisted profile and reconnect; Windows fixture validation | Native Linux acceptance; optional authenticated first-run onboarding |
| 2 | Curated setting schemas, typed controls, private Strata config, owned restart/verify/rollback | Reusable atomic registry, Linux ownership/control, external reconciliation, verified behavior state |
| 3 | Scoped text-file creation, existing web MCP connector, bounded tool loops | Portable permissioned tool contracts, uploads/explorer, sandbox, preview, artifact attachments, plugin isolation |
| 4 | Chat persistence, archived compaction, separate action logs | Real token budgets, notes/retrieval, calibration, richer session operations and workaround-memory policies |
| 5 | Unknown flags are preserved read-only | Deterministic capability scan, hidden extended dashboard, evidence-backed proposals, approval/verification and compatibility profiles |
| 6 | Partial-output restore, owned-process crash retries, installer prototype | Two-retry recovery policy, model-free supervisor, pause, service startup, scheduler, backups and cross-platform release tests |

## Stage 1 Discovery read-only dashboard and chat

Deliver a model-independent first-run path: central **Discover environment** button; on failure show **Failed to find model**, request the model runner's port, and retry. Capture accessible endpoint, owning process, executable/arguments, model path, config sources, runner/version, port and model identity. Mark inaccessible metadata unknown instead of inferring it from an API.

Inventory CPU, RAM, GPUs, GPU memory, drivers and relevant OS capabilities. Refresh supported CPU/RAM/GPU/VRAM metrics and explicitly mark missing or stale readings. After the owner confirms the captured profile, show two baseline pages: **Prompt** and **Dashboard**. Existing advanced functionality must be preserved during migration but moved out of the baseline surface through a reviewed UX change.

Acceptance:
- [x] Cold-start discovery of an already running llama.cpp server, including manual-port fallback (Windows, real Qwen3.5-4B).
- [x] Basic send/receive works without model-written UI or configuration (Windows API fixture).
- [x] Observed flags and unknown process metadata are represented accurately (Windows native + denied-access/Linux fixtures).
- [x] Monitoring refreshes; unavailable providers degrade gracefully (Windows CPU/RAM/NVIDIA + unavailable-provider fixtures).
- [x] Confirmed machine profile persists; restarting Inferint reconnects without launching a duplicate runner (Windows fixture).

## Stage 2 Bidirectional runner management

Promote the 0.2.0 schema into reusable atomic capabilities with generic controls and automatic grouping. First demonstrate context length and one additional safe parameter. Expose pending, applied, rejected, and unverifiable outcomes, separately from requested values. Poll or reconcile outside changes and external runner restarts; do not assume hot reload. Managed operations require approved launch ownership, safe interruption handling, and rollback to known-good command/config.

Acceptance:
- [ ] Contract → service → tests → API → widget slice for two settings.
- [ ] Supported edit is independently confirmed through runtime observation or explicitly labeled unverifiable.
- [ ] External edits/restarts update observations and surface conflicts without overwriting them.
- [ ] Invalid value, failed restart, wrong model, active request and rollback are tested on both platform adapters.
- [ ] A new runner mapping reuses the existing dashboard widgets.

## Stage 3 Baseline tools and capabilities

Standardize each tool's name, schema, availability, scope, permissions, timeout, output limit, errors and visible status. Prove one tool end to end before expanding. Scope includes web retrieval, upload/download, workspace explorer, bounded sandbox execution, HTML preview, artifact attachments and discovery of skills/MCP/plugins. Store large results as artifacts with relevant excerpts in context. Deep research is optional; multimedia/vision/speech remain later optional capability packages with dependency and hardware checks.

Acceptance:
- [ ] A chat tool call completes with visible status and an audit link.
- [ ] Upload → approved sandbox processing → returned file works.
- [ ] Permission denial is understandable and does not break chat.
- [ ] Disabling/uninstalling an extension preserves core chat and handles its artifacts/memory per owner choice.

## Stage 4 Memory context and audit

Add create/rename/switch/restore sessions, durable notebook/Obsidian-style notes and cited vector retrieval; knowledge graphs are optional. Track real token usage where available, keep estimation explicitly labeled, checkpoint before selective compaction, and prioritize decisions and active tasks over tool chatter.

Context Calibration is an owner-started benchmark of native context, RoPE and YaRN at selected feasible lengths, including 128K/256K/512K where supported. Record retrieval/reasoning quality, speed, memory and stability with reproducible fixtures. Recommend settings without silently changing models.

Audit records must reconstruct crashes, runner/model/config changes, approvals, file writes/paths, architectural rationale and recovery. Optional workaround memory is isolated per extension, contains specific tested fixes rather than duplicating its specification, can be disabled separately from logging, and has explicit retain/delete choices on uninstall.

Acceptance:
- [ ] Sessions survive reboot and retrieval cites the correct source note.
- [ ] Token accounting, checkpoints and compaction preserve constraints and expose uncertainty.
- [ ] Calibration is reproducible and has no automatic model switch.
- [ ] Audit reconstructs one complete settings transaction.
- [ ] Disabled extension memory is not retrieved.

## Stage 5 Model-assisted extensibility

Keep deterministic **Scan capabilities** separate from **Discover functions**, which reveals otherwise hidden extended controls. List unknown flags and unmapped capabilities. **Diagnose and repair** collects sanitized hardware, runner/model, command/config, widget and validation evidence. The model may research and propose mapping repairs or declarative descriptions; generic widgets render proposals read-only until approval and verification.

Executable adapters, frontend code, dependencies, command changes and privileged actions require owner review, tests and rollback. No silent core modification. Version/environment compatibility profiles retain proven functionality when models change.

Acceptance:
- [ ] Deliberate unknown flag and broken mapping are found without an LLM.
- [ ] AI-assisted proposal is evidence-backed, owner-approved and independently verified.
- [ ] Rejected or failed repair leaves baseline healthy; rollback is exercised.
- [ ] Dashboard and known controls remain usable with inference unavailable.

## Stage 6 Reliability portability and release

Provide watchdog pause for model swaps/temporary-port tests, service startup, session rehydration and clear health. Replace the current four-retry preview policy with two failed recovery retries followed by a minimal recovery state where feasible. The supervisor must work without a model; it checks resource headroom and guides the owner. CPU-only inference requires a compatible, previously approved recovery profile; otherwise remain model-free. Never automatically return to the normal model.

Default harness scheduling is two jobs, foreground/background, with queuing and visible background activity. This is distinct from runner batch-slot support. No privileged agent spawning without approval. An authenticated Tailscale-secured portal with scoped workspace/access logs is optional and off by default; distributed compute is opt-in.

Separate portable installation/config templates from private user-data backups. Exclude credentials and machine IDs from templates; local Git/private backup is optional. Produce separate Windows and Linux packages. Validate both Windows 11/RTX and Linux/Strix Halo reference environments; record unsupported features rather than claiming universal hardware compatibility.

Acceptance:
- [ ] Model swaps, failed recovery, watchdog pause, permissions and plugin removal behave predictably.
- [ ] Two-job scheduling and background visibility work without extra paid services.
- [ ] Template/user backup and restore are reproducible and preserve machine-specific secrets appropriately.
- [ ] Common flows pass on Windows and Linux; native drivers/telemetry are checked on the relevant hardware.
- [ ] Documentation, security review, install/restore tests and release checks pass.

## Next vertical slice

**S1.1 Capture an environment through a read-only discovery contract.** Define the portable endpoint/process/model/config/hardware result first, implement the Windows provider plus inaccessible-metadata fixtures, expose a frontend-independent service method, wire the central discovery button, then manually accept against an already running llama.cpp server. Add equivalent Linux fixtures immediately; do not claim the Linux provider works until native validation occurs. Do not replace the working chat/backend or drop 0.2.0 rollback functionality during this slice.

Before coding: review the service/OS adapter seam and first-run UX decision in `decisions/0002-service-boundary.md`. Pending choices include initial llama.cpp versions, OS discovery providers, service authentication/transport, telemetry providers, polling, widget catalog, calibration corpus, and backup format. Stage-specific decisions should be resolved before their tasks, without prebuilding later speculative dashboards.

## Task and release discipline

Each task records scope/contract, files changed, rationale, actual test commands/results, expected visible behavior, rollback, assumptions and manual acceptance evidence. Use fixtures for launch arguments, config variants, unknown fields and Windows/Linux differences. Freeze public interfaces deliberately and version changes. Prior architectural decisions require owner approval before implementation changes.

A stage is complete only when its checklist has actual evidence. A usable release must discover, monitor, and safely control known capabilities while inference is unavailable. None of the checkboxes in this planning update is marked complete merely because the spec requests it.
