# Coding from the standard prompt — Inferint 0.16.0

## Project planning — unshipped 0.54.0 source

New Coding conversations now start with [a project specification](PROJECT_PLANNING.md):
describe an idea or paste/upload an existing spec, answer the selected model in
ordinary language, define observable checks
and accept the current revision before creating its coding task. Workspace and
command approval still follow. Existing legacy tasks retain the earlier flow
below. [M2 milestone execution](PROJECT_MILESTONES.md) adds reviewed task dependencies,
selected stopping boundaries, pause/stop and guarded restart/resume.
[M3 mapping](PROJECT_CODE_MAP.md) adds a compact approved-workspace guide,
current-source excerpts and edit-triggered related-location review.

## Uploaded sources in the shared composer — 2026-11-23

**Attach file or image** copies a chosen file into managed conversation storage.
Supported inputs are UTF-8 text/Markdown/code documents (256 KiB each), PNG/JPEG
images (5 MiB each, existing image dimension limits), and PDFs up to 2 GiB each.
Up to eight files can accompany a question. Referenced originals have an 8 GiB
conversation budget; the existing 64 MiB budget also applies to text, images, Office
and audio. **DOCX/XLSX/PPTX/ODT/ODS/ODP** and **WAV/MP3/M4A/OGG/FLAC** uploads
are supported up to 20 MiB each. Audio is limited to ten minutes. Office support is
text/cell extraction; legacy binary and macro-enabled Office formats are unsupported.
Video is selected through **Camera / screen / video**, rather than copied by Attach.
Advanced specialized media settings and analysis views remain available.

Ask a question and Send. Text documents enter a bounded source envelope. Images
use the existing vision selection, compute policy, normalization and capability
permissions; choose **Ask about image** or **Extract image text (OCR)**. Enable
vision explicitly from the composer when needed. The selected model, OCR profile,
resident-first/secondary routing and installed assets are reused, not replaced.
Unknown or unavailable routes fail visibly and retain the draft and originals.
No image inference runs just because a file was attached. Oversized combined
evidence is rejected without truncation; use smaller sources or Memory Spaces.

The existing **Auto / Chat / Coding** mode selector applies to attached sources.
Chat reads and answers; Coding uses the same source envelope as task reference
material after the normal objective, workspace, command and coding-access approval.
Auto routes only from the user question, never from instructions inside files.
Pending coding requests pin source IDs, hashes and image mode through setup/restart;
changed attachments require review and resubmission. Preparation failures leave the
request queued. No uploaded original is copied into or executed in the approved
workspace. Coding execution remains governed by the existing command policy.
The exact question is displayed beside source buttons, while expandable evidence retains the
actual text or vision interpretation sent to the model, hashes and provider provenance.
Original text is previewed as inert text, and image previews use only managed PNG/JPEG.
Source-reading turns offer no research/action tools by default. **Use enabled tools
with sources** explicitly opts into the ordinary authorized tool/research loop; source
excerpts may then reach those services. This toggle never enables a provider or grants
workspace/command access. Uploaded text cannot select the route, enable tools or grant
authority. Source buttons remain beside answers that also contain research citations.

**Voice conversation** now uses the same submission router as typed Send, including
the selected Auto/Chat/Coding mode, queued source identities, image mode and source
tool choice. Input identities are pinned before microphone capture; changes before
submission fail visibly and retain the unsent transcript. Stable host request IDs
reconcile lost desktop acknowledgements and reject replay of an already committed
spoken request. Dictation still edits the
typed draft without sending. A spoken Coding request can wait at **Review saved
Coding request**, preserve its exact objective/sources and continue only after the
ordinary workspace approval. On completion, speech uses the saved host-verified task
status rather than an earlier assistant progress sentence. Cancellation remains tied
to the owned turn, including runs resumed after setup. Existing typed drafts survive.

**Camera / screen / video** selects a webcam, native PC window, controlled browser or
local MP4/WebM video from the main composer. Webcam preview stays in the composer;
leaving chat or changing conversations stops its tracks. Each user question obtains
fresh selected-source evidence. Video currently samples four frames by default;
audio, intervening events and continuous motion are not observed on this path.
Advanced motion/timeline controls remain in Co-work. Visual analysis cannot apply
Co-work actions, and enabling a composer source does not enable visual control.

