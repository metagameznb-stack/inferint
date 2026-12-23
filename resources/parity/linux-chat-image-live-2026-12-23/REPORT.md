# Linux live acceptance — chat-exposed image generation (stage 2.4)

Date: 2026-12-23 (UTC) · Host: Ryzen AI MAX+ 395, gfx1151 (ROCm 10.1.0), 96 GB unified RAM
Driver: `scripts/qualify-chat-image.cjs` under headless Electron (`--no-sandbox --disable-gpu`)
Qualification root: `~/.hermes/cache/scratch/sprite-live-qual` (disposable, hard-linked seed from the
verified production install). Production state (`~/.local/share/inferint/`) was never written.

## What this proves

The stage-2.4 chat delivery half works end to end through real product code:

`cap_image_generate` tool call → `SpriteChatTool.call` (validation + abort wiring) →
`registerSpriteDesktop.generateFromChat` (the real composition root function `main.cjs` boots:
saved reference + available backend, honest refusal otherwise) → `SpriteService.generate` →
`KleinGenerator` → forked worker → `sd-cli` on ROCm0 → pack → `importBytes` →
artifact registry record (kind `output`, chat-associated) → served bytes decodable for
inline chat presentation.

No new provider abstraction was introduced; the sprite service stays the authority.

## Phases (receipt: `chat-image-receipt.json`)

1. **setup.tool** — the real desktop composition registers 17 `sprite-*` handlers;
   the chat tool is exposed as `cap_image_generate` with a bounded 500-char style parameter.
2. **setup.reference** — real reference: tracked M3 evidence anchor (512×512, 278,968 bytes).
3. **refuse.oversizeStyle** — 501-char style rejected with
   `Style must be 1-500 characters`; zero generation work, avatar library unchanged.
4. **generate.success** — 98,195 ms. Avatar `90fbae7a-b151-4c7e-aed1-d91c9f8d38ff`,
   sheet 1024×768 (743,905 bytes, sha256 `9e019384…adabd`, see `sheet.png`).
   Handoff `completed`, released `[]` (no app-managed targets on this box),
   host calls `quiesce → finished` exactly once. Generation receipt `completed`.
   Library 2 → 3 avatars. Artifact registry entry: kind `output`, chatId associated,
   relative `sprite-display/avatars/<id>/sheet.png`, resolves to the real sheet.
5. **present.bytes** — the bytes the inline `artifact-bytes` path serves are a valid PNG
   header and decode to 1024×768 (what the chat card renders).
6. **cancel.probe** — abort at 30 s: tool call rejected with
   `Avatar generation cancelled`; worker `cancelled` + `cleaned: true`
   (`worker-state-cancelled.json`); handoff `restored` with the error recorded;
   generation receipt `cancelled`; avatar library unchanged (no partial artifact).

## Vision inspection

`sheet.png` inspected: coherent single character across all 12 frames
(black hair, glasses, blue jacket, orange scarf), expression/mouth-shape variations,
uniform background. No blank frames, corruption or rendering artifacts.

## Honesty notes

- The Electron shell around the desktop (window/dialog/push/handle) is stubbed;
  the desktop composition, service, generator, worker, handoff, registry and tool
  are the real production modules.
- Renderer inline presentation is covered by `test/sprite-result.test.cjs`
  (linkedom DOM tests); the byte-serving contract is verified live above.
- This box has no app-managed inference runners, so admission clears with
  `needsRelease: false` and nothing is released. The forced-release path is
  stage 2.5 scope (live forced model handoff), not claimed here.
- `loom-serve` (:8084) is a system service outside app authority; untouched.