# Item 1 step 3 — adaptive capability-fit estimation engine

**Date:** 2026-12-23 · **Slice:** foundation (engine + tests); UI wiring is the next slice.

## Owner ruling (2026-12-23)
Mike, on the item-1 step-3 fit map: *"1 per scope, estimate speed from online
benchmarks and general knowledge — this should be adaptive so the more info the
harness gets the better the info is. Estimate size in the same way."*

## What this slice builds
`src/optimization/capability-fit.cjs` — an **advisory** per-capability fit
estimation engine. Never a hard admission gate (invariant #2: model-agnostic,
no model-family/parameter-count gates).

- **One representative model per capability scope** — `chat`, `vision`,
  `speech`, `embeddings`, `image` (`SCOPES` + `BASELINES`).
- **Adaptive speed + size estimation.** Each scope carries a baseline estimate
  (size bytes + coarse speed class) sourced from *general knowledge / published
  benchmarks*, tagged with provenance (`source`, `asOf`) and a `confidence`.
  `refine()` merges observed evidence (`{sizeBytes, speedClass, tokensPerSec,
  confidence, at}`): the strongest (highest-confidence, then most-recent)
  observation supersedes the baseline; conflicting equal-confidence observations
  are **surfaced as contradictions, never hidden**. More evidence → a better
  estimate; this is the "more info the harness gets, the better" property.
- **`capabilities(hardware, evidenceByScope)`** returns one entry per scope with
  the adaptive estimate and a `fits` / `too-large` / `unknown` status against the
  available memory/disk. Unknown hardware yields an honest `unknown`, not a guess.

## Honest limits (deliberate)
- Baselines are **general-knowledge estimates at `low` confidence** — they are
  placeholders the evidence layer replaces with measured values. They are not
  asserted as verified facts.
- Live **online-benchmark ingestion** is the item-3/13 currency pipeline; it
  feeds the same `refine()` evidence seam. This slice builds the adaptive
  mechanism, not the live fetcher.
- First-order fit only (`sizeBytes <= min(ram, disk)`); runtime + context
  headroom is not yet modelled.

## Verification
- `test/capability-fit.test.cjs`: **11/11 pass** — one-per-scope, baseline at low
  confidence, adaptive refinement (measured supersedes baseline; higher confidence
  outranks; newer wins at equal confidence), contradiction surfacing,
  `tokensPerSec` carry-through, fits/too-large, unknown hardware, end-to-end.
- Additive: the module is imported nowhere yet, so it cannot affect existing
  behaviour.

## Note — pre-existing gate flakiness (not this slice)
The full gate intermittently reports
`Promise resolution is still pending but the event loop has already resolved`
on ~11 async tests (bounded-waits / language-service / source-packet groups).
Confirmed **pre-existing**: a clean-state gate run with these two files removed
fails with the identical pattern. When the flaky async tests do not trip, the
suite is 2067 pass / 0 fail. Flagged for a separate test-quality slice.

## Next
Wire `capabilities()` into `setup-hardware-fit` + the renderer so the fit map is
visible, then let the item-3/13 currency pipeline feed online-benchmark evidence.