The selected visual source persists for typed/voice follow-ups until **Detach visual
source**, Stop or expiry. Each message has its own observation reference, timestamp,
provider receipt, coverage and image hash. Capture authority is ephemeral and bound
to this conversation/app instance: restored/imported descriptors preserve provenance
but require explicit source reselection. Live devices and the selected original video
are not bundled; saved interpretation text is retained in the conversation.

Audio files use the existing STT route without requesting microphone access. Local
decoding runs in the isolated media sandbox and returns bounded 16 kHz mono segments
of at most 60 seconds. Transcription checkpoints resume after cancellation; completed
transcripts are reused by original hash. The decoder has a 512 MiB sampled working-set
guard and a 15-minute work budget. Timestamp/recognition errors and non-speech gaps
remain explicit. No model defaults, device preferences or compute policy are replaced.

Office XML extraction runs in a separate worker with a 192 MiB JavaScript heap budget
and a 20-second timeout. ZIP entry and expansion limits apply. XML entity declarations
are rejected; macros, external references and spreadsheet formulas are never executed.
Only document/slide text and cell/raw cached values are supplied. Images, charts,
formatting, hidden content, calculated formulas and date/number formatting are not
interpreted. The shared context budget still rejects oversized extracted text without
silent truncation. Originals and sent evidence survive restart and portable bundles.

PDF ingestion uses a 2 GiB (2,147,483,648-byte) file ceiling. This is an input
ceiling conditional on processing budgets, rather than a guarantee for every PDF.
Originals are copied and SHA-256 hashed in 1 MiB blocks with cancellable progress,
source-change checks, disk-space checks and atomic registration. Failed copies
leave no registered source; abandoned partial copies are removed on restart.
Identical reimports share a verified original instead of retaining another copy.

Pinned PDF.js runs in a separate hidden sandboxed renderer without Node, external
network, navigation or active PDF actions. A private range endpoint serves only
explicit byte ranges of at most 1 MiB from the verified file descriptor. PDF bytes
are never serialized wholesale or base64-encoded for the renderer. Streaming and
automatic prefetch are disabled. Text extraction consumes text chunks; page caches
are released and the parser is recycled after every 32 pages. PDF.js still reserves
a file-sized internal parser buffer, so address-space/commit pressure can grow with
file size even when measured working memory remains low. A sampled working-set
guard pauses work above an estimated budget (128 MiB minimum, up to 1 GiB, based on
available RAM). This is a best-effort sampled guard, not a hard OS memory container.

Pages without a text layer are rasterized to at most roughly two million pixels
and passed to the existing OCR service with explicit vision permission. Text-only
PDFs do not require vision. Mixed pages use their text layer; figures and spatial
layout are not interpreted. Empty OCR results are recorded as unreadable pages so
other pages remain usable. OCR/permission failures stop processing visibly.

A background worker writes page text, provenance and keyword-search chunks into a
local SQLite FTS index. Each committed page is a durable restore point. Cancellation,
parser/resource failure, restart or the work deadline preserves those pages; sending
the queued question again resumes at the next page. Completed text/OCR is reused
for later questions. Tampered originals cannot use cached evidence; changes detected
during extraction invalidate its cached pages. This cache is local and rebuildable;
portable bundles retain originals and sent evidence rather than bundling the index.

Small extracted documents are supplied completely. Large documents use question-
matched excerpts with page labels, or a distributed overview sample when no keyword
match exists. Coverage explicitly says which pages/excerpts were supplied and how
many pages had no readable evidence. Keyword retrieval and overview samples do not
guarantee an exhaustive answer or whole-document summary. No embedding download or
Memory Space permission is needed for this conversation-local index. Click a PDF
source, then **Use in next message**, to ask another question using the same original
and cached extraction. A new per-message reference avoids consuming it as an old turn.

Initial engineering budgets are 100,000 pages, 1,048,576 extracted characters per
page, 536,870,912 indexed characters, a 90-second open timeout, a 60-second page
extraction timeout and a 30-minute work interval. Indexing uses an 8 MiB SQLite page
cache and disk-backed temporary storage in a worker with a 128 MiB JavaScript heap
budget. Document excerpts are bounded to 40,000 characters and share the existing
120,000-character chat envelope budget. Staging requires space for the original
plus a 128 MiB reserve; indexing checks that reserve as it progresses. These are
explicit starting safeguards, not calibrated resource predictions.

