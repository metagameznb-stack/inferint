# Inferint 0.54.4 Linux Alpha Acceptance — Work Manifest

_2026-12-19 · compiled from verified repo state (git log, CI runs, plan-doc ticket ledger, package receipts)_

**Repo**: `metagameznb-stack/inferint` @ `~/.hermes/cache/scratch/inferint-linux/repo`
**Pre-manifest HEAD**: `6da7e58` (pushed) · **CI**: green on last 3 runs (`43a73de`, `f72566a`, `6da7e58` — success, windows+linux)
**Local gate**: 1771 tests / 1753 pass / 0 fail / 18 skip (pinned node v24.14.0, `TMPDIR=/tmp`)

---

## Completed (evidence-backed)

### Foundation — `c186865` (93 files, +15k)
- Acceptance backlog: 82 tickets in `docs/plans/2026-12-18-alpha-acceptance.md`
- 498-row parity inventory (`resources/parity/alpha-inventory.json`): 24 requirements, 14 workflows, 18 Windows checks, 8 Linux checks, 82 tickets, 11 first-run, 103 features, 149 controls, 25 panels, 33 fields, 31 surfaces
- Release checker `scripts/parity/contract.cjs` (G2), fixture test server (G3), setup routes, adapter contracts
- CI run `50505212311`: success

### Platform tickets — 13 of 82 checked `[x]`
| Ticket | Commit | Evidence |
|---|---|---|
| G1 Inventory | (in `c186865`) | 498 rows validated by `check-platform-parity` |
| G2 Release checker | (in `c186865`) | fixtures block release on missing receipt / wrong build / failed check |
| G3 Test server | (in `c186865`) | fixture lists 2 models, streams, requires credentials, delays/disconnects |
| B1 Shared adapter tests | (in `c186865`) | identity/auth/list/selection/chat/stream/cancel/timeout/reconnect suite; broken adapter fails |
| C1 Evidence model | `8a31083` | server/model/harness origins; status vocabulary; timeout stays unknown |
| C2 Identity & context | `2e91def` | build/protocol/model/arch/quantization facts; 128K-served-at-8K dual limits |
| C3 Modalities | `340f3c4` | input/output separation, native `/props.modalities` vs helper routes, qualified missing-projector explanations |
| C4 Generation controls | `4356a08` | `generation.parallel_tools` + `generation.structured` skeletons; unreported stays unknown; 3 tests |
| C5 Runtime observations | `c637fae` | guarded server-reported memory/queue telemetry; missing never shows as zero |
| C6 Runtime configuration | `25b9040` | speculative-decoding launch flags mapped to labelled compute rows |
| C7 Safe verification | `626dac4` | `versionChanged` axis — runner version change invalidates stale approval |
| C8 Shared snapshot | `8f9c441` | cross-surface agreement across model switch; restricted-tool dispatch enforced |
| U1 Navigation inventory | `f72566a` | `scripts/parity/navigation-audit.cjs`: 174 paths → 14 views, 0 dead ids, 0 duplicates, 0 deep paths; 4 tests; `--check` gates CI |

Note: C3's own CI run (`50510098687`) had its windows job cancelled (overall conclusion "cancelled"); the C3 code is validated by all later green descendant runs (C5–C8, `43a73de`, `f72566a`, `6da7e58`).

### Packages — receipts committed in `43a73de`
Rebuilt from `8f9c441` (committed main, incl. C1–C8):
- `Inferint-0.54.4-linux-amd64-alpha.deb` — 314,038,492 bytes, SHA-256 `4ce177de1b894a2c72c1ccc5583a38f45b1687c31a967b37662fa2aabaa05921`
- `Inferint-0.54.4-linux-x64-alpha.tar.gz` — 374,377,567 bytes, SHA-256 `8efb36c1fa3625993b54e63264556a826416e44d24c9f125a5aa11a28efdf1d6`
- Staged desktop check PASSED: `{desktop: GNOME Wayland, staged, firstRun, duplicateExited, reopened, closed}` all true
- Packaged asar verified to contain C1–C8 source markers (`modalities.cjs`, `evidence.cjs`, `generation.parallel_tools`, `memory.breakdown`, `versionChanged`)
- Build output: `.cache/platform-releases/linux-x64-0.54.4-alpha-8f9c441`

### CI flake investigation — `6da7e58` + diagnostics in `f72566a`
- 2 CI Linux failures (run `50511706183` + rerun): opaque `TypeError: Cannot read properties of undefined (reading 'some')` at `test/project-code-runtime.test.cjs:233`
- Repro under CI-calibrated load (6 busy loops on 2 cores, `--test-concurrency=4`): 0 failures in 40 runs
- Under 6x oversubscription (12 loops): 1 catch showing `requests` 10 ≠ 8 — extra model rounds after blocker resume, consistent with `finish_task` seeing a stale related-change review while mapping refresh races (`relatedReviewRequired` → continue)
- Shipped mitigation: diagnostic asserts surface the raw tool-result JSON before `.some()`/`.find()` access — next CI occurrence names the exact error
- **Status: addressed by UA-F03** (`355ce70`, 2026-12-20) — root cause pinned: `pendingReviews` settled reviews by generation-bound report id, so any generation churn orphaned still-valid reviews and `finish_task` saw spurious `relatedReviewRequired` (the extra model rounds). Settlement is now bound to the exact source revision (path + current sha256); deterministic barrier regression + stress suite in `test/project-code-review-race.test.cjs` (red without the fix). CI confirmation pending on the F03 run.

