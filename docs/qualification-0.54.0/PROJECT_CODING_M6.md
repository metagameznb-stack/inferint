# M6 coding benchmark and source qualification

Date: 2026-12-02. Branch: `codex/alpha-0.54.0`. Parent: `0610857` (M5).
Scope: T21–T24 / P13–P14 of the
[accepted project-coding plan](../plans/2026-12-01-project-coding-workflow.md).
M6's measurement, source checks and documentation are complete for review.
**Coding quality remains experimental; this is not approval of an unattended
coding product or a packaged alpha.** Installed production remains 0.50.0.

## What the comparison found

The frozen first comparison ran all 20 tasks in both arms with two existing local
model families: **80 runs**, including blocked, failed and interrupted outcomes.
Both arms use the current protected executor; baseline disables project features.
It is a feature ablation, not a comparison against an old installed binary.

| Model, Q4_K_M | Arm | Independently solved | Held-out solved | Public completions rejected by holdout | Median seconds |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5 4B | Baseline | 14/20 | 3/5 | 1 | 9.37 |
| Qwen3.5 4B | Updated | 14/20 | 3/5 | 2 | 36.72 |
| Phi-4 Mini | Baseline | 0/20 | 0/5 | 0 | 6.33 |
| Phi-4 Mini | Updated | 0/20 | 0/5 | 0 | 19.14 |

**This run does not establish a coding-success improvement.** The updated Qwen
arm cost about 3.9 times the median elapsed time and sent about 2.9 times the
prompt tokens. It includes additional project context, review and check work;
two persistence tasks also include an extra review task and worker restart.
This was not an isolated causal measurement of each component's cost.

Qwen's baseline used 378,303 prompt / 12,745 output tokens; updated used
1,113,171 / 22,123. These sum repeated prompts across requests, not unique context
or effective cache misses. Phi's token accounting is incomplete on some interrupted
outputs; exact counters and completeness flags remain in the data.

Three Qwen public completions failed independent checks: baseline option merging
lost an undefined override's default, updated Python merging failed another
required edge case, and updated sorting violated the independent contract.
Those are **unsolved**, not accepted successes. Regression and focused checks use
the same public checker in this corpus; HTTP smoke adds a component sample, not
comprehensive edge-case coverage. M5's evidence gates do not make a weak test a
complete specification.

Phi produced prose or pseudo tool calls rather than reliable structured actions
with this quantized model, server build and template. This does not establish the
quality of Phi on another inference stack. The original template omitted tools;
the documented benchmark-only override exposed them but did not qualify reliable
autonomous execution. Neither model/server combination is a universal coding
compatibility claim.

The four real planning proposals for the two ambiguous tasks were rejected:
three supplied unknown question IDs and one was not valid proposal JSON. The
pre-acceptance gate held. The scripted owner supplied the same fixed clarified
contract to both arms before coding. This is **not** successful real-model
natural-language planning qualification. The source UI journey separately passes
with valid scripted proposals.

## A real harness defect found and fixed

The original Qwen Python persistence task implemented correct code and passed its
holdout, but the post-restart review task inherited the completed item's
stagnation history. Ordinary rereads/checks exhausted recovery instead of being
recognized as work in a new approved task.

`ProjectCoordinator` now clears repetition/stagnation detection only when advancing
to a different approved graph item. Cumulative rounds/actions/recoveries, source
generation, evidence and file-version history remain intact. Resuming the same
interrupted item retains its history and requires the ordinary explicit recovery
review. It cannot reset its budget by stopping and restarting.

The new regression reproduced the stale stagnation counter before the fix and
passes afterward. The companion test verifies same-item recovery preserves its
history and cumulative usage. Existing native runtime and multi-task source-app
checks also pass.

## Post-fix live follow-up

The runner explicitly rechecked **eight cells**: both persistence workloads,
both arms, both models, with original model/server/settings/corpus pins enforced.
They are labelled post-fix regression, not a new untouched held-out sample and
not replacements for the original 80 scores.

Qwen's baseline solved both. Its updated runs directly launched the long-running
server recipe and stopped on timeout requiring reconciliation before reaching
the corrected boundary. Phi remained blocked. These negative outcomes are
retained. The corrected transition is established by the deterministic regression
and native multi-task source journey; the follow-up is **not** claimed as a
successful live-model demonstration of that transition.

The original matrix did demonstrate a completed Qwen JavaScript persistence
pause/worker-restart/explicit resume, and a Python worker restart retaining the
completed first task without replay. The latter exposed the guard defect above.

## Verification and contract coverage

