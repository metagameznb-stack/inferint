# Inferint

Inferint is a desktop workspace for using and managing local or remote AI models.
It connects to an inference server, keeps your conversations and sources together,
routes speech and images through suitable services, and helps you review, optimize
and recover work.

**Local production release: 0.54.4. Previous production 0.54.3 remains available for rollback.** This
repository contains source, tests and documentation. It does not include model
weights, generated executables, installers, credentials or private conversations.
Committing source does not update an existing installation.

**Qwen4 functional test:** installed 0.54.4 passed **18/19** bounded checks with
real Qwen4-35B-A3B at 32K context, including chat, tools, restart and vision/speech.
The coding implementation passed independent assertions; its full workflow hit
the ten-minute test budget. This is not a clean workflow qualification or a new
production model selection. [Results and limits](docs/qualification-qwen4-35b-2026-12-04/REPORT.md).

The subsequent [source performance pass](docs/PERFORMANCE_PASS_2026-12-04.md)
investigates the coding timeout and measures prompt reuse, durable saves and
desktop/portal update overhead. It is separate from the installed 0.54.4 release.
See [release status](docs/EXECUTION_STATUS.md) and
[qualification and deployment](docs/qualification-0.54.4/DEPLOYMENT.md) and the
[functionality and unfinished-work review](docs/FUNCTIONALITY_AUDIT.md).

**0.54.3** introduced [optional hands-free conversation](docs/HANDS_FREE_VOICE.md): speak, pause to send and hear replies without holding Talk. Headphones support spoken interruptions. Stop voice or Escape closes the microphone. Recorded-input tests passed with native speech services; physical acoustics remain a hardware acceptance check. See [installation and qualification](docs/qualification-0.54.3/DEPLOYMENT.md).

**Installed 0.54.4:** [review reminders, scheduled read-only reports
and existing project checks](docs/AUTOMATIONS.md), then read results in the shared
desktop/browser inbox. Schedules require approval and preserve interrupted runs
for review. This release also includes reviewed skills, queued input and selected-chat recall. [Release verification](docs/qualification-0.54.4/DEPLOYMENT.md).

**Installed usability improvements:** [clearer interface labels and shared tooltips](docs/INTERFACE_HELP.md), with a saved **Tooltips: on/off** button. The desktop model picker preserves the current conversation and draft. These improvements are included in 0.54.4.

