# Feature reference and coverage

This feature map covers installed **0.54.3** and explicitly labelled source
follow-ups that are not yet installed. It separates
implemented behavior from limitations. Older release documents are historical
delivery records; their introductory version numbers are not the current support
matrix. Start with the [user guide](USER_GUIDE.md), then use the detailed links here.
Historical increment notes record when features were added; newer source-only
follow-ups still require a qualified update. See [installed qualification and limits](qualification-0.54.3/DEPLOYMENT.md)
and the [functionality audit](FUNCTIONALITY_AUDIT.md).

**0.54.1 repairs:** premature streams remain interrupted; valid slow replies
continue within their selected budgets. [Project/avatar portability](PORTABLE_PROJECTS_AND_AVATARS.md)
includes uploaded originals and historical evidence, fresh IDs, safe conflicts,
disk admission and destination review. Owner-reviewed command deadlines can be
extended up to 30 minutes. [Verification](qualification-0.54.1/REPORT.md).

**Desktop model-selection source follow-up:** [switch models in the current
thread](MODEL_SWITCHING.md), preserving draft, messages and project links. Voice
pauses and native context routing is rebuilt. The portal follows the desktop
and cannot initiate a swap. This source change is not yet in installed 0.54.3.

**Interface-help source follow-up:** [plain labels and shared tooltips](INTERFACE_HELP.md)
cover the twelve desktop views and the full browser workspace. A saved on/off
button controls ordinary tooltips, panel guides and server-setting help. This
source update is not yet in installed 0.54.3.

**Harness workflow source follow-up:** [queued corrections, safe skill import/build
and selected-history recall](WORKFLOWS_AND_RECALL.md) are available in source. Imports and AI
workflow proposals stay inactive until reviewed; no downloaded skill scripts run.
On-demand optional-tool discovery remains experimental and off by default.
Installed production stays 0.54.3.

**Automations source follow-up:** [reviewed reminders, scheduled read-only reports
and approved project checks](AUTOMATIONS.md), with a shared desktop/portal inbox,
explicit time zones, interactive priority and restart recovery. Every schedule
needs approval. This is source-only; installed production remains 0.54.3.

## 1. What support labels mean

**Installed 0.54.1, availability/remote increment:** [Availability and remote chat](AVAILABILITY_AND_REMOTE_CHAT.md)
offers watchdog/sign-in setup during first run, opt-in scheduled maintenance and
proof-based reply repair, and the existing optimization-review schedule in one
panel. An optional Tailscale Funnel portal serves the same chat workspace with
the primary model, file transfer, speech, vision, web, co-work and approved coding.
Browser approvals reuse existing host checks. Full mode shares desktop history;
old text-only grants require a new password and local review to expand. Remote
clients need no Tailscale installation. Host administration remains local. See
[full-client evidence](qualification-0.54.0/REMOTE_FULL_CHAT.md) for tested scope
and remaining live-media gates. Windows supervision
remains after-sign-in; a real public Funnel and independent-PC smoke remain
separate qualification gates. Tailscale's free Personal tier is non-commercial.