---

## Evidence reconciliation against 65a1bef and the R03 working tree

The [acceptance plan](2026-12-18-alpha-acceptance.md) marks 13 of 82 tickets complete. The [OS inventory](../../resources/parity/alpha-inventory.json) has five Linux passes (G1–G3, P1, B1) and zero Windows passes across 498 rows. C1–C8 and U1 have plan checkmarks but no OS passes. Keep these measures separate. Both local package hashes match the 8f9c441 receipts. The diff to 65a1bef adds documentation, receipts, audit and test changes. The packages predate the R03 routing fix.

| Earlier reference | What can be reused | Remaining acceptance work |
|---|---|---|
| P1–P2 and O1–O9 in the acceptance plan | Linux staged launch, source journeys and walkthrough rehearsal | Clean installed profiles, desktop launches and attended beginner walkthrough on both OSes |
| B1–B4 verification rerun | 352 source tests and three Linux Electron journeys recorded, including B2–B4 | Repeat installed journeys and capture Windows evidence |
| [R01](../evidence/r01-llama-linux-2026-12-19.md) and [R02](../evidence/r02-ollama-linux-2026-12-19.md) | Linux source desktop and live backend runs | Repeat against the same service versions from both installed clients |
| [R03](../evidence/r03-lmstudio-linux-2026-12-19.md) | Two live instance IDs verified through request and response, cancellation and recovery | Desktop switch and reopen, remaining shared contract checks, both installed clients |
| [December 16 adapter work](2026-12-16-linux-adapter-parity.md) | Speech, generation, vision, memory, takeover and desktop helper probes | Match by behavior. Earlier M1 speech and M4 vision do not correspond to current M1 image and M4 audio. Reuse relevant fixtures for M1, M4, M6, M9, W2, P5 and W9. |
| U1 navigation audit | Static paths pass. Projects and Artifacts are flagged without view help. | U3 control help and reset checks, U2 everyday chat, then U5 actual click counts |

## Recommended order

1. Finish R03 desktop and failure-path evidence. Continue with R04 Strata unloaded-model recovery. Keep the remaining adapters independently testable.
2. Start U3 and Q1 now. Generate support claims from dated OS receipts. Preserve unknown results when only source evidence exists. Start P10 isolation tests early because W3 depends on them.
3. Restore Windows access and prepare clean Linux and Windows profiles in parallel. Rebuild matching packages with the routing change, record hashes and complete P1 → P2 → O1 → O2. Run O3–O8 setup branches before the attended O9 walkthrough.
4. Use U2 and U3 for U5 traversal, U3 for U4 search, and U5 for U6 extraction. Run W4 tools from C8, then W5 and W6. Schedule attended microphone and login tests separately.
5. Rehearse Q2 on one candidate and evaluate Q3 only with matched receipts. Track the project-runtime race separately until reproduced.

## Left to do — solo-actionable
- **U3 Settings access** (unblocked: U1 + C4 done) — every mapped option within 2 menu openings; help, current value, reset, disabled reasons
- **Q1 Support matrix generator** (unblocked: G2 done) — generate from receipts; expired/missing shows unverified; reconcile README + ALPHA_SUPPORT_MATRIX.md
- **B2–B4** — reuse the existing fixture and Linux source runs, then collect installed evidence
- **M/W fixture-level rows** where source/fixture evidence suffices
- **U5 Linux-side navigation traversal** after U2 and U3 (Windows half needs TheComputer)
- **P10 isolation design work** — parity goal definition; Linux current-user limitation documented as open
- **CI flake root-cause** — waits on next occurrence (diagnostics armed)

## Left to do — needs Mike / access
- **TheComputer access** (restored 2026-12-19; native test gate run as disposable QA user — 1756/1770, only the documented AppContainer limit fails) → remaining Windows-native rows: P2, O1–O9, W1–W10, P3–P9, attended M rows
- **Attended desktop sessions** — fresh standard-user install, O9 beginner walkthrough, P4 login/watchdog, M5 mic denial/grant
- **Matched installed-client runs** for R01–R14 (llama.cpp, Ollama, LM Studio, Strata, vLLM, SGLang, TabbyAPI, KoboldCpp, TGI, Halogen, MLX-LM, LMDeploy, OpenAI-compat, Anthropic-compat) + D1–D4 deployment tickets after O7
- **Q2 candidate rehearsal** and **Q3 alpha sign-off**

---

## Notes
- P1 ticket stays `[ ]` despite rebuilt packages: pass criteria need OS-appropriate launch-instruction evidence and missing-profile isolation on both OSes
- Disk: `/` at 91% (81G free) — watch before next package rebuilds
- 69 of 82 tickets unchecked; every closure claim above is backed by a committed test run + CI receipt
