# Item 3 — hardware-fit calculation fix: alternative quantizations no longer summed (2026-12-23)

## Trigger
External audit (relayed by Mike) against HEAD `611cfe7`. Three findings; the two High
ones target the currency pipeline's hardware-fit calculation. Reproduction supplied:
a repo with Q4 (3 GiB) + Q8 (6 GiB) alternatives and an 8 GiB budget was reported
"9 GiB, too large" even though each alternative fits individually.

## Verified before fixing (not taken at face value)
- **Reproduced the defect exactly** against `src/optimization/model-currency.cjs`:
  `estimateSizeBytes` returned 9 GiB (3+6 summed) and `inferFit` verdict `too-large`
  against an 8 GiB budget. Confirmed real.
- **Checked the RAM/disk budget plumbing** (the other High finding): the only production
  caller of the fit map is `main.cjs → capability-fit.fromFit(inspectFit())`, and
  `setup-fit.inspectFit` feeds `ram = min(total RAM, os.freemem())` and `disk = bavail*bsize`
  (free disk). The budget itself is `min(available RAM, free disk)` — correct. The
  inaccuracy in the fit verdict came from the wrong **size** input, not the budget.

## Root cause
`estimateSizeBytes` added **every** `.gguf`/`.safetensors` weight file in a repo. A repo's
weight files are one of two things:
- **Shards** — one model split across parts (`model-00001-of-00004.safetensors`). These
  MUST be summed.
- **Alternative quantizations** — separate complete models a user picks one of
  (`model-Q4_K_M.gguf`, `model-Q8_0.gguf`). These MUST NOT be summed.

Summing alternatives invents a file size no single download has, and wrongly rejects models
that fit at some quantization.

## Fix
`estimateSizeBytes` now classifies each weight file with `SHARD_RE = /\d+-of-\d+/`:
- shard files are summed (one model);
- alternative quantizations contribute their **smallest** size (a lower bound, so a model
  that fits at some quantization is never wrongly rejected).
Unknown size / no weight files still return `null` — unknown stays unknown.

## Verification
- `node --check` OK on the module and the test file.
- Auditor repro re-run after fix: size 3 GiB, verdict `fits`, headroom 5 GiB.
- `test/model-currency.test.cjs`: shard-sum test kept (still 8 GiB), plus two new regression
  tests (alternative-quantization not summed; end-to-end "quantizations individually fit is
  not rejected"). File 10/10.
- Full qualified gate: **2091 pass / 0 fail / 0 cancelled / 18 skip** (baseline 2089 + 2).

## Analysis of the three findings against intent
1. **"Repeats the inaccurate RAM and disk calculation" (High).** The RAM/disk budget is
   correct (`min(available RAM, free disk)`); the inaccurate *verdict* came from the wrong
   size input (this summation), now fixed. The budget remains a documented first-order
   approximation (runtime-RAM overhead above the download size is not modelled) — that is a
   known, stated limitation, not a new defect.
2. **"Sums alternative quantizations" (High).** Confirmed and fixed above, with regression
   tests matching the auditor's reproduction.
3. **"Ranked by downloads/likes; quality/performance evidence pending" (Medium).** Accurate
   observation, not a defect: ranking is fit-first then downloads/likes/recency, and
   quality/benchmark evidence is the already-tracked next item-3 work (the capability-fit
   `evidenceByScope` seam). No code change warranted here.

## On the "carried-forward defect from Feature 1" concern
The summation defect lives in the item-3 currency pipeline (`model-currency.cjs`). The
item-1 capability map (`capability-fit.cjs`) uses single-quantization baseline sizes and the
same correct `min(ram, disk)` budget — it does not sum files, so this specific defect was not
present there. The shared, corrected piece is the fit arithmetic (size vs `min(ram, disk)`),
which both mechanisms now rely on with a correct size input.

## CI
- This slice `46680c5`: run `51419355446` **success** (linux + windows).