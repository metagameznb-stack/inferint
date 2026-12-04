# Inferint user guide

This guide describes installed 0.54.1. The development PC's launchers select
0.54.1 after packaged/local-update checks. This update did not reboot Windows;
the earlier reboot/sign-in evidence belongs to 0.40.0. Other installations can differ. See
[release status](EXECUTION_STATUS.md) before expecting a new control in an older app.
The [local update record](qualification-0.54.1/DEPLOYMENT.md) and
[functionality audit](FUNCTIONALITY_AUDIT.md) explain qualification and known gaps.

**Installed 0.54.1:** first run recommends watchdog/startup setup.
**Availability and remote chat** collects startup, scheduled maintenance, safe
repair, improvement-review schedules and optional password-protected browser chat.
See the [setup guide and limits](AVAILABILITY_AND_REMOTE_CHAT.md). The remote device
only needs a browser/URL/password; the host uses Tailscale Funnel. Full chat
shares the desktop workspace, primary model, enabled tools and media workflows.
Imports upload from the browser; outputs and approved workspace files can be
downloaded. Chat approvals appear in the browser. Host administration stays local.
Existing restricted-text grants stay restricted until locally reviewed with a
new password. See [full-client qualification](qualification-0.54.0/REMOTE_FULL_CHAT.md).

**Project coding M4 (installed 0.54.1):** open the project's **Project memory and
retrieved evidence** panel after approving a mapped coding workspace. Review
its worktree/exclusions, optionally choose the existing local embedding provider,
and refresh/search the bounded project index. Keyword fallback remains available;
notebooks and execution permissions keep their existing rules. See
[setup, limits and freshness](PROJECT_MEMORY.md).

**Project coding M5 (installed 0.54.1):** open **Checks, evidence and blockers (M5)**
in the project panel. Review checks using approved command recipes, capture and
review the starting baseline, then build. Focused checks follow tasks; regression
and workflow smoke checks gate milestone boundaries. The panel shows current
requirement results, logs, manual observations, explicit waivers and actionable
blocker questions. See [the complete workflow](PROJECT_CHECKS.md).

**Project coding M6 (installed 0.54.1):** [real-model measurements and source qualification](qualification-0.54.0/PROJECT_CODING_M6.md)
are recorded. Coding remains experimental: a passing selected check can miss a
required edge case, and some model/server combinations do not make usable tool
calls. Review changes and test the behavior you need. The benchmark is a separate
developer command; it does not run automatically in your conversations.

**Moving a setup or project:** [portable projects and avatars](PORTABLE_PROJECTS_AND_AVATARS.md)
explains what travels and what needs review on the new computer. New packages
need a 0.54.1-or-newer reader. For slow checks, edit the command timeout and total
run budget under **Configure coding workspace**, then review the new policy.
A 10-minute command timeout is `600000` milliseconds; the total run budget must
also cover model responses and other checks.

## 1. What Inferint does

Inferint is the application around your AI models. It keeps conversations, routes
files and media to appropriate tools, helps manage selected inference servers,
and records enough state to review and recover interrupted work.

An **inference server** is the program that actually runs a model. Inferint can
connect to a server already running, or launch a server from a managed profile you
approve. Connecting does not give Inferint permission to stop or reconfigure it.

Most features run locally. A remote model endpoint, a website, or a connector can
send information outside the computer. Check the selected connection and enabled
capabilities before using private information. Inferint does not include a hosted
AI subscription or promise that an external provider is free.

Words used in the controls:

| Word | Plain meaning |
| --- | --- |
| Model | The trained AI data and computation that produces an answer |
| Token | A model-specific piece of text; it is not necessarily one word |
| Context | The active instructions, conversation and evidence supplied for a request |
| KV cache | Internal model memory that can avoid repeating some text processing |
| GPU / VRAM | Graphics processor / its dedicated memory; separate from ordinary system RAM |
| Quantization | Storing model/cache numbers with less precision, trading memory and possibly accuracy |
| Offload | Placing supported model/cache work on another processor or memory pool |
| Adapter | Code that translates Inferint's common concepts into one server's actual interface |
| Checkpoint | A saved restore point; it does not automatically undo outside effects |
| Grant | A specific reviewed permission, not a blanket promise of full control |

## 2. Launch and choose your data

For the existing installation, use **Start-Inferint.cmd**. Its companion PowerShell
launcher selects the installed executable and the `desktop-data` folder. The
development launcher uses a separate workspace. A source checkout from GitHub
does not contain these local data folders, model downloads or packaged executables.

The data folder contains conversations, settings, attachment copies, checkpoints,
local knowledge and recovery records. Keep it on persistent storage with enough
free space. To back it up, close Inferint and copy the whole folder. Copying only
`state.json` misses attachments, protected runtime records and memory assets.
OS-encrypted keys may be tied to the original Windows account/computer; a raw
folder copy is not a portable deployment. Use the export workflows for moving.

