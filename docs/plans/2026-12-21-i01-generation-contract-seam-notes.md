# UA-I01 stage 1 — general generation contract + provider registry (seam map + plan)

## The gap (ledger)
"Partial: chat-native image analysis + Image Studio + artifact registry
exist; extracting a general generation adapter (non-sprite operations,
provider discovery) is the gap." Spec I01: extract reusable generation
adapter preserving sprite behavior; add general generation capability,
provider discovery and typed requests. "Do not advertise edit/upscale
unless verified." Acceptance includes REAL local generation + avatar
regression — those need the live environment (recorded as a later stage).

## Existing contracts (inspected)
- src/sprite/generation-worker.cjs: private one-job supervisor — spawn with
  shell:false, cancel, 30min timeout, free-memory guard, durable state
  marker. Avatar-specific orchestration (12 frames, references).
- src/sprite/generators/{klein,comfyui}.cjs: provider lifecycle +
  sprite-only layout/animation logic (backend validation, workflow nodes,
  packing). Deeply sprite-coupled — NOT touched in stage 1.
- Spec's reusable seam: the REQUEST/RESULT contract + provider discovery,
  not the sprite workflow. Stage 1 extracts exactly that, additively.

## Smallest vertical slice
1. `src/generation/contract.cjs`: typed, bounded, validated request
   {operation, prompt ≤4000, sourceArtifactIds (bounded uuids), width/height
   (64..4096), seed (safe int|null), options ≤8KiB, resourceEstimate} and
   result {artifactId, sha256, format (closed set), width, height, provider,
   elapsedMs, bytes}. Operation gating: only VERIFIED operations accepted —
   edit/upscale refused as 'not verified' until a stage proves them.
2. `src/generation/registry.cjs`: GenerationRegistry — register providers
   (name, operations, probe with availability evidence, generate);
   discover() reports availability HONESTLY (unavailable providers carry
   their reason — never silently substituted); generate() dispatches to a
   capability-matching provider, validates the result against the request,
   surfaces provider failure honestly, honours cancellation via signal.
3. NO sprite changes; NO artifact-transfer wiring yet (stage 2 connects the
   existing artifact registry + protected asset transfer when a real local
   provider is wired). Recorded, not fabricated.

## Tests (new test/generation-contract.test.cjs)
- request validation + freezing; unknown fields, bad dimensions, bad seed,
  oversized options, generate-with-sources refused.
- operation gating: edit/upscale refused as unverified.
- result validation: sha256/format/dimension mismatches refused.
- discovery: available provider reported with evidence; probe failure and
  unavailable reasons reported accurately.
- dispatch: capability matching, provider failure surfaces, cancellation.

## Gate
Focused → full pinned gate: baseline 1957/1939/0/18, expected +N tests,
exit 0. Sprite suites re-run to prove zero regression (additive).