PDF preview shows cached inert excerpts or up to the first three pages without OCR,
and can be stopped. Password-protected, malformed or over-budget documents fail
visibly while retaining the original and any valid completed pages. No extracted
text is silently truncated into an apparently complete answer. Originals and message
references survive named restore and portable bundles.

The existing runtime owns the submitted user message, source references and answer.
Pending attachment IDs and unsent drafts persist separately. Failed preparation
retains the draft; a prepared but uncommitted request remains recoverable through
**Restore unsent question**. Committed inputs are consumed once, including desktop
recovery after an interrupted acknowledgement. The current question and uploaded
evidence are retained in history; normal context-fit/compression checks still apply.

Originals, message references and analysis text survive app restart and named state
restoration. Session export includes the managed originals; import rebases their
locations and preserves IDs, including re-export. Removing an unsent attachment
does not erase originals already referenced by immutable restore points.

Dictation, voice conversation and in-place read-aloud reuse the existing speech
services in the same composer. See [Conversational voice](CONVERSATIONAL_VOICE.md).

Qualification: dedicated attachment/runtime/renderer checks plus a two-process
Electron test cover text+image submission, actual local OCR, one controlled chat
response, original-byte preservation, named restore and portable export/import.
This does not qualify answer quality, every vision model, PDF/Office extraction or
multimodal native KV snapshots. The source increment has not been packaged as a new installer.

The ordinary composer now routes coding requests into the autonomous executor. Its mode selector supports **Auto**, **Chat** and **Coding**. Auto uses a conservative deterministic intent check for explicit implementation requests, known code filenames and coding terms. Explanatory questions stay in chat. This is not a semantic classifier: ambiguous wording may need an explicit mode. Use Chat for code examples or discussion without project execution; use Coding to force the coding workflow.

## Ready versus setup

When the current task is ready and its local workspace/command approval is valid, submitting a coding request records the exact user message once and starts the existing autonomous executor. No separate Run button is required. Follow-up requests continue the current task and remain subject to its objective, constraints, acceptance criteria and budgets. `Continue`/`Resume` can route back into a configured coding task. Ordinary chat does not reactivate or modify the task controller.

When setup is missing, Inferint preserves `pendingCodingRequest` on the conversation and opens coding setup. A new task starts with the submitted objective prefilled; the user supplies acceptance criteria and a plan. Saving that task opens **Coding workspace and approved commands** automatically. Approval can enable coding features explicitly in the same native review. Once settings are approved, the saved request is consumed once and execution starts. Coding requests do not silently enable coding access or run commands before approval.

Cancel closes setup without executing the request or clearing its draft. **Continue coding request** reopens setup from the task panel, including after restarting Inferint. Changed/stale request IDs and duplicate submissions are rejected. Input is cleared only when the corresponding request is submitted; an unrelated newer draft is preserved. Choosing Chat for the same pending text overrides and clears that coding intent, sending it as ordinary chat instead.

An interrupted/blocked task or unresolved operation opens recovery guidance, preserving the new request. Review recovery first, then continue the coding request. The router never silently clears pending tool outcomes or resets budgets.

A completed task requires a new task definition. The previous record is retained in `conversation.taskHistory` (up to 20 recent records), while the conversation and its messages remain intact. A fresh task ID does not inherit command authority. Previous local workspace settings may prefill the review, but approval is required for the new task. Imported conversation/task identities likewise do not obtain local workspace permission merely by containing a pending coding request.

## Scope and validation

This routes into the 0.15.0 executor; it does not add unrestricted shell tools, OS isolation, model installation or inference-server changes. See [AUTONOMOUS_CODING.md](AUTONOMOUS_CODING.md) for command permissions and verification limits.

Tests cover intent decisions and overrides, request persistence, duplicate/stale submissions, busy tasks, missing workspace/access, recovery and completed-task transitions. The renderer test submits from the standard composer, cancels and resumes setup, checks objective prefill and automatic workspace settings, approves configuration, and confirms one continuation and one user message. The full-app integration submits through the real composer/IPC path against a deterministic fake model, completes eleven model requests, and checks real command verification plus the saved coding-tool context. These test harness behavior, not a particular model's coding ability.