If an error says saved state is unreadable, preserve the original file and the
reported backup. Do not replace it with an empty file to dismiss the error.

## 3. Discover your environment

In **0.50.0**, first-run discovery starts automatically.
If no server is running, **Choose server executable…** opens the existing managed
setup, with a model picker for llama.cpp. Save, review Start, then confirm the
detected environment. See [automatic server setup](AUTOMATIC_SERVER_SETUP.md).
On an already-configured installation, the existing environment reconnects;
choose Discover environment to review a different server.

1. Start a compatible inference server and load the model you want to use.
2. Review automatic results, or choose **Check again** / **Discover environment**.
3. Review the found endpoint, server identity, models and hardware observations.
4. Confirm the environment you want to use.
5. Open **Prompt**, select a model and ask a simple question.

Discovery checks a bounded list of local endpoints; it does not scan your network.
Use the manual port retry or **Connections** for another endpoint. Remote endpoints
require HTTPS. Credentials belong in the connection's protected settings, not in
the URL. A server requiring a key may need a manual connection before discovery
can inspect it.

An **Unknown** field means Inferint cannot establish the fact. A model name, an
API compatibility claim or a successful text answer does not prove support for
images, audio, tools, every server setting, or a particular context length.

## 4. Understand the workspace

| Area | Use it for |
| --- | --- |
| Prompt | One conversation with typed input, sources, dictation, voice and supported visual inputs |
| Connections | Server URLs, model lists and authentication |
| Dashboard | Hardware evidence, model/runner settings, resource checks and eligible optimization |
| Managed runners | Approved launch profiles, start/stop/restart and automatic-startup setup |
| Coding settings | Execution preferences and optional worker identity |
| Memory | Named knowledge spaces, source imports and retrieval settings |
| Vision / Speech | Detailed model, input, playback and analysis settings reused by Prompt |
| Co-work | A selected browser/window/camera/video with observed evidence and reviewed actions |
| Web research | Search jobs, sources, blocked-page handoff and continuation |
| Capabilities | Available tools, permissions, provider state and uncertain-operation review |
| Activity log | Recent actions; detailed diagnostics also live on Dashboard |

Some specialist areas require **Show advanced preview features**. A feature being
listed is not permission to use it; enable its capability and choose its required
models or devices explicitly.

## 5. Use the universal composer

The **Auto / Chat / Coding** selector chooses the execution workflow.

- **Auto** routes a clear coding request toward coding setup. Ambiguous requests
  ask for a route choice. Ordinary questions use chat.
- **Chat** answers in the conversation. Reading an attached code file does not
  authorize modifying the project.
- **Coding** uses a tracked task and an approved project/command configuration.
  Missing setup is saved for review rather than bypassed.

**Installed 0.54.1:** new Coding conversations first open
[project planning](PROJECT_PLANNING.md). Describe an idea in your own words or
paste/upload an existing spec. Reply conversationally, review the draft and accept
its observable checks. Then review [milestones](PROJECT_MILESTONES.md), choose a
stopping point and configure coding access. Enable the local map in that approved
setup to use [project maps and related-change review](PROJECT_CODE_MAP.md): explore
files, find possible callers, read current excerpts and record follow-up decisions.
Coverage limits and stale results are visible. Existing legacy tasks keep the earlier workflow.

**Attach file or image** copies a selected original into conversation storage.
Choose the image operation where appropriate, then send your question. Attaching
does not itself run image inference. Drafts and selected-source records are
retained; a processing failure does not silently send a partial question.

| Input | Current admission ceiling | Meaning |
| --- | --- | --- |
| UTF-8 text, Markdown or supported code/text formats | 256 KiB per file | Source text, not permission to execute code |
| PNG / JPEG | 5 MiB per file, plus image-dimension checks | Describe or extract text with the selected vision route |
| PDF | 2 GiB per file | An engineering ceiling; complex PDFs can still fail bounded admission/processing |
| DOCX / XLSX / PPTX / ODT / ODS / ODP | 20 MiB per file | Text/cell extraction; not full Office rendering or macro execution |
| WAV / MP3 / M4A / OGG / FLAC | 20 MiB, at most ten minutes | Transcription through the enabled speech route |
| Camera, screen, window or video selection | Separate visual-source controls | A selected live source is not a permanently bundled capture device |

A message accepts at most eight attached files. Referenced originals share an
8 GiB conversation budget; smaller text/image/Office/audio assets also share a
64 MiB media budget. These are admission limits, not promises that an entire file
can fit in the model's context. The host also limits the evidence sent to a model.
KiB, MiB and GiB use multiples of 1,024 bytes; they are slightly larger than the
corresponding decimal KB, MB and GB labels often used for disks.

