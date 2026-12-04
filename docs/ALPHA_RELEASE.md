# Windows alpha preparation

**Later unshipped 0.54.0 source:** the expanded coding workflow now includes
[M4 project memory](PROJECT_MEMORY.md), with scoped local retrieval and a separate
incremental vector cache. See [M4 acceptance](qualification-0.54.0/PROJECT_MEMORY_M4.md).
[M5 checks and blockers](PROJECT_CHECKS.md) are now implemented and
[source-qualified](qualification-0.54.0/PROJECT_CHECKS_M5.md).
[M6 measurement/source acceptance](qualification-0.54.0/PROJECT_CODING_M6.md) is complete
for review; coding remains experimental and the comparison does not establish a
quality/speed improvement. Fresh expanded-alpha packaging and independent-PC
qualification remain pending.
The older build evidence below is not qualification of the expanded source.

Source version: **0.51.0**, portable build **0.51.0-alpha.1**. The installed production
copy remains **0.50.0**. Building an alpha does not promote production or enable startup.

## Current execution status (2026-11-30)

**The final full suite passed: 1112 tests, zero failures.** The 315 source files,
40 schemas and 519 resource pins match the built archive/resources. The supplied
PowerShell verifier accepted an intact fixture and rejected corruption. A fragile
native-settings test was corrected to inspect redacted setting fields directly;
its old whole-log digit search could also match transaction IDs or process IDs.

The independent 646-file payload passed onboarding/restart. The resulting ZIP64
was independently extracted, all 648 ZIP entries accounted for, and all 646 payload
files verified against their hashes. The extracted copy passed the same two-phase
onboarding/restart with a fresh profile and different port. Native file selections
and confirmations were simulated; UI/IPC, owned CPU engine launch, discovery,
credentials, occupied-port protection, actual inference and saved/new replies were
real. The target app's PATH contained Windows system folders only. These remain
same-host checks; an independent clean Windows PC is still an alpha qualification gate.

Artifact: `.cache/alpha-test-0.51.0/Inferint-0.51.0-alpha.1-win-x64.zip`.
Size: **6,295,655,587 bytes**. SHA-256:
`20df7bd2797a9708d0f557b6c79c608f2e2e3220eb825aa089697594453ef1c6`.
The adjacent `.sha256` file records the same value, independently checked after
extraction. The ready-to-run copy is `.cache/alpha-test-0.51.0/extracted`.
See [acceptance and limits](qualification-0.51.0/ALPHA_ACCEPTANCE.md).

The user approved removal of `.cache/d` and `.cache/dq6`; deleting those exact
disposable test folders recovered **27,894,918,788 bytes**. Free E: space rose from
about 0.95 GB to 28.85 GB. Earlier disk-related failures are retained as historical
evidence. Redundant staging and two earlier model/runtime test copies created during
this work were also removed after verification; ZIP, extracted app, original model,
final acceptance fixture and receipts remain. E: had about **14.77 GB free** at
completion. Production data hash and 0.50.0 launchers remain unchanged. No reboot,
production promotion or distribution to testers was performed.

## What is being delivered

1. A portable Windows x64 payload with speech/vision/embedding/motion assets,
   a separate data-home launcher, offline instructions, notices and checksums.
2. A bounded packaged onboarding/restart acceptance recipe, including no-server
   fallback, invalid executable rejection, credentials, cancelled start, occupied
   port preservation, actual CPU inference and saved conversation restart.
3. A [server and feature support matrix](ALPHA_SUPPORT_MATRIX.md). Catalog presence,
   passive evidence, staging, authorized control and verified effects are separate.

The alpha launcher uses `%LOCALAPPDATA%\Inferint-Alpha\0.51.0-alpha.1`, avoids the
production notification shortcut, and does not import personal data. It requires
no source checkout, Node.js or Python. A chat model/server must be available or
explicitly selected; the embedding model is not a chat model. The included CPU
llama.cpp engine can run a compatible user-provided chat GGUF.

## Reproduce the package

The commands below describe the matching 0.51.0 source/build snapshot. Current
0.52.0 development has a different source version; do not mix its archive checks
or versioned output with the frozen 0.51.0 candidate. The existing ZIP and local
archive/resource receipts are preserved independently of later source changes.

