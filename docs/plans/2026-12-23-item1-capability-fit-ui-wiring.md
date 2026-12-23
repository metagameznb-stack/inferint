# Item 1 — wire the adaptive capability map into the setup surface

**Date:** 2026-12-23 · **Type:** production-connection slice (master-doc item 1, step 3 wiring).

## User outcome
On first run / hardware re-scan, the setup "Set up AI on this computer" panel now shows a
plain-English **"What fits per capability"** map — one representative model per capability
scope (chat, vision, speech, embeddings, image) with its estimated size, speed class, and
whether it fits this machine. Before this slice the panel only surfaced the fixed 3-model
chat catalog; vision/speech/embeddings/image recommendations were absent from the UI.

## What was missing (consumer-grep)
`src/optimization/capability-fit.cjs` (`capabilities()` / `refine()`) was an orphan contract —
imported only by its own test. The `setup-hardware-fit` IPC handler returned only the fixed
chat catalog from `setup-fit.cjs`; the renderer had no capability map to show.

## The connection (smallest change)
- `src/optimization/capability-fit.cjs` — added `fromFit(fit, evidenceByScope)`: maps an
  already-computed hardware fit summary (`{ram, disk}` from `setup-fit.inspectFit`) onto the
  capability map. `ram`/`disk` are the usable budgets the planner already derived; null/absent
  yields an honest unknown. `evidenceByScope` defaults to empty (general-knowledge baselines) —
  the item-3/13 currency pipeline will supply live online-benchmark evidence through this same seam.
- `src/main.cjs` — `setup-hardware-fit` handler now returns `{...fit, capabilities: fromFit(fit)}`.
  Additive field; the existing `options`/`ram`/`disk`/`topology` shape is untouched, so
  `setup-model-list` / `setup-install-model` (which use the separate `modelFit` const) are unaffected.
- `src/renderer/app.js` — `showHardwareFit()` renders the capability map as a collapsed advisory
  `<details>` block, guarded by `Array.isArray(info.capabilities)`. The existing "Suggested model"
  (careful headroom/GPU-topology math) remains the primary recommendation; the capability map is
  explicitly labelled advisory and "never a hard limit".

## Invariants honored
- **Advisory only, never a hard gate** (master-doc invariant #2, model-agnostic): the map is a
  recommendation aid; no model-family or parameter-count gate is introduced.
- **Unknown stays unknown:** null RAM/disk budgets produce `status:"unknown"`, not a guess.
- **No new store / no parallel authority:** extends the existing detection authority
  (`capability-fit.cjs` + `setup-fit.cjs`), exactly as the master-doc architecture decision requires.
- **Honest provenance:** baselines carry `source`/`asOf`/`confidence`; the UI labels the block as
  estimates that improve as Inferint measures the machine.

## Verification
- `test/capability-fit.test.cjs` +3 `fromFit` tests (fit-summary mapping, unknown budgets, evidence
  refinement through the seam) → 14/14 in-file.
- Full qualified gate (`build-native --test-fixtures` + `ci-platform-gate.cjs`, pinned node v24,
  TMPDIR=/tmp): **2099 tests / 2081 pass / 0 fail / 0 cancelled / 18 skip** — exactly +3/+3 over the
  2096/2078 baseline (the three new tests), no contamination.
- `node --check` clean on `src/main.cjs`, `src/optimization/capability-fit.cjs`, `src/renderer/app.js`
  (renderer JS is not exercised by the node gate).
- Slice-test safety: the `showHardwareFit` edit sits after every app.js slice-test marker
  (`imageDraftPrompt`→`composer.onsubmit`, `initialSelection`→`bootstrap`), so no slice test loads it.

## Remaining for item 1
Live online-benchmark evidence ingestion via the item-3/13 currency pipeline, fed through the same
`evidenceByScope` seam (not built — item 3 status is pending). Until then the map refines only from
general-knowledge baselines and any local evidence the harness already holds.

## CI receipt
CI run `51396377640` (`9266f4d`): success — linux + windows.