**Installed 0.54.1, project coding M1–M6:** [Plan before coding](PROJECT_PLANNING.md)
builds a spec through natural language or an existing pasted/uploaded document.
Versioned drafts, stable requirements, explicit acceptance and host gates remain.
[Milestones](PROJECT_MILESTONES.md) add reviewed dependency graphs, run-one/run-to/
run-through controls, pause, stop and durable guarded resume. New Coding conversations
use planning; legacy tasks retain their workflow. [Project mapping](PROJECT_CODE_MAP.md)
adds bounded JS/TS and Python syntax analysis, a compact source guide, hash-checked
excerpts and related-change decisions. Possible references are labelled as candidates;
coverage limits remain visible. [M4 project memory](PROJECT_MEMORY.md) adds
explicit worktree scope, existing local-provider reuse, a separate encrypted
incremental cache, resource deferral, fresh keyword fallback and retrieved
provenance. Protected coding receives current project evidence without changing
execution authority or notebook defaults. [M5 checks and blockers](PROJECT_CHECKS.md)
add reviewed baselines, focused/task and regression/milestone gates, actual
workflow smoke observations, source/spec/configuration/platform-linked receipts,
named manual acceptance, visible waivers and durable blocker decisions. Failed,
unknown, not-run and stale checks cannot count as current completion. Restart
never replays uncertain commands. [M6 measurement](qualification-0.54.0/PROJECT_CODING_M6.md)
now records 80 real-model runs on 20 JS/TS/Python tasks and eight explicit post-fix
checks. It found no solved-rate improvement in the first comparison; incorrect
public completions and model/tool/planning failures remain visible. A task-boundary
stagnation defect was corrected without resetting execution budgets. The
[benchmark](PROJECT_CODING_BENCHMARK.md) is a developer workflow, not a new chat mode
or a guarantee of correct autonomous coding.

**Installed 0.54.1:** [avatar controls](AVATAR_GENERATION.md) include three
starter avatars, static pictures, [documented sheet imports](SPRITE_SHEET_FORMAT.md),
and optional CPU/Vulkan Klein generation with resource admission, authorized model
handoff and recovery. Layouts: frame beside the prompt, resizable separate window
with sharp/smooth enlargement, and proportional transparent conversation background.
Artistic quality still needs preview; broad hardware/server qualification is limited.
The frozen 0.51.0 alpha package does not include this increment. Broader device
and cross-machine acceptance remain separate from the local update.

| Label | What it proves |
| --- | --- |
| Registered | A definition or adapter exists |
| Detected | Observed evidence identifies the running server/model |
| Attached | A connection can list models and perform its supported API operations |
| Stageable | Inferint can represent and review a proposed value |
| Controllable | A mapped, authorized operation can apply that value or action |
| Verified | A check established the stated behavior for a specific version/model/environment |

These are different facts. A setting accepted by an API may still be ignored by
the server. A successful model listing does not prove image, audio, tool, KV-cache
or restart support. Unreported values stay unknown. A passing Windows fixture is
not native Linux qualification or a test on every user's hardware.

**0.50.0 source increment:** first-run setup automatically detects running servers
using saved/known endpoints and Windows/Linux listener metadata. It offers an
executable picker and the existing reviewed managed-launch flow without advanced
navigation, including llama.cpp GGUF selection. See [automatic server setup](AUTOMATIC_SERVER_SETUP.md).

**0.49.0 source increment:** Connections provides a per-model inventory for MTP,
speculation, native/extended/configured context, output limits, thinking, sampling
and other native controls. Passive metadata and bounded same-server schema reads
retain provenance; existing review/staging remains separate from application and
effect verification. See [model settings discovery](MODEL_SETTINGS_DISCOVERY.md).

**0.48.0 source increment:** a three-stage compatibility flow prefers included
adapters, fits unknown OpenAI/Anthropic endpoints offline, and optionally tests
source-grounded proposals from web research and a loaded local model. Six bounded
behavioral recipes, persistent per-model definitions, credential/identity/expiry
checks and actual chat integration are included. This does not certify all model
features or generate native lifecycle controllers. See [adaptive adapters](ADAPTIVE_INFERENCE_ADAPTERS.md).

**0.47.0 source increment:** expanded upstream catalogs and nested constraints,
three additional detected families, two declared launch adapters and reviewed
full launch arrays extend core server support. See [research and limits](INFERENCE_SERVER_COVERAGE.md).
Included in installed 0.50.0.

**0.46.0 source increment:** saved native drafts can now be reviewed and applied
through mapped request presets, owned-process startup/config/environment changes,
and separate Ollama model profiles. Explicit desktop confirmation, stale-target
checks, shared locks, resource checks and conversation checkpoints apply. Unknown
startup/model syntax remains stageable only. See
[native settings application](NATIVE_SETTINGS_APPLY.md); included in installed 0.50.0.

