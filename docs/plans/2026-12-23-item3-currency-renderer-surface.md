# Item 3 — currency pipeline renderer surface (2026-12-23)

## What this slice is
The user-reachable surface for the item-3 currency pipeline (foundation landed `d4d351f`).
Until now the pipeline was IPC-only; this slice makes it visible in the Electron app.

## What changed
- `src/renderer/index.html`: added `<section id="model-currency-panel" class="card">` to the
  health view (between `#recommendations` and the runner-reported-health card).
- `src/renderer/app.js`:
  - `renderModelCurrency()` — builds the panel once (guard `dataset.built`): heading, plain-English
    description ("Research only — nothing is downloaded or adopted without your choice"), a
    capability-scope `<select>` (chat/vision/speech/embeddings/image, matching `SCOPE_TAGS`),
    a "Research current models" button, and a results container. Button calls
    `api.call('model-currency-research', {scope})` — the existing IPC action, no new plumbing.
  - `renderCurrencyResults(out, r)` — renders the ranked shortlist faithfully: scope + pipeline tag
    + hardware budget + generated timestamp header; per model: repoId, size (GiB or "unknown"),
    fit verdict (fits / too large / unknown fit), downloads (or "downloads unknown"), license
    (or "license unknown"), and the source URL. Unknown stays unknown — never a guess.
  - Wired `renderModelCurrency()` into `renderHealth()`.

## What is deliberately NOT here
- **No adopt/download button.** The existing install path (`src/deployment/setup-model.cjs`) is a
  pinned catalog: it verifies each download against an exact sha256 + GGUF architecture it already
  knows. The currency shortlist surfaces arbitrary HF repos, which have no known pin — adopting one
  safely needs a ruling on verification (trust-on-first-use vs curated-only vs recorded-digest
  flow). Per the owner ruling (2026-12-23), adoption is the user's choice, always; this slice
  presents, and stops there. Recorded in the master-doc item-3 status.

## Verification (source-verified; the gate does not test renderer JS)
- `node --check src/renderer/app.js` — OK.
- Navigation audit (actual counts, not guessed): controls 148 / panels 25 / mapped 173 / views 14 —
  unchanged (the new controls are runtime-created and not counted by the static audit); flags clean
  (no dead, no duplicates).
- `node --test test/navigation-audit.test.cjs test/ui-help.test.cjs test/alpha-inventory.test.cjs`
  — 17/17 pass.
- Full qualified gate: 2107 tests / 2089 pass / 0 fail / 0 cancelled / 18 skip — identical to the
  post-`d4d351f` baseline.
- Live Electron run not performed here (attended-host); the surface follows the established
  renderHealth pattern and reuses the already-CI-green IPC action.

## Honesty notes
- Fit verdicts come from the pipeline's arithmetic (`inferFit`); the renderer never re-judges.
- Size/downloads/license unknowns render as "unknown", never as 0.
- The panel description states explicitly that research never downloads or adopts anything.

## CI
- Foundation `d4d351f`: run `51408066920` success (linux + windows) — receipt appended to
  `2026-12-23-item3-currency-pipeline-foundation.md`.
- Docs reconciliation `611cfe7`: run `51410094551` linux success, windows failure was a transient
  EPERM on temp-dir cleanup (`.cache/ci-temp`, syscall rm) — infra flake, not a code failure;
  failed job re-run armed.
- `611cfe7` re-run: **success** (linux + windows) — the EPERM was confirmed a transient infra flake.
- This slice `c86eb19`: run `51415868317` **success** (linux + windows).