**0.54.2** adds [spoken-answer completeness checks and an in-chat voice picker](docs/CONVERSATIONAL_VOICE.md#spoken-answer-completeness), with saved model voices and stoppable samples. The exact packaged executable passed recorded-input voice chat with native CPU STT/TTS and a fixture chat model. See [installation and qualification](docs/qualification-0.54.2/DEPLOYMENT.md).

**0.54.1** repairs premature stream completion and adds [portable projects and
avatars](docs/PORTABLE_PROJECTS_AND_AVATARS.md), including real uploaded sources,
historical receipts and display settings. Imported work requires destination
review. Complex commands support reviewed deadlines up to 30 minutes; existing
approved limits are retained. See the [fix qualification](docs/qualification-0.54.1/REPORT.md).

The separate **0.51.0 alpha source** adds an isolated portable launcher, package
verification and bounded onboarding/restart acceptance. It does not replace the
installed 0.54.4 product. See [alpha preparation and remaining gates](docs/ALPHA_RELEASE.md)
and the [alpha support matrix](docs/ALPHA_SUPPORT_MATRIX.md).

**Installed 0.54.4** includes [avatar controls](docs/AVATAR_GENERATION.md): three
included fictional avatars, static reference pictures, validated PNG/JSON imports
and optional local Klein generation on CPU or an available Vulkan GPU. Choose a
frame beside the prompt, a separate resizable window with sharp/smooth upscaling,
or a transparent conversation background. Every layout preserves proportions.
Generation saves affected conversations, releases authorized models when needed,
then verifies restoration; interrupted handoffs have a durable recovery action.
The [published sheet format](docs/SPRITE_SHEET_FORMAT.md) lets people share avatars
without downloading image models. Display is off by default and uses saved frames.
The local launchers now select 0.54.4; the frozen alpha ZIP remains unchanged.
The earlier [tiny ComfyUI workflow](docs/TINY_SPRITE_WORKFLOW.md) remains an advanced
alternative; the built-in workflow generates the facial variants themselves.

Alpha preparation is proceeding one reviewed step at a time. The
[0.54 source-freeze checkpoint](docs/qualification-0.54.0/SOURCE_FREEZE.md) records
the candidate identity and the remaining packaging and acceptance gates. The
[step 2 packaging review](docs/qualification-0.54.0/PACKAGING_REVIEW.md) records
starter-resource integrity and the generated alpha build/profile identity.

The alpha scope now also includes the [project coding workflow](docs/plans/2026-12-01-project-coding-workflow.md):
specification and brainstorming before coding, resumable milestones, code mapping,
project memory and requirement-linked verification. Its first milestone adds
[project planning](docs/PROJECT_PLANNING.md): natural-language spec building,
pasted/uploaded existing specs, versioned drafts and explicit acceptance.
[M2 milestones](docs/PROJECT_MILESTONES.md) add reviewed task graphs, selected
stopping boundaries and safe restart/resume through the existing coding runtime.
[M3 project mapping](docs/PROJECT_CODE_MAP.md) adds a compact source guide,
JS/TS and Python syntax analysis, current-source excerpts and edit-triggered
related-location review. [M3 source acceptance](docs/qualification-0.54.0/PROJECT_CODE_M3.md)
is recorded for review. [M4 project memory](docs/PROJECT_MEMORY.md) now reuses the
local embedding engine with approved worktree scopes, a bounded incremental
vector cache, fresh keyword fallback and source/decision/check provenance.
[M5 checks and blockers](docs/PROJECT_CHECKS.md) add approved pre-edit baselines,
requirement-linked focused/regression/workflow smoke evidence, currentness gates,
visible manual exceptions and durable blocker answers. [M6 measured the coding
workflow](docs/qualification-0.54.0/PROJECT_CODING_M6.md) with 20 tasks and two real
model families, plus source/restart qualification. The first comparison found no
solved-rate improvement and substantial overhead; coding quality remains experimental.
See the [benchmark method](docs/PROJECT_CODING_BENCHMARK.md) and
[M5 acceptance](docs/qualification-0.54.0/PROJECT_CHECKS_M5.md).
The expanded source is now packaged and qualified for this local Windows update.
A standalone alpha distribution and independent-PC acceptance remain pending.

The pre-M4 source increment adds [availability and remote chat](docs/AVAILABILITY_AND_REMOTE_CHAT.md):
an early watchdog/sign-in setup offer, scheduled maintenance and safe repair,
the existing improvement-review controls, and an optional password-protected
Tailscale Funnel portal serving the same chat workspace and primary model.
Remote devices need only a browser, URL and password. Files, speech, vision, web,
co-work and approved coding reuse the existing services and controls. This is
shared owner access, including desktop history, not per-person accounts. Existing
text-only grants require a new password and local review to expand access.
The Windows supervisor still starts after sign-in; it is not a pre-sign-in service.

The **0.50.0 release** adds [automatic first-run server discovery and executable setup](docs/AUTOMATIC_SERVER_SETUP.md).
It finds running servers on known, saved and OS-reported local listening ports.
When no server is running, the first-run screen can select its executable and
reuse the existing reviewed managed-launch flow, including a llama.cpp model picker.
It retains the **0.49.0** shared [model limits and settings inventory](docs/MODEL_SETTINGS_DISCOVERY.md):
MTP/speculation, native versus configured/extended context, output limits, thinking,
sampling and other controls, with evidence and existing review/staging. Read-only
discovery does not enable features or claim their effects are verified. It retains
the **0.48.0** [three-stage server compatibility](docs/ADAPTIVE_INFERENCE_ADAPTERS.md):
included native adapters first, offline fitting for unknown OpenAI/Anthropic APIs,
then optional web/local-model proposals tested before activation. Saved data
definitions route normal chat without installing executable adapter code. It retains
the **0.47.0** expanded inference-server catalogs, nested validation,
and reviewed full launch-array restarts for owned servers. It adds TabbyAPI,
KoboldCpp and TGI detection, plus declared MLX-LM/LMDeploy launch adapters. The
[16-family research and coverage report](docs/INFERENCE_SERVER_COVERAGE.md) explains
native reload opportunities and controller limits. It retains
[reviewed native-settings application](docs/NATIVE_SETTINGS_APPLY.md):
request presets, managed startup/config/environment restarts, and separate Ollama
model profiles. It preserves ownership, resource checks and explicit confirmation.
It extends [upstream setting imports and shared inference
adapter contracts](docs/ADAPTER_MAINTENANCE.md), reducing central server-specific
dispatch while preserving native control and verification gates. Imported definitions
record provenance without claiming verified effects. It retains the
[editable master prompt](docs/MASTER_PROMPT.md)
with version history and rollback. Active instructions travel in private GitHub
setup snapshots; full offline deployment carries the history. Backend and actual
source-app checks cover the editor, routing and restore flows using simulated
inference/GitHub services. These features are included in the installed 0.50.0 update;
the [deployment record](docs/qualification-0.50.0/DEPLOYMENT.md) states its acceptance scope.
The [GitHub setup backup](docs/GITHUB_BACKUP.md) flow retains reviewed uploads,
exact readback and restore, with model weights and personal data excluded.

**Harness workflow source follow-up:** [queued corrections, safe skill import/build
and selected-history recall](docs/WORKFLOWS_AND_RECALL.md) are available in source. Imports and AI
workflow proposals stay inactive until reviewed; no downloaded skill scripts run.
On-demand optional-tool discovery remains experimental and off by default.
Installed production stays 0.54.3.

## Start reading here

| You want to… | Read |
| --- | --- |
| Use Inferint without reading code | [User guide](docs/USER_GUIDE.md) |
| See what each feature supports and where its limits are | [Feature reference](docs/FEATURES.md) |
| Recover a crash, arrange automatic restart, or launch a related server | [Recovery and startup](docs/RECOVERY_AND_STARTUP.md) |
| Understand the code section by section | [Code walkthrough](docs/CODE_WALKTHROUGH.md) |
| Build, test or extend the project | [Developer guide](docs/DEVELOPER_GUIDE.md) |
| Read long chats or help blocked research from a phone (source follow-up) | [Chat history and remote assistance](docs/CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md) |
| Find every component manual, plan and evidence report | [Documentation map](docs/DOCUMENTATION_MAP.md) |

## What you can do

- **Connect and discover:** inspect a bounded local environment or explicitly add
  a compatible HTTPS/loopback endpoint. Native adapters distinguish server/model
  facts from unsupported or unknown capabilities.
- **Use one conversation:** type, attach supported text/code/PDF/Office/image/audio
  files, dictate, talk, read answers aloud, or select supported visual inputs.
  Auto, Chat and Coding choose the execution workflow.
- **Work with media:** reuse configured resident/local/custom speech and vision
  services; inspect OCR, descriptions, selected windows/cameras and sampled video.
- **Keep knowledge:** create Memory Spaces, import selected sources and use scoped
  keyword or local semantic/hybrid retrieval with attributed evidence.
- **Research the web:** use built-in research without a required paid search API
  key; hand blocked pages to the user and continue through a scoped browser helper
  or explicit manual share/resume.
- **Run bounded coding tasks:** define acceptance criteria, approve a workspace
  and fixed command recipes, review results and require verification evidence.
- **Manage and optimize:** separately authorize owned runner controls, inspect
  hardware/resource evidence, stage settings and run admitted measured trials.
- **Recover clearly:** retain partial output, distinguish restored data from
  rebuilt context, and reconcile uncertain tool effects before continuing.
- **Stay available:** optionally use a model-free Windows user-session supervisor,
  sign-in startup, bounded retries and a separately reviewed managed runner.
- **Move a configured setup:** export supported local components/settings/assets
  into a verified Windows deployment package with destination planning and rollback.

These are scoped capabilities, not a promise that every model, server flag,
website, document or hardware combination is fully supported.
[Coverage details](docs/FEATURES.md) state the important differences.

## Use the existing installation

On the original development PC, **Start-Inferint.cmd** launches the qualified
production build with its persistent data folder. **Start-Inferint-Source.ps1**
is a separate development launcher. In a fresh GitHub checkout, packaged launchers
will not work until their referenced release exists.

Start your model server, choose **Discover environment**, review the detected
endpoint/model and confirm it. Then open **Prompt**. Use **Connections** for an
explicit endpoint or authentication setup. Remote endpoints require HTTPS.
Discovery is read-only; management needs additional permission.

For automatic availability, open **Managed runners → Configure automatic
startup**, or ask in Auto mode: **Set up Inferint as a service**. Review and confirm
the form. It configures a current-user supervisor **after Windows sign-in**.
It does not install a pre-sign-in system service. Closing a supervised window
keeps the app available in the notification area; Pause/Resume and Quit are explicit.

## Develop from source

Windows x64 is the currently qualified native development target. Use Node.js with
built-in SQLite support, npm and the Windows .NET Framework C# compiler.

```powershell
npm ci
npm run build:native
$env:INFERINT_DATA_DIR = Join-Path (Get-Location) '.cache/my-development-profile'
npm start
```

Use a separate development profile. Optional speech, vision, desktop-observation
and embedding features need their documented native builds and pinned resources.
They are not downloaded or installed merely by cloning this repository.
See [the complete development instructions](docs/DEVELOPER_GUIDE.md).

```powershell
npm test
```

The complete suite includes native process/permission checks. Application and
native supervisor qualification also have explicit fixture entry points; see
[the qualification report](docs/qualification-0.40.0/REPORT.md). A passing fixture
does not qualify every third-party model or replace physical-machine/reboot tests.

## Important distinctions

**A connection is not ownership.** Inferint does not stop, restart or adopt a
foreign server merely because its endpoint responds.

**Staging is not applying.** Definitions and proposed values do not prove a server
honors them. Applying requires the mapped control path, authority and checks.

**Restoring data is not replaying actions.** Saved conversation/tool results are
retained. Unknown external effects remain paused for review. A restored KV file is
not proof of actual cache reuse.

**A size limit is not a resource guarantee.** PDFs have a 2 GiB admission ceiling,
plus independent page/text/time/disk/memory budgets. Files are not all sent whole
to the model. Coverage must be checked.

**A desktop supervisor is not a pre-sign-in service.** The current Windows
mechanism starts in the signed-in user's session. Native Linux service/media/
deployment acceptance and a separate headless pre-sign-in architecture remain open.

**Optimization is measured and bounded.** Current empirical coverage is narrower
than server attachment support; dense/MoE and speculative methods cannot be assumed
equivalent. Logs suggest candidates but do not establish universal best settings.

## Data, privacy and portability

Runtime data includes private transcripts, attachments, knowledge, logs and
protected keys. Source control excludes local profiles, caches, backups, downloaded
models, generated binaries and release directories. Qualification Markdown reports
are retained; raw databases, screenshots and local receipts are not uploaded.

Back up the complete data folder while the app is closed. Use **Export setup…**
for moving a configured deployment and portable session bundles for supported
conversation transfers. Keys, process ownership, execution approval and startup
grants are account/machine-specific; they are not blindly reproduced on another PC.

Selected export assets and knowledge can be plaintext package content. Protect
packages as you would the source data. Remote model providers, websites and
connectors have their own data handling and account requirements.
Read [security](docs/SECURITY.md), [logging](docs/LOGGING.md) and
[deployment](docs/CONFIGURED_DEPLOYMENT.md).

## Project status and license

This remains an unsigned desktop preview with explicitly bounded qualification.
The versioned [execution status](docs/EXECUTION_STATUS.md),
[development plan](docs/DEVELOPMENT_PLAN.md) and
[milestones](docs/milestones.json) distinguish implemented work from remaining
acceptance. Historical feature delivery documents are indexed in the
[documentation map](docs/DOCUMENTATION_MAP.md).

The project package is **UNLICENSED**. This private source snapshot grants no
public redistribution license. Third-party dependencies and model assets retain
their respective licenses and notices.