Large PDFs are copied with bounded buffers and processed in a sandbox. Ingestion
records page progress and can reuse completed work. Text layers are preferred;
scanned pages require OCR. Page count, extracted-text size, per-page time, whole-job
time, free disk and parser working memory have independent limits. A PDF with many
compressed images can cost far more to decode than a larger text-only PDF. There
is no reliable rule that a 2 GiB PDF needs exactly twice a 1 GiB PDF's resources.
The parser also reserves a file-sized address-space buffer; bounded copying does
not make parsing constant-memory. Narrow the page range or split a problematic
document. Check page coverage before assuming the answer considered everything.

For selected visual sources, reselect live devices and source files after a
restart when asked. Saved interpretations remain evidence in the conversation;
they do not prove the camera or screen still shows the same thing.

Details: [composer and coding flow](PROMPT_CODING_FLOW.md).

## 6. Speak, listen and see

Enable speech before using it. **Dictate** produces an editable draft. Review it
and send; dictation does not send automatically. **Voice conversation** uses
Talk/Stop controls and can send a completed spoken turn through the same workflow
router. **Read aloud** plays a completed answer. **Stop audio** stops playback.
Device, voice, speed and recognition settings remain in **Speech**.

Recognition and synthesis are separate capabilities. A model that accepts audio
does not necessarily produce audio. Automatic routing uses a confirmed resident
capability first; a confirmed unsupported capability can select the configured
local fallback. Unknown/offline capability asks for an explicit choice. A failed
inference is shown rather than silently changing models.

Vision uses the same resident-first/local/custom selection in Prompt and the
specialist view. OCR is text recognition; it can misread names, digits and small
print. Image descriptions and inferred actions can be wrong. Review important
details against the original preview. Models and workers share resource checks;
an optional worker does not have permission to evict the main model.

Details: [speech](SPEECH_MODELS.md), [voice conversation](CONVERSATIONAL_VOICE.md),
[vision](VISION_MODELS.md), [visual voice](VISUAL_VOICE.md).

## 7. Use Co-work and local video

Choose a public browser page, a PC window or a camera, then capture an observation.
Ask about that observation. A proposed click, text entry or scroll is a proposal:
review and apply it separately. Changing the page or using it manually invalidates
stale proposals. The isolated Co-work browser is separate from your personal
Chrome/Edge session and clears its session when closed.

Local video supports sampled frames, bounded audio transcription and segmented
analysis for longer ranges. Pause completes the current bounded operation; Resume
continues that session's remaining work. This pause state does not survive closing
the app. Timeline search searches retained text; timestamp preview is a still
frame. Short-clip motion analysis adds heuristic object tracks and movement
candidates. A track ID is not a person's identity, and sampled observations do
not establish activity between samples or real-world speed.

Details: [Co-work](COWORK.md), [long video](LONG_VIDEO.md), [motion](MOTION_VIDEO.md).

## 8. Keep knowledge in Memory Spaces

Create a named space, add notes or import supported sources, then select which
spaces this conversation may search. No selected space means no memory retrieval.
Reading a website does not automatically save it to memory. Saving a research
page creates an independent knowledge source.

Keyword search matches text. Semantic search uses an embedding model to turn
passages into numerical vectors, then searches for related meaning. Hybrid search
combines both. Build a vector generation for the chosen space after its embedding
profile has been probed. Changing the model, dimensions or chunk recipe requires
a compatible new generation; an old index is not silently relabelled.

Retrieved passages are attributed evidence, not standing instructions. The base
assistant prompt currently lives in source code; a general editable, versioned
master-prompt/SOUL.md editor is not delivered by this recovery increment.

Details: [Memory Spaces](TOPIC_MEMORY.md), [semantic retrieval](TOPIC_MEMORY_SEMANTIC.md),
[Qwen preparation](QWEN_MEMORY.md).

## 9. Research websites and handle a blocked page

Enable built-in web research, ask a research question and inspect its source
coverage. A blocked page becomes a handoff, not evidence. Open it, complete its
login or verification yourself, then share the accessible page back. The paired
Chrome/Edge helper can watch the explicitly selected requested page and resume
its unchanged waiting task after stable readable content arrives. Manual
Share/Paste/Resume remains available.

Watching expires after fifteen minutes. Cross-site navigation, account/model/task
changes, cancellation, expired grants and lost session evidence can require
another review. Cookies and sessions can expire; one successful login is not
permanent access. Partial or inaccessible sources remain labelled. Inferint does
not guarantee access to Cloudflare, Reddit or any other protected site.

Details and helper installation: [Web research](WEB_RESEARCH.md).

## 10. Manage a server and optimize carefully

Create a launch profile in **Managed runners** with an existing executable,
argument array, endpoint and optional recovery setting. Saving is not launching.
Use **Start** to review the actual command. Stop/restart applies only to the owned
process tree. An already-running external server remains externally owned.

