# M4 project embedding memory: source acceptance

Date: 2026-12-01. Branch: `codex/alpha-0.54.0`. Parent:
`50f022a2caf0753e593c1093476f1e2e8ba90006`.
Scope: M4 / T13–T16 / P09–P10 of the
[accepted project-coding plan](../plans/2026-12-01-project-coding-workflow.md).
See [project-memory setup and limits](../PROJECT_MEMORY.md).
Unshipped source 0.54.0; installed production remains 0.50.0. Stop after M4 for
review. M5 evidence orchestration and M6 coding-quality comparisons are not added.

## Contract coverage

| Task | Implemented behavior and evidence |
| --- | --- |
| T13: approved binding | Explicit native/browser scope review; binds project ID, approved host worktree/repository identity, exclusions and profile. Changed review revisions are rejected. Other projects/worktrees cannot reuse the grant. Existing accepted-spec/workspace/verification gates still resolve every request. |
| T14: bounded storage/provider reuse | Separate versioned project-vector recipe and encrypted derived cache. Reuses verified local provider/pooling/prefixes/dimensions and shared serialized embedding lease; no notebook imports, generation changes, raised limits or new downloads. Source and authoritative records are re-read rather than persisted as a second notebook. |
| T15: incremental freshness/resources | Missing/dirty chunks only; deleted/renamed paths removed; source/record changes mark results stale; recheck after asynchronous embedding/query. Completed units survive pause/restart. Busy inference/low RAM defer background work; no background model load/release. Explicit provider start retains existing resource checks. Fresh keyword fallback is labelled. |
| T16: provenance | Shared project panel shows scope, profile, status, pending units, coverage limits and current source/record hashes/ranges/status. Read-current-source rechecks the hash. Protected coding gets bounded keyword evidence plus read-only memory tools; these cannot grant authority or mark tasks complete. |

Current record projection includes the accepted spec and decisions, milestone
plan/progress/receipts, saved stopping policy/active run, related-change reviews,
and current task/blocker/check data. Earlier-spec reviews are labelled as such.
Large records can be omitted by the visible per-record budget. The authoritative
history is not deleted or replaced by these derived limits.

## Verification results

| Check | Result |
| --- | --- |
| Full source regression | 1,254 passed; 0 failed/cancelled/skipped; 259,163.44 ms |
| Final focused suite | 121 passed; 0 failed/cancelled/skipped; 27,456.33 ms; 118 overlap the full run, three add record freshness/corrupt-cache/media-priority cases |
| Final record/provider/renderer/runtime checks | 23 passed; 0 failed/cancelled/skipped; 24,120.98 ms; overlap the focused suite |
| Real local source-app journey | Actual Qwen3 Embedding 0.6B Q8 on CPU, verified model/runtime, protected file reads, native capability/worktree grant paths, encrypted cache, hybrid retrieval and rendered provenance; no chat-model generation |
| App restart | Current decisions/files retained, deleted source excluded, cached vectors reused; zero document embeddings after restart |
| Protected coding integration | Scripted model asks for native references, project memory, current file read/edit and related-change review, then real approved verification; automatic memory context is present; seven model requests |
| Static/source integrity | JavaScript syntax and Git whitespace checks passed; installed profile hash and immutable source tag retained |

The full run preceded final record invalidation/projection, media/resource priority, provider-start guard
and context-format refinements; the final focused/record checks and source-app
journey cover subsequent changes. The last record projection added saved stopping
policy and blocker detail without changing the embedding fixture's documents.
Do not add overlapping test counts into a claimed total of independent tests.

The focused fixtures include explicit scope/permission rejection, cross-project
and cross-worktree exclusion, protected/custom file exclusions, dirty-only
updates, rename/delete freshness, stale reads after asynchronous queries,
permission revocation, encrypted-cache restart, interrupted/resumed work, active
speech/vision priority without model release, busy and
low-RAM deferral, profile separation, corrupt-cache recovery, scope-review races,
visible omissions, record/check invalidation, automatic edit refresh and renderer
text-only handling. Existing notebook, planning, coordinator, Qwen and full-portal
checks remain in the focused/regression coverage.

An initial real-app attempt completed retrieval but failed its renderer-error
gate because the new panel's status element had not been attached. That was fixed
and a renderer regression fixture added. The final source/restart journeys passed
without renderer errors before shutdown. Normal teardown can log rejected media
cleanup calls after the capability runtime closes; these are not counted as live
workflow success or live-media qualification.

## Real retrieval comparison

The existing local Qwen artifact was already present; nothing was downloaded.
CPU mode used the existing verified four-thread launch and 2,048-token profile,
with 1,024-dimensional normalized vectors. More than 100 GiB free system RAM was
observed before the isolated run; no main chat model was loaded. This is not
qualification of GPU contention with an actively loaded large chat model.

Seven document units were embedded in the initial project cache. The fresh query
was **Where is the score documented?**, against current TS/Python, README and
structured project records. Both methods returned README first:

| Phase | Keyword time | Hybrid time | Expected README found | Document re-embeddings |
| --- | --- | --- | --- | --- |
| Initial app | 552 ms | 1,587 ms | Both methods | Seven initial units |
| After restart | 506 ms | 1,511 ms | Both methods | Zero |

Each phase made two real query-embedding requests (the API comparison plus the UI
search). This is a tiny retrieval smoke comparison, not evidence that hybrid
search improves general coding quality. Automatic coding context uses keywords;
users/tools can request the configured hybrid path. Notebook state was compared
before/after and retained unchanged. The live provider retains its previously
qualified prefixes and token limits; no code-specific query retuning was applied.

## Repeat and inspect

```powershell
node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs
node --test --test-concurrency=4 test/project-memory.test.cjs test/project-memory-provider.test.cjs test/project-memory-renderer.test.cjs test/project-code.test.cjs test/project-code-runtime.test.cjs test/project-coordinator.test.cjs test/project-spec.test.cjs test/memory-semantic.test.cjs test/memory.test.cjs test/qwen-memory.test.cjs test/remote-full.test.cjs
node scripts/check-project-planning.cjs --memory
```

The last command starts only the existing local CPU embedding model, in a marked
disposable source profile/worktree, and stops its owned process. It refuses the
packaged app or an unmarked profile. The connection-listing endpoint is a fixture;
embeddings, native reads, safe storage, renderer and restart are real. It never
executes project code for indexing. Run source-app discovery separately from
HTTP model-fixture suites to avoid probing unrelated fixture listeners.

[results.json → projectMemoryM4](results.json) contains sanitized results and log/
screenshot SHA-256 values. Private profiles, raw logs, scope/chat IDs and images
stay ignored under `.cache`. The source/restart provenance screenshots were
visually inspected. Earlier qualification objects are retained.

## Remaining alpha gates

M4 does not implement new baseline/focused/regression/smoke orchestration, manual
waivers or comparative coding outcomes; those remain M5–M6. Larger repositories,
longer histories, GPU/background contention and a real configured chat model need
broader alpha qualification. Existing bounds can omit large files/records and
show limited coverage. Independent-PC and full Internet portal/media checks,
expanded-alpha packaging and release qualification remain separate gates.

No installer, production update, public tunnel, startup policy or GitHub push was
created. `dist-0.54.0` remains absent and the immutable
`v0.54.0-alpha.1-source` tag remains
`a1cc7175af577602a45a16a206b4087947d96c8a`.
Production `desktop-data/state.json` remains SHA-256
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
