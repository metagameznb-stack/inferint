# Project mapping M3: source acceptance

Date: 2026-12-01. Branch: `codex/alpha-0.54.0`. Parent:
`3ca4b33410824a6e8fdaaf9eeda33f754e7d8070`.
Scope: unshipped 0.54.0 source. The user authorized starting M3. T09–T12 are
complete for review; stop here. M4 has not started. Installed production is 0.50.0.

## Delivered

- Compact approved-project guide, map/reference/read tools and a desktop panel.
- Pinned Babel JS/TS/JSX and Lezer Python syntax extraction without executing
  project code; explicit lexical fallback for other supported text or invalid syntax.
- Current inventory/hash reconciliation, unchanged-analysis reuse, watch hints,
  edit/command-triggered searches and source-hash-checked excerpts.
- Related consumers/dependencies, possible calls/text and test/config/doc matches,
  with source lines, hashes, generation and visible partial coverage.
- Durable follow-up decisions separate from test evidence. Completion waits for
  available related decisions; requests to expand scope pause through existing
  blockers. Mapping failure preserves an already committed write rather than
  reporting it as failed and encouraging replay.
- Visible stale-result warnings and disabled stale decision controls; obsolete
  current evidence removed after rename/delete; accepted-spec/approval/worktree
  checks repeated across requests and after asynchronous parsing.
- Bounded native read batches, cancellable parser worker, local derived-cache
  quotas and resource deferral. No model, GPU or notebook-setting changes.

See the [user/developer guide](../PROJECT_CODE_MAP.md) for controls, budgets,
privacy, code reading order and reference semantics.

## Verification

| Check | Recorded result |
| --- | --- |
| Full regression | **1,201 passed**, 0 failed/cancelled/skipped; 252,349.0867 ms |
| Final focused map/runtime/executor/coordinator/policy checks | **52 passed**, 0 failed/cancelled/skipped; 24,162.756 ms |
| Native worker | Rebuilt successfully; actual Windows protected file-batch tests passed |
| Final source-app map journey | Passed with real UI, parsers and native file reads; zero inference requests |
| Final source-app restart | Saved decisions restored, deleted sources absent, unchanged cache reused; changed spec blocks further mapping |
| M2 compatibility journey | Passed actual writes/native checks, one-task and milestone stops, then only remaining work after restart |
| Actual repository | 343/343 eligible files admitted; 317 syntax and 26 text; cold/warm/reopen checks passed in 3.357 seconds total |
| Visual review | Inspected rendered map/impact controls, source paths, coverage and stale-result warning |
| Preservation | Production state hash unchanged; source tag unchanged; no installer or GitHub push |

Full command:
`node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs`.
Final focused command:
`node --test --test-concurrency=4 test/project-code.test.cjs test/project-code-runtime.test.cjs test/executor.test.cjs test/project-coordinator.test.cjs test/execution-policy.test.cjs`.

The focused checks overlap 51 full-suite checks and add one later cache-quota
fixture; totals are not additive. The full run preceded final cache/status/UI
refinements. The final focused run covers cache refinements, and the final real
source-app/repository checks cover the last status/approval/UI refinements.

Fixtures cover cross-file aliases, declarations/call candidates, JS/TS and Python,
invalid syntax fallback, repeated settings/documentation, dirty-only reparsing,
same-mtime changed content, expected-hash rejection, rename/delete, scope changes,
credential/binary/link exclusions, cancellation, corrupt cache rebuild, metadata
and source/file quotas, low-memory deferral and derived-cache-only eviction.
Executor fixtures check post-write analysis failure without replay, required
follow-up decisions and scope-review pause without new authority.

The protected-runtime integration makes **six scripted model requests**, using
real source parsers, protected workspace edits and an actual approved Node check.
The M2 compatibility journey also uses scripted model responses and an approval
click fixture; file changes, command processes, receipts and restart are real.
These establish workflow behavior. They do not measure real-model coding quality.

The map-specific source-app fixture only lists a local test connection to enter
the app. It generates no model response. It tests the visible stale warning,
disabled stale decision buttons, refreshed decisions, external edits, deleted
source and changed-spec rejection. Both app phases make **zero inference calls**.

The actual-repository check uses real native read-only access to `src`: 2,971,587
source bytes, 343 cold parses, no additional warm parses, and zero reopened parses.
It found `ProjectCode` and its actual app consumer, then verified the excerpt hash.
The recorded machine had about 107 GiB free RAM; the 3.357-second result includes
cold/warm/reference/excerpt/reopen work and is not a low-memory performance promise.
207 files reached bounded occurrence/traversal coverage, explicitly flagged limited.
All eligible files admitted does not mean every possible reference was captured.

Repeat with `node scripts/check-project-code.cjs` and
`node scripts/check-project-planning.cjs --code-map`. Use `--milestones` instead
for the existing M2 source-app compatibility check. Profiles, screenshots and raw
logs remain in ignored `.cache` folders. Sanitized receipts and log hashes are
appended to [results.json](results.json).

## Requirement coverage and remaining work

| Criterion | Evidence and boundary |
| --- | --- |
| P07 / T09–T10 | Approved-source guide/read tools, bounded syntax/lexical coverage, cross-file JS/TS/Python fixtures and actual repository consumers |
| P08 / T11–T12 | Edit/command/external invalidation, related candidates/decisions, stale controls, rename/delete and source-app restart |
| P14 regression portion | Full/focused suites and source-app compatibility; packaged alpha and independent-PC gates remain pending |

This is structural source analysis with conventional local import resolution,
not full semantic binding or a compiler. Dynamic behavior, type-driven dispatch,
reflection, path aliases, generated source and framework-specific conventions
may need ordinary scoped searches and review. Out-of-budget source is visibly
partial. Native Windows paths were exercised; native Linux and independent-PC
qualification are not established here.

M4 project embeddings, M5 complete evidence orchestration and M6 comparative
real-model benchmarking remain pending. Existing Memory Spaces are unchanged.
New project records/reviews are not yet qualified for backup/session/deployment
export. Derived caches are rebuildable; they do not replace authoritative records.

Production state SHA256 remains
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
Immutable `v0.54.0-alpha.1-source` still resolves to
`a1cc7175af577602a45a16a206b4087947d96c8a`.
No `dist-0.54.0`, installed-product update, reboot or GitHub push was performed.