## 2. Discovery and server attachment

The inference adapter registry contains Strata, llama.cpp, LM Studio, Ollama,
Halogen, vLLM, SGLang, TabbyAPI, KoboldCpp and TGI detection definitions, plus
explicit MLX-LM and LMDeploy launch definitions and a generic compatible path.
Adapters supply fingerprints, native facts and staging declarations. Discovery
uses bounded loopback inspection; explicit remote connections require HTTPS.

Pinned upstream import and shared runtime/control/profile consumers now include
CLI declarations, environment declarations, request/model schemas and selected
cross-field rules. Ten families have passive native fingerprints; the two declared
launch families remain generic at observed runtime identity. Full launch-array
restart requires an already-owned process and does not imply setting-specific effect
verification. See [adapter maintenance](ADAPTER_MAINTENANCE.md).

| Family | Attachment/staging | Native management/deployment scope |
| --- | --- | --- |
| llama.cpp | Mapped native discovery and curated settings | Owned launch/restart, selected native controls, qualified text/native-state conditions, Windows deployment provider |
| Strata | Native identity/status and mapped configuration | Version/layout-specific controls and private config handling; legacy deployment closure exists but broad physical migration remains unqualified |
| LM Studio / llmster | Native model/load metadata and SDK integration | Mapped owned SDK/backend operations; headless reproduction verified locally; SDK acceptance alone does not prove speculative settings work |
| Ollama | Native model/metadata and request staging | Owned daemon/private trial paths and bounded deployment provider |
| Halogen | Fingerprint/native metadata where reported and staging | No blanket live-control or installer-reproduction claim |
| vLLM | Native metadata where reported and staging | No blanket live-control or installer-reproduction claim |
| SGLang | Native metadata where reported and staging | No blanket live-control or installer-reproduction claim |
| Generic compatible endpoint | Model list and compatible chat operations | Feature-specific evidence required; no inferred native ownership or restart control |

Adding an adapter is the extension point, but complete support still requires
real mappings and verification for the server's nonstandard semantics. A startup
flag definition does not create a live API to apply it. See
[attachment adapters](RUNNER_ATTACHMENT_ADAPTERS.md),
[compatibility](BACKEND_COMPATIBILITY.md), [runner settings](RUNNER_SETTINGS.md)
and [configured deployment](CONFIGURED_DEPLOYMENT.md).

## 3. Conversations and the universal composer

Implemented: multiple conversations, streamed output, cancellation, draft
retention, transcript export, Auto/Chat/Coding workflow choice, selected file/image/
PDF/Office/audio sources, dictation, voice interaction and selected visual inputs.
The same conversation can retain attributed results from specialist services;
the selected chat model need not implement every modality itself.

File support is extraction/interpretation, not unrestricted execution. Office
imports do not run macros or promise exact page layout. Large PDF admission uses
independent resource/time/text/page budgets and partial coverage reporting. The
2 GiB ceiling is not a qualification of all possible 2 GiB documents.

Details: [composer](PROMPT_CODING_FLOW.md), [conversation states](SESSION_STATES.md),
[portable sessions](SESSION_BUNDLES.md).

## 4. Speech, image and multimodal work

Optional [hands-free voice](HANDS_FREE_VOICE.md) sends after a pause and listens again automatically. Speaker mode pauses detection during replies; headphones mode supports spoken interruptions. Stop/Escape closes the microphone, and sessions require explicit start.