Dashboard distinguishes supported settings, observed values, defaults, unknown
values, resource feasibility and control authority. Staging is a proposed
configuration; Apply is a separate reviewed operation. Startup settings may need
a restart and rollback transaction. Native/request settings can have different
scopes even when their names look alike.

Optimization starts with measurements and a defined workload. Token generation
speed, first-token delay, prefill work, context capacity and resource use can trade
off against one another. A smaller context can help latency but fail a longer task.
Quantized KV, offload, speculative decoding and model-specific MTP require actual
runner/model support and comparable tests. No method always improves every model.

Automatic experiments are intentionally narrower than connection support. They
change bounded settings, watch resources, restore between trials, reproduce
promising results and separately gate Apply. Unknown geometry or an unsupported
native control can hold a trial. Usage logs help identify candidates; they do not
prove that a configuration is best on every workload.

Details: [runner controls](RUNNER_CONTROL.md), [adapter coverage](RUNNER_ATTACHMENT_ADAPTERS.md),
[current optimization status](EXECUTION_STATUS.md), [resource foundation](HARDWARE_OPTIMIZATION.md).

## 11. Recover after interruption and configure startup

Open the affected conversation and choose **Review recovery report**. Read the
Restored, Context and cache, Interrupted, and reconciliation sections. Saved output
is retained. Context may need rebuilding. Unknown tool effects must be reviewed
before the next request. Restoring a conversation never undoes external changes.

For automatic restart, open **Managed runners → Configure automatic startup**, or
ask in Auto mode: **Set up Inferint as a service**. This opens setup locally; it
does not ask a model to install anything. Review settings and confirm them. You
can independently choose restart supervision, sign-in startup and a related
managed runner. Selecting the runner authorizes its next-start launch after checks;
it does not immediately load a model during setup.

The Windows implementation is a user-session supervisor: it starts after sign-in,
can relaunch the approved app when absent, and leaves uncertain work paused. It
does not run the desktop app before sign-in. Pause persists until resumed, even
across a reboot. Close hides the supervised app; use the notification-area menu to
open it or **Quit Inferint and pause automatic restart**.

Full procedures, examples and troubleshooting: [Recovery and startup](RECOVERY_AND_STARTUP.md).

## 12. Export, move, update and roll back

Use **Export setup…** to inventory the configured application, supported local
backends, models, settings and selected shared assets. Conversation history and
credential export are separate choices. Review what remains shared externally and
what needs an account on the destination.

Copy the entire package directory to the other Windows PC and run **Setup.cmd**.
Keep its manifest, objects and setup subdirectory together. Setup verifies hashes,
space, hardware and ports; unresolved required components block installation.
Different hardware may require a packaged compatible runtime or an explicit
adaptation. The installer does not silently choose another model.

Installation uses versioned application/data pairs. A failed new installation
does not activate that version. **Restore previous version** switches to its saved
pair; it does not merge later changes from the newer data folder. Startup grants,
process ownership and execution authority are machine/account-specific and need
destination review. A portable conversation bundle is a smaller workflow for
moving conversation records and supported attachments; it is not a full setup.

Details: [configured deployment](CONFIGURED_DEPLOYMENT.md), [session bundles](SESSION_BUNDLES.md).

The GitHub backup flow offers **Backup and restore…** in the sidebar.
Choose a private GitHub repository, review the complete small setup profile, then
confirm upload. Inferint reads it back before saying it is verified. To recover,
refresh saved backups, review one, and confirm restore while Inferint is idle.
Resource safety settings are applied; selected skills, connection references and
generation presets are saved as review files, with skills inactive. Model weights,
programs, conversations and credentials are excluded. This feature is included
in installed 0.50.0. See [GitHub backups](GITHUB_BACKUP.md).

Choose **Master prompt…** in the sidebar to write standing
instructions, inspect **Effective base prompt**, then **Save new version**. To roll
back, load a history entry into the editor and save it as a new version. Loading
alone changes nothing. The active text travels in GitHub setup backups; configured
offline deployment carries its history. The feature has backend and
simulated-service app coverage and is included in installed 0.50.0.
See [Master prompt](MASTER_PROMPT.md).

## 13. Find help and understand a failure

Read the visible error before changing settings. Stop the affected operation,
preserve the draft and records, and check the selected server/model, capability,
source and resource headroom. For recovery, inspect actual external state before
marking a tool completed or not executed. If you cannot determine the outcome,
leave it unknown.

Use **Activity log** for recent actions and Dashboard's durable diagnostics for
correlated events. Treat raw transcripts, runner output, packages and diagnostic
exports as private data. See [logging](LOGGING.md), [security](SECURITY.md),
[feature coverage](FEATURES.md) and the [documentation map](DOCUMENTATION_MAP.md).
