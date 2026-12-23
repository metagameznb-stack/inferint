# Fix — intermittent "Promise resolution is still pending" gate flakiness

**Date:** 2026-12-23 · **Type:** test-infrastructure fix (no behavior change).

## Symptom
The full gate intermittently failed ~11 async tests across
`test/model-review.test.cjs` and `test/code-diagnostics.test.cjs` with
`Promise resolution is still pending but the event loop has already resolved`.
Baseline before the fix: 2067 pass / 0 fail / **11 cancelled** / 18 skip.

## Root cause
Two timers that are the **sole settle mechanism for a promise the caller awaits**
were marked `.unref()`:

- `src/optimization/model-review.cjs` — `assess()` started a 250 ms
  `setInterval` that watches `isBusy()` and aborts the review on foreground
  activity. It was `unref()`'d.
- `src/projects/code/diagnostics.cjs` — `withBoundedWait()` races the provider's
  `analyze()` against a `setTimeout` bound. The bound timer was `unref()`'d.

An **unref'd timer does not hold the event loop open**. When a test `await`s a
promise whose only settle path is one of these timers, the event loop can drain
first and Node's test runner throws "Promise resolution is still pending."
Whether it trips depends on scheduling, so it was intermittent.

The `.unref()` was correct for *background* keepalive timers (heartbeats,
watchdogs) elsewhere in the codebase, but wrong for these two: they are part of
an in-flight operation, and both already `clearInterval`/`clearTimeout` in a
`finally`, so there is no lingering-timer risk.

## Fix
Removed the `.unref()` from both timers (kept the `finally` cleanup) and added a
regression comment so they are not re-unref'd. No logic change.

## Verification
- 20 consecutive runs of the two previously-flaky files: **0 fail / 0 cancelled**.
- 3 consecutive full-gate runs (`node --test --test-concurrency=4 test/*.test.cjs`):
  **2096 tests / 2078 pass / 0 fail / 0 cancelled / 18 skip** each — identical.
  The 11 previously-cancelled tests now pass (2067 + 11 = 2078).

## Note
This was confirmed pre-existing (not caused by the item-1 capability-fit slice):
a clean-state gate run with that slice's files removed reproduced the identical
failure pattern.

## CI receipt
CI run `51393650795` (`088ab8c`): success — linux + windows.