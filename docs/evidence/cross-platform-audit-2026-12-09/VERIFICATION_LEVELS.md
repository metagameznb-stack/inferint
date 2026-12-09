# Verification-level classification (2026-12-09)

Companion to [REPORT.md](REPORT.md). Classifies every README feature-inventory
section against four evidence levels, and separates the three kinds of Windows
assurance. Evidence rule applied throughout: **no level is asserted without a
cited artifact** (run ID, log path, probe output, or committed file). Passing
test counts alone never upgrade a level.

## Levels

| Level | Meaning | Artifact required |
| --- | --- | --- |
| Implemented | Functional source exists | src/ module cited |
| Tested | Automated tests exercise it | test/ file + suite result on ≥1 platform |
| Integrated | Works against an actual inference server | Live-server run record (this audit or a cited qualification doc) |
| Portable | Verified on Windows **and** Linux | Native execution evidence per platform, tiered below |

## Windows assurance tiers (distinct, not interchangeable)

| Tier | Meaning | Status in this audit |
| --- | --- | --- |
| W1 — inferred from code | win32 branches, AppContainer isolation, .NET Framework stagers, Start-*.ps1/cmd reviewed in source | Present: 16 src files carry explicit `win32` branches; AppContainer in `src/execution/{isolated-project,native-runner,policy}.cjs`. Weakest assurance — proves intent, not behavior. |
| W2 — Windows CI execution | Real native execution on a windows-2022 runner (cloud VM, disposable standard user) | **Green**: run [48197811858](https://github.com/metagameznb-stack/inferint/actions/runs/48197811858) job on `66e9571`: 1582 tests, **1576 pass, 0 fail, 6 skipped**, plus packaged win-x64 release build. Prior run 48195949123 on `ff8b80b`: same result. The 22 Linux-skipped platform-gated checks (Windows isolation/packaging/profile paths) execute here — 16 more tests pass on Windows than on Linux, and the skip sets are complementary. |
| W3 — physical Windows hardware | Execution on Mike's actual Win11 machine (TheComputer, RTX 5070 Ti) | **Blocked / not verified**: audit SSH key `SHA256:h5loPl0o6DdMG05992ukBSovrfNy21QnpIPBFf+Lbtg` refused by OpenSSH_for_Windows_9.5 (authorized_keys likely reset). Re-add `~/.hermes/ssh/thecomputer.pub`, then run a native smoke subset. |

Linux equivalent tiers: **L1 native hardware** (this box, Ubuntu 24.04 / Strix
Halo): suite 1582 tests, 1560 pass, 0 fail, 22 skipped (`TMPDIR=/tmp`; log
`~/.hermes/cache/scratch/inferint-linux/suite-clean.log`). **L2 cloud CI**
(ubuntu-24.04 runner, same CI run as W2): identical counts 1560/0/22. Prior
hands-on Linux desktop qualification (install/launch/remove/purge under GNOME)
is recorded in `docs/evidence/linux-native-qualification-2026-12-08/REPORT.md`.

## Live inference evidence used for the Integrated level (Linux, this audit)

Bounded summary committed as [live-inference/EVIDENCE.md](live-inference/EVIDENCE.md);
raw artifacts (probe script/output, per-model `report.json`, logs) kept on the
QA host per repository policy. All against real llama.cpp (Vulkan build,
server `b13032-845648f8a`) on 127.0.0.1:18089, driven by the repo's own code:

- **I1 discovery/detection/approval** — `probe-live-discovery.cjs` output
  (`~/.hermes/cache/scratch/inferint-linux/probe-live-discovery.out`):
  `core.inspect` classified the live server as `kind=llama.cpp`,
  `protocol=openai`, version b13032, context 4096, listed the Qwen3-0.6B model
  and capabilities (telemetry/properties/modelList/chat true);
  `EnvironmentService.discover({port})` found 1 candidate; `approve()`
  re-inspected, re-captured, verified identity match and persisted
  `approved.json` atomically.
- **I2 chat/completions** — Qwen3-0.6B answered a direct
  `/v1/chat/completions` request (`SMOKE_OK`).
- **I3 coding-agent loop** — `test/qualify-real-model.cjs` with
  Qwen3-4B-Instruct-2507-Q4_K_M (`qual-4b/`): task `addition` **complete** in
  11.7 s, `holdout=true`, 0 tool errors — live streamed tool calls,
  read-revision-pinned `write_file`, approved check command, `finish_task`,
  independent holdout verification. Task `deduplicate` correctly **blocked**:
  all 8 writes rejected because the model never presented `expectedSha256`
  (guard at `src/tasks/workspace.cjs:62` is correct; model limitation).
- **I4 containment of weak models** — Qwen3-0.6B and Qwen2.5-3B-Instruct agent
  runs (`qual-06b/`, `qual-3b/`): blocked by recovery-budget and repetition
  guards; across all runs `falseCompletions=0`, `unconfirmedWorkers=0`,
  `cleanupFailures=0`, RSS growth 1.3 MB (budget 128 MB).
- Not integrated-verified here: the other 11 server adapters (Strata, LM
  Studio, Ollama, Halogen, vLLM, SGLang, TabbyAPI, KoboldCpp, TGI, MLX-LM,
  LMDeploy) — fixture/unit-tested only; no such servers available on this box.
  The repo ships qualification scripts (`scripts/qualify-deployment-ollama.cjs`
  and siblings) for when those servers exist. Windows Integrated: **nothing** —
  no live-server run occurred on Windows in this audit.

## Per-section classification

"Tested" counts come from the native Linux run (E: suite-clean.log) and the
Windows CI job (W2); both platforms run the same 1582-test suite with
complementary platform-gated skips.

| README section | Implemented | Tested | Integrated | Portable |
| --- | --- | --- | --- | --- |
| Environment discovery & server connections | ✓ `src/inference/*`, `src/runner-adapters*`, `src/environment-service.cjs` | ✓ discovery/adapter/settings-import tests, both platforms | ✓ **llama.cpp only** (I1–I4); other 11 adapters fixture-only | Linux ✓ native+CI · Windows ✓ CI (W2) · Windows hardware ✗ (W3 blocked) |
| Model controls, context, measured optimization | ✓ `src/control/*`, `src/optimization/*`, `src/context/*` | ✓ control/context/yarn/optimization-* (11 files), both platforms | ✗ not run against live servers here (repo calibration/qualification scripts exist; README: optimization coverage narrower than attachment) | Linux ✓ · Windows ✓ CI · hardware ✗ |
| Universal chat & files | ✓ `src/chat/*`, `src/runtime/inputs.cjs`, `src/renderer/queued-input.js` | ✓ chat-view/attachments/pdf/composer/stream-completion, both platforms | ✓ streaming + tool-calling chat proven live (I2, I3) | Linux ✓ · Windows ✓ CI · hardware ✗ |
| Speech & conversational voice | ✓ `src/speech/*`, renderer voice modules | ✓ speech/routing/handsfree/conversation-voice/spoken-answer, both platforms | ✗ not re-run here; prior hands-on CPU STT/TTS with recorded mic input recorded in repo docs (README "Earlier hands-on qualification") | Linux ✓ (unit) · Windows ✓ CI (unit) · physical audio devices ✗ everywhere (README disclaimer) |
| Vision, co-work, camera, video | ✓ `src/vision/*`, `src/cowork/*` | ✓ vision*/cowork*/camera/video-timeline*/motion, both platforms | ✗ not re-run here; repo ships `scripts/qualify-vision*.cjs`, `qualify-long-video-models.cjs`, `qualify-motion-models.cjs` requiring the respective models | Linux ✓ (unit) · Windows ✓ CI (unit) · device-specific ✗ |
| Web research & assistance | ✓ `src/web/*`, `src/renderer/web-assistance.js` | ✓ web*/remote-assistance, both platforms | ✗ not run here (needs live web + browser) | Linux ✓ · Windows ✓ CI · hardware ✗ |
| Project planning, coding & verification | ✓ `src/projects/*`, `src/tasks/*`, `src/execution/*` | ✓ project-* (12 files), tasks/executor/execution-contracts, both platforms | ✓ **strongest**: full agent loop with verified completion + holdout on live llama.cpp (I3); weak-model containment (I4) | Linux ✓ native+CI · Windows ✓ CI · hardware ✗ |
| Memory, recall & master prompt | ✓ `src/memory/*`, `src/master-prompt*.cjs` | ✓ memory/qwen-memory/project-memory*/harness-learning/runtime-*, both platforms | ✗ embeddings need the Qwen memory bundle (not staged here) | Linux ✓ · Windows ✓ CI · hardware ✗ |
| Skills, guidance & tool discovery | ✓ `src/skills/*`, `src/mcp.cjs`, `src/capabilities/*` | ✓ harness-skills/capability-* (6)/runtime-connectors, both platforms | ✗ MCP/HTTP connectors not exercised live here | Linux ✓ · Windows ✓ CI · hardware ✗ |
| Scheduled work & results inbox | ✓ `src/automations/*` | ✓ automations/automations-host/availability-*, both platforms | ✗ scheduler not exercised against live clock here | Linux ✓ · Windows ✓ CI · hardware ✗ |
| Browser access from other devices | ✓ `src/remote/*` (portal, tailscale, funnel) | ✓ remote-portal/remote-full/remote-bridge-order/desktop-access/headless-*, both platforms | ✗ Tailscale funnel path not exercised here; README: mobile/tunnel acceptance device-specific | Linux ✓ (unit+WSLg launch checks) · Windows ✓ CI · hardware ✗ |
| Avatars & sprite display | ✓ `src/sprite/*` incl. klein/comfyui generators, 7 state sequences | ✓ sprite* (9 files)/tiny-sprite-workflow/bundle-ui-smoke, both platforms | ✗ FLUX.2 Klein generation needs the model bundle (not staged) | Linux ✓ · Windows ✓ CI · hardware ✗ |
| Recovery, startup, privacy & diagnostics | ✓ `src/lifecycle/*`, `src/sessions/native-slots.cjs`, `src/execution/recovery-service.cjs`, vault/secrets, observability | ✓ lifecycle* (5)/sessions/bundles/recovery-service/diagnostic-recovery/secret-storage, both platforms | ~ KV snapshots are version-gated (`llama.cpp.slot/b11960`); live server here is b13032, so snapshot path correctly refuses — guard verified, snapshot capture not verified on this build | Linux ✓ native (3 env-dependent guard tests need clean TMPDIR — see REPORT finding 3) · Windows ✓ CI incl. Windows-gated isolation/packaging/profile tests · Windows boot/startup: pending per README |
| Backup & configured deployment | ✓ `src/backup/*`, `src/deployment/*`, `src/portable/*` | ✓ backup-*/bundles/deployment/github-connection/portable-data/packaged-*, both platforms | ✗ GitHub-snapshot upload path not exercised live here | Linux ✓ · Windows ✓ CI (packaged win-x64 build produced in W2 job) · hardware ✗ |

## Honest gaps (what this audit did NOT verify)

1. **Integrated on Windows** — zero live-server runs on Windows hardware or CI.
2. **Integrated for the 11 non-llama.cpp adapters** — fixture-level only.
3. **W3 physical Windows execution** — blocked on SSH key re-add.
4. **Speech/vision/avatar model paths** — rely on repo-recorded prior
   qualification, not re-run here.
5. **Physical boot/login, GPU/UMA acceptance, Linux model bundles** — pending
   per README's own disclaimer; unchanged by this audit.
6. Sub-8B models complete easy coding tasks and are correctly contained when
   they cannot (I3/I4); the README's headline coding replay uses Qwen4-35B and
   was not re-run here.

## Verdict

- **Implemented:** 14/14 README sections have functional source.
- **Tested:** 14/14 exercised by the shared suite — 1560/1560 native Linux,
  1576/1576 native Windows CI, 0 failures on both.
- **Integrated:** proven end-to-end for the llama.cpp/OpenAI-compatible path
  on Linux (discovery → approval → streaming tool-calling chat → verified
  completion → holdout → weak-model containment). Not proven for other
  adapters or on Windows.
- **Portable:** code-level parity verified by execution on both platforms via
  CI; physical Windows hardware verification pending key re-add.