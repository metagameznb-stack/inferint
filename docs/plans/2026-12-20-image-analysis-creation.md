# Issue 3 plan — image analysis and creation without leaving chat

Date: 2026-12-20. Source: Mike's review ("Issue 3"). Status: Phase 1 in
progress; Phase 2 scoped below.

## Requirements (verbatim intent)

1. Image processing, OCR, machine vision always available when system
   resources allow.
2. Image upload via drag and drop or attach file.
3. Image presence detected on upload -> immediately evoke a descriptive
   response unless otherwise prompted.
4. Missing/inactive vision sidecar, model or adapter -> notify the user it
   needs enabling, how to enable it, and a quick toggle for first-time
   activation.
5. Never navigate away from the main chat for image analysis or creation.
6. The built-in image creation extension (sprite/Klein + ComfyUI generators)
   exposed as an extended feature.
7. Image model loads peer to the fallback framework: alongside the main
   model when resources are calculated to allow; otherwise a workflow hands
   off to a process that unloads the main model and loads the image model.
8. Image creation accessed via chat ("generate an image of ___") or
   right-click on an image in chat -> appropriate options.
9. An advanced location dedicated to the image creation workspace, doubling
   as the avatar creation workspace via a toggle.

## Current state (mapped 2026-12-20)

- Vision routing (src/vision/routing.cjs): auto route prefers a resident
  VLM (the chat's running model when the endpoint reports image input);
  otherwise loads the staged Gemma 4 E2B mtmd profile "only for this
  analysis" (on-demand sidecar); otherwise blocked with a reason.
  `vision-enable` is a single boolean IPC (capability vision.image /
  provider vision.local). `vision-status`, `vision-import`,
  `vision-model-import`, `vision-analyze` are preload-allowlisted.
- Chat attachments (src/chat/attachments.cjs): prepare() analyzes images
  with imageMode describe|ocr; throws 'Vision is unavailable' / 'Local
  vision assets have not been staged' as plain errors.
- Renderer send flow (app.js composer onsubmit): empty text never sends
  (`if(!text...)return`), so image-only uploads are blocked today; errors
  surface as bare notices — dead ends that push users to navigate.
- No drag and drop anywhere (no dragover/drop/dataTransfer handling).
- Image generation exists as the sprite subsystem (src/sprite/: Klein local
  diffusion generator, ComfyUI generator option, avatar reference workflow,
  generation plan/handoff, display window) with full IPC
  (sprite-generate, sprite-generation-plan, sprite-generation-options,
  sprite-generator-setup/import, sprite-reference, sprite-status...). It is
  currently surfaced only through the avatar/sprite flows, not as a general
  image-creation feature.
- No context-menu handling in the renderer; sent-message attachments have
  no image thumbnails yet.

## Phase 1 (this commit series): chat-native image analysis

- Image-only send: when the draft has image attachment(s) and no text,
  sending is allowed and uses a default descriptive prompt (OCR mode gets
  an extraction prompt). Non-image attachments keep requiring text.
- Inline activation card: when an image send fails for vision-availability
  reasons, chat shows an actionable card — the real reason, how to enable
  (resident VLM / enable local vision / stage or import a profile), a
  one-click "Enable local vision" quick toggle (vision-enable), and a
  retry that re-sends the same draft. No forced navigation.
- Drag and drop: window/composer dropzone for image files; preload bridges
  webUtils.getPathForFile; new IPC chat-attachment-add-file adds the picked
  path through the existing attachment pipeline (same limits/validation).
- Tests: renderer DOM tests for the auto-describe prompt and activation
  card; main-process test for the new IPC; inventory refresh.

## Phase 2 (next): creation surface

- Chat image thumbnails + right-click context menu (describe in detail,
  extract text, use as avatar/reference image, open image workspace).
- Chat generation intent ("generate/draw/create an image of ___") routed
  to the generation workspace with the prompt prefilled, or straight to
  sprite-generate when a generator is configured.
- "Image studio" view under advanced settings: generation workspace with an
  avatar-creation toggle (same workflow, reference-image step toggled).
- Tools & features: image creation exposed as an extended feature card
  (generator status: Klein local / ComfyUI / not configured).
- Resource-aware loading: surface the existing on-demand sidecar behavior
  (resident vs secondary Gemma) with resource calculation from the
  memory-budget/runtime planner; peer-load when headroom allows, explicit
  unload/swap handoff otherwise. Deepest infra item; designed after Phase 1
  lands.

## Verification

- Renderer DOM tests + main-process IPC test (Phase 1).
- Full platform gate on pinned node v24.14.0, TMPDIR=/tmp.
- prompt-ui smoke lane for chat-native coding must stay green.
- Live desktop check: drag-drop an image, image-only send, activation card.
## Phase 2 + Issue 4 verification (2026-12-20)

- Image Studio (cee097f): studio view + avatar toggle, generator card,
  plan/backend selection, starters/import/reference handoff. 5 dedicated
  renderer tests; navigation-audit pins moved to 25 panels / 14 views /
  173 mapped; inventory refreshed (+studio panel and surface rows).
- Chat image thumbnails + right-click menu (5dc47ae): inert previews from
  the cached attachment preview, scoped menu (describe / OCR / open original
  / open studio), reuse extended to images with the PDF capacity pipeline.
- Speech quick setup + preferred voice mode (55900a4): inline setup card in
  chat, ui-prefs voiceMode (auto/dictation/conversation/read-aloud) exposed
  in Voice & audio settings and the quick card, voice button routes by the
  preference; setup-caused speech failures dispatch the card.
- Live speech qualification on Linux (rebuilt hosts, 0d9fabc): Magpie TTS
  synthesized "Local speech is ready." — 28672 samples @ 22050 Hz, RTF 0.88,
  first audio 687 ms; Nemo STT supervisor + worker booted in 1809 ms with the
  nemotron q8 transcription inventory. Exit 0.
- Platform gate: 1800 tests / 1782 pass / 0 fail / 18 skip.
- Desktop relaunched on 55900a4 and renders; the Issue-1 Browser assistance
  modal reopens from its persisted pending handoff and can be closed with
  its Close button (pre-existing Issue 1 behaviour, not a regression).
