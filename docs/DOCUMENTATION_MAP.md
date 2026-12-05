# Documentation map

## Start here

Current local installation: **0.54.4**. See [release verification, preservation and
rollback](qualification-0.54.4/DEPLOYMENT.md).

Real Qwen4-35B-A3B testing: [18/19 functional checks, coding budget shortfall and
coverage limits](qualification-qwen4-35b-2026-12-04/REPORT.md).

Source follow-up: [coding diagnosis, measured tuning and harness performance pass](PERFORMANCE_PASS_2026-12-04.md).

1. [Repository README](../README.md): purpose, status, setup and reading order.
2. [User guide](USER_GUIDE.md): section-by-section everyday workflows.
3. [Feature reference](FEATURES.md): coverage, limits and detailed feature links.
4. [Recovery and startup](RECOVERY_AND_STARTUP.md): crash review and automatic availability.
5. [Code walkthrough](CODE_WALKTHROUGH.md): architecture and annotated reading path.
6. [Developer guide](DEVELOPER_GUIDE.md): source setup, checks, build and extension.

## Feature-specific manuals

| Topic | Documents |
| --- | --- |
| Discovery and connections | [Stage 1](STAGE1.md), [backend compatibility](BACKEND_COMPATIBILITY.md), [adapter contracts](RUNNER_ATTACHMENT_ADAPTERS.md) |
| Native runner configuration | [Settings](RUNNER_SETTINGS.md), [control](RUNNER_CONTROL.md), [dashboard](RUNNER_DASHBOARD.md), [modular widgets](MODULAR_DASHBOARD.md), [setting help](SETTING_HELP.md) |
| Apply native drafts (0.46.0 source candidate) | [Native settings application](NATIVE_SETTINGS_APPLY.md) |
| Expanded catalogs, native API research and owned relaunch (0.47.0 source candidate) | [Inference-server coverage](INFERENCE_SERVER_COVERAGE.md), [qualification](qualification-0.47.0/REPORT.md) |
| Installed 0.50.0 update, preservation and rollback | [Deployment](qualification-0.50.0/DEPLOYMENT.md) |
| Automatic discovery and starting from an executable | [Automatic server setup](AUTOMATIC_SERVER_SETUP.md), [qualification](qualification-0.50.0/REPORT.md) |
| Model limits, MTP/speculation, thinking and sampling discovery | [Model settings discovery](MODEL_SETTINGS_DISCOVERY.md), [qualification](qualification-0.49.0/REPORT.md) |
| Known adapters, offline fitting and researched adapter proposals | [Adaptive inference adapters](ADAPTIVE_INFERENCE_ADAPTERS.md), [design](plans/2026-11-30-adaptive-inference-adapters.md) |
| Context and inference performance | [Context/memory](CONTEXT_MEMORY.md), [generation](GENERATION_PERFORMANCE.md), [YaRN](YARN_COMPATIBILITY.md), [hardware feasibility](HARDWARE_OPTIMIZATION.md) |
| Logs, learning and measurements | [Observability](OBSERVABILITY.md), [logging](LOGGING.md), [scheduled reviews](SCHEDULED_REVIEWS.md), [model corroboration](MODEL_CORROBORATION.md) |
| Prompt, files and coding | [Composer](PROMPT_CODING_FLOW.md), [task records](TASK_CONTROLLER.md), [autonomous coding](AUTONOMOUS_CODING.md) |
| Pre-coding specification and brainstorming (unshipped 0.54.0 source) | [Project planning](PROJECT_PLANNING.md), [M1 acceptance](qualification-0.54.0/PROJECT_PLANNING_M1.md), [remaining milestones](plans/2026-12-01-project-coding-workflow.md) |
| Resumable coding milestones (unshipped 0.54.0 source) | [Milestones and stopping](PROJECT_MILESTONES.md), [M2 acceptance](qualification-0.54.0/PROJECT_MILESTONES_M2.md) |
| Project map and related-change search (unshipped 0.54.0 source) | [Map, source freshness and decisions](PROJECT_CODE_MAP.md), [M3 acceptance](qualification-0.54.0/PROJECT_CODE_M3.md) |
| Project memory, scoped local embeddings and retrieval provenance (M4 source) | [Project memory](PROJECT_MEMORY.md), [M4 acceptance](qualification-0.54.0/PROJECT_MEMORY_M4.md) |
| Project baselines, requirement evidence, smoke checks and blockers (M5 source) | [Checks and blockers](PROJECT_CHECKS.md), [M5 acceptance](qualification-0.54.0/PROJECT_CHECKS_M5.md) |
| Repeatable real-model coding comparison (M6 source) | [Benchmark method and repetition](PROJECT_CODING_BENCHMARK.md), [M6 qualification](qualification-0.54.0/PROJECT_CODING_M6.md) |
| Early startup, care and full browser chat/files/media/coding (unshipped 0.54.0 source) | [Availability and remote chat](AVAILABILITY_AND_REMOTE_CHAT.md), [full-client acceptance](qualification-0.54.0/REMOTE_FULL_CHAT.md), [earlier portal](qualification-0.54.0/AVAILABILITY_REMOTE.md) |
| Conversation durability | [States](SESSION_STATES.md), [bundles](SESSION_BUNDLES.md), [recovery/startup](RECOVERY_AND_STARTUP.md) |
| Speech and vision | [Speech](SPEECH_MODELS.md), [voice conversation](CONVERSATIONAL_VOICE.md), [vision](VISION_MODELS.md), [visual voice](VISUAL_VOICE.md) |
| Optional avatars, display layouts and local generation | [Avatar controls](AVATAR_GENERATION.md), [PNG/JSON format](SPRITE_SHEET_FORMAT.md), [player/custom workflow](SPRITE_DISPLAY.md), [0.54 acceptance](qualification-0.54.0/AVATAR_ACCEPTANCE.md) |
| Shared observation/action | [Co-work](COWORK.md), [long video](LONG_VIDEO.md), [motion](MOTION_VIDEO.md) |
| Memory and retrieval | [Memory Spaces](TOPIC_MEMORY.md), [semantic retrieval](TOPIC_MEMORY_SEMANTIC.md), [Qwen](QWEN_MEMORY.md), [answer grounding](ANSWER_GROUNDING.md) |
| Chat performance, durable updates and cross-device assistance (source follow-up) | [Usage and storage/rollback guide](CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md) |
| Queued input, safe workflow import/build and scoped recall (source follow-up) | [Workflows and recall](WORKFLOWS_AND_RECALL.md) |
| Reviewed reminders, scheduled reports/checks and shared inbox (H4 source) | [Automations](AUTOMATIONS.md), [qualification](qualification-automations-2026-12-03/REPORT.md) |
| Browser research | [Web research and helper setup](WEB_RESEARCH.md) |
| Moving a setup | [Configured deployment](CONFIGURED_DEPLOYMENT.md) |
| Private setup snapshots and restore (0.42.0 source candidate) | [GitHub backups](GITHUB_BACKUP.md) |
| Editable standing instructions and history (0.43.0 source candidate) | [Master prompt](MASTER_PROMPT.md) |
| Upstream catalogs and shared core adapter consumers (0.45.0 source candidate) | [Adapter maintenance](ADAPTER_MAINTENANCE.md) |
| Trust and privacy | [Security](SECURITY.md), [0.35.0 audit scope](SECURITY_AUDIT_0.35.0.md) |

