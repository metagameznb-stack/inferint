# Stage 2.4 Design — Chat-to-Image Delivery (chat half of the vertical slice)

**Date:** 2026-12-23 · **Contract:** Alpha Completion and Integration Contract v1.0 — §5 (line 35), §2 (line 12), §3, §10 · **Ticket:** UA-I01

**Scope authority — ledger UA-I01 live status (verbatim, `docs/plans/unified-agent-ledger.md` line 130):**
> "Remaining: stage 2.4 — chat delivery half: chat-exposed generation action through the existing actions contract + artifact registry with inline chat presentation (sprite service stays the authority; no new provider abstractions)"

> **Scope correction.** A first draft of this note scoped 2.4 as extracting a new general single-image provider adapter. That is **out of scope**. The ledger is explicit: **the sprite service stays the authority; no new provider abstractions.** Stage 2.4 delivers the chat half of the vertical slice by wiring the already-live-verified sprite/Klein generation path (stage 2.3) into chat. General adapter extraction (non-sprite operations, provider discovery) remains a separate, later gap (ledger UA-I01 row 50).

## 1. Concrete failing use case
A user asks the agent in ordinary chat to create an image. Today the agent has **no chat tool** that reaches generation, and chat messages render **text-only**, so a generated image could not appear in chat even if produced. Generation is reachable only through the desktop Image Studio / sprite-display IPC (`sprite-generate`), which needs a window and a saved reference.

## 2. Existing seams examined
- **Chat tool assembly** — `src/main.cjs` `tools()`: capabilityBridge + nativeWeb + memoryBridge + recall. No generation tool.
- **`callTool` dispatch** — `src/main.cjs`: nativeTool / `cap_*` / `create_file` / `web_*`. A new native tool slots in here.
- **Actions contract** — `src/contracts/actions.cjs`: `sprite-generate` / `sprite-cancel` / `sprite-status` / `sprite-recover` already exist as desktop-portal actions.
- **Sprite service (the authority)** — `src/sprite/service.cjs` + `desktop.cjs`: `service.generate(refs, style)` is live-verified (stage 2.3); the native backend path uses `service.reference().bytes` as the reference (desktop.cjs:313).
- **Artifact registry** — `src/storage/artifact-registry.cjs`: `record()/list()/associate()/reveal()`. No byte-serving action yet.
- **Renderer** — `src/renderer/app.js` `buildMessage`: text-only articles; `cap_web_*` inline cards via `web-references.js` are the presentation precedent.

## 3. Why direct extension is insufficient
The generation authority exists and is live-verified, but three local gaps block the chat slice: (1) no chat tool reaches it; (2) the artifact registry cannot serve image bytes to the renderer; (3) the renderer has no inline image path. Each is a small change on an existing seam — no new subsystem, no new provider.

## 4. Smallest change
1. **Chat tool** (native): validate a style/prompt (≤500 chars, matching `sprite-generate`), call `spriteService.generate([{bytes: service.reference().bytes}], style)`, record the sheet via `artifactRegistry.record({kind:'output'})`, return bounded `{artifactId, width, height, format}`. Reuses the existing handoff / admission / cancellation / restore unchanged.
2. **`artifact-bytes` action**: serve a recorded artifact's bytes to the renderer (bounded, ownership-checked, no path traversal).
3. **Renderer inline image**: `buildMessage` renders a tool result carrying an image artifact as an inline `<img>` (data URL from `artifact-bytes`), textContent-only per the `web-references.js` precedent.

§5's required failure modes — provider failure, cancellation, insufficient memory, fallback refusal, restore failure — are already exercised by the sprite service + handoff + registry and stage 2.3's live receipts; the chat tool reuses them unchanged and adds no new failure surface.

## 5. Contract compliance
- §5 "Finish one real chat-to-image vertical slice" — this is the chat half.
- §2 "necessary adapters... immediately wired into production" — the chat tool + `artifact-bytes` are necessary adapters, not a new authoritative subsystem; no owner approval needed (§10: routine implementation choices already authorized).
- §5 "Preserve avatar workflow" — sprite path untouched; chat reuses it.
- Ledger "no new provider abstractions" — honored.

## 6. Open implementation checks
- Confirm `service.reference()` is populated for the chat path (saved avatar reference); if absent, the tool must refuse honestly (no silent fallback).
- Confirm renderer CSP / data-URL handling for inline images.
- Live qualification of the actual chat path "where hardware permits" (§5 line 35); if VRAM/app constraints block it, record the exact blocker per §10 and continue another completable slice.