# Item 3 — model currency pipeline: foundation (HF scan → fit → ranked cited shortlist)

**Date:** 2026-12-23 · **Type:** production-connection slice (master-doc item 3).

## User outcome
Inferint can now scan Hugging Face for the current most-downloaded models in a capability scope
(chat / vision / speech / embeddings / image), infer whether each fits the observed hardware, and
return a ranked, cited shortlist. This is the "keep model suggestions current" core of item 3 —
the piece that was entirely missing.

## What was missing (consumer-grep)
Item 3 was `pending` with zero production code. The authorities it needs already existed:
`src/web/network.cjs` (hardened public-HTTPS fetch), `src/optimization/setup-fit.cjs` (hardware
budget), and `src/optimization/capability-fit.cjs` (the `evidenceByScope` seam). Nothing tied them
to a Hugging Face scan.

## What was built
- `src/optimization/model-currency.cjs` (new):
  - `discover({scope, request, limit})` — queries the HF models API
    (`/api/models?pipeline_tag=<tag>&sort=downloads`), returns candidates with provenance
    (repo url, downloads, likes, license, createdAt). Filtered to real `org/model` ids.
  - `estimateSizeBytes({repoId, request})` — best-effort on-disk footprint from the model's HF
    file tree (sums `.gguf`/`.safetensors`); returns `null` when no weight file is visible — unknown
    stays unknown, never a guess.
  - `inferFit({candidate, budgetBytes})` — fit verdict with the arithmetic shown
    (`sizeBytes` vs `min(ram,disk)` budget, headroom); `size-unknown` / `hardware-unknown` are
    honest unknowns.
  - `shortlist({candidates, hardware})` — ranks fitting models first, then downloads → likes →
    recency; every entry carries its source (`huggingface`) and url.
  - `research({scope, hardware, request, limit})` — chains discover → (best-effort size) → rank.
- `src/main.cjs` — new IPC action `model-currency-research`: validates the scope, derives the
  hardware budget via `setup-fit.inspectFit`, and runs `research` with the product's web authority
  (`web/network.cjs` `request`). Desktop-only (remote/headless refused), matching the other setup actions.
- `src/contracts/actions.cjs` + `src/preload.cjs` — registered the action (deep-equal guard green).

## Invariants honored
- **Advisory only / model-agnostic (invariant #2):** no model-family or parameter-count gates; the
  HF scan ranks by popularity + fit, never by a hardcoded model whitelist.
- **Data, not instructions (item-3 architecture decision):** every shortlist entry carries its
  source and url; the fit inference exposes its arithmetic (`inferFit.arithmetic`).
- **Adoption is the user's choice:** this module never installs, activates, or swaps anything.
- **Unknown stays unknown:** missing size or hardware yields `size-unknown`/`hardware-unknown`, not a guess.

## Verification
- `test/model-currency.test.cjs` (new) — 8 hermetic tests with a mock fetch authority (no live
  network): scope→tag mapping, discover mapping + provenance, honest failure on unknown scope/bad
  shape, size estimation (sum/ignore/unknown/failure), fit arithmetic, ranking + citations, and an
  end-to-end `research` pass. 8/8 in-file.
- `test/action-contracts.test.cjs` — passes (contract + preload rows consistent).
- Full qualified gate (`build-native --test-fixtures` + `ci-platform-gate.cjs`, pinned node v24,
  TMPDIR=/tmp): **2107 tests / 2089 pass / 0 fail / 0 cancelled / 18 skip** — exactly +8/+8 over the
  2096→2099→2089 progression, no contamination.
- `node --check` clean on `model-currency.cjs`, `main.cjs`, `contracts/actions.cjs`, `preload.cjs`.

## Honest scope / remaining for item 3
- This slice is the currency **foundation**: live HF discovery + hardware-fit inference + ranked cited
  shortlist, wired to an IPC action. It is source-verified, not yet user-reachable.
- Still pending: (a) a renderer surface to trigger/surface the shortlist; (b) quality/benchmark
  evidence with sources (the `evidenceByScope` seam is ready — feeds the capability-fit map);
  (c) adoption handoff into the existing `setup-model` install path; (d) wrapping this as an
  item-13 "model research" preset once the deep-research engine lands.

## CI receipt
CI run `51408066920` (`d4d351f`): success — linux + windows.