# UA-P01 stage 1 — semantic diagnostics contract (seam map + plan)

## The gap (ledger)
"Semantic diagnostics (Dec 4 Stage 1); current mapper is syntax-only."
Spec P01: approved language-service provider lifecycle using existing
process supervision and project scope; discover installed JS/TS + Python
tools; opening a repo does NOT authorize plugin/config execution; capture
baseline diagnostics keyed to source revision; after edit request fresh
analysis, DISCARD STALE RESULTS, compare introduced/resolved errors; bound
waits and report incomplete coverage; completion still requires existing
independent project checks.

## Existing contracts (inspected)
- src/projects/code/analyze.cjs: modes lexical/syntax (syntax-only mapper)
  — untouched in stage 1 (additive).
- F03 (verified-source): reviews settle by exact source revision — the
  revision-keying pattern this ticket generalizes to diagnostics.
- I01 stage 1 registry pattern: honest provider discovery (available +
  reason) — the same seam shape for language-service providers.
- Real tsc/pyright execution + six-hour style acceptance = live environment
  (stage 2, recorded honestly).

## Smallest vertical slice
`src/projects/code/diagnostics.cjs` — additive contract layer:
1. normalizeDiagnostics: bounded rows (≤500; file ≤1024; line/col safe
   ints; severity closed set error/warning/info/note; code ≤64; message
   ≤500) — deterministic comparison keys.
2. captureBaseline: baseline keyed to (sourceRef, revision) — the F03
   revision-keying pattern applied to diagnostics.
3. analyze({baseline, fresh, expectedRevision}): a fresh result whose
   revision differs is DISCARDED (stale), never compared; compare
   introduced / resolved / persistent (pre-existing distinguished) by
   (file, code, message) key.
4. withBoundedWait(provider, request, {timeoutMs}): bounded waits — a
   timeout reports coverage 'incomplete' with NO diagnostics claim (never
   "zero errors"); incomplete coverage is visible, not silent.
5. Provider approval seam: language-service providers are APPROVED before
   execution (explicit grant); discovery reports availability honestly;
   opening a repo never authorizes plugin/config execution.

## Tests (new test/code-diagnostics.test.cjs)
- baseline keyed to revision; stale fresh revision discarded.
- introduced/resolved/persistent comparison; pre-existing distinguished.
- bounded wait: timeout -> incomplete coverage, not zero errors.
- unapproved provider refused; approved provider runs under supervision.
- validation: oversized rows/messages, invalid severity.

## Gate
Focused → adjacent project-code suites → full pinned gate:
baseline 1970/1952/0/18, expected +N tests, exit 0.