| Task | Result |
| --- | --- |
| T21 — repeatable comparison | 20 own fixtures: 10 JavaScript, 3 TypeScript, 7 Python; 15 development and 5 held-out; 80 real-model runs plus 8 separately labelled post-fix runs; model/server/source/corpus/configuration pins and independent patch checks |
| T22 — outcomes and limits | Full denominators, incorrect public completions, blocking, planning/template failures, time/tokens, scope checks, memory observations and restart results published; no claimed quality win |
| T23 — source acceptance | Full regression: **1,318 passed**, 0 failed/cancelled/skipped, 264,335.22 ms; initial fix-focused suite: **37 passed**, 21,924.94 ms; final benchmark/coordinator suite: **53 passed**, 6,707.04 ms |
| T23 — actual application | Planning/source submission and restart; three native graph tasks with stopping/resume; map/freshness plus real CPU Qwen embedding retrieval and restart cache reuse; full browser coding, native checks, files and persisted evidence — all passed |
| T24 — review checkpoint | Benchmark/repetition guide, updated feature/support/status documents, sanitized receipts and source commit; no alpha package or production promotion |

Counts overlap. The full suite preceded the small follow-up selector addition;
the final 53 checks cover that addition and the coordinator. No product/runtime
changes followed source-app acceptance. The browser evidence panel and live
project-memory provenance screenshots were visually inspected.

The source-app model/tunnel responses and owner approval choices are scripted.
Native commands, process supervision, HTTP/file transport, renderer, persistence
and CPU embedding retrieval are real. Seven document units were embedded initially,
zero after restart, with current hybrid retrieval and unchanged notebook settings.
This establishes workflow operation; it does not turn scripted chat into model
quality evidence. The coding matrix's model responses are real.

## Hardware and execution scope

Windows x64 build 10.0.26200; Ryzen 7 5800X; approximately 128 GiB RAM;
RTX 5070 Ti 16 GB; Node 24.14.0 and Python 3.14.3. Local llama.cpp build 11960,
commit `8642541b2`, CUDA 13.4 bundle. Both models use Q4_K_M, 16,384 context,
one slot, eight CPU threads, F16 KV, temperature 0 and seed 42.
Coding replies use 1,024 tokens; planning calls have a 1,536-token cap.
Task budgets are two minutes, 16 model rounds, 48 actions and two recoveries.
No model was downloaded. Approved current-user native commands are used; this is
not an additional containment qualification.

Live admission/sampling preserved reserves: first matrix minimum free RAM
**100.78 GiB**, peak global VRAM **5.85 GiB**. The follow-up remained within
the same limits. Global observations include other applications and are not a
claim of exclusive model memory or a minimum supported machine. Across all 88
cells: **zero unrelated edits and zero unconfirmed native process terminations**.
Pending outcomes remain pending after reopen; nothing was replayed to create a
pass. Owned model servers stopped; final GPU use returned to about 1,295 MiB,
0% utilization. No OOM was used as a sizing technique.

## Receipts and repeatability

- [Original 80-run data](coding-benchmark-initial.json): frozen before the guard fix.
- [Eight-run follow-up](coding-benchmark-followup.json): corrected source, separately labelled.
- [Combined source evidence index](results.json): appended `projectCodingM6`; earlier records retained.
- [Method, limitations, configuration and commands](../PROJECT_CODING_BENCHMARK.md).

The original `completed:false` / exit 1 reflects the rejected-completion
qualification flag, not missing cells: `matrixComplete`, `pairedInputsMatch`,
native termination, saved-state checks and source stability are all true.
The follow-up integrity flags are true even though its solved rate is poor.
**Data completeness, source tests and model solved rate are different results.**

Private profiles, full transcripts, checkpoints, logs and patches remain under
`.cache/m6-coding-20261202` and `.cache/m6-coding-followup-20261202` and are excluded
from Git. Published records contain generated fixture outcomes and artifact
hashes. The initial runtime is M5 plus the benchmark modules before the coordinator
fix; its source hash is in the receipt. The follow-up pins corrected runtime and
the explicitly labelled selector. Source hashes cover runtime/benchmark code,
not documentation or test files. Model prompts, fixture corpus and launch settings
were not tuned after the first matrix's held-out results.

## Alpha decision and next gates

M1–M6 are implemented/measured in source. Coding remains an experimental,
reviewed workflow. The results support neither a speed improvement nor a general
quality improvement claim. Useful next coding work is stronger requirement-to-test
coverage, validation/repair of malformed planning proposals, a structured-tool
smoke gate for model selection, and keeping host-managed HTTP launch recipes out
of ordinary model command choices. Those are findings, not silently added features.

The original alpha process resumes at a fresh standalone candidate build, packaged
workflow/resource qualification and independent-PC smoke testing. The expanded
project library's backup/export/redeployment, other hardware/servers, Linux,
real Internet portal and live media/provider coverage remain separate gates.
No installer, production update, startup change, reboot, public tunnel or GitHub
push was performed. Production profile SHA-256 remains
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`;
the immutable source tag still targets `a1cc7175af577602a45a16a206b4087947d96c8a`.
