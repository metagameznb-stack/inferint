# Installed production 0.54.4 — reviewed workflows and automations

2026-12-04: both launchers and the owned notification shortcut select **0.54.4**.
This installs H0–H4: explicit action inventory, queued corrections/follow-ups,
reviewed instruction skills, selected-history recall, inactive learned workflow
drafts, and approved reminders/reports/project checks with a shared inbox. It also
includes desktop model-switching improvements, shared tooltips and recent chat,
checkpoint and remote web-assistance repairs. Optional tool discovery remains
experimental and off by default; H5+ remains proposed.

All **1,498 regression tests passed**. The exact packaged executable passed the
desktop/authenticated-portal/restart journey, scheduled work and inbox persistence,
12-view startup, and native CPU STT/TTS voice selection/sample, two hands-free
turns and spoken interruption. Model, tunnel and confirmation fixtures were used;
audio was recorded and playback muted. A disposable complete profile copy retained
all saved state and successfully migrated runtime data to schema **9**.

The complete 139-file production profile is hash-verified, backed up and unchanged.
Previous production **0.54.3** is retained. The installed app is closed and ready
for its next normal launch; no reboot or startup-policy change was performed.
Physical acoustics, public-tunnel use and independent-PC acceptance remain open.
See [installation, checks and rollback](qualification-0.54.4/DEPLOYMENT.md).

The records below describe earlier source and delivery stages. Their statements
about being uninstalled or unpushed describe those stages, not current 0.54.4.

---

## Previous local update: 0.54.3 — optional hands-free conversation

2026-12-03: both launchers and the owned notification shortcut select **0.54.3**.
The complete 139-file profile is hash-verified, backed up and unchanged. Previous
production **0.54.2** is preserved. Open Inferint normally, expand Voice controls,
select **Interaction → Hands-free**, then **Start hands-free**. Push-to-talk stays
the default after restart.

All **1,404 source tests** passed. The exact packaged executable passed automatic
turns, active-playback spoken interruption with headphones enabled, push-to-talk,
native CPU STT/TTS, voice selection/sample, worker cleanup, startup and portal
restart. Audio was recorded, output muted and primary model/tunnel fixtures used.
Physical acoustics, public-portal microphone use and independent-PC acceptance
remain open. No reboot or startup-policy change; first normal production launch
is pending. See [qualification and installation](qualification-0.54.3/DEPLOYMENT.md)
and [usage and limits](HANDS_FREE_VOICE.md).

## H4 automations source follow-up

2026-12-04: reviewed reminders, native-read reports and existing approved project
checks now have durable schedules and a shared desktop/portal inbox. Native
transactions bind approval, claim each occurrence before work and publish results
without replaying interrupted actions. Interactive work takes priority. Browser
sessions approve creation; background jobs do not retain those sessions or device
access. Named-zone schedules handle DST explicitly and coalesce missed intervals.

The complete regression run passed **1,496 tests**; final automation/host checks
passed **25/25**. Actual desktop/browser/native-check/report/restart acceptance
passed. A bounded local 4B drafting-path probe passed three fixed cases: one model
case and two deterministic cases; this is not broad language-model qualification.
Runtime schema is **9**, with checked schema-8 migration backups. No production
profile or installer was updated, no public tunnel was created and nothing was
pushed. [Usage and rollback](AUTOMATIONS.md), [qualification](qualification-automations-2026-12-03/REPORT.md).
Installed production remains **0.54.3**. H5+ remains proposed.

## Harness workflows H0–H3 source follow-up

2026-12-03: explicit client action inventory, durable corrections/follow-ups,
safe instruction-skill import/build/review, optional tool discovery, selected-chat
recall and opt-in workflow proposals from verified coding work are implemented
in source. No downloaded skill scripts run. Source/candidate scans are separate;
static pattern checks are not a safety certificate. [Usage and rollback](WORKFLOWS_AND_RECALL.md),
[research](research/2026-12-03-harness-comparison.md), [plan](plans/2026-12-03-harness-capability-expansion.md)
and [qualification](qualification-harness-2026-12-03/REPORT.md).

The full regression run passed **1,469 tests**; final affected checks passed
**65/65**, including stop/race custody. Actual source desktop/browser/restart
journeys passed. One existing 4B model completed two paired held-out coding cases
and three paired offline research cases; these small samples establish no general
quality gain. Tool discovery reduced schema input but had mixed exact-answer
results and remains off by default. H4 was subsequently implemented above. Installed **0.54.3**,
its profile and its archive are unchanged; no installer promotion or GitHub push.

## High-priority chat and web source follow-up

2026-12-03: completed audit items A-C: incremental message rendering, paged portal
history and revision/metadata updates; separate durable draft/conversation
checkpoints and bounded log reads; authenticated cross-device page-text sharing
with guarded original-task continuation. Deployment upgrades and offline readers
understand the new checkpoints. **1,441 source tests passed**, along with actual
isolated desktop/portal/restart, history/resync and manual/automatic/remote web
journeys. Model, page and tunnel responses are fixtures; native command and
runtime paths are real. Physical mobile/site/public-network acceptance remains.
Installed production is still **0.54.3**; no package was promoted or GitHub push
made. See [usage and rollback](CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md) and
[qualification](qualification-high-priority-2026-12-03/REPORT.md).

## Workflow-review source follow-up

2026-12-03: repaired desktop-history/primary alignment, portal draft receipt
budgeting, nine unimplemented RPC names, duplicate help observer work, model-save
rollback and modal tooltip placement. **1,426 source tests** and the actual
desktop/portal restart journey passed. Installed production stays **0.54.3**.
[Prioritized review](WORKFLOW_REVIEW_2026-12-03.md) and
[qualification](qualification-workflow-review/REPORT.md).

## Interface usability and help source follow-up

2026-12-03: clearer navigation and setting labels, shared dynamic control/panel
help, and a saved **Tooltips: on/off** switch are implemented in source. All twelve
views had zero missing help entries; desktop and authenticated portal workflows,
reload/restart preferences and **1,417 source tests** passed. Physical phone and
complete accessibility acceptance remain separate. Installed production stays
**0.54.3**. [Guide](INTERFACE_HELP.md) and [qualification](qualification-interface-help/REPORT.md).

## Desktop-only model switching source follow-up

2026-12-03: the desktop model selector preserves the current conversation, draft,
sources and project link. Voice pauses; active work/recovery blocks switching.
The portal follows the desktop and cannot call primary-select. **1,410 source
regressions**, the actual desktop/shared-portal UI journey and restart passed.
Model/tunnel responses were fixtures; real weight-loading latency remains
unbenchmarked. Installed production stays **0.54.3** pending a qualified app
update. [Usage](MODEL_SWITCHING.md) and [qualification](qualification-model-switch/REPORT.md).

## Previous installed production 0.54.2

# Installed production 0.54.2 — spoken answers and voice samples

2026-12-03: both Start-Inferint launchers and the owned notification shortcut now
select **0.54.2**. All 139 production profile files are independently backed up
and unchanged. **0.54.1** remains intact for rollback. The app is closed, ready
for the next normal launch; no reboot or startup-policy change was made.

The exact archive passed native CPU STT/TTS voice selection, sample playback and
a recorded-input conversational turn using a fixture primary model. Packaged
startup, planning, milestones, CPU memory and portal workflows passed, including
restart. The implementation matches the source that passed 1,385 regressions.
Real 35B spoken-answer quality checks are recorded separately below. Physical
devices, a public tunnel and an independent PC were not qualified.
See [the installed-update record](qualification-0.54.2/DEPLOYMENT.md).

## Prior spoken-answer source follow-up

2026-12-02: conversational Chat now instructs complete multi-part answers, checks
requested unambiguous source error/status codes, and allows one tool-free repair.
Repeated omissions withhold playback. English synthesis spells labelled codes;
**E42** is spoken **E four two**. Chat now offers **Voice & sample**, with TTS-only
voice loading, saved model/provider selection, Play/Stop and stale-binding guards.

The corrected **35B/32K multimodal replay passed 11/11**. The final source
regression passed **1,385 tests**, zero failures. Native speech
retranscription retained E42 and backup preservation; no OOM occurred. A separate one-case voice-chain recheck passed after final input hardening. Desktop
voice selection/sample and portal/restart checks passed. Earlier omission and
pronunciation failures remain recorded. Full qualification counts,
UI/portal scopes and limits are in [the follow-up report](qualification-spoken-answers/REPORT.md).
Installed production remains **0.54.1**; no installer, production profile,
startup policy, frozen alpha tag, public tunnel or GitHub push changed.

