# Coding reliability source qualification

Date: 2026-12-02. Baseline: local commit `da6a3b5`, production 0.54.1.
Scope: bounded planning-proposal repair and separation of HTTP smoke launch
recipes from ordinary coding commands. See [behavior and research](../CODING_RELIABILITY.md).

This is a source increment. The installed 0.54.1 archive, production profile,
startup policy and frozen M6 benchmark/tag remain unchanged. No reboot, public
tunnel, dependency/model download or GitHub push is part of this work.

## Implemented behavior

1. Spec and milestone proposals share a three-attempt syntax/schema correction
   loop. Validation feedback does not grant tools, approvals or acceptance.
2. Every correction uses the same project snapshot. Cancellation and revision
   checks reject late results. Confirmed decisions remain subject to the existing
   normalization and literal-quote rules. The review UI labels repaired drafts.
3. HTTP smoke launch recipes are absent from ordinary command choices and
   rechecked against the host ledger before journaling/executing a command.
   Rejected launches settle cleanly. A cancelled policy lookup leaves no pending
   native effect. The host driver retains launch/probe/termination ownership.
4. Conflicting new check plans are rejected. Conflicting legacy ordinary verifier
   bindings stop before launching. Policy failure stops rather than guessing.
5. The benchmark harness uses the same host dispatch and totals token usage
   across completed planning attempts. Historical measurements are retained.

## Research

Official Aider, Anthropic, OpenAI and GitHub sources informed the changes. The
[research table](../CODING_RELIABILITY.md#research-and-decisions) distinguishes
existing safeguards, this increment and deferred work. The transferable practices
are scoped work, persistent progress, actionable feedback, observable execution
and mechanically enforced checks. None of those sources establishes Inferint's
performance; local qualification must do that.

## Validation

Logs and isolated profiles remain under `.cache`; they are not copied into
production or published with model transcripts. The sanitized
[live evidence](live-evidence.json) retains report hashes, source/model/server
pins and every replay outcome without private runtime profiles.

| Check | Result |
| --- | --- |
| Final complete Windows regression suite | **1,366 passed**, zero failed/cancelled/skipped/TODO; 231.17 seconds |
| Focused spec, proposal recovery and coordinator tests | 42 passed |
| Final source-app spec UI/restart journey | Passed; malformed JSON and unknown-ID repair, owner review, durable restart |
| Final source-app milestone/runtime/restart journey | Passed; invalid requirement-link repair, native verification, task/milestone stopping and resume without replay |
| Native HTTP lifecycle regression | Passed; rejected direct launch, baseline and completion probes, confirmed termination, no unresolved action |

The final app journeys used isolated profiles
`project-planning-41e42855-f60a-424c-84eb-9704d69bf3a9` and
`project-milestones-15443afb-2e80-4aae-aa08-2159782d7342` under `.cache`.
The [source validation receipt](validation.json) pins the final source and log
hashes. The real-model replay does not replace this deterministic regression run.

The first host regression run had one failing new fixture: its executor lacked
the fixture's approved workspace store entry. After that wiring was corrected,
the focused native HTTP lifecycle test passed. The earlier sandbox-only attempt
also failed native AppContainer/process-inspection/link operations; qualification
therefore uses Windows host access for those checks.

The first real-model probe demonstrated both why the change is needed and why
retries alone are insufficient. Qwen3.5 4B repeatedly invented question IDs and
then added an unsupported top-level field. The bounded loop stopped after three
attempts, retaining the draft. Validation feedback was tightened to expose the
actual allowed IDs and response structure. This development probe is retained as
failed evidence, not discarded or counted as a success.

The live replay uses the original pinned Qwen model, llama.cpp build, settings
and two previously examined persistence fixtures. It is a **post-fix regression**,
not a fresh held-out comparison or an improvement to the frozen 14/20 score.
Model choice, verifier fixtures and generation settings are not tuned here.

| Real-model development check | Initial probe | Final source replay |
| --- | --- | --- |
| Natural-language planning | Rejected after three attempts; retained failure | Valid first proposal, still requires owner review |
| `09-save-state` | Completed and independent checks passed | Interrupted at the 16,384-token context limit; checkpoint retained, no pending tool action |
| `19-json-store` | Completed and independent checks passed | Completed and independent checks passed |

The final `09-save-state` code passed its independent checks, but the execution
did not reach verified completion, so it remains **unsolved** in the replay. The
benchmark deliberately disables compression to retain its original settings;
the shipping app's optional compression is not qualified by that replay. The
new source-app milestone journey and native driver tests provide deterministic
coverage of the corrected command routing; there was no direct smoke-launch
attempt in either live replay. The final live probe's overall pass flag is false
and is preserved. No additional reruns were selected to obtain an all-green row.

Both owned servers stopped with confirmation and source pins remained unchanged
within each run. Available system RAM stayed above 105 GiB and observed GPU use
stayed below 4.7 GiB of 15.9 GiB. Resource admission and live sampling were active;
no conflicting production model was unloaded. The production state SHA-256
remained `9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

Reproduce the explicitly labelled development replay with an existing local M6
configuration and a new disposable output directory:

```powershell
node scripts/qualify-coding-reliability.cjs --run --config .cache/m6-config.json --output .cache/coding-reliability-new-run
```

It requires the original unchanged model/server/corpus pins and sufficient
observed RAM, VRAM and disk headroom. It downloads nothing. It is not the command
for creating or qualifying a production installer.

## Requested 32K follow-up

A subsequent user-requested replay increased context from **16,384 to 32,768**
tokens. The actual server log confirmed `n_ctx_slot = 32768`; the harness received
the same context value. Model/server/corpus pins, seed, temperature, output limit,
two-minute task budget, thread count and disabled compression were retained.
The context change is explicitly recorded rather than represented as an unchanged
frozen benchmark. Launch admission added a conservative 2 GiB reserve for the
larger cache, with the existing live resource sampling retained.

| 32K check | Result |
| --- | --- |
| Natural-language planning | Passed on first attempt; proposal still requires owner review |
| `09-save-state` | Completed; independent checks passed; 64.4 seconds; peak observed prompt **18,406 tokens** |
| `19-json-store` | Completed; independent checks passed; 51.7 seconds |

The overall probe passed, source pins stayed unchanged, and the owned inference
server stopped with confirmation. All 27 native command receipts confirmed
termination, with no pending tool action. Peak GPU use was **5.15 GiB of 15.92
GiB** and available RAM stayed above **104.6 GiB**. No resource stop or OOM occurred.
The production state hash stayed unchanged.

This run demonstrates that the previously interrupted save-state workload can
complete with more context, and actually used more than 16K prompt tokens. It is
one development replay; it does not establish general model reliability or
replace the original matrix. Both earlier 16K outcomes remain in the evidence.
Production context defaults and the installed archive were not changed.
See the [sanitized 32K receipt](context-32k.json).

```powershell
node scripts/qualify-coding-reliability.cjs --run --config .cache/m6-config.json --output .cache/coding-reliability-new-32k --context 32768
```

## Remaining release gates

A later requested [35B-A3B stress replay](MODEL_35B_A3B.md) passed planning and
both persistence workloads at 32K using CPU expert offload and a ten-minute
workload budget. Its timings and limits are recorded separately from the 4B
context experiment and frozen benchmark.

Coding remains experimental. The original Qwen comparison did not establish a
general quality or speed improvement, and Phi's structured-tool limitation is
unchanged. Wider model/task coverage and independent tests remain necessary.

Production packaging, exact new-archive qualification and independent-PC alpha
acceptance are separate steps. Existing 0.54.1 package receipts do not qualify
this source increment.