## Comparative research and proposed work

[Machines](machines.md) defines the target contract for machine ownership,
startup and recovery, isolation, desktop co-work, runtime resources, deployment
and native acceptance. It is the scaffold for upcoming implementation work;
its requirements are not evidence of shipped capabilities.

Current selected targets: [coding diagnostics, personal memory, executable
workflows and event-triggered automation](plans/2026-12-04-existing-feature-reinforcement.md).
This is the next implementation plan; multi-agent work is deferred.

[Hermes, OpenClaw, NemoClaw and Pi comparison](research/2026-12-03-harness-comparison.md)
records upstream sources, source snapshots and actual Inferint gaps. The
[proposed harness expansion](plans/2026-12-03-harness-capability-expansion.md)
uses distinct H0-H10 labels, acceptance criteria and review points. These are
research and implementation-plan documents. H0–H4 are source follow-ups;
H5–H10 remain proposed. None of this tranche is in installed 0.54.3.

## Status, design decisions and evidence

[Execution status](EXECUTION_STATUS.md) records recent implementation and release
history. [Development plan](DEVELOPMENT_PLAN.md) and [milestones](milestones.json)
record remaining acceptance work. The `plans/`, `specs/` and `decisions/`
directories retain requirements, implementation plans and architectural choices.
They describe intent; they are not evidence that every planned feature shipped.

`qualification-*/REPORT.md` records release-specific checks and limitations.
Benchmark protocols and results under `benchmarks/` and `evidence/` are bounded
experiments, not universal performance guarantees. Raw receipts, local profiles,
screenshots, databases and large logs remain local and are intentionally excluded
from the source repository. A link to one of those raw files may only resolve in
the original working directory; the Markdown report is the portable summary.

## How to resolve an apparent contradiction

Some detailed manuals retain their original delivery heading and installed
version. An old paragraph saying “not yet implemented” may describe that release.
Use this order: current source behavior and qualified evidence, current feature
reference, latest execution status, then the original historical delivery note.
An unverified new change does not override a previously qualified limitation.
If a guide and actual controls disagree, report the exact version, operation and
visible result; do not bypass a guard on the strength of documentation alone.