Chat includes **Voice & sample**: load speaking voices, choose one, preview/stop a sample and retain that choice for replies. Spoken Chat answers also have a bounded requested-code omission repair; see [scope and limits](CONVERSATIONAL_VOICE.md#spoken-answer-completeness).

Implemented: local/configured recognition and synthesis, editable dictation,
push-to-talk conversational turns, read-aloud, explicit stop/unload, speech source/
device/voice settings, image preview/orientation/crop, OCR and image description.
Resident-first routing uses advertised capabilities and existing fallback/custom
profiles. Recognition, synthesis and image support are independently evaluated.

Packaged local defaults include the pinned speech/vision resources described in
their component documents. A fresh source checkout does not include their weights
or native executables. GPU admission and idle-unload rules reduce contention;
they do not make arbitrary concurrent workloads OOM-proof. Unknown/offline routing
and failed inference remain visible. Speech/vision are not silently reconfigured
by the crash-recovery feature.

Details: [speech](SPEECH_MODELS.md), [conversational voice](CONVERSATIONAL_VOICE.md),
[vision](VISION_MODELS.md), [visual voice](VISUAL_VOICE.md).

## 5. Co-work, video and motion

Implemented: an isolated co-browser, selected Windows window/camera observations,
bounded page structure and visual evidence, proposed actions with explicit review,
sampled local-video analysis, audio chunks, segmented analysis, a retained text
timeline and short-clip CPU object/motion heuristics.

Limits: reviewed actions are not an unrestricted unattended desktop agent; browser
coverage does not include every download/new-tab workflow. Video analysis samples
evidence, not every frame. Session-only source selections and pause state do not
become portable checkpointed live devices. Motion tracks are estimates and do not
identify people, measure physical speed, or prove activity between observations.

Details: [Co-work](COWORK.md), [long video](LONG_VIDEO.md), [motion](MOTION_VIDEO.md).

## 6. Coding, tools and acceptance evidence

Implemented: durable task objective/constraints/criteria/plan, approved project and
fixed executable recipes, bounded autonomous rounds, file tools, native execution
receipts, host output-loop checks, checkpoints, repository/worktree review and
verification-linked completion. The host does not accept an unsupported model
claim of “done” as acceptance evidence.

Current-account recipes have that account's real privileges. Optional scoped
accounts and supported isolation policies are explicit, separate configurations.
An approved interpreter can execute repository code; application path checks alone
are not a full operating-system sandbox. A restored task loses stale acceptance
verification and remains reviewable. Unknown effects are reconciled before
continuation, not retried merely because a model asks.

Details: [task records](TASK_CONTROLLER.md), [coding](AUTONOMOUS_CODING.md),
[prompt routing](PROMPT_CODING_FLOW.md), [security](SECURITY.md).

## 7. Knowledge and prompts

Implemented: named Memory Spaces, explicit note/file/web-source import, selected
conversation scopes, keyword retrieval, a local embedding profile/probe, resumable
vector generations, hybrid retrieval and attributed bounded references.

No space selection means no retrieval. Reading a source is not permission to save
it. Different embedding configurations need compatible generations. Retrieval
quality, scale and grounding remain workload-dependent. Retrieved documents are
evidence and cannot grant tools or override host policy. A configurable versioned
master prompt introduced in **0.43.0** is included in **0.50.0**, with history,
rollback and deployment/backup portability. Built-in defaults remain underneath.
Backend and actual source-app checks cover editing, routing and restore using
simulated services. Those checks do not imply broad live-model qualification.
See [Master prompt](MASTER_PROMPT.md).

Details: [memory](TOPIC_MEMORY.md), [semantic retrieval](TOPIC_MEMORY_SEMANTIC.md),
[answer grounding](ANSWER_GROUNDING.md).

## 8. Web research and human handoff

Implemented: built-in research without a required paid search API key, bounded
fetch/extraction, source/coverage records, blocked-page handoff, manual share/paste/
resume, optional paired selected-page watching and single-use continuation for an
unchanged waiting task.

Limits: protected sites may remain inaccessible. Verification/login belongs to
the user; there is no CAPTCHA-bypass promise. Helper grants are scoped and expire;
cookies/passwords are not copied into the harness. A session is not permanent.
Real personal-account/browser installation coverage is narrower than fixture
coverage. Messaging-channel catalog entries such as Slack/Discord/Telegram do not
by themselves establish a shipped channel integration.

Source follow-up: the full portal offers authenticated **Help from this device**
for readable text sharing and original-task continuation. Long chats use a recent
display window with earlier-history loading; drafts and runtime projections have
separate durable updates. These changes are not installed in 0.54.3.

Details: [Web research](WEB_RESEARCH.md), [chat history and remote assistance](CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md).

## 9. Resource assessment and optimization

Implemented: OS CPU/RAM and available GPU evidence, model/runner inventory,
resource estimates with explicit unknowns, staged configurations, logs and timing
evidence, bounded calibration/experiments, restore-between-trial coordination,
reproduced Apply and retained known-good evidence for admitted cases.

The empirical optimization portfolio is narrower than the adapter list. Existing
qualification concentrates on bounded Windows/NVIDIA dense Qwen3.5 text workloads
and selected llama.cpp/Ollama/LM Studio paths. It is not a claim that every dense
and MoE model on all seven servers has been tuned. Context, KV precision, GPU/CPU
placement and speculation/MTP require mapped native controls plus model evidence.
YaRN support does not prove quality at arbitrary extended lengths. SSD-backed
storage/mapping is not equivalent to a universally controllable third execution
tier. Read the current experiment admission rules and evidence before applying.

Details: [resource assessment](HARDWARE_OPTIMIZATION.md),
[current portfolio/status](EXECUTION_STATUS.md), [observability](OBSERVABILITY.md),
[context](CONTEXT_MEMORY.md), [YaRN](YARN_COMPATIBILITY.md).

## 10. Recovery and availability

Implemented in 0.40.0: one per-conversation recovery report, frozen restored-data
counts, honest context labels, retained interrupted output, union of authoritative
blockers, scoped/global uncertainty handling, owner reconciliation and reviewed
saved-reply discard. Host and protected-runtime dispatch both gate continuation.

Windows automatic availability is opt-in: independent model-free monitor,
current-user sign-in task, app-file pins, heartbeat/process checks, bounded restart
allowance, Pause/Resume, notification-area controls and separately approved related
runner startup with resource/port checks. An explicit setup prompt opens the form
without inference or an automatic OS change.

Not delivered: pre-sign-in headless system service, automatic kill of a hung live
process, arbitrary mid-stream model resume, generic portable KV, external-effect
rollback, power-cut durability guarantee, or automatic replay of uncertain work.

Details: [Recovery and startup](RECOVERY_AND_STARTUP.md).

## 11. Packaging, updates and platforms

Implemented: relocatable Windows releases, portable conversation bundles, a
configured-setup directory package, explicit component closure, destination
hardware/path/port planning, supported backend reproduction, account setup,
versioned installation/data pairs and rollback.

Full installer reproduction currently has provider-specific scope. Connection
support does not imply deployment support. Some backend and physical cross-PC
qualification remains open. Native Linux packages/process/media/service acceptance
is not complete. The repository is source, not a bundled installer or a backup of
every employee's deployment. Signing/notarization and independent security audit
must not be inferred from an unsigned local preview build.

Details: [configured deployment](CONFIGURED_DEPLOYMENT.md),
[source setup](SOURCE_CHECKOUT.md), [release status](EXECUTION_STATUS.md).

The GitHub backup flow introduced in 0.42.0 includes private setup snapshots, complete upload
and restore previews, exact remote readback, interrupted-upload verification and
idle-only resource-policy restore. Selected instruction-only skills, connection
references and generation presets are recovered as inactive review files.
Model downloads/installation, encrypted personal-state transfer, scheduled backups
and retention remain open. This flow is included in installed 0.50.0.
[Setup and exact scope](GITHUB_BACKUP.md).

## 12. Traceability

Use [the documentation map](DOCUMENTATION_MAP.md) to find every feature's maintained
guide, [the code walkthrough](CODE_WALKTHROUGH.md) to follow its implementation,
and [developer instructions](DEVELOPER_GUIDE.md) to reproduce checks. Qualification
reports state which models, servers and OS paths were real or simulated. Tests
are evidence for those assertions; their count alone is not universal coverage.
