# Inferint

**Version 0.54.4 · Windows x64 desktop preview**

Inferint is a local-first workspace for connecting to AI inference servers,
chatting with models, working with files and media, running reviewed coding tasks,
and managing the resources, settings and recovery of your AI setup.

The application version in `package.json` is **0.54.4**. This repository includes
qualified source improvements beyond the packaged installation; those are listed
under [Recent improvements](#recent-improvements). Updating a checkout does not
update an installed application. Planned features are identified separately.

Linux x64 now has an [engineering core-preview build path](docs/PARITY_P1.md)
for Debian and portable archives. Packaged launch checks pass under WSLg, and
native Ubuntu 24.04 GNOME/Wayland install/launch/remove/purge acceptance was
completed on Strix Halo hardware with recorded evidence
([qualification report](docs/evidence/linux-native-qualification-2026-12-08/REPORT.md)).
Physical boot/login, GPU/UMA acceptance and Linux model bundles remain pending.
This does not change the Windows preview's production qualification or claim
feature parity.

[P2 profile and credential handling](docs/PARITY_P2.md) adds durable per-user
locations, one protected-storage policy, visible recovery status and authenticated
Office/PDF conversation restart checks. Native desktop acceptance remains separate.

[P3 process and startup work](docs/PARITY_P3.md) adds a shared .NET supervisor,
native Linux Git supervision, binary-safe helper transport and reviewed user-service
controls. An opt-in [background chat core](docs/PARITY_P3_HEADLESS.md) reuses the
portal without a desktop display, waits for OS-protected storage and hands an idle
profile back to the desktop. Windows boot startup and physical qualification remain pending.

## Feature inventory

### Environment discovery and inference-server connections

- Discover the local hardware/software environment, running inference servers,
  available models and reported capabilities.
- Inspect known, saved and operating-system-reported local listening ports.
- Select a server executable and create a reviewed managed launch when no server
  is running, including model-file selection for supported runners.
- Connect to local loopback or explicit HTTPS endpoints with supported credentials.
- Use native detection definitions for **llama.cpp, Strata, LM Studio, Ollama,
  Halogen, vLLM, SGLang, TabbyAPI, KoboldCpp and TGI**.
- Use explicitly declared launch adapters for **MLX-LM and LMDeploy**.
- Attach through generic **OpenAI-compatible or Anthropic-compatible APIs**.
- Fit an unknown server against stored capability definitions offline; optionally
  use the primary local model and web research to propose a custom data adapter.
  Proposals require testing and activation, rather than executing downloaded code.
- Import upstream setting declarations with provenance, shared validation and
  server-specific overrides.
- Distinguish reported, unknown, stageable, controllable and verified features.
  Connection support does not imply complete native control or deployment support.

[Discovery](docs/AUTOMATIC_SERVER_SETUP.md) ·
[Adapter system](docs/RUNNER_ATTACHMENT_ADAPTERS.md) ·
[Adaptive compatibility](docs/ADAPTIVE_INFERENCE_ADAPTERS.md) ·
[Coverage](docs/INFERENCE_SERVER_COVERAGE.md)

### Model controls, context and measured optimization

- Inspect CPU, RAM, available GPU evidence, model metadata and resource estimates.
- Compare native model context limits with configured or extended context;
  inspect output limits, thinking controls, sampling, KV settings and reported
  MTP/speculative-decoding capabilities where the adapter exposes them.
- Stage mapped request, startup, configuration and environment settings, including
  validated nested settings and reviewed full launch-argument proposals.
- Apply supported request presets, owned-server restarts and separate Ollama
  model profiles through the appropriate control path.
- Review concrete changes, retain a restoration baseline and verify supported
  readback before accepting a change.
- Measure time to first token, prefill, decode and resource use through logs,
  diagnostics, calibration and admitted optimization trials.
- Explore supported context sizing, KV precision, CPU/GPU placement, YaRN and
  speculative methods within model/server-specific evidence and resource limits.
- Retain known-good results and run optional recurring optimization reviews.
- Manage conversation context with native or estimated token measurement,
  bounded compression, archives and explicit context-full handling.

Optimization coverage is narrower than attachment coverage. A declared flag is
not proof that a server honors it, and no configuration is universally best.
Management requires ownership and authorization; discovery alone grants neither.

[Settings inventory](docs/MODEL_SETTINGS_DISCOVERY.md) ·
[Native application](docs/NATIVE_SETTINGS_APPLY.md) ·
[Resource assessment](docs/HARDWARE_OPTIMIZATION.md) ·
[Context](docs/CONTEXT_MEMORY.md) · [YaRN](docs/YARN_COMPATIBILITY.md)

### Universal chat and files

- Multiple conversations, streamed answers, cancellation, preserved drafts and
  transcript export.
- One composer with **Auto, Chat and Coding** workflow choices.
- Supported text/code, PDF, Office, image and audio attachments, with attributed
  extracted content and visible processing/coverage limits.
- Large-PDF ingestion with a **2 GiB admission ceiling**, plus independent page,
  text, time, memory and disk budgets. Admission does not mean every page fits
  into model context or that every document of that size is qualified.
- Office extraction without executing macros or promising exact page layout.
- Route inputs to configured specialist services; the main chat model does not
  need to implement every modality itself.
- Show the latest 80 messages initially and load earlier history on demand,
  retaining the complete saved conversation.
- Save drafts and runtime conversation updates durably without rewriting the
  entire profile for each such update.
- Switch the primary model on desktop while preserving the thread, draft and
  project links. Remote chat follows that selection.
- Submit **Adjust this task** corrections at safe boundaries, or queue **Do this
  next** follow-ups. Queued text survives interruptions and uncertain dispatch
  requires review.

[Composer](docs/PROMPT_CODING_FLOW.md) ·
[Model switching](docs/MODEL_SWITCHING.md) ·
[Long chats and durable updates](docs/CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md) ·
[Queued input](docs/WORKFLOWS_AND_RECALL.md)

### Speech and conversational voice

- Configured/local speech-to-text and text-to-speech, editable dictation,
  read-aloud and push-to-talk conversation.
- Optional hands-free conversation: speak, pause to send, hear the answer and
  automatically listen for the next turn.
- Speaker mode pauses detection during replies; headphones mode supports spoken
  interruptions. Stop voice or Escape closes the microphone.
- In-chat voice selection, stoppable voice samples and saved reply-voice choices.
- Bounded spoken-answer completeness repair for supported requested-code cases.
- Speech source, device, voice, stop and unload controls with independent service
  availability and resource handling.

[Hands-free voice](docs/HANDS_FREE_VOICE.md) ·
[Conversational voice](docs/CONVERSATIONAL_VOICE.md) ·
[Speech services](docs/SPEECH_MODELS.md)

### Vision, co-work, camera and video

- Image preview, orientation/crop, OCR and descriptions through configured
  resident/local/custom services.
- Selected-window, camera and isolated co-browser observations with bounded
  visual/page-structure evidence.
- Proposed co-work actions with explicit review and scoped target controls.
- Sampled local-video analysis, audio excerpts, segmented analysis and a retained
  text timeline for longer media.
- Short-clip CPU object/motion heuristics with visible estimation limits.
- Visual context can accompany supported chat/voice workflows through existing
  routing rather than requiring a second conversation.

Video is sampled, motion is estimated, and reviewed co-work is not unrestricted
unattended control of the computer.

[Vision](docs/VISION_MODELS.md) · [Visual voice](docs/VISUAL_VOICE.md) ·
[Co-work](docs/COWORK.md) · [Long video](docs/LONG_VIDEO.md) ·
[Motion](docs/MOTION_VIDEO.md)

### Web research and human assistance

- Built-in research without a required paid search API key or subscription.
- Bounded page fetching/extraction, source attribution and coverage records.
- Blocked-page handoff for the user to complete a login, challenge or required step.
- Manual text sharing/resume and an optional paired helper that watches an
  explicitly selected page and resumes the unchanged waiting task once ready.
- Authenticated **Help from this device** in the browser portal to share readable
  page text and continue the original research task.
- Expiring, scoped helper grants; protected websites may still remain inaccessible.
  The feature does not promise CAPTCHA bypass or permanently valid sessions.

[Web research](docs/WEB_RESEARCH.md) ·
[Remote assistance](docs/CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md)

### Project planning, coding and verification

- Build a specification through natural-language brainstorming, or submit an
  existing pasted/uploaded specification.
- Versioned requirements, explicit acceptance of what done means, constraints
  and reviewed plans before execution.
- Milestones and dependency-linked tasks with run-one, run-to and run-through
  controls, chosen stopping points, pause and guarded restart/resume.
- Compact project maps and guides, JS/TS and Python syntax analysis, current
  source excerpts and edit-triggered related-location review.
- Scoped file listing, reading, searching, writing and localized edits with
  read revisions and pre-edit checkpoints.
- Approved fixed command recipes, bounded execution, native process receipts,
  output-loop checks and preserved interrupted work.
- Git repository/worktree review, diffs, controlled acceptance and guarded undo
  while protecting unrelated work and uncommitted changes.
- Requirement-linked baseline, focused, regression and HTTP/workflow smoke checks.
- Source/spec/configuration-linked evidence, stale-result detection, visible
  manual acceptance/waivers and durable blocker questions and answers.
- Host-managed completion gates: a model saying it is finished does not prove
  the checks passed. Uncertain commands are reconciled before continuation.
- A developer coding benchmark with retained successes, failures and limitations.

Autonomous coding quality remains experimental and workload-dependent. Current
source maps are syntax/reference tools, not a semantic language-server service.

[Planning](docs/PROJECT_PLANNING.md) · [Milestones](docs/PROJECT_MILESTONES.md) ·
[Project maps](docs/PROJECT_CODE_MAP.md) · [Checks](docs/PROJECT_CHECKS.md) ·
[Coding](docs/AUTONOMOUS_CODING.md) ·
[Benchmark](docs/PROJECT_CODING_BENCHMARK.md)

### Memory, recall and standing instructions

- Named Memory Spaces with notes and selected file/web-source imports.
- Explicit conversation scopes, keyword search and optional local
  embedding/hybrid retrieval with attributed references.
- Resumable vector generations, incremental caches and resource-aware background
  work; missing semantic resources remain visible rather than silently fabricated.
- Project-scoped memory for source, decisions and check evidence, with freshness
  checks, hashes and keyword fallback.
- Opt-in recall from selected earlier conversations with exact message provenance.
- An editable master prompt with version history, rollback and backup/deployment
  portability.
- Keep retrieved material separate from instructions and execution authority.

[Memory Spaces](docs/TOPIC_MEMORY.md) ·
[Semantic retrieval](docs/TOPIC_MEMORY_SEMANTIC.md) ·
[Project memory](docs/PROJECT_MEMORY.md) ·
[History recall](docs/WORKFLOWS_AND_RECALL.md) ·
[Master prompt](docs/MASTER_PROMPT.md)

### Skills, reusable guidance and tool discovery

- Import supported instruction-only `SKILL.md` content from local folders,
  pasted text or inspected public repositories, including bounded references.
- Point the primary model at inspected repository/article evidence to draft a
  new workflow with source references, prerequisites and limitations.
- Scan imported sources and candidate instructions for recognized credential
  material, risky commands and privilege-related patterns; quarantine high-risk
  candidates. Scanning is heuristic, not a safety certificate.
- Review inactive drafts before activation; pin selected versions/artifact hashes,
  inspect history, roll back and disable workflows.
- Opt in to reusable-workflow proposals from tasks with actual verification evidence.
- Use approved declarative HTTP connectors and hosted MCP tool mappings through
  the capability registry and existing authorization/recovery controls.
- Optional on-demand tool search/schema discovery is experimental and off by default.
- Imported skill scripts are not automatically executed or granted permissions.

[Workflows and recall](docs/WORKFLOWS_AND_RECALL.md) ·
[Capabilities](docs/FEATURES.md)

### Scheduled work, maintenance and results

- Review and approve reminders, scheduled read-only reports and approved project
  checks, with explicit time zones and supported schedule controls.
- Preview a schedule, run it now, pause, cancel or remove it.
- Shared desktop/browser results inbox with durable run and delivery records.
- Interactive chat has resource priority; interrupted or uncertain work stays
  visible for review. Missed intervals coalesce into one catch-up run.
- Optional scheduled maintenance, proof-based safe reply repair and optimization
  reviews reuse their existing bounded workflows.

Scheduled work requires Inferint and its services to be running. General
executable pipelines and event-triggered workflows are planned separately.

[Automations](docs/AUTOMATIONS.md) ·
[Availability and maintenance](docs/AVAILABILITY_AND_REMOTE_CHAT.md)

### Browser access from another computer or phone

- Optional password-protected Tailscale Serve/Funnel access to the shared chat
  workspace and primary model.
- Remote access through a compatible browser, URL and password; no Inferint app
  installation is required on the remote device.
- Shared composer, file upload/download, speech, voice, vision, web assistance,
  co-work and approved coding through the existing services and controls.
- Responsive layouts, browser/session-bound approvals and explicit uncertain-action
  review. Device functions depend on browser permissions and platform support.
- Host administration and primary-model selection stay on desktop.

This is shared owner access, including desktop history, not separate employee
accounts. Mobile browser and live public-tunnel acceptance remain device-specific.

[Remote workspace](docs/AVAILABILITY_AND_REMOTE_CHAT.md) ·
[Interface help](docs/INTERFACE_HELP.md)

### Optional avatars and sprite display

- Three included fictional avatars, static reference images and validated PNG/JSON
  sprite-sheet imports using the published manifest format.
- Optional reference-driven local FLUX.2 Klein generation using the supported CPU
  or Vulkan path. Generation is not required to use an avatar.
- Resource checks, authorized model handoff, affected-conversation checkpoints,
  restoration verification and recovery for interrupted generation.
- Idle, talk, blink, working, success and warning/error state sequences played
  from saved frames without generation cost during display.
- A frame beside the prompt, a resizable separate window with sharp/smooth
  enlargement, or a transparent chat background; proportional scaling preserves
  the image. Visibility, size, position and opacity controls keep text readable.

[Avatar controls](docs/AVATAR_GENERATION.md) ·
[Published sheet format](docs/SPRITE_SHEET_FORMAT.md)

### Recovery, startup, privacy and diagnostics

- Durable conversations, drafts, attachments, task state, tool results and runtime
  ownership/receipts.
- Recovery reports distinguish restored data, rebuilt context and interrupted work.
- Optional native KV snapshots only under the verified server/model conditions;
  otherwise rebuild context from saved conversation data.
- Reconcile uncertain external effects before continuing; restoring history does
  not replay historical tools or undo external actions.
- Optional model-free Windows watchdog, heartbeat/process checks, bounded restart,
  sign-in startup and separately approved related inference-server launch.
- Notification-area controls, Pause/Resume and explicit Quit for supervised operation.
- OS-protected credentials, scoped execution policies and supported isolation options.
- Component logs, activity/diagnostic records, timing/resource evidence and health views.
- Plain interface labels and shared help across desktop views and the browser
  workspace, with a saved **Tooltips: on/off** control.

Windows supervision runs **after user sign-in**, not as a pre-sign-in system
service. Generic mid-stream resume, portable KV across arbitrary backends and
power-cut durability are not promised.

[Recovery and startup](docs/RECOVERY_AND_STARTUP.md) ·
[Session states](docs/SESSION_STATES.md) · [Security](docs/SECURITY.md) ·
[Logging](docs/LOGGING.md) · [Observability](docs/OBSERVABILITY.md)

### Backup and configured deployment

- Portable conversation/session bundles and relocatable Windows releases.
- Export a configured setup with supported local applications/backends, model
  assets, settings, skills/workflows, standing instructions and selected knowledge.
- Include project specifications, uploaded originals, historical check records,
  avatars and display settings under the export's privacy choices.
- Check component dependencies, disk admission and supported reproduction providers;
  plan destination paths, hardware, ports and account-specific setup.
- Destination review, fresh identities where required, retained historical evidence
  and installation/data rollback rather than automatic execution of imported work.
- Optional **private GitHub setup snapshots** with reviewed upload/restore previews,
  exact remote readback and interrupted-upload verification. This is a separate
  backup destination, not this public application-source repository.

Deployment reproduction is provider-specific; attaching to a server does not
prove that its complete installation can be reproduced. Credentials, process
ownership and execution/startup grants are not blindly copied to another PC.

[Configured deployment](docs/CONFIGURED_DEPLOYMENT.md) ·
[Portable projects and avatars](docs/PORTABLE_PROJECTS_AND_AVATARS.md) ·
[Session bundles](docs/SESSION_BUNDLES.md) ·
[Private setup backups](docs/GITHUB_BACKUP.md)

## Recent improvements

The current source includes these qualified improvements:

- **Faster coding requests:** changing project observations follow history while
  trusted scope/tool rules stay in a stable prefix, allowing supported runners
  to reuse context rather than repeatedly processing the whole prompt.
- **Measured Qwen4 coding completion:** the real Qwen4-35B-A3B 32K-context fixture
  completed in **5 minutes 1 second**. With the same tuned CUDA server settings,
  the system-message layout took **9 minutes 17 seconds**: a **46% reduction** in
  that replay. Different model decisions also contributed; this is not a universal
  coding-speed or quality guarantee.
- **Measured inference tuning:** sequential CUDA/Vulkan, checkpoint and expert-layer
  placement probes established a working candidate on the test hardware. Coding
  decode was approximately **35 tokens/second** against approximately **22** in
  the untuned functional run. No resource guard stopped the tests.
- **Faster durable saves:** reuse the already size-checked serialized checkpoint
  without removing checksums, fsync or atomic replacement. Interleaved warm tests
  on a 10,000-message conversation measured **22–29% lower save time**.
- **Less display/portal overhead:** batch repeated display snapshots, share redacted
  metadata/hashing across authorized browser streams, and flush state before
  ordered events and action acknowledgements.
- **Correct portal ordering:** delayed state patches cannot overwrite a newer
  bootstrap at the same sequence.
- **Accurate interruption diagnostics:** runtime deadlines remain timeouts rather
  than being mislabeled as user cancellation; output-loop aborts retain their cause.
- **Complete answers and clearer operation:** interrupted model streams remain
  interrupted, supported slow operations retain their reviewed budgets, spoken
  answers have completeness checks, and voice samples/model switching preserve drafts.
- **Qualified recovery and assistance:** paged long chats, separate durable draft/
  conversation updates, remote blocked-page sharing, reviewed workflow import,
  selected-history recall, queued steering and the shared automation inbox.

Latest source qualification: the current suite is **1,583 tests — 1,561 passed,
zero failures** on native Ubuntu 24.04 x64, with 22 platform-gated checks
skipped (Windows-only isolation, packaging and profile paths); CI passes the
suite on both Windows and Linux. Earlier hands-on qualification additionally
covered desktop/portal/restart and native CPU STT/TTS hands-free checks using
recorded microphone input. The real coding replay passed verification and
restart/resume with no unrelated edits, tool errors or unconfirmed process exits.
Physical audio devices, all mobile browsers, independent PCs and every server/model
combination are not covered by those results.

The performance source follow-up has **not been promoted into a new installed
package**. See [measurements, method and qualification](docs/PERFORMANCE_PASS_2026-12-04.md)
and its [machine-readable summary](docs/PERFORMANCE_PASS_2026-12-04.results.json).

## Selected next work — not implemented

1. Semantic coding diagnostics for newly introduced type/name/import errors.
2. Personal preference/correction memory with review, edit and forget controls.
3. Reviewed executable workflows with durable steps and approval/resume gates.
4. Event triggers that launch those approved workflows through existing controls.

These targets reinforce the current coding, memory and automation systems.
[Scope, architecture and completion criteria](docs/plans/2026-12-04-existing-feature-reinforcement.md).
Messaging integrations, delegated agents, editor integration and additional native
platform qualification are not claimed as shipped features.

## Run from source

The qualified native development target is **Windows x64**. Use Node.js 24 with
built-in SQLite, npm, Git and the .NET 10 SDK (or newer) for the command worker
and the startup supervisor. Staging the optional Windows speech and vision
helpers still uses the Windows .NET Framework C# compiler. Some coding
benchmark/workflow checks also need Python 3.

```powershell
git clone https://github.com/metagameznb-stack/inferint.git
cd inferint
npm ci
npm run build:native -- --test-fixtures
$env:INFERINT_DATA_DIR = Join-Path (Get-Location) '.cache/my-development-profile'
npm start
```

The command worker also supports Linux x64 with a systemd user manager and
cgroup v2. Its Linux build uses `node scripts/build-native.cjs --rid linux-x64
--test-fixtures`; this does not qualify the other native adapters or the full
Linux desktop application. See [worker build, protocol and platform support](docs/DOTNET_WORKER.md).

Start an inference server, choose **Discover environment**, review its model and
connection, then open the prompt workspace. A managed server launch is a separate
reviewed action. Use a dedicated development profile.

A fresh checkout contains source, not model weights, native binaries, installers
or a configured user deployment. Optional speech, vision, embeddings and avatar
models have separate preparation/build requirements. Some packaging paths and
qualification fixtures are specific to the development machine; follow the
[developer guide](docs/DEVELOPER_GUIDE.md) before building elsewhere. Packaged
launchers require their referenced release directory to exist.

```powershell
npm test
```

The suite includes native process, permission and worktree tests. Actual app,
media and real-model qualification are separate from ordinary unit tests.

## Documentation

| Purpose | Guide |
| --- | --- |
| Everyday operation | [User guide](docs/USER_GUIDE.md) |
| Detailed feature coverage and limitations | [Feature reference](docs/FEATURES.md) |
| Installation availability and interrupted work | [Recovery and startup](docs/RECOVERY_AND_STARTUP.md) |
| Source architecture and annotated reading paths | [Code walkthrough](docs/CODE_WALKTHROUGH.md) |
| Building, testing and extension | [Developer guide](docs/DEVELOPER_GUIDE.md) |
| All manuals, plans and qualification reports | [Documentation map](docs/DOCUMENTATION_MAP.md) |

## Data and licensing

Keep personal deployments separate from this source repository. Version control
excludes runtime profiles, conversations, credentials, caches, downloaded models,
generated executables and release directories. Source documentation and bounded
content-free qualification summaries are included. Exported setup/session packages
may contain selected private sources and should be handled as private data.

The package is **UNLICENSED**; publishing the source does not change that license
status. Bundled original starter-avatar assets have their own stated terms, and
third-party software/model assets retain their respective licenses and notices.