## Previous coding reliability source follow-up

Multimodal follow-up: **10/11 real 35B checks passed** with its matching vision
projector. A spoken reply omitted a requested error code despite correct visual
evidence; the failure was reproduced and retained. Desktop vision, speech,
portal/restart, seven media-format decoder checks and **99 focused regressions**
passed with their stated fixture/device limits. See
[multimodal qualification](qualification-multimodal-35b/REPORT.md).

2026-12-02: bounded proposal repair and host-managed HTTP smoke command routing
are implemented in source. The review panel identifies repaired spec drafts;
milestone graphs use the same validator feedback loop. See
[behavior and research](CODING_RELIABILITY.md) and
[qualification](qualification-coding-reliability/REPORT.md).
Final source regression: **1,366 passed**, zero failures. Both isolated app/restart
journeys passed. Real-model planning passed; repeated persistence checks retained
a context-limit interruption, so coding remains experimental.
A subsequent requested **32K** replay passed planning and both persistence
workloads; save-state used an 18,406-token prompt. Context was the only inference
setting changed. Production context defaults remain unchanged. See the
[32K follow-up](qualification-coding-reliability/REPORT.md#requested-32k-follow-up).
A **Qwen3.5-35B-A3B Q4_K_M** stress replay also passed planning and both workloads
at 32K, with CPU expert offload, zero recovery attempts and no OOM. Workloads took
about 5½ minutes each; prefill was the main cost. See
[the separate model report](qualification-coding-reliability/MODEL_35B_A3B.md).
Installed production remains **0.54.1**; this increment has no production-package
or independent-PC acceptance claim. The frozen M6 scores remain unchanged.

## Production 0.54.1: stream completion and portable project state

2026-12-02: the production launchers and owned notification shortcut now select
**0.54.1**. All 139 production files remain unchanged with a verified complete
backup; first normal launch is pending. No reboot or startup-policy change.

Audit findings 1 and 2 are repaired. Stream EOF without completion is interrupted,
not accepted as a finished reply. Complex calls use their approved budgets, with
owner-reviewed command limits up to 30 minutes. Configured exports carry projects,
real uploaded originals, historical evidence, saved avatars and display settings.
Restoration rebinds IDs and requires fresh destination review. Source captures,
same-host installs and session bundles were checked; independent-PC acceptance
remains pending.

Final source regression: **1,348 passed**, zero failed/cancelled/skipped. Exact
archive probes, actual packaged restart/browser/memory workflows, bundled media,
12-view smoke and copied-profile compatibility passed. See [the fix report](qualification-0.54.1/REPORT.md),
[deployment evidence](qualification-0.54.1/DEPLOYMENT.md) and
[the remaining functionality audit](FUNCTIONALITY_AUDIT.md). Coding quality and
the other audit findings retain their earlier limits. No new standalone alpha
installer or GitHub push was created.

## Earlier 0.54.0 update

2026-12-02: production launchers and the owned notification shortcut now select
**0.54.0**. The production profile remains unchanged; its first normal launch is
pending. Complete backup and copied-profile compatibility passed. Windows was not
rebooted and startup policy was not changed. Previous 0.50.0 remains available.

The final exact archive passed **1,320 source regression checks**, 12-view packaged
smoke, packaged planning/milestone/CPU embedding/full-browser restart journeys,
and bundled vision/speech acceptance with worker cleanup. This is local Windows
update qualification, not independent-PC, public Funnel, physical-device or
new reboot acceptance. No standalone alpha installer or GitHub push was created.

See [deployment evidence](qualification-0.54.0/DEPLOYMENT.md) and the
[source-wide functionality audit](FUNCTIONALITY_AUDIT.md). Priorities are ordinary
SSE completion detection, portable project/avatar state, real-model planning and
check orchestration, then explicit native server coverage and external acceptance.
Coding quality remains experimental. Historical checkpoints follow.

## Earlier M6 checkpoint

2026-12-02: M6 / T21–T24 / P13–P14 is complete for source review. The
[20-task coding benchmark](PROJECT_CODING_BENCHMARK.md) ran 80 comparisons with
two real local model families and eight separately labelled post-fix checks.
[Full results and limits](qualification-0.54.0/PROJECT_CODING_M6.md) retain all
failed, blocked, interrupted and independently rejected outcomes.

The first Qwen3.5 4B comparison solved 14/20 in both arms; updated median time
was 36.72 s versus 9.37 s. Phi-4 Mini did not execute reliable structured actions
on this stack. Four planning proposals were rejected, and three Qwen public
completions failed independent checks. No general quality or speed gain is claimed.
A task-boundary stagnation defect found during worker restart was corrected;
cumulative execution budgets and evidence remain intact. Follow-up failures
are retained and do not replace the original scores.

Full regression passed 1,318 checks. Final focused checks passed 53; actual
planning, milestone, CPU Qwen memory and full-browser source/restart journeys
passed. Source controls/transport are qualified in that scope; model quality
remains experimental. Stop after M6 for review. Next are a fresh standalone
candidate, packaged qualification and independent-PC tests. Production remains
0.50.0, the old source tag is unchanged, and no installer or push was performed.

## Earlier M5 source checkpoint

2026-12-02: M5 / T17–T20 / P11–P12 is implemented in unshipped source.
[Checks and blockers](PROJECT_CHECKS.md) add owner-reviewed check plans, frozen
pre-edit baselines, focused/task and regression/milestone orchestration, actual
owned-process HTTP smoke or named manual demonstrations, requirement-linked
receipts and conservative currentness gates. Explicit waivers remain waived;
baseline failures remain failures. Blocker questions include diagnostics and
recommendations; saved answers preserve earlier decisions without starting work
or changing authority. Uncertain checks require inspection and reconciliation.

Full regression: 1,272 passed. Final focused checks and actual source-app/browser,
three-task milestone and restart evidence are recorded in
[M5 acceptance](qualification-0.54.0/PROJECT_CHECKS_M5.md). Model outputs are scripted
fixtures; native commands/process control, HTTP observations, browser rendering
and storage are real. This checkpoint preceded the M6 measurements above.
Installed production remains 0.50.0; no new installer, promotion,
public tunnel or GitHub push is included.

## Earlier M1–M4 source checkpoints

2026-12-01: the user added a pre-coding spec/brainstorming phase, durable
milestones/tasks, code mapping and edit-impact search, project embedding memory,
requirement-linked test/smoke/regression evidence and a coding benchmark to the
current alpha scope. The user accepted continuing the
[specification and milestone plan](plans/2026-12-01-project-coding-workflow.md).
[Project planning](PROJECT_PLANNING.md) builds specs through conversation or an
existing pasted/uploaded document, retaining versioned drafts, confirmed decisions
and explicit acceptance. [M2 milestones](PROJECT_MILESTONES.md) add accepted
dependency/task graphs, run boundaries, pause/stop, durable progress and guarded
resume through the existing coding runtime. [M3 mapping](PROJECT_CODE_MAP.md)
adds the compact source guide, JS/TS and Python syntax analysis, hash-checked
excerpts, edit/external-change searches and durable related-location decisions.
Full regression: 1,201 passed; final focused checks: 52 passed (overlapping,
including one later cache-quota check). Source-app mapping/restart and a real
repository scan passed with zero inference; protected-runtime integration uses
scripted model requests with actual edits and native verification. See
[M3 evidence and limits](qualification-0.54.0/PROJECT_CODE_M3.md).
M4 now adds [project embedding memory](PROJECT_MEMORY.md): approved worktree
scopes, bounded encrypted derived vectors, current source/record provenance,
incremental dirty-unit updates and resource-aware fresh keyword fallback using
the existing verified local provider. Source acceptance includes real CPU Qwen
retrieval and cache reuse after restart; notebook settings are unchanged. See
[M4 evidence](qualification-0.54.0/PROJECT_MEMORY_M4.md). The M4 review boundary is historical.
M4 validation: 1,254 regression checks, 121 final focused checks (118 overlapping,
three additional record/cache/media-priority fixtures), and 23 final record/provider/renderer/runtime
checks (overlapping) passed. Real CPU Qwen retrieval and restart reuse passed;
seven document units were embedded initially and zero after restart. Both the
keyword and hybrid smoke query found the expected document; this is not the M6
coding-quality benchmark. M5 is implemented above; M6 comparative coding
benchmarks remain pending.

The user subsequently requested three prerequisites before M4:
[early startup prompting, scheduled care and a password-only remote portal](AVAILABILITY_AND_REMOTE_CHAT.md).
The source implements those controls. The subsequent user correction expands
the Tailscale Funnel portal to the shared chat renderer, primary model, file
transfer, speech/vision/web/co-work and approved coding. Full mode includes
desktop history and browser confirmations; host administration stays local.
Existing restricted-text grants never expand without a new password and local
review. See [full-client evidence](qualification-0.54.0/REMOTE_FULL_CHAT.md) and
[earlier restricted-client evidence](qualification-0.54.0/AVAILABILITY_REMOTE.md).
The existing Windows watchdog is an after-sign-in supervisor, not a pre-sign-in
system service. The M4 hold ended when the user requested its execution; no public
tunnel or production update is silently enabled by building this feature.
Validation: 1,218 full regression checks and 60 final focused checks passed
(overlapping, including one later revocation fixture). The actual browser and
restart journey passed with scripted model/tunnel responses; real Internet Funnel
and independent-PC qualification remain pending.
The full-client expansion passed 1,233 regression checks and 73 final focused
checks (72 overlapping, one additional media-transport fixture). Full and legacy
browser/restart journeys passed; full mode additionally verifies real file
transfer, browser coding approval, native checks and a 390-pixel layout. Model
replies and tunnel operations remain fixtures; live media/provider quality and
Internet access are not qualified by these checks.

Alpha packaging step 2 remains complete. The standalone build is deferred while
this expanded feature goes through specification and implementation review. The
existing source tag stays immutable; the expanded source will need fresh
qualification. Installed production remains 0.50.0.

---

# Avatar controls and display layouts: unshipped 0.54.0 source

2026-12-01: three bundled fictional avatars, static reference images, published
PNG/JSON imports, native CPU/Vulkan Klein setup and generation, authorized resource
handoff and durable recovery are implemented. Display layouts include a prompt
frame, a separate resizable window with sharp/smooth upscaling, and a proportional
transparent message-field background. Installed production remains 0.50.0.

Full regression: 1,144 passed. Final targeted avatar checks: 30 passed, including
the added optimization/configuration concurrency guard. Source-app controls and
restart passed, including non-square images, all layouts, window resizing, window
reopening, static playback without timers, imports and JSON help. A real 12-frame
Vulkan generation completed in 151.86 seconds. A separate real llama.cpp b11960 /
Qwen3.5 0.8B check saved/stopped/restarted the owned server and restored its 37-token
native KV snapshot before continuing the conversation. That check simulated the
memory-pressure trigger and reused the generated atlas for validation.

No new installer was built or installed. Production data stayed unchanged.
Alpha step 1 froze the source on `codex/alpha-0.54.0`, with the immutable
`v0.54.0-alpha.1-source` review tag. The complete freeze regression passed
1,145 tests. See the
[source checkpoint](qualification-0.54.0/SOURCE_FREEZE.md).
Step 2 now includes and verifies all 10 starter resource files and generates
consistent alpha build/profile labels. Resource preparation and 42 targeted
checks passed. Work stops before the standalone build for user review; see the
[packaging checkpoint](qualification-0.54.0/PACKAGING_REVIEW.md).
See [avatar controls](AVATAR_GENERATION.md), [format](SPRITE_SHEET_FORMAT.md), and
[test scope and limits](qualification-0.54.0/AVATAR_ACCEPTANCE.md).

---

# Small local sprite workflow: unshipped 0.53.0 source

2026-12-01: the optional sprite display now has a real local generation recipe:
pinned BK-SDM-Tiny, one reference-conditioned anchor, and an offline six-state
animation rig. Explicit setup and owned start/stop scripts use a separate local
ComfyUI base on port 8190. Four profiles support one to four references by
selecting one anchor. The model's supplied safety checker remains enabled.

Full source regression passed 1,125 tests; three Python rig checks passed.
Actual one/two-reference service requests and native PNG import passed on a
simple authored robot. Three/four-reference live quality, CPU execution and
arbitrary photographs are unqualified. The test generator was stopped, production
data stayed unchanged and installed production remains 0.50.0. No new installer
was built. See [workflow setup](TINY_SPRITE_WORKFLOW.md) and
[bounded acceptance](qualification-0.53.0/TINY_WORKFLOW_ACCEPTANCE.md).

---

# Installed local update: 0.50.0

2026-11-30: normal launchers and the Inferint-owned notification shortcut now
select 0.50.0. All 139 production/backup files match; conversation/settings hashes
are unchanged, 0.40.0 remains available, and the production app is ready for its
next launch. No reboot or startup-policy change occurred.

The exact package matches 313 source and 40 schema files. All 519 checked bundled
assets match. Actual packaged smoke, archive discovery/executable launch and
adapter/settings/chat journeys, plus real bundled speech/vision and worker cleanup
passed. A test fixture was synchronized with new automatic discovery; the failed
receipt was retained and the rebuilt archive rechecked. Source regression: 1,109
passed; update recovery/startup/master-prompt checks: 33 passed.

This is a local update with preserved rollback, not a new optimizer/reboot or
cross-platform qualification. No standalone distribution ZIP was created.
[Deployment and exact archive](qualification-0.50.0/DEPLOYMENT.md).

---

# Automatic server setup: 0.50.0 source candidate

2026-11-30: first-run setup automatically checks saved/known local endpoints and
Windows/Linux OS-reported listeners, including custom IPv4/IPv6 ports. Bounded
checks retry while waiting, preserve ready candidates and retain explicit
environment selection. An executable picker reuses the existing managed profile
editor and reviewed Start path; llama.cpp adds GGUF selection, and launched
servers return to discovery. Selection/save do not execute files or grant control
over externally running servers.

Final complete Windows regression: 1,109 passed, zero failed/skipped, 195.5 seconds.
Final affected checks: 20 passed, including default-port identity. Both actual desktop
journeys passed: automatic discovery/executable setup/real model-free child and
the existing adaptive fitting/settings/fitted-chat workflow. The former also used
real Windows socket enumeration restricted to its fixture.
Production remains 0.40.0; no real model/engine load, promotion or reboot.
[Guide](AUTOMATIC_SERVER_SETUP.md), [qualification](qualification-0.50.0/REPORT.md).

---

# Model settings discovery: 0.49.0 source candidate

2026-11-30: added 53 shared passive inventory entries for MTP/speculation, native
and extended context, active/configured context, input/output limits, thinking,
sampling, KV/cache, hardware and execution settings. Native/model metadata,
same-server schemas, local presets and saved launches retain separate provenance.
New cited setting declarations can supplement adaptive adapters without claiming
behavioral verification. Existing review/staging/application and ownership/resource
gates remain authoritative.

Complete Windows regression: 1,102 passed, zero failed/skipped, 196.6 seconds.
Final affected checks: 48 passed. Both include nested RoPE/predictor metadata and
connection-edit race cases. Actual source desktop refresh, reviewed staging, fitted chat,
persistence and visible-inventory/scroll assertions passed with simulated servers.
Production remains 0.40.0; no real model/engine load, promotion or reboot.
[Guide](MODEL_SETTINGS_DISCOVERY.md), [qualification](qualification-0.49.0/REPORT.md).

---

# Adaptive inference adapters: 0.48.0 source candidate

2026-11-30: implemented three-stage known-native → offline compatibility fit →
optional source-grounded local-model proposal. Unknown OpenAI/Anthropic endpoints
earn per-model data definitions through six bounded behavioral recipes. Normal
chat uses accepted mappings. Cache/credential/identity fencing, cancellation,
regression rejection, corrupt-record preservation and existing resource/ownership
rules apply. Connections exposes the workflow in ordinary mode.

1,078 backend checks passed (zero failed/skipped, 201.6 seconds), plus 113 affected
and 62 final API checks. The source desktop Connect/offline/research/reviewer/
proposal-test/fitted-chat/persistence journey passed with controlled providers.
Production remains 0.40.0; no real engine/model load, installer promotion or reboot.
[Guide](ADAPTIVE_INFERENCE_ADAPTERS.md),
[qualification](qualification-0.48.0/REPORT.md).

---

# Expanded server coverage: 0.47.0 source candidate

2026-11-30: researched 16 families and 52 primary source files. Expanded pinned
catalogs, nested validation/CLI shapes and selected cross-field rules; added
TabbyAPI/KoboldCpp/TGI passive detection and declared MLX-LM/LMDeploy launch
adapters. A shared reviewed full argument-array restart works for already-owned
generic/core server processes, with OS ownership, resource preflight and rollback.
Native reload alternatives and external-controller requirements are documented.

1,054 backend checks passed (zero failed/skipped, 204.0 seconds), plus 77 final
affected checks after guard refinements. Both actual source desktop journeys and
real model-free Windows restart/rollback checks passed. All 26 manifest catalog
artifacts reproduced exactly. Linux/macOS ownership uses simulated OS fixtures.
Production remains 0.40.0; no engine/model load, installer promotion or reboot.
[Research/coverage](INFERENCE_SERVER_COVERAGE.md),
[usage](NATIVE_SETTINGS_APPLY.md), [qualification](qualification-0.47.0/REPORT.md).

---

# Apply native settings: 0.46.0 source candidate

2026-11-30: added reviewed draft-to-apply operations for request presets, mapped
managed startup/config/environment changes and separate Ollama model profiles.
Native desktop confirmation, fresh target/authority checks, shared locks, resource
preflight, context fitting and checkpoint/recovery records govern application.
Halogen/vLLM/SGLang request-only controls grant no lifecycle rights.

1,033 backend checks passed (zero failed/skipped, 203.9 seconds), plus 129 final
focused checks, an actual source desktop review/cancel/apply/chat journey against
simulated Ollama, and a real model-free owned Strata process restart/rollback.
Individual setting effects and additional native mappings remain separate work.
Production remains 0.40.0; no engine/model load, installer promotion or reboot.
[Guide](NATIVE_SETTINGS_APPLY.md), [qualification](qualification-0.46.0/REPORT.md).

---

# Strata and Ollama upstream catalogs: 0.45.0 source candidate

2026-11-29: extended the shared importer with inert OpenAPI YAML and selected
settings tables, plus multiple catalogs per adapter. Strata now has 83 scoped
startup definitions; Ollama has 19 scoped request/model definitions from pinned
upstream sources. Existing native control permissions and algorithms are unchanged.

1,018 backend checks passed (zero failed/skipped, 221.7 seconds), plus 113 focused
checks and an actual source-app staging/reload journey against metadata-only
fixtures. Version drift invalidated a prior review. All four new artifacts
reproduce exactly; no model was loaded or inference/mutation request sent.
Production remains 0.40.0; no package promotion or reboot.
[Guide](ADAPTER_MAINTENANCE.md), [qualification](qualification-0.45.0/REPORT.md).

---

# Shared inference adapters: 0.44.0 source candidate

2026-11-29: implemented pinned upstream setting imports and migrated core shared
consumers to adapter runtime/control/profile contracts. Tokenization, generation,
context/model facts, aliases, control selection, profile/dashboard and selected
resource/deployment dispatch now use the registry. Existing native algorithms,
authorization, resource admission and version gates remain explicit.

1,014 backend checks passed (zero failed/skipped, 225.4 seconds), plus 156 final
focused checks and an actual source-app chat/coding/voice journey using simulated
services. Generated llama.cpp (489 names) and Halogen (12 environment names)
catalogs reproduce exactly and remain stage-only. Production remains 0.40.0;
no package promotion, model launch or reboot.
[Plan](plans/2026-11-29-adapter-maintenance.md), [guide](ADAPTER_MAINTENANCE.md),
[qualification](qualification-0.44.0/REPORT.md).

---

# Editable master prompt: 0.43.0 source candidate

2026-11-29: implemented a global standing-instruction editor, effective-base
preview, version notes/history, rollback through a new version, and reset to
built-in defaults. The central chat/coding/conversational-voice prompt path uses
the active setting. Saved states record prompt identity; prompt changes invalidate
native routes and context/resource assessment caches. GitHub snapshot format 2
carries the active instructions; offline deployment carries the validated history.

After the initial implementation, the owner authorized testing. **1,003 backend
checks passed, zero failed or skipped** (226.3 seconds). Direct prompt,
saved-state, backup and deployment checks pass, as do actual source-app editor,
chat/coding/voice routing and GitHub-restore journeys using simulated services.
Testing caught and corrected rejection of Windows CRLF line endings before
normalization. Production remains 0.40.0, with no installer promotion or reboot.
[Guide](MASTER_PROMPT.md), [source-change record](qualification-0.43.0/REPORT.md).

---

# Private setup snapshots: 0.42.0 source candidate

2026-11-29: added reviewed, append-only GitHub setup snapshots with exact remote
readback and a restore transaction. Resource safety settings are applied while
idle; selected instruction-only skills, generation presets and connection
references are recovered as inactive review files. Interrupted uploads retain a
durable unverified record and can be reconciled without another write. Native
confirmation, fresh private-repository checks and bounded schema/checksum
validation protect upload and restore.

989 backend checks passed with zero failures or skips. Actual source
main/preload/renderer upload/list/restore and cancellation passed
against simulated GitHub. No actual user data was uploaded. Production remains
0.40.0; no package was built or promoted and no reboot occurred. Full configured
installation via GitHub, pinned model/component downloads, encrypted personal
state, scheduling and retention remain future work.
[Scope and instructions](GITHUB_BACKUP.md), [qualification](qualification-0.42.0/REPORT.md).

---

# Private backup repository setup: 0.41.0 source candidate

2026-11-29: added an optional post-environment offer to create or select a private
GitHub backup repository, or defer. Existing browser sign-in is reused; native
confirmation and fresh identity/privacy/reported-write-permission checks precede
local destination storage. Public/internal/archived/read-only destinations are
rejected. The UI states No backup yet; no local data is uploaded.

973 backend checks passed, plus an actual source-app main/preload/renderer journey
with simulated GitHub responses and native choices. The offer, deferral, public
rejection, cancellation, private selection and visible sidebar control pass. No
actual repository was created. Production remains 0.40.0; source candidate 0.41.0
is not packaged or promoted. Remote snapshot upload, encryption/retention and
verified restore remain the next increment.
[Setup and scope](GITHUB_BACKUP.md), [qualification](qualification-0.41.0/REPORT.md).

---

# Production update: 0.40.0

2026-11-29: actual Windows reboot/sign-in acceptance passed. The native supervisor
started the packaged app and selected real model; interrupted output and recovery
reporting survived, with no automatic conversation replay. Temporary qualification
tasks were removed. Both workspace launchers and the owned notification shortcut
now target 0.40.0. All 139 production backup files match; production data is
unchanged and 0.38.0 plus 0.36.0 remain available. First production app launch
is pending. Full regression: **964/964**, no failures or skips. The exact ZIP64
distribution verifies all 611 entries.

The verifier needed strict Windows CIM timestamp parsing, and the promoter needed
an explicit native utility-module import. Both initial holds preserved production;
original failed receipts are retained. Native confirmation automation remains
unverified; startup uses the current-user after-sign-in mechanism. Power-cut,
pre-sign-in service, native Linux and broad server/model coverage are not implied.
[Deployment record](qualification-0.40.0/DEPLOYMENT.md),
[qualification and scope](qualification-0.40.0/REPORT.md).

---

# Recovery and availability candidate: 0.40.0

2026-11-28: completed per-conversation restored/context/interrupted reporting,
authoritative continuation gates and explicit effect/delivery reconciliation.
Added opt-in model-free Windows user-session supervision, current-user sign-in
startup, file pins, bounded retries, pause/resume/Tray controls and separately
approved runner startup with fresh feasible-resource and port checks. Clean
Windows session-end notifications hold relaunch without replaying work.

Final backend regression: **956/956**. Actual desktop/runtime recovery/startup UI,
native disposable-process/task integration and automatic/manual web regression
pass. Final archive matches 280 source and eight schema files; 519 resource pins
verify. Isolated packaged startup passes. Documentation now includes a complete
README, user/feature/recovery manuals, developer instructions, documentation index
and annotated core flow. Final presentation refinements received fresh UI checks.

This is after-sign-in supervision, not a pre-sign-in headless service. Real reboot,
power-cut, native Linux and broader server/model qualification remain open.
Production remains 0.38.0 and rollback 0.36.0. The stopped 0.39.0 generated build
was superseded for space with archive/native/evidence preserved locally.
[Qualification](qualification-0.40.0/REPORT.md),
[plan](plans/2026-11-28-crash-recovery.md),
[user guide](USER_GUIDE.md), [recovery/startup](RECOVERY_AND_STARTUP.md).

# Browser assistance candidate: 0.39.0

2026-11-28: implemented selected-tab watching and automatic continuation of the
original research job after a user completes verification/login. The paired
Chrome/Edge helper uses an explicit Watch click, a 15-minute exact-page grant,
stable-content detection and the existing authenticated loopback channel.
Runtime claims prevent duplicate continuation; changed turn/task/model/endpoint/
account, cancellation, expiry and missing session evidence stop automatic replay.
Manual share/paste/resume remain available. Full-app automatic/manual and real DOM
fixtures pass; Chrome transport, protected sites and model responses are simulated.
938 full checks and 37 focused checks passed. Candidate build, source/resource
integrity and isolated packaged startup passed. Real browser installation and
live protected-site account qualification remain open. Production stays 0.38.0.
[Research/design](plans/2026-11-28-web-assistance.md),
[setup](WEB_RESEARCH.md), [qualification](qualification-0.39.0/REPORT.md).

# Production update: 0.38.0

2026-11-27: promoted both workspace launchers and the owned notification shortcut
to 0.38.0 after strict release acceptance. Final regression passed 926/926 plus
seven restart-lifecycle checks. A serial native journey passed Chat, Coding,
Optimize Apply, actual restart and portable restore; fresh packaged speech/vision
also passed. The 6.29 GB ZIP64 distribution verifies all 610 entries. All 139
production backup files match their source hashes; conversations, runner settings
and production state are unchanged. 0.36.0 remains available for rollback.
Production was left closed; the next normal launch uses 0.38.0.
[Promotion](qualification-0.38.0/deployment.json),
[preservation proof](qualification-0.38.0/production-verification.json),
[scope and remaining provider gates](qualification-0.38.0/REPORT.md).

# Backend reproduction candidate history: 0.38.0

2026-11-27: deployment now resolves the existing inference adapter's lifecycle
instead of keeping another central server-family list. Added native LM Studio
and legacy Strata capture, destination planning, private settings and verification;
llama.cpp/Ollama remain supported. Real independent LM Studio CPU reproduction
and a second guarded startup passed, including exact load-config readback and
inference. Strata's installed 87 GB graph inventories cleanly; full copy/inference
is pending available disk and physical-machine qualification. Unsupported backend
deployment remains unresolved rather than silently becoming an external URL.
925 full regression checks passed, followed by 26 final focused deployment checks.
The 0.38.0 candidate builds, matches source/schemas, and passes isolated desktop
smoke. Production launcher/data remain on 0.36.0 and unchanged. [Scope/evidence](qualification-0.38.0/REPORT.md),
[design](plans/2026-11-27-backend-deployment-adapters.md), [usage](CONFIGURED_DEPLOYMENT.md).

# Configured deployment candidate: 0.37.0

2026-11-27: implemented and locally verified the Windows configured-setup installer. 917 full regression tests and 18 focused deployment tests passed. The last startup resource guard was verified with the focused suite and final packaged journey. Real 9.25 GB / 679-file exports installed into a fresh isolated directory and then passed repeated versioned upgrades and rollback, verified owned llama.cpp/Qwen inference, restored runtime settings and shared knowledge, and reopened successfully. A separate private Ollama daemon/model inference check passed. Five isolated destination fixtures covered identities, settings, retries, update/rollback and credentials. These are one-host checks, not five physical PCs. [Evidence](qualification-0.37.0/deployment-qualification.json), [usage/limits](CONFIGURED_DEPLOYMENT.md). The normal launcher remains on qualified 0.36.0; this candidate has not received the general release promotion.

# Windows release convergence: 0.36.0

2026-11-27: the current product source passed 893 regression checks, seven added
restart-lifecycle checks, and packaged Windows acceptance. A real owned
llama.cpp/Qwen3.5-4B journey exercised discovery, PDF/image OCR Chat, the default
corroboration hold, explicit empirical-only staging and reproduced 4K→2.5K Apply,
8K command-verified Coding, actual app/server restart, portable session restore
and a newly completed grounded follow-up after compaction. Saved coding tools
were not replayed. Fresh packaged native speech/vision checks also passed.

Source, schemas, runtime dependency declarations and 519 pinned resource files
match the package. Receipts bind to the archive hash. The only product refinement
in this convergence pass explains the corroboration hold; its policy remains
unchanged. Earlier fixture/runner failures are retained and separately assessed.
Distribution/promotion status is recorded in `docs/qualification-0.36.0/`.

See [release scope and evidence](RELEASE_0.36.0.md) and
[upstream research and the accepted plan](plans/2026-11-27-release-convergence.md).
Native Linux, full configured-environment export, wider automatic tuning and the
broader adapter-only consumer migration remain open.

# Previous source increment: bounded native optimization portfolio

2026-11-24–27: extended Optimize through the seven requested steps: workload-aware
context reduction, batch/microbatch candidates, native Ollama and LM Studio
adapters, q8 KV, GPU/CPU placement, and local n-gram/simple-draft/MTP trials where
verified native controls exist. The coordinator changes one setting at a time,
restores between phases, repeats winning controlled comparisons, stages evidence,
and separately reproduces Apply before writing known-good state.

Managed llama.cpp uses the supervised launch transaction. Ollama uses an owned
daemon and private trial aliases while preserving the original manifest. LM Studio
preserves the complete SDK load configuration and cross-checks context, slots,
batch/microbatch, attention and KV placement against native backend arguments.
An SDK echo alone is insufficient: the qualified LM Studio backend ignores the
speculative load settings, so those controls are explicitly unavailable in Optimize.

Admission remains conservative and limited to Windows/NVIDIA, dense Qwen3.5,
one request at a time, explicit 2K–16K context and text-only profiles. Projectors,
opaque engine overrides, unaccounted model options and incompatible saved native
KV state block affected trials. Unknown tool/multimodal demand prevents context
shrinking. Existing manual native staging and other server adapters are preserved.
This does not qualify automatic MoE, Linux, UMA, multi-GPU, YaRN growth or SSD KV.

Live tests include a reproduced llama.cpp 4K→2K Apply, native KV/placement and
speculation measurements, and cancellation/restoration on Ollama. Slower or
non-reproducing candidates retain the starting settings. Installer packaging is
unchanged. Validation passed 892/892 Node checks and hidden main/preload/renderer
integration. No OOM was observed; the original Ollama service retained its process
identity and all lab services were stopped. See the [portfolio design and capability matrix](plans/2026-11-24-optimization-portfolio.md)
and [qualification report](evidence/optimization-portfolio-2026-11-26/REPORT.md).

# Earlier source increment: initial owned-server Optimize workflow

2026-11-24: added Chat/Coding optimization plans, durable experiment ownership,
native benchmarks, bounded CPU-thread trials, resource calibration and live
watchdog, cancellation with exact launch-profile restoration, measured suggestion
staging and a separate apply/reproduce/rollback path. Only a reproduced apply writes
workload-scoped last-known-good state. Interrupted ownership disables automatic
restart and requires manual reconciliation.

The first provider is deliberately narrow: app-owned llama.cpp b11960 on
Windows/NVIDIA, dense Qwen3.5, full GPU placement, F16 KV, one slot and explicit
2K–16K context/settings. It tests generation-thread decreases; it does not yet
automatically search context, offload, quantization, speculation or other servers.

A live Qwen4B Chat test completed 42 measured requests. Neither 8→6 nor 8→4
threads improved decode reliably, so nothing was staged and the starting profile
was restored. A separate Coding run passed its synthetic quality checks and was
cancelled during a changed candidate after 13 measurements; exact restoration was
verified. That cancellation run retained at least 80.5 GiB RAM and 10.5 GiB VRAM
free, with GPU temperature at most 62°C. No OOM/allocation errors were found.

Validation: 132 targeted checks passed, followed by 36 lifecycle/renderer checks
including the additional recovery-hold test. The broader sandbox run passed
840/852; its 12 Windows/TLS/isolation failures passed in a 69-check unrestricted
rerun. Five actual Windows settings-runtime checks and an isolated main/preload/
renderer Electron check also passed. Live testing found no winner: successful
winning/apply/reproduction-failure paths are covered by deterministic fixtures,
not claimed as live hardware gains. Installer packaging remains unchanged.

See [workflow and limits](plans/2026-11-24-owned-optimizer.md) and
[qualification evidence](evidence/owned-optimizer-2026-11-24/REPORT.md).

## Earlier source increment: resource-guarded inference optimization pilot

2026-11-23: completed a live three-model by three-server matrix (Qwen 0.8B and
4B dense models; GPT-OSS 20B MoE; llama.cpp, Ollama and LM Studio). The pilot
measured 38 configurations, exercised shared discovery/chat/control services,
checked durable conversation preservation across lifecycle operations and verified
native draft staging on all three products. Separate cold and cached-history tests
showed that MTP and n-gram gains depend strongly on reusable output structure.
Native input-capacity checks covered 4K, 8K and 16K; speculation inputs extended
to roughly 52K tokens within 64K allocated context. No OOM errors were observed;
97 targeted regression checks passed. A small production fix accepts LM Studio's
string `reasoning` response field alongside `reasoning_content`.

See [pilot evidence](evidence/optimization-pilot-2026-11-23/REPORT.md) for measured
results, different token budgets, quality/coverage limits and server-control gaps.
This is Windows/NVIDIA, concurrency-one evidence from three server products sharing
llama.cpp lineage. The pilot itself did not ship an Optimize coordinator or certify
arbitrary adapter settings, broad model quality, Linux, or other engines. Test
services were stopped and the user's original Ollama service was preserved.

## Previous source increment: shared composer routing for voice and visual inputs

2026-11-23: typed messages and voice conversations now share Auto/Chat/Coding routing,
queued attachments and image-analysis settings. Spoken Coding requests preserve the
original transcript and sources during setup, execute only after the existing
workspace/command approval, support cancellation through review/resume and speak a
saved host task status based on verified completion. Existing typed drafts survive.
Source changes during recording fail with a durable unsent transcript for review.
Stable spoken request identities reconcile lost acknowledgements and reject duplicate
runtime execution.

The composer selects camera, window, browser or sampled video evidence directly;
visual selection persists for follow-ups and can be detached. Native capture authority
is bound to the current conversation/app instance, so imported or restored selection
metadata cannot reopen capture. Webcam preview can live in the main composer and
stops on view/conversation changes. Advanced video motion/timeline controls remain
in Co-work; the composer video path samples frames and does not interpret its audio.

Modern Office/ODF text/cell extraction and five audio formats now use managed
attachments. Office readers do not execute macros, formulas or external references.
Audio reuses existing STT without microphone access, with isolated decoding,
segment checkpoints and cached transcripts. **Use enabled tools with sources** is
an explicit opt-in to existing authorized research/tools. Files cannot enable tools
or expand command/workspace authority. PDF size/range/index behavior is unchanged.
See [supported behavior and limits](PROMPT_CODING_FLOW.md#uploaded-sources-in-the-shared-composer--2026-11-23).

Desktop qualification exercised Office plus audio in a spoken Chat request, raw
transcript retention, saved Coding setup, approved workspace writes and verification,
voice completion after review, rejected stale attachment selections, durable unsent
transcripts, portable Office/audio originals, eight real decoded video frames across
spoken and typed follow-ups, and visual detach. Speech capture/STT text, vision
interpretation and LLM responses/tool calls were controlled fixtures; microphone,
webcam hardware and broad model quality are not newly qualified. Evidence:
`.cache/universal-composer-qualified/result.json`. WAV, MP3, M4A, OGG and FLAC passed actual
Chromium decoding/resampling checks (`.cache/universal-audio-formats/result.json`).
Camera lifecycle tests cover chat ownership and discarded late permission grants.
The final 191 unit/runtime/session checks passed
(`.cache/universal-regression-final.log`); all changed scripts passed syntax checks.
No installer or installed profile was promoted.

# Earlier source increment: resumable PDF ingestion up to 2 GiB

2026-11-23: PDFs now use streamed copying/hashing, private 1 MiB range reads,
page-at-a-time text extraction and OCR, parser recycling, memory/time/disk guards,
and a background SQLite keyword index. Questions receive bounded page-cited
excerpts with explicit coverage. Cancellation and restart preserve committed pages;
completed extraction is reused, and **Use in next message** queues the same PDF
without another original copy. Identical reimports also share a verified original.
Text/image limits and coding workspace/command authority remain unchanged.

The 2 GiB figure is an input ceiling subject to processing budgets. PDF.js still
reserves a file-sized parser buffer; range access does not prove constant committed
memory. Keyword excerpts are not semantic retrieval or exhaustive whole-document
reasoning. Figures/layout and password-protected PDFs remain unsupported. See
[budgets and behavior](PROMPT_CODING_FLOW.md#uploaded-sources-in-the-shared-composer--2026-11-23).

A real Electron check ingested a valid two-page PDF padded to exactly 2,147,483,648
bytes using 2,048 copy chunks. In the final measured run, parsing requested 2,097,152
bytes, host RSS increased 52,285,440 bytes and peak parser working set was
116,719,616 bytes. Import/index/query took 3.364 seconds on this machine, excluding
fixture construction. A second question reused the index and original. This tests
the size boundary and file-access path; it does not qualify arbitrary complex or
scanned 2 GiB documents, nor establish a performance curve. Evidence:
`.cache/large-pdf-final/result.json`.

Desktop checks also covered 41-page batch recycling, text/scanned PDFs, actual local
OCR, password/corrupt-file failures, cancellation, a forced memory-guard failure,
external-request rejection, app restart, portable restore/import and PDF-backed Coding
with approved verification. Responses/tool calls were fixtures; broad LLM-answer or
retrieval-quality qualification is not claimed. Evidence:
`.cache/large-pdf-sandbox-final/result.json`,
`.cache/large-pdf-composer-01/phase-{1,2}.json`, and
`.cache/large-pdf-coding-01/result.json`.

The backend/runtime/session regression passed 103 checks. The final focused run
passed 62 checks (`.cache/large-pdf-focused-final.log`), and the final runtime-chat
run includes an explicit 2 GiB metadata/excerpt checkpoint check
(`.cache/large-pdf-runtime-final.log`). Source syntax checks also passed. Generated
multi-gigabyte test PDFs were removed after verification; JSON measurements and
the small rendered preview remain.
This is a source update; no installer was rebuilt or deployed.

# Earlier source increment: PDF references in Chat and Coding

2026-11-23: the existing Auto / Chat / Coding selector now supports attachments in
Coding as well as Chat. Coding requests preserve source identity during setup and
require the existing workspace/command approval. Uploaded originals are reference
material; they are not installed or executed in the workspace.

PDF inputs support text extraction and scanned-page OCR using the existing vision
permissions and service. A pinned PDF.js dependency runs in an isolated renderer
with external requests denied. Limits are 10 MiB / 40 pages per PDF, 120,000
characters per combined source envelope and a two-minute extraction deadline.
Figures/layout, encrypted PDFs and Office/audio/video uploads remain unsupported.
See [composer behavior](PROMPT_CODING_FLOW.md#uploaded-sources-in-the-shared-composer--2026-11-23).

Verification: 85 backend/runtime/session checks passed; after the PDF import fix,
51 focused attachment/router/composer/bundle/protocol checks passed. Actual Electron
checks covered text extraction, scanned-page rasterization, malformed/password/page
limit failures, cancellation and blocked foreign requests. The main/preload/renderer
check processed text and scanned PDFs with real local OCR, then verified restart,
named restore, portable import and reopening an imported PDF without model inference
during restore. A separate Coding check used an attached PDF to write answer.txt
and pass its approved command, with no inference before approval, no copied PDF
in the workspace, one committed request and duplicate-resume rejection. LLM responses
and tool calls were controlled fixtures; this does not qualify model-answer quality.
Screenshots of restored Chat and completed Coding were inspected. Evidence:
`.cache/pdf-coding-backend.log`, `.cache/pdf-coding-focused.log`,
`.cache/pdf-sandbox-02/result.json`, `.cache/pdf-composer-01/phase-{1,2}.json`
and `.cache/pdf-coding-visual/result.json`. This source increment has not been
packaged into a new installer.

# Earlier source increment: durable attachments in the shared composer

2026-11-23: the standard Prompt composer now accepts managed UTF-8 text/code and
PNG/JPEG originals, routes image questions through the existing vision/OCR service,
and retains original question text, source identity, analysis provenance and answers
through the shared runtime. Source previews, explicit vision/speech enablement,
dictation, conversational voice controls and in-place read-aloud are available from
the chat composer. Default models, compute policies and existing service permissions
are reused. See [supported inputs and behavior](PROMPT_CODING_FLOW.md#uploaded-sources-in-the-shared-composer--2026-11-23).

Managed originals and per-message IDs survive a complete desktop process restart,
named-state restoration and portable session export/import/re-export. Failed
preparation retains the draft; pending accepted inputs remain recoverable after a
lost desktop acknowledgement. Attachment reading offers no research/action tools;
it does not grant coding workspace access or change model/server settings.

Verification: the full 800-check regression run passed 788 in the sandbox; all six
files containing the 12 sandbox-restricted failures then passed in the native Windows
rerun (69/69 checks). The final attachment/composer/speech focused run passed 17/17.
The two-process Electron main/preload/renderer check completed discovery, submitted
Markdown plus a screenshot, ran actual local OCR, used one controlled chat response,
then verified restart, original-byte preservation, named restore and portable export/
import without inference during restoration. The visible final composer was inspected.
Evidence is in `.cache/composer-regression.log`, `.cache/composer-native-regression.log`,
`.cache/composer-focused-final.log` and `.cache/composer-desktop-final/phase-{1,2}.json`.

That increment was source-only. Office/audio/video uploads, broad model-answer
quality and multimodal native
KV snapshots remain outside this increment. Existing specialized media workflows remain
available through their established services.

# Earlier source increment: source-aware model corroboration

[Local model corroboration](MODEL_CORROBORATION.md) now adds a separate source-cited signal to scheduled recommendation reviews. It can use scoped operational records, successful/failed experiments, explicitly selected memory/history and optional enabled public-page research with support/challenge queries. Excerpts are untrusted data; outputs have no execution tools and must match a closed schema with actual source IDs. Model support never promotes a recommendation to measured validation. Challenges, gaps, stale sources or revoked scope hold data-backed staging when corroboration is enabled.

[Qualification](qualification-model-corroboration/verification.json): native regression 588/588, affected native checks 134/134, final focused checks 49/49, desktop report/source inspection and a real Qwen run passed. Two real assessments over seven operational sources each returned insufficient support; recommendations remained provisional and engine settings were unchanged. Private/external source providers were controlled fixtures in this qualification. Existing retrieval pins and installed application/profile are unchanged; full P1 benchmark/quality/stability qualification remains open.

# Earlier source increment: recurring evidence reviews

[Recurring scheduled reviews](SCHEDULED_REVIEWS.md) now run every 15 minutes by default while InferInt is open and the model is idle. Policy, due times, execution leases, progress and outcomes are durable; missed intervals coalesce into one catch-up review. Dashboard offers pause, interval, automatic-staging preference, Run now and history. Active conversations defer the job, and policy changes/shutdown revoke staging scope. The job reviews evidence and stages only previously qualified improvements; it does not benchmark, load/restart models or apply settings.

[Qualification](qualification-scheduled-review/verification.json): 575/575 native regression, 27/27 final focused checks, desktop scheduling/configuration/history/pause integration, and a real Qwen two-review/busy-deferral check passed. The live check used simulated due times, preserved process/effective settings, retained Unknown allocation qualification and stopped its owned server. No closed-application OS task or installed-profile promotion was performed. Accepted memory/retrieval pins are unchanged.

# Earlier source increment: durable activity evidence

[Durable observability and incremental suggestions](OBSERVABILITY.md) now joins model/embedding request metadata, hardware telemetry, inventory facts, audit/runtime events, resource evaluations and typed engine-allocation reports in a local FULL-synchronous SQLite ledger. Evidence-linked suggestions distinguish missing measurements, inference, inconclusive trials, validation and staged changes. Qualified single-lever experiment records can stage through fresh shared constraints; incomplete evidence, storage gaps, drift and failed gates block that path. Ordinary usage logs do not establish a performance win, and no automatic apply is introduced.

[Qualification](qualification-observability/verification.json): 553/553 native full regression, 112/112 affected Windows checks, 33/33 final refinement checks and desktop IPC/renderer integration passed. A real isolated Qwen run recorded request usage/timing and 14 engine allocations, including a reported 50.25 MiB recurrent state. That produced a scoped inferred suggestion, not a calibrated feasibility or quality claim. The original settings remained unchanged and the test server stopped. Controlled fixtures exercise validated automatic staging through the actual control service and shared solver; real P1 benchmark/quality/stability workers remain open. Accepted retrieval pins and installed application/profile are unchanged.

# Earlier source increment: hardware-aware configuration P0

The [shared feasibility foundation](HARDWARE_OPTIMIZATION.md) now governs scoped controls, legacy settings, imported/managed profiles and private configuration evaluation/staging. Live snapshots, dependent context/KV/concurrency ranges, physical-pool budgets, the 20% reserve preference and non-reducible application floors share one solver. Unknown state is explicit; known violations block mutation and unqualified automatic application is disabled. Resource records distinguish staged, observed and effective-verified settings from future workload qualification.

[Qualification](qualification-hardware-optimization/verification.json): native regression 539/539, final focused Windows checks 88/88 and real desktop IPC/renderer integration passed. A real isolated llama.cpp b11960 / Qwen3.5-4B / RTX 5070 Ti run staged two 32K slots, doubled estimated attention KV from 1.10 to 2.20 GiB, rejected native-context and memory-budget violations and retained a working model. Total feasibility correctly remained Unknown due to uncalibrated recurrent/workspace costs. No proposed engine setting was applied; the owned server stopped. No speed improvement, full-context quality, AMD UMA, Linux or optimizer crash/OOM qualification is claimed. P1 Quick Optimize remains unimplemented and its control is disabled. Accepted retrieval pins and installed application/profile are unchanged.

# Earlier source increment: answer-source fallback

The [answer-source policy](ANSWER_GROUNDING.md) now wraps factual chat with selected-memory lookup, enabled public web checks, current-conversation search and explicitly labeled model inference. Weak support triggers distinct supporting/challenging queries. Missing citations, unresolved conflicts, failed checks and unverified inference stay low confidence, with source provenance retained in the reply and protected checkpoint. Conversation citations open the captured speaker/excerpt. The accepted embedding/retrieval configuration is unchanged. Current qualification uses controlled model/provider responses; fresh real-model quality and independent semantic review remain open.

[Qualification](qualification-answer-grounding/verification.json): native full regression 509/509, final focused checks 32/32, and an actual desktop/main/preload/runtime citation-viewer check passed. The initial sandbox run could not exercise native Windows ownership/AppContainer/link checks; the native rerun passed. Final focused checks cover the subsequent continuation and source-policy refinements. No installer or installed-profile promotion was performed.

# Local semantic memory

The project owner [accepted Qwen3 Embedding 0.6B Q8 and current general hybrid retrieval on 2026-11-17](decisions/2026-11-17-memory-retrieval.md); this tuning round is closed. Brimstone measured 91.35% annotated support-span recall@8, with 400 paired records verified; 471 regression tests passed. The [answer-grounding evaluator](benchmarks/memory-grounding/README.md) uses 200 frozen evidence replays, a local chat runner and independent-review reporting.

The first [live answer-stage run](benchmarks/memory-grounding/RESULTS.md) completed all 200 attempts using local Qwen3.5-4B Q4_K_M on GPU: zero request errors, one repetitive reply at the token limit, p50 2.64 s and p95 4.84 s. Of 160 corpus-answerable questions, 39 answers had no source URL; delimiter-aware checks found five unoffered targets among 254 citation occurrences. These are mechanical diagnostics, not factual accuracy or semantic citation precision. Accepted retrieval files and frozen inputs matched, the owned server stopped, and 20 evaluator checks passed. Independent semantic review remains pending.

Opt-in local embedding profiles, verified artifact/process/model/tokenizer identity, encrypted resumable vector generations, explicit activation/rollback and scoped keyword/vector retrieval are implemented in source. See [setup and exact limits](TOPIC_MEMORY_SEMANTIC.md), [increment](specs/2026-11-15-capabilities/memory-semantic-increment.md) and [qualification](qualification-memory-semantic/result.json). Independent human quality review, scale and packaged release gates remain open. The installed application/profile is unchanged; M2 remains in progress.

# Latest source increment: topic memory

Local encrypted Memory Spaces, explicit note/file/web imports, conversation-scoped keyword retrieval, source citations/revisions, forgetting and source export are implemented in source. See [setup and limits](TOPIC_MEMORY.md) and [qualification](qualification-memory/result.json). M2 remains in progress. Embedding implementation and the accepted retrieval baseline are covered above; no installer or installed-profile promotion is part of this increment.

# Latest installed update: Inferint 0.23.0

Web research now includes bounded public reads, configured search and explicit normal-browser assistance. See [release scope and validation](RELEASE_0.23.0.md) and [setup](WEB_RESEARCH.md). M0 and M1 remain in progress; other capability families are not complete. Earlier source-only records below describe historical states. The deployment receipt records promotion to the installed executable.

# Latest installed update: Inferint 0.22.1

The shared-runtime chat/compression increment is packaged and selected by the launchers. See [release and validation](RELEASE_0.22.1.md). Five capability families remain in progress; next is the bounded public-web slice. Earlier source-only records below describe their original delivery state.

# Latest source increment: runtime chat and compression

Ordinary generation, tool-reply checkpoints and manual/automatic compression now share the existing runtime with coding. Electron remains the credential/approval broker; idle compatibility state, unattended operation and full lifecycle migration remain open. See [implementation and limits](specs/2026-11-15-capabilities/chat-increment.md). This source increment does not update the installed 0.22.0 build or mark the five capability families complete.

# Latest update: Inferint 0.22.0

Capabilities now include instruction-only skills, typed HTTP mappings, reviewed hosted MCP tools and immutable repository refreshes. Remote calls require per-invocation approval; decline pauses once, and uncertain outcomes remain visible and require reconciliation without replay. See RELEASE_0.22.0.md and qualification-0.22.0 for scope, limits and verification. Provider/model responses are simulated in protocol/UI fixtures; public reads and local TLS framing are exercised.

# Latest update: Inferint 0.21.0

The product is now Inferint. App labels, package/installer/executable names, launchers, documentation and development interfaces use the new name. Existing saved-data formats, approvals, worker identity storage and launch aliases remain compatible. See RELEASE_0.21.0.md and qualification-0.21.0 for the rename scope and verification.

# Latest update: Inferint 0.20.0

The first repository capability milestone is delivered: inert public GitHub inspection, selected-model proposals, a versioned local registry and explicit activation of constrained HTTP GET connectors. Executable plugins, automatic skill activation and external MCP servers remain unsupported in this milestone. See RELEASE_0.20.0.md and qualification-0.20.0 for scope, security limits, tests and deployment evidence. Model interpretation is simulated in qualification; live public inspection and read-only HTTP requests are exercised. Earlier endurance and identity limitations still apply.

# Latest update: Inferint 0.19.0

Git task workspaces, explicit patch review and optional GitHub connection during coding setup are delivered in 0.19.0. See RELEASE_0.19.0.md and qualification-0.19.0 for the regression, packaged workflow and deployment evidence. GitHub sign-in is simulated in automated tests; users connect their own account through the browser. No automatic commit, push or pull request is created. Previous endurance and identity qualification limits remain in effect.

# Latest update: Inferint 0.18.0

Bounded diagnostic recovery is delivered in 0.18.0. See RELEASE_0.18.0.md and qualification-0.18.0 for 250 passing tests, packaged repair/exhaustion/permission scenarios, continuation checks and two short real-model holdouts. Records below describe previous releases and are not a new four-hour claim for 0.18.0.

# Latest update: Inferint 0.17.1

Immediate task attention and durable reply/resume are delivered in 0.17.1. See RELEASE_0.17.1.md and qualification-0.17.1 for the 235-test run, packaged restart/composer checks, notification delivery test and deployment receipt. The record below describes the preceding 0.17.0 release; its multi-hour results are not claimed as a new 0.17.1 run.

# Inferint 0.17.0 execution record

The Windows implementation is delivered within the qualification scope below. This is a preview release: scoped-account lifecycle and Node AppContainer remain experimental. The deployment receipt under docs/qualification-0.17.0 records promotion; implementation does not imply that untested provisioning paths are certified.

## Implemented plan

| Area | Behavior |
| --- | --- |
| Execution contracts | Host/SID-bound approval, reviewed policies, environment allowlists, durable operation journals and stale-approval migration |
| Routing | Visible Auto reasons, ambiguous route choice, Chat/Coding overrides, per-chat drafts, preserved pending requests and once-only continuation |
| Coding setup | Structured commands/literal arguments, inert bounded project suggestions and coding authorization independent of advanced mode |
| Progress and recovery | Host stream/tool repetition guards, classified evidence, cumulative budgets, revision-bound edits, pinned checks/source fingerprints and unresolved-operation reconciliation |
| Supervision | Native process-tree ownership, suspended launch into Job, resource limits, controller-death cleanup and termination receipts |
| Optional identity | In-app review/create, scope changes, selection, credential rotation, disable/remove; disabled-until-ready provisioning, validated controller token, protected metadata and identity leases |
| Isolation | Explicit staged Node AppContainer, dependency snapshots, denied network capabilities and validated returned patches |
| Storage | Conflict-aware checkpoint previews/restoration, full-byte backups, quota, protected retention and reviewed orphan cleanup |

## Final verification

- **224/224 regression tests passed**, zero skipped. Includes six release-assessment tests and real native Windows process/AppContainer fixtures.
- **61/61 packaged source files match**. Frozen implementation SHA-256: cee173fb4f09aeea2150cf57e5fe78d1a310833d0788cec6064a29c1920a59e8.
- Packaged UI passed structured setup, missing-setup routing, cancel/request preservation, stale-request rejection, once-only continuation and account review/cancel without provisioning.
- Packaged autonomous fixture made eleven requests, continued after unsupported plain-text completion, and finished only after the configured checker passed on final source.
- Release assessment audited **2,198 journaled operations and 941 native-worker receipts**, including holdouts, with no lost settlements or unconfirmed termination/cleanup.

| Model | Duration | Holdout-verified tasks | Requests for help | Raw 100% unattended target |
| --- | --- | --- | --- | --- |
| Qwen3 8B | 15 minutes | 10/10 | 0 | Passed |
| Qwen3 8B | 1 hour | 57/57 | 0 | Passed |
| Qwen3 8B | 4 hours | 246/247 | 1 | Failed |
| Qwen3.5 4B | 15 minutes | 13/13 | 0 | Passed |
| Qwen3.5 4B | 1 hour | 43/46 | 3 | Failed; 4-hour tier not run |

The 8B four-hour run had zero false completions, unconfirmed workers or cleanup failures. Client RSS grew 16,609,280 bytes (about 15.8 MiB). One task asked for help after producing a syntax error; it remains blocked, not successful. The 4B failures repeated incorrect project/ filename prefixes until recovery was exhausted. These are published model-quality limits.

The raw runner requires every task to complete; any request for help fails that strict unattended target. After the 8B help request, a separate assessment was added to evaluate the plan's controller contract: continue until stuck, then ask. Raw reports are retained unchanged. Control qualification requires every full tier, successful coverage of both tasks, unchanged implementation and qualifier, zero false completions/exceptions/uncertain outcomes/cleanup failures, bounded memory, matching task/run records, complete operation settlement and direct native-receipt audits. Its result is controlPassed=true and unattendedTargetPassed=false. An explained blocked task is never counted as success.

These are successive fresh coding tasks with separate disposable-AppContainer holdout checks. They do not qualify one four-hour context, every model or large repositories. Adversarial containment is covered separately by the native regression fixtures.

## Corrections and remaining limits

Qualification exposed real Windows long-path and Node module-resolution failures; both have fixes and regression coverage. A hard-link fixture exposed a broker boundary. Windows file tools and source/runtime/dependency copying now hold directory/file handles, reject links/shared hard links, and protect physical private-data and verifier aliases. Worker-output reads use secure handles too.

Provisioning validates hashed expiring requests and the original unelevated controller token. Project ACL changes and receipts use that user's authority; account metadata is administrator owned. Leases prevent management racing active runs. Readonly token/scope/output tests and packaged review/cancel passed. **No Windows account was created**. Actual same-user/alternate-administrator UAC creation, worker launch and revocation remain user-initiated live validation gates.

Default execution uses the normal unelevated user's authority. Scoped-account setup is optional and recommended in settings; only explicit review and OS approval create an identity. Account separation leaves inherited/public and network access possible. AppContainer is a separate explicit provider with no silent fallback.

Linux account provisioning, account-plus-AppContainer composition, arbitrary executable containment, hard worker disk quotas, complete semantic-loop detection and broad security certification are not claimed. Managed checkpoint storage has its own quota. The distribution is unsigned.

## Rollout and rollback

Promotion checks source/package hashes, full-duration control assessment, cross-model evidence, packaged checks, and the 0.16.0 source/launcher backup before copying. It switches launchers last. Both raw successes and failures plus the separate assessment are copied to docs/qualification-0.17.0.

The old dist-0.16.0 build and source backup recorded in docs/qualification-0.17.0/deployment.json are retained. Existing conversations and user projects are preserved. Existing coding approvals require local review for verifier pins and host/identity binding. Imported tasks cannot acquire execution authority. No existing user inference service was changed; owned temporary test servers were stopped.

Restart using Start-Inferint to load the promoted version. Rollback launcher selection independently of conversation data; restore workspace bytes only through conflict-aware checkpoints.


Post-promotion verification: E:/agent/inferint selects 0.17.0. Its package matches all 61 source files and the qualified implementation/archive hashes. That exact executable passed the eleven-request prompt-routing/autonomous fixture. The previous release remains available. Both owned temporary model servers are stopped.
