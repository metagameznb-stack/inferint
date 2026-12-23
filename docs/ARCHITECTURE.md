# Architecture and acceptance plan

## Current roadmap

The [master document](MASTER_DOCUMENT.md) (v1.0, owner-approved 2026-12-23) is the sole governing document: it supersedes the six-stage development plan, the master engineering spec, and the alpha completion contract, and retires the UA-*/alpha ticket systems in favor of its 22 numbered features. Platform policy is Linux first, Windows eventually (superseding the Windows-primary posture in [Platform strategy](decisions/0001-platform-strategy.md)). The [six-stage development plan](DEVELOPMENT_PLAN.md) and the original preview table below are historical; the referenced `reference/universal_local_ai_harness_6_stage_spec.docx` is corrupt (invalid zip, unrecoverable). The [service boundary decision](decisions/0002-service-boundary.md) identifies decisions that require review before implementation changes.

## Design

Three boundaries are explicit:

1. **Provider adapter**: API discovery, authentication, models, completion protocol, context metadata, health, and optional settings introspection.
2. **Runner controller**: a separately granted capability to launch a known executable, apply runner-specific configuration, verify readiness, restart, and recover. A reachable API is not evidence of ownership.
3. **Capability service**: tools and optional auxiliary models, with declared permissions, dependencies, resource requirements, install/uninstall steps, and health checks.

The Electron renderer handles presentation only. It has no Node access or direct network access. A narrow preload API sends IPC to the main process, which owns credentials, files, adapters, tools, process supervision, and audit events. Imported endpoint content is rendered as text, not executable HTML. Context compaction, message persistence, and tool orchestration belong in the harness, independent of runner inference and KV settings.

## Baseline mapping

| User baseline | Preview implementation | Acceptance work remaining |
|---|---|---|
| 1. First-run detection | Loopback allowlist and automatic model list connections | Broader opt-in discovery, auth onboarding, multiple-model routing |
| 2. Pull flags/settings | Strata `/v1/status`, llama `/props`, generic capability distinction | Versioned flag schemas and runner-process/config introspection with explicit grants |
| 3. Familiar chat | Desktop multi-chat streaming, model picker, stop, export | Attachments, safe Markdown, accessible keyboard/reader audit, richer artifacts |
| 4. Health dashboard | Host metrics and optional runner readings | Independent GPU telemetry, sampling history, stale/offline indicators |
| 5. Edit/restart | Explicit executable profiles and owned-process restarts | Typed settings forms, health-gated restart transaction, automatic rollback |
| 6. Platform awareness | Host facts supplied to the model; memory headroom advice | Measured model memory estimates, driver/AVX checks, hardware-specific adapters |
| 7. Security | Isolated renderer, restrictive CSP, validated IPC, OS-encrypted keys, scoped file writes | Independent review, dependency/SBOM policy, signed builds, IPC fuzzing, permission audit |
| 8. Easy capabilities | Enable file tools or installed web MCP connector | Signed manifest catalog, model dependency resolution, transactional installs and rollback |
| 9. Durability | Atomic state, partial-output restore, archived compaction, owned-process backoff | Harness service supervisor, power-cut tests, hung-runner watchdog, recovery state machine |
| 10. First-class logs | JSONL event stream and runner output logs | Rotation, retention UI, export bundles, sensitive-data policy, correlation throughout |

## Runner schema contract implemented in 0.2.0

A setting needs a stable ID, type, default/current value, valid range, source and runner version, restart scope, resource estimate, and validation rule. Unknown settings stay unknown. The application must distinguish observed flags, inferred defaults, and user overrides. Apply should validate -> archive configuration -> stop an owned runner -> launch -> health/model verification -> commit, with a revert path on failure.

## Capability manifest future stage work

Each capability should declare publisher identity/signature, protocol/version, tools, file/network/execute permissions, model files with checksums and licenses, download sizes, VRAM/RAM/disk budgets, hardware constraints, pinned dependencies, start/health/stop commands, and reversible install actions. Capability deployment is a reviewed operation; model output cannot install or grant permissions itself.

## Sources

- llama.cpp server endpoints and properties: https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md
- Chat Completions protocol: https://developers.openai.com/api/reference/chat-completions/overview
- Current local Strata implementation and docs: `E:/Strata-app/serve/server.py`, `E:/Strata-app/docs/DETAILS.md`.

Compatibility must be verified against versions actually running. This preview was tested with the installed Strata endpoint; llama.cpp identification and streaming were tested using a mock API, not a separately loaded llama.cpp model.

## Runner schema milestone — 0.2.0

Implemented in `src/runner-settings.cjs` and `src/settings-runtime.cjs`; desktop controls in Managed runners. See `RUNNER_SETTINGS.md` for the exact contract, supported fields, ownership verification, transactions, rollback, and remaining platform/version limits. The earlier milestone table describes the 0.1.0 baseline; this update supersedes its planned typed-editor and transactional-restart rows for the curated settings listed in that document.