Prepare the pinned resources and build the app using the developer/release workflow.
Then run the package and resource integrity checkers. These must pass for the exact
archive being staged. Do not change application source after qualification.

```powershell
node scripts/check-package.cjs > docs/qualification-0.51.0/package-integrity.json
node scripts/check-release-resources.cjs
node scripts/package-alpha.cjs stage '.cache/alpha-test-0.51.0/candidate'
& '.cache/alpha-test-0.51.0/candidate/Validate-Alpha.ps1' -Model 'C:\Models\qwen35-08b.gguf' -TestRoot "$PWD/.cache/alpha-test-0.51.0/acceptance"
node scripts/package-alpha.cjs zip '.cache/alpha-test-0.51.0/candidate' '.cache/alpha-test-0.51.0/Inferint-0.51.0-alpha.1-win-x64.zip' '.cache/alpha-test-0.51.0/acceptance/profile'
node scripts/package-alpha.cjs extract '.cache/alpha-test-0.51.0/Inferint-0.51.0-alpha.1-win-x64.zip' '.cache/alpha-test-0.51.0/extracted'
```

Use new output/test folders. The packager refuses overwrite and requires free disk
headroom. Staging and extraction copy actual file bytes; they do not reuse source
hardlinks. ZIP64 is used for the large payload. Every extracted file is hashed.
Checksums detect corruption; this preview is unsigned. Honor local script/application
policy without changing machine execution policy for a test.

The optional test uses a compatible small GGUF (qualification recipe: Qwen3.5-0.8B Q4),
4 CPU threads, 2048 context, one sequence, 64 output tokens and no GPU layer offload.
It checks at least 6 GiB free RAM and sufficient test disk before launch, uses a new
marked profile, limits each phase to ten minutes, and stops only its own process
tree on timeout. The target app's PATH contains Windows system paths only.
Native file selections and confirmations are simulated; UI, IPC, process ownership,
server discovery and inference are real. Evidence records the exact app archive hash.

Run the same acceptance check from the independently extracted directory with a
new test root and a free test port before handing out the ZIP. Preserve failed
receipts; do not turn incomplete evidence into a successful release record.

## What a clean-PC test must still establish

An isolated profile or relocated directory on the developer's PC is **not** an
independent clean Windows installation. Separate-machine testers should verify:

1. ZIP verification/extraction and launch with no developer tools installed.
2. Discovery of each selected pilot backend, plus the no-server executable/model flow.
3. Missing prerequisites, occupied ports and wrong credentials produce useful errors.
4. One chat and one supported attachment survive closing and reopening the app.
5. Speech/vision device permissions and CPU/GPU fallbacks on their actual hardware.
6. Production data/startup choices remain separate, and stopping the alpha stops
   only a runner it owns. Reboot/start-on-boot acceptance is a separate explicit test.

Record OS, hardware, server/model versions, build/hash and limitations. Do not claim
Linux/macOS, every GPU, every 2 GiB PDF, speculative decoding effects, or all 53
setting categories are qualified by a Windows onboarding check.

## Disk audit and boundaries

The old `.cache/d` and `.cache/dq6` directories are generated deployment test copies,
not production installation/data. Their approximately 26 GiB of duplicate models
and runtimes were removed with explicit user approval. `.cache/optimization-matrix`
is another approximately 16 GiB,
including an 11.28 GiB Ollama model blob. It is test material, but retain the small
qualification GGUF and any assets needed for reproducibility unless explicitly
approved for removal. Apparent directory sizes can double-count hardlinked assets.

No cleanup authorization is inferred for production data, the rollback release,
user-owned models, or unrelated folders elsewhere on E:. Use the current Windows
free-space reading and verify exact resolved paths before approved cleanup.

A read-only inventory after the approved cleanup found roughly 205 GB of unique
file contents in this checkout before the new alpha copies. Forty-six older build
folders account for about 146.5 GB; that includes intentional rollback releases.
Related-folder inventory found about 213.5 GB in `E:/agent/harbor`, 92.6 GB in
`E:/Strata-data`, and additional native engine/test material. Folder totals use
file identity to avoid counting hardlinks twice within each inventory; they are
not a complete allocation/volume-history audit and should not be blindly added
across inventories. These observations do not establish the historical change
from the user's reported 700 GB of free space. Those additional folders were not deleted.
