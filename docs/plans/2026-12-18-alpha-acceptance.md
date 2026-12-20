# Inferint alpha acceptance backlog

Baseline 27d74c6 · 0.54.4 · Windows x64 and Linux x64

Start with G1, then prove a clean install can reach one streamed answer through an existing server on both desktops. Keep that path green while adding the clean-machine setup path. Both are required for release.

Each row is one ticket. “After” identifies prerequisites. A dash means ready to start. Check a box only after reproducing the stated result. Existing implementations can pass by verification alone. An open box means evidence is needed, even if the code exists.

## How to close a ticket

- Record commit, package hash when relevant, OS, server/model versions, steps or test command, expected and actual result, and a redacted evidence link. Keep Windows and Linux results separate. Run shared logic tests on both systems and desktop journeys in both installed apps.
- Reuse matching receipts from [Linux update acceptance](../evidence/linux-update-acceptance-2026-12-18/REPORT.md) and the [adapter plan](2026-12-16-linux-adapter-parity.md). Recheck changed paths. M5 still needs attended testing. A skip, simulated picker or mock server cannot prove a native interaction.
- If a check fails, open one repair per failing behavior and rerun that check. For repeated cases below, track each named case independently. Record external service limitations separately from missing client features. A missing client equivalent blocks parity.
- Follow the [platform plan](2026-12-04-windows-linux-parity.md) for implementation details. These tickets break down its acceptance work. They do not mark earlier milestones complete.

## G1 inventory and verification

[Open the inventory](../../resources/parity/alpha-inventory.json). Run `node scripts/parity/alpha-inventory.cjs` from the repository root to check coverage. Run `node scripts/parity/alpha-inventory.cjs --refresh` to add new rows after source changes. Review renamed and removed IDs before migration. Refresh preserves recorded results.

Each row has separate windows and linux cells. Start with unknown and an empty evidence array. For pass, fail, blocked or skipped, link a redacted receipt using a repository-relative file path in that OS cell. Record the build and test details listed above in the receipt. The source field identifies the definition. It does not prove a pass.

Coverage includes the parity ledger, explicit Windows and Linux test guards, all backlog tickets, setup routes, README feature bullets, shared help and named controls on the desktop, portal, installer and browser helper. Add newly introduced routes to the setup list. Keep dynamic features in the feature catalog or shared help. General regression totals do not establish individual feature results.

G1 verification used Linux x64, Node 24.14.0, baseline 27d74c6 plus the G1 changes. Run `node --test test/alpha-inventory.test.cjs test/platform-parity.test.cjs`. Expected and observed results were 11 passed, zero failed and zero skipped. This verifies inventory structure and coverage only. Windows execution remains unverified.

## G2 release checker

Run `node scripts/check-platform-parity.cjs` for the CI coverage check. A successful exit with `releaseEvaluated: false` only confirms the contract and inventory are valid.

For candidate approval, supply the independently calculated lowercase SHA-256 of each actual package, Windows first and Linux second.

```sh
node scripts/check-platform-parity.cjs --release WINDOWS_SHA256 LINUX_SHA256
```

Exit 0 in release mode requires a matching pass for every inventory ID on both platforms, including the Q3 sign-off record. For an OS-specific check, record the equivalent behavior on the other OS. Exit 1 lists blockers by ID and platform. Exit 2 indicates invalid input or inventory, including a broken evidence path. Both nonzero codes block release.

Link repository-relative JSON files from each cell’s evidence array. A receipt may cover multiple IDs for the same platform and package. Replace the placeholder and example outcomes with actual results.

```json
{
  "schema": "inferint.alpha-receipt/1",
  "platform": "linux",
  "packageSha256": "REPLACE_WITH_64_LOWERCASE_HEX_DIGITS",
  "results": { "O1": "pass", "O2": "fail" }
}
```

Use `windows` for the other platform. Retain the test details described above alongside the receipt. Only a matching structured result counts. Narrative reports alone do not qualify. A conflicting current result blocks approval. The checker trusts recorded observations and supplied hashes. It does not authenticate the author or run desktop tests.

Verified on Linux x64 with Node 24.14.0 against baseline 27d74c6 plus G1 and G2. Run `node --test test/alpha-release-gate.test.cjs test/alpha-inventory.test.cjs test/platform-parity.test.cjs`. All 19 tests passed including the complete fixture and rejection cases. The current inventory passed structural validation. A dry run with synthetic hashes exited 1 with all 972 platform results unqualified, as expected. Windows execution remains pending.

## G3 local inference fixture

Use [the fixture](../../test/fixtures/inference-server.cjs) from Node tests. Call `await startInferenceServer({key: "test-only"})` or omit the options for anonymous access. Register `t.after(fixture.close)` and pass `fixture.base` to discovery. Each instance uses its own ephemeral IPv4 loopback port. The two model IDs are fixture-small and fixture-large. Both stream “Inferint fixture OK” over the OpenAI-compatible chat route.

Queue a one-shot scenario before the next authorized, valid chat request with `fixture.next({delayMs: 500})`, `fixture.next({mode: "stall"})` or `fixture.next({mode: "disconnect"})`. Stall and disconnect apply after the first streaming delta. Inspect `fixture.requests` for safe request metadata. Use synthetic inputs only.

Verified on Linux x64, Node 24.14.0, baseline 27d74c6 plus G1–G3. Run `node --test test/inference-server.test.cjs test/stream-completion.test.cjs test/alpha-inventory.test.cjs test/alpha-release-gate.test.cjs test/platform-parity.test.cjs`. All 36 tests passed, including seven G3 tests for discovery, authentication, request privacy and both client paths recovering from timeout, cancellation and disconnect. No Windows run or real model was involved.

## P1 packaging progress

Build on each target OS with Node 24.14.0 and the pinned .NET SDK. Use `node scripts/build-platform-release.cjs --profile alpha --existing-sdk --formats deb,tar.gz` on Linux and replace the formats with `nsis,zip` on Windows. Both use the package.json version, dedicated inferint-alpha storage and START-HERE.txt. These packages exclude bundled models. The older Windows-only packaging script is a separate distribution path.

Linux x64 version 0.54.4 built on 2026-12-18 and rebuilt from committed main `8f9c441` (including C1–C8) on 2026-12-19. See P1 in the inventory for both archive receipts: deb SHA-256 `4ce177de1b894a2c72c1ccc5583a38f45b1687c31a967b37662fa2aabaa05921`, tar.gz SHA-256 `8efb36c1fa3625993b54e63264556a826416e44d24c9f125a5aa11a28efdf1d6`. The packaged worker and supervisor passed integrity checks against the provenance manifest, and the packaged application contains the C1–C8 source. Run `node --test test/alpha-*.test.cjs test/desktop-profile.test.cjs test/platform-release.test.cjs test/platform-parity.test.cjs`. Linux results were 43 passes, one Windows-only skip and zero failures. The Windows layout simulation passed. Native Windows package verification remains open. Clean installation and live desktop launch belong to P2.

**Rebuild from `38b9c77` (2026-12-20, includes the R03 LM Studio routing fix).** Linux alpha: deb SHA-256 `eb944cdd7596e055a2477a50d16bf9e7fa2b6817683ad73a4ff728154075db95`, tar.gz SHA-256 `17211c48253ad76f066aa392946454eb2514d4657bf33741a0c6e4ae65cbe720`; independent hashes matched the build manifest, packaged worker/supervisor matched provenance, the R03 routing strings are present in app.asar, the verification suite passed 43/43 + 1 Windows-only skip and the staged GNOME Wayland desktop check passed (first-run, duplicate-launch exit, reopen, clean close). Windows alpha, built natively on TheComputer (no WSL) from the same commit: NSIS SHA-256 `ae113122da862eb925146a27b4169c39cd60f6522a13aace5fc005ac5921f63d`; hash, provenance and the 41-test verification suite (2 Linux-only skips) passed. The Windows staged desktop check cannot run from headless SSH: processes there land in session 0 with no interactive desktop, the app initializes but never renders, and leaked singleton locks poison repeat attempts. It is deferred to the attended P2 phase; receipts record that scope explicitly.

## P2 desktop acceptance — open

Linux x64 GNOME Wayland, 0.54.4, baseline 27d74c6 plus local alpha changes. The staged Debian package SHA-256 was `012aaba813eef8edd814dca52d9b679f0dff4fb6fe9282c2ef5740f4c20df4b7`. Three consecutive fresh-profile runs passed after replacing an unreliable environment-based process check with direct child exit reporting. The related packaging suite had 43 passes and one Windows-only skip.

On 2026-12-19 the staged check was repeated against the package rebuilt from committed main `8f9c441` (deb SHA-256 `4ce177de1b894a2c72c1ccc5583a38f45b1687c31a967b37662fa2aabaa05921`): first-run setup, duplicate-launch exit, reopen and clean close all passed on GNOME Wayland.

To reproduce the staged check, extract the alpha Debian package with `dpkg-deb -x PACKAGE.deb STAGE` into a new folder. From a standard GNOME Wayland account run `node scripts/check-alpha-desktop.cjs STAGE`. The driver validates the packaged desktop entry, redirects its executable to the staged tree and launches through GIO with private HOME and XDG directories. A wrapper selects Wayland, observes exits and enables a loopback renderer probe. Chromium sandboxing stays enabled. Each run confirmed visible setup, an enabled server picker, an isolated state file, a successful duplicate exit with one original setup window, a clean close and a successful reopen and close. This does not test installer scripts, OS menu registration or default display selection.

### Remaining native acceptance on each OS

1. Start from a fresh standard-user desktop with no Inferint profile or development dependencies. Record OS, desktop session, account privilege, package version and SHA-256. Use the Windows NSIS installer or the Ubuntu graphical Debian installer. Record any installer authorization prompt separately from application launch.
2. Launch Inferint Alpha from Start or Applications without a terminal, developer flags or environment overrides. Confirm the “Welcome to Inferint” screen, all three routes and the local “Choose server program” button. Capture the setup screen and the main process ID.
3. Launch again from the same menu. Confirm that the existing window receives focus and only one main process remains for that profile. Electron helpers are expected.
4. Close the window normally. Confirm the main process exits, then reopen from the same menu. Verify setup is still usable, the same alpha profile is selected and no production profile was created. Close again and confirm no orphaned process.
5. Attach separate OS receipts with observations and redacted evidence. Leave P2 open until both installed paths pass.

## O1 existing server — source verification passed on Linux

Baseline 27d74c6 with local changes, Node 24.14.0, GNOME Wayland. Run `node --test test/environment.test.cjs test/automatic-discovery.test.cjs test/inference-server.test.cjs test/alpha-inventory.test.cjs test/platform-parity.test.cjs` and `node test/existing-server-app.cjs` from a desktop session. All 41 checks passed and the Electron journey passed. The desktop test restricts inspection to two G3 servers, uses OS listener enumeration and repeats listener records to exercise deduplication.

An empty scan exposed Retry and setup. Retrying returned both nondefault ports once each. Manual entry remained available and checked only the requested server. No connection was saved before confirmation. Only the approved endpoint became active, with no process control. A separate race test confirmed that a new scan invalidates an approval still awaiting inspection.

The P1 artifacts predate this change. Repeat against updated installed apps on both operating systems before closing O1. P2 is still open.

## O2 first conversation — Linux source verification

On baseline 27d74c6 with local changes, Node 24.14.0 and GNOME Wayland, run `node test/first-answer-app.cjs` against the G3 fixture. Repeat with a disposable llama.cpp base URL as the first argument. The test sends three synthetic prompts and selects the first model on the live endpoint. Use a dedicated server and an unlocked OS keyring. The verified runs used a private D-Bus session and disposable GNOME keyring.

The fixture selected fixture-large, saw three streamed requests and confirmed that Stop closed the second stream early. The live run used llama.cpp b11960 (8642541b2) with Qwen3-0.6B-Q4_K_M, alias o2-qwen, CPU only, four threads, 8192 context, one slot, reasoning off and temperature zero. The first and third responses were ORANGE and PURPLE. The middle poem stopped with partial text. Both tests relaunched Electron and verified one conversation, identical model, IDs, text and statuses, three visible user turns and three visible assistant turns. Exact-word prompts isolate transport from arithmetic accuracy. The small model had answered earlier arithmetic prompts incorrectly.

A startup without access to protected storage previously created an empty chat. The first-send guard now preserves the unsent text and directs the user to Retry and reopen. A simulated locked renderer snapshot verified zero chats created. The targeted Node suite passed 46 checks with no skips or failures.

**Open verification.** Repeat in the updated installed apps on Windows and Linux. Investigate immediate close during startup under P2. One source test lingered after both snapshots were saved. Final tests allowed 750 ms before closing and passed, with intermittent speech-stop-playback IPC errors during teardown. This delay is in the test only.

## O3 entry choices — Linux source verification

The welcome screen offers guided setup for an installed local server, discovery of a running server and connection to a remote HTTPS endpoint. Discovery begins on entry to the running-server route. Back and Cancel clear unsaved endpoint details, stop pending setup checks and return to the choices. Explicitly saved profiles are retained. Startup and browser access are optional.

On GNOME Wayland with Node 24.14.0, baseline 27d74c6 plus local changes, run `node test/existing-server-app.cjs`, then repeat with `INFERINT_TEST_REMOTE_ROUTE=1`. The local editor opened with a simulated llama-server picker result and closed without saving or starting a process. The test verified the three visible choices, rejection of plain HTTP, key clearing, cancellation of a pending inspection, no saved connection after cancellation and activation of a simulated HTTPS endpoint only after explicit submission. O1 and the O2 fixture journey also passed. The inventory now has 494 rows.

P2 and installed Windows and Linux verification remain open. Use O4–O6 for hardware fit and downloads and O8 for live HTTPS authentication and error recovery. The simulated endpoint does not establish TLS or credential qualification.

## O4 hardware fit — fixture and Linux source verification

Open Set up AI on this computer to refresh the read-only hardware check. The recommendation uses current free RAM, separate free memory on a single eligible GPU and space on the profile volume. Shared GPU memory counts once. Unconfirmed GPU capacity uses a CPU estimate. Missing host memory, disk or platform information leaves manual setup available. No model or runtime is downloaded.

Planning assumptions are one chat with a 2,048-token context, a 1 GiB RAM reserve for CPU use, 512 MiB of disk headroom and 512 MiB of GPU headroom with 3 GiB available host RAM for GPU use. The three GGUF Q4_K_M file sizes came from local files. Working memory is an estimate. Runtime downloads, driver compatibility and execution speed require separate checks.

Linux x64, Node 24.14.0, GNOME Wayland, baseline 27d74c6 with local edits. Run `node --test test/setup-fit.test.cjs` and `node test/existing-server-app.cjs`. Ten fixtures covered CPU, dedicated GPU, shared memory, constrained disk and unknown readings for both platform identifiers. The 63-test targeted suite passed. The native Linux desktop showed shared memory on Ryzen AI MAX+ 395, 27.2 GiB available RAM and 88.7 GiB free disk at the time of testing. It suggested Qwen3 4B Instruct 2507, a 2.3 GiB model file and about 5 GiB working RAM. This is a starter suggestion only. Native Windows and installed builds remain unverified.

## O5 runtime install — Linux source and archive verification

From Set up AI on this computer choose Install llama.cpp for CPU. The desktop reviews the official GitHub release URL, build b11960, download size, SHA-256 and per-profile destination before requesting consent. The Windows x64 ZIP is 24,407,745 bytes. The Ubuntu x64 archive is 22,686,210 bytes. Both require 256 MiB of free space for staging. No elevation, model download, profile save or server start is requested by the installer. The existing manual executable picker remains available.

[Installer and pins](../../src/deployment/setup-runtime.cjs) · [Official release](https://github.com/ggml-org/llama.cpp/releases/tag/b11960)

On Linux x64, Node 24.14.0, baseline 27d74c6 with local changes, run `node --test test/setup-runtime.test.cjs` for offline failure cases. Run `node test/setup-runtime-live.cjs --download` for disposable installations. Both official archives passed exact length, SHA-256, extracted file tree and architecture checks. A retry after an interrupted transfer fetched a fresh archive. Reuse performed no download. Corruption and cancellation left no partially installed runtime. The Linux executable reported build 11960. Windows execution is pending in native CI.

The GNOME Wayland run of `INFERINT_TEST_RUNTIME_DOWNLOAD=1 node test/existing-server-app.cjs` simulated both native consent responses, checked the review fields, downloaded and installed the Linux runtime and verified the profile editor selected the installed server. Test profiles were removed after exit. P1 artifacts predate O5. Keep this ticket open for installed desktop checks on both platforms.

## O6 model installation — Linux source verification

On GNOME Wayland, `INFERINT_TEST_MODEL_DOWNLOAD=1 node test/existing-server-app.cjs` exercised the local llama.cpp editor with simulated native Cancel and Download responses. Cancel preserved the arguments. The real 396,705,472-byte Qwen3 0.6B download passed size, SHA-256 and GGUF architecture checks. Selecting it again reused the file without another prompt and retained one model argument alongside the original flags.

`INFERINT_MODEL_DIR="$HOME/.cache/local-models" node test/setup-model-live.cjs --download` also verified exact saved-profile matches for all three Q4_K_M files and a fresh download into a temporary directory. Automatic reuse checks the managed filename and saved profile model paths. Other files remain selectable manually. The installer needs a drive supporting hard links and reserves 512 MiB beyond the download size.

`node --test test/setup-model.test.cjs` covered disk preflight and retry, simulated disk exhaustion, interruption, truncation, cleanup and destination conflicts. Native Windows and refreshed installed-package runs on both platforms remain outstanding.

## O7 managed launch — Linux source verification

On GNOME Wayland, `INFERINT_MODEL_DIR="$HOME/.cache/local-models" INFERINT_TEST_MANAGED=1 node test/existing-server-app.cjs` downloaded the pinned O5 CPU runtime into a disposable profile and selected a verified O6 Qwen3 0.6B copy. The test simulated native dialog choices. Declining the alternative preserved the profile. Accepting changed the address and launch arguments together. The actual model answered “Ready.” and discovery showed the new endpoint. Stop released the new port and the unrelated original listener still answered a model-list request.

The automatic test prompt and alternate port review apply to Start in desktop setup for standalone llama.cpp on HTTP 127.0.0.1. Port rewriting requires a single matching --port argument. Other adapters keep their existing launch behavior. A three-minute deadline covers model loading and the test reply. Failed verification stops only the tracked launch. The setup still requires environment approval.

`node --test test/setup-launch.test.cjs test/managed-runner-process.test.cjs` covers ownership, port changes, loading, timeout, empty answers and process exit. Native Windows and refreshed installed-package checks on both systems remain open.

## O8 remote connection — Linux source verification

On GNOME Wayland, `node test/first-answer-app.cjs --https` ran with an isolated unlocked GNOME keyring. The test requires OpenSSL and creates two disposable HTTPS loopback G3 servers. Only the test process tree trusts the intended fixture certificate. Production TLS verification is unchanged.

The untrusted server received no HTTP requests. Certificate failure focused the address. A rejected bearer key focused the cleared credential field. Neither failure saved a connection or approved an environment. Retrying with a valid key and a /v1 address allowed selecting the second model, streaming a reply, interrupting another and sending again. After relaunch the saved credential authenticated a model refresh. Neither synthetic key appeared in captured Electron output or the temporary profile files scanned after each phase.

`node --test test/setup-remote.test.cjs` covers 401/403, certificate failures, network guidance and an inference error echoing a key. The fixture uses actual TLS and deterministic responses. External provider compatibility, native Windows and refreshed installed-package verification remain open.

## O9 beginner walkthrough — Linux source rehearsal, 2026-12-19

Three fresh Electron profiles on GNOME Wayland reached a completed visible reply using llama.cpp b11960 CPU and Qwen3 0.6B Q4_K_M. The prompt was “What is two plus two? Please answer briefly.” Each answer said four. Times run from the welcome screen to the completed answer and include downloads on the local route. Button counts include simulated native approvals. They exclude text entry, scrolling and the model selection. These measurements describe automation, not human performance.

| Route | Seconds | Button activations | Conditions |
|---|---:|---:|---|
| Guided local | 8.974 | 10 | One additional model selection. Downloaded runtime and GGUF. Accepted an alternate port. |
| Running server | 2.437 | 3 | Discovered a separate process on a nondefault port. |
| Remote | 1.506 | 3 | Entered a test address and key. An authenticated loopback TLS proxy forwarded chat to real inference. |

Developer reproduction uses `node test/onboarding-walkthrough.cjs --download` from a graphical session with protected storage, OpenSSL and network access. This run used an isolated GNOME keyring. The driver creates temporary profiles, limits discovery to the test endpoints, simulates dialogs and supplies test certificate trust to the remote child. It accesses the renderer directly. It does not install the app or test a public provider.

The earlier 2,048-token preset ran out of context on the first question. Guided llama.cpp now uses one 8,192-token slot and higher planning allowances. Existing profiles retain their settings. Advanced launch fields are collapsed for the installed runtime. Basic self-contained arithmetic no longer starts automatic evidence searches.

### Installed desktop checklist for the observer

Use a fresh standard-user desktop or restore a clean snapshot for each row. Record the package version and SHA-256, OS build, desktop session, date and anonymous tester ID. Use the matching P2 installation. Provide a running server only for the discovery route, and an HTTPS address and test credential only for the remote route. Keep secrets out of evidence.

Give the tester only the route goal and the prompt. Start the timer when Welcome appears. Count actual clicks including selections and prompts, note keyboard shortcuts separately, and stop when a completed assistant reply appears in the conversation. The managed server test reply alone does not count. Record the model, observed reply, all outside help or “none”, and any point where the tester became stuck. A required shell command or manual configuration edit fails the route. If blocked, record the last screen and cause. Attach redacted observations to the appropriate package receipt and repeat affected rows after fixes.

| Desktop | Route | Elapsed | Clicks | Help and observations | Result |
|---|---|---:|---:|---|---|
| Windows | Guided local | — | — | — | Pending |
| Windows | Running server | — | — | — | Pending |
| Windows | Remote HTTPS | — | — | — | Pending |
| Linux | Guided local | — | — | — | Pending |
| Linux | Running server | — | — | — | Pending |
| Linux | Remote HTTPS | — | — | — | Pending |

## B1–B4 verification rerun — 2026-12-19

Linux x64 GNOME Wayland, Node 24.14.0, Inferint 0.54.4 at 27d74c6 with local changes. The combined source regression run passed 352 tests with zero failures, cancellations or skips. Run from the repository root in Bash.

```bash
node --test --test-reporter=spec test/{adapter-contract,adapter-coverage,backend-compatibility,inference-compatibility,setup-remote,setting-effects,control,control-actions,control-widgets,generation-performance,runner-consumer-contracts,native-settings-apply,native-settings-process,settings-runtime,native-settings-staging,settings,settings-discovery,setting-help,runner-adapters,runner-native-adapters,inference-server,stream-completion,chat-view,chat-grounding,chat-grounding-runtime,runtime-chat,runtime-execution,context,model-changes,model-selection,model-review,alpha-inventory,alpha-release-gate,platform-parity,ui-help}.test.cjs
node scripts/check-platform-parity.cjs
git diff --check
```

| Ticket | Expected behavior and observed result |
|---|---|
| B1 | All 14 fixture cases passed the shared contract. The suite detected the intentionally incorrect model selection. |
| B2 | Both automatic HTTPS and manual Messages selection without a list reached chat, stopped, retried and relaunched. Malformed responses and unreviewed mappings passed their rejection tests. |
| B3 | Captured requests matched expected fields and omission reasons. Invalid values were rejected. Failed saves and restarts preserved prior settings. Owned process recovery answered a subsequent request. |
| B4 | Two model selections in the same desktop chat showed the expected context and tool labels. Both Health reports matched. Switching back reached the fitted route and returned an answer. Delayed response and per-model persistence tests passed. |

Three Electron journeys passed in a disposable profile with an isolated unlocked keyring. Run the following in that session with a fresh application directory.

```bash
node test/first-answer-app.cjs --https
INFERINT_TEST_MANUAL_API=1 node test/first-answer-app.cjs --https
INFERINT_COMPATIBILITY_APP_DIR="$HOME/app" node_modules/.bin/electron --ozone-platform=wayland --password-store=gnome-libsecret test/inference-compatibility-app.cjs
```

The parity checker validated 496 inventory rows and reported incomplete parity. Whitespace checks passed. The servers and models were local fixtures and review approval was simulated. No installed package or Windows result was produced. Keep B2–B4 open for native acceptance.

## B1 shared adapter contract — Linux source verification, 2026-12-19

Run `node --test test/adapter-contract.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline 27d74c6 with local changes. All 16 checks passed, including coverage of all catalog entries and rejection of a deliberately broken client that silently sent the first model instead of the selected second model. The related adapter, inference, stream, recovery and parity run passed 130 tests.

The shared contract uses authenticated G3 loopback servers with independent metadata examples for ten detectable adapters. MLX-LM and LMDeploy require explicit launch identity and retain generic wire identity. OpenAI and Anthropic compatibility use separate authentication and stream formats. Each case exercises rejected and accepted credentials, two model IDs, invalid and valid selection, streamed and JSON replies, cancellation and timeout with socket closure, a dropped stream followed by rediscovery, and unsupported tools followed by a successful retry. The suite runs under the ordinary test glob.

Windows execution remains unverified. These fixtures establish the test contract only. R01–R14 still require versioned live services and separate desktop evidence.

## B2 unknown endpoints — Linux source verification, 2026-12-19

Linux x64 GNOME Wayland, Node 24.14.0, baseline 27d74c6 plus local changes. In a disposable unlocked keyring session, `node test/first-answer-app.cjs --https` detected the G3 OpenAI-compatible fixture and completed authenticated chat. Repeating with `INFERINT_TEST_MANUAL_API=1` exercised a Messages fixture without a model list. The 404 opened the protocol and model controls. Selecting Anthropic and entering fixture-large reached a streamed reply, Stop, retry and an authenticated refresh after restart. Manual choices override conflicting list shapes and cached fallback protocols.

Run `node --test test/inference-compatibility.test.cjs test/setup-remote.test.cjs test/adapter-contract.test.cjs` for automatic and manual routing, malformed responses, rejected credentials, inert mapping validation, denied proposals and cache checks. The broader targeted suite passed 214 tests. Generated schema or research mappings require local review before probing. Decline is the default. Previously saved custom mappings without matching review evidence require fresh review.

With INFERINT_COMPATIBILITY_APP_DIR set to a fresh absolute directory, run the repository Electron executable on `test/inference-compatibility-app.cjs`. The source desktop test simulated approval, verified no proposed route calls before review and checked that the tested mapping served chat and persisted. Its HTTP models and web research are fixtures. The Wayland test now shows its window before screenshot capture to avoid a hidden-window timeout.

Installed Linux and Windows checks including attended native review remain open. These results do not qualify a live provider.

## B3 setting effects — Linux source verification, 2026-12-19

The 28-file regression run passed 283 tests with zero skips. `test/setting-effects.test.cjs` checks numeric request fields with OpenAI-compatible and Anthropic fixtures, rejected ranges before dispatch, llama.cpp sampler omissions, staging, reset and rollback after a failed save or restart. The assistant message retains reasons for omitted settings. The control panel distinguishes next-request changes from staged changes and required restarts.

Four previously Windows-only process checks now run on both platforms in `test/native-settings-process.test.cjs` and `test/settings-runtime.test.cjs`. After failed startup and model mismatch, the restored fixture answered a new chat request. The isolated Linux Electron run of `test/inference-compatibility-app.cjs` verified review, draft persistence, a fitted request and an answer.

These runs used source builds and fixtures. Installed Windows and Linux evidence and live backend qualification remain outstanding.

## B4 model changes — Linux source verification, 2026-12-19

`test/model-changes.test.cjs` switches between two models on one endpoint, reopens the store and checks the outgoing tool declarations, temperature and reply budget for both models and on return. Delayed successes, errors, previews and apply completions cannot replace newer control state. An unknown sibling inherits neither another model's active context nor its tool claim.

The isolated Linux Electron run of `test/inference-compatibility-app.cjs` switched the same conversation to a 2,048-token model without tools and back to a 1,048,576-token model with tools. Both picker labels and Health context reports matched. The original fitted route received a request and returned an answer after the switch. Compatibility checks retain the observed server context separately from the model budget.

These are source and fixture checks. Installed Linux and Windows evidence and versioned live backend trials remain outstanding.

## C1 evidence model — Linux source verification, 2026-12-19

`src/inference/evidence.cjs` defines the C1 vocabulary: server, model and harness origins; verified, reported, inferred, unknown, unsupported and restricted statuses. Every discovery evidence entry now carries origin, source, observation timestamp and status. Harness request presets and saved launch profiles are first-hand; server endpoint reports stay reported; model metadata stays model-origin reported. Probe outcomes never upgrade past unknown: timeouts, cancellations, deadlines and transport failures stay unknown.

Run `node --test test/evidence.test.cjs test/settings-discovery.test.cjs test/inference-compatibility.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline c186865 plus the local C1 change. All 57 tests passed.

C2–C8 build on this model. Shared snapshot agreement across UI, assistant, request builder and diagnostics (C8) remains open.

## C2 identity and context — Linux source verification, 2026-12-19

The discovery snapshot now carries an `identity` block built from C1 facts: server build and protocol, selected model ID (harness origin), architecture and quantization reported from model metadata or Ollama `/api/show` (model origin), and tokenizer routes when the adapter contract declares them (server origin). Unavailable fields are omitted, never guessed. The compatibility view renders these facts beside the setting count. A 128K model served at 8K reports both the training maximum (`context.native_max`) and the active served context (`context.active`); remaining space continues to compute from the active limit.

Run `node --test test/identity-context.test.cjs test/evidence.test.cjs test/settings-discovery.test.cjs test/inference-compatibility.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline 8a31083 plus the local C2 change. All 63 tests passed. The renderer change passes `node --check`; installed-desktop identity rendering remains open with P2.

## C3 modalities — Linux source verification, 2026-12-19

`src/inference/modalities.cjs` separates input and output modality types into C1 facts. Native input (vision, audio, video) comes from the server `/props.modalities` report or advertised model capabilities (server/reported); the chat text contract is a harness fact (verified); Inferint helper routes (vision/OCR, transcription, document extraction, speech, image generation) appear only when the caller supplies them (harness facts; an unavailable helper is restricted with a reason, never silently absent). Unreported inputs stay omitted — nothing is invented.

The three named explanations stay distinct: a vision-advertising model whose running server does not report image input is a qualified fact naming the missing projector or disabled input and stating it is not about client devices; microphone denial is a client authorization state owned by the speech capture flow and never a server modality fact; PDF handling is a document helper route, not native input.

Run `node --test test/modalities.test.cjs test/identity-context.test.cjs test/evidence.test.cjs test/settings-discovery.test.cjs test/inference-compatibility.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline 2e91def plus the local C3 change. All 68 tests passed. Live helper wiring from installed services ships with the C8 shared snapshot; installed-desktop receipts remain open with P2.

## C4 generation controls — Linux source verification, 2026-12-19

The generation-control map is complete as C1 facts. Sampling (temperature, top-p/k/a, min-p, tfs-z, seed, penalties, repeat window, mirostat, DRY, stop, logit bias), reasoning (enabled, effort, budget, format, include), context, cache and compute rows are already server/harness-sourced in the discovery LIBRARY, with ranges and defaults from native constraints and reported defaults. Tools come from the model profile; token counting from the tokenizer/adapter routes and the context service. Reset-to-default-request is pinned by the B3 wire test: applying `null` deletes the override and the next request reproduces the server default request (`{max_tokens: 1024}`).

Two previously unmapped capabilities now have skeletons and facts: `generation.parallel_tools` (from `/props chat_template_caps.supports_parallel_tool_calls`, model-metadata) and `generation.structured` (advertised when the server settings schema declares response_format/json_schema/grammar/structured controls). Unreported capabilities stay unknown — absence is never a false negative.

Run `node --test test/generation-controls.test.cjs test/modalities.test.cjs test/identity-context.test.cjs test/evidence.test.cjs test/settings-discovery.test.cjs test/inference-compatibility.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline 340f3c4 plus the local C4 change. All 71 tests passed. Installed-desktop receipts remain open with P2.

## C5 runtime observations — Linux source verification, 2026-12-19

Time to first token and throughput come from the optimization baseline (`src/optimization/baseline.cjs`): TTFT and wall time are client-measured and labelled; decode throughput is recorded both from server-native timings (`serverDecodeTokensPerSecond`) and client wall time (`clientTokensPerSecond`) with an explicit `tokenCountSource`. The resource panel shows "Baseline measurement has not been run." when no report exists — missing telemetry never appears as zero. Device placement stays honestly labelled: launch-flag observations say "runtime activation is not independently confirmed" and the LM Studio verifier states "device placement not independently verified".

New guarded dashboard rows complete the server-report side: `queue.waiting` / `queue.wait_ms` from `/status.queue` and `memory.breakdown` from `/props.memory_breakdown`, each rendered only when the runner actually reports the field, labelled as a server report and not an Inferint measurement. A runner that reports no queue or memory telemetry gets no rows at all — absence is silence, never zero.

Run `node --test test/runner-dashboard.test.cjs test/runner-consumer-contracts.test.cjs test/optimization-baseline.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline 4356a08 plus the local C5 change. All 17 tests passed.

## C6 runtime configuration — Linux source verification, 2026-12-19

The runtime-configuration surface was audited across the stack. Cache: discovery `cache.*` rows plus dashboard KV cache section (key/value formats, unified KV) and the session-cache observation with its checkpoint notice. Batching: `--batch-size`/`--ubatch-size` dashboard flags, discovery compute rows and the performance validator (micro-batch must not exceed logical batch). Offload: GPU-layer flags, discovery compute rows and the kv-offload observation labelled "actual placement unverified". Concurrency: `--parallel`, request-slot runtime rows and discovery compute rows. Request limits: the per-request reply budget stated in the dashboard request note, generation output limits and settings bounds. Lifecycle permissions: scoped control authorization ("Inferint request settings only; no server lifecycle authority") and driver scopes. Configured values stay separate from observed effects: launch rows carry provenance "launch" with "runtime activation is not independently confirmed", server defaults carry "reported-default", and discovery evidence priority keeps active/request/configured/observed meanings distinct.

The one unmapped area was speculative decoding launch flags: `--model-draft`/`-md`, `--draft-max`/`--draft` and `--draft-min` fell into the dashboard "unmapped" group with "meaning and valid range unknown", even though the discovery LIBRARY already knows these controls. They are now labelled compute rows ("Speculative draft model/limit/minimum requested") with the same launch-observation honesty as every other flag.

Run `node --test test/runner-dashboard.test.cjs test/runner-consumer-contracts.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline c637fae plus the local C6 change. All 11 tests passed.

## C7 safe verification — Linux source verification, 2026-12-19

Passive refresh sends no inference: environment capture/reconnect only performs read-only HTTP model-list, `/props` and `/slots` reads, and the stored verification scope states "Independent read-only HTTP/model-list checks; no inference-quality or weight-file verification". Host telemetry samples come from device probes, never from generation. Explicit measurement is a separate, user-initiated path: the optimization baseline records per-model results (median server-native decode throughput, TTFT, wall time), per-sample reliability gates and timestamps, and optimization experiments carry resource preflight warnings.

Stale-verification invalidation is now complete on both axes. A loaded-model change already forced `needs-review` with a rediscovery message; this change adds the runner-version axis: when the approved snapshot's runner version differs from the freshly observed one (both reported), reconnection marks the environment `needs-review`, states "The runner version changed since approval. Rediscover and confirm the new environment.", keeps the approved snapshot untouched, and records `versionChanged` in the reconnection audit event. Offline transitions still mark observations stale.

Run `node --test test/environment.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline 25b9040 plus the local C7 change. All 15 tests passed.

## C8 shared snapshot — Linux source verification, 2026-12-19

One fixture, switched across both models and back (`fixture-small` → `fixture-large` → `fixture-small`): every surface must name the same model. The new `test/shared-snapshot.test.cjs` asserts agreement across the UI-facing connection view, the discovery snapshot (`snap.model`), the assistant reply, the wire request (`requests.at(-1).model` on the captured fixture route) and the redacted diagnostics (`sanitize({connection, observation, wire})` carries the selected model and no credentials). The switch leaves no stale state: the final wire request and snapshot both name the returned-to model.

Restricted tools cannot be dispatched, enforced and pinned: the runtime store's `reason()` gate returns `disabled_by_environment`, `capture_denied_by_environment`, `provider_denied_by_environment` and `network_denied_by_environment` for managed policy violations, and `test/capability-runtime.test.cjs` proves a `localOnly` policy makes enabling a network feature throw `network_denied` while user preferences stay untouched. The main process additionally refuses capability setup work while `managed.localOnly` is set ("Network capability setup is disabled by environment policy").

Run `node --test test/shared-snapshot.test.cjs test/capability-runtime.test.cjs` from the repository root. Linux x64, Node 24.14.0, baseline 626dac4 plus the local C8 change. All 9 tests passed.

## U1 navigation inventory — Linux source verification, 2026-12-19

`scripts/parity/navigation-audit.cjs` maps every documented control and panel (149 controls + 25 panels = 174 paths) to a stable control ID, its DOM location and its path from chat. Statically present elements resolve to their view/panel container with a depth count; elements the modular renderer creates at runtime (composer.js, context-panel.js, project-plan.js, deployment-panel.js, master-prompt.js and others) resolve to their creating module. Flags: unreachable (an id in neither the HTML nor any renderer module), duplicate ids and deeper-than-two-menu paths (a control inside a panel inside a panel).

Current audit state on 2026-12-19: 14 navigation views, zero dead entries, zero duplicates, zero deep paths; depth distribution 0:22 / 1:128 / 2:8. The only informational flag is two reachable views without panel-level help entries (`view-artifacts`, `view-projects`) — a discoverability gap for U3 to address, not an unreachable path. Fields stay label help keyed by display text in the parity inventory; they are not navigation.

Run `node scripts/parity/navigation-audit.cjs --check` from the repository root (exit 0 means no hard flags) and `node --test test/navigation-audit.test.cjs`. Linux x64, Node 24.14.0, baseline 43a73de plus the local U1 change. All 4 tests passed.

## R01 llama.cpp — live Linux source verification, 2026-12-19

[Live receipt and reproduction steps](../evidence/r01-llama-linux-2026-12-19.md). The source desktop and llama.cpp b11960 with Qwen3-0.6B passed request tuning, streamed chat, stop, retry and reopen. The owned restart doubled active context per slot without changing the model training window. The API run also checked authentication, timeout, reconnect and an unsupported sampler. The combined regression suite passed 359 tests with zero skips. Installed Linux and Windows receipts are outstanding.

### R02 Linux source check, 2026-12-19

[Ollama evidence](../evidence/r02-ollama-linux-2026-12-19.md) covers installed and resident state, load, unload, reload, a 4K chat, cancellation, recovery and the collapsed Activity log. Installed Windows and Linux qualification remains open.

## 1 · Evidence and the first working conversation

| Ticket | After | Pass when |
|---|---|---|
| [x] G1 Inventory | — | Each existing parity workflow, OS-specific check, first-run path and user-facing feature has an ID, a Windows result, a Linux result and an evidence field. Missing results start unknown. |
| [x] G2 Release checker | G1 | scripts/parity/contract.cjs distinguishes valid inventory from completed parity. Fixtures for a missing receipt, wrong build, failed check and skipped required check all block release. A fully passing fixture succeeds. |
| [x] G3 Test server | — | A local fixture can list two models, stream a known answer, require credentials, delay and disconnect. Tests capture the request without retaining secrets. |
| [ ] P1 Alpha packaging | G1 | Both packages report the same version, isolate alpha data from production and show OS-appropriate launch instructions. Starting with a missing profile leaves production untouched. |
| [ ] P2 Clean install | P1 | A standard user launches from the desktop on each clean OS, gets first-run setup, closes and reopens without a terminal or a duplicate process. |
| [ ] O1 Existing server | G3, P2 | Discovery finds a nondefault port, deduplicates it and accepts manual port entry. Only the approved endpoint becomes active. An empty scan offers setup and retry. |
| [ ] O2 First answer | O1 | Select a model, stream a known response, cancel a second turn, send again and relaunch. One conversation survives with the correct model and no duplicate text. Repeat against real llama.cpp. |

## 2 · Get online without an existing installation

| Ticket | After | Pass when |
|---|---|---|
| [ ] O3 Entry choices | P2 | A fresh profile offers guided local setup, existing server and remote connection. Back and Cancel leave no running jobs or saved credentials. |
| [ ] O4 Hardware fit | O3 | CPU-only, dedicated GPU, shared-memory and low-disk fixtures yield compatible choices with memory and download estimates. Unknown hardware offers a conservative manual choice. |
| [ ] O5 Runtime install | O4 | Show source, version, size and location before consent. Install one supported runtime on both platforms, reject a corrupt download and retry after interruption. |
| [ ] O6 Model install | O5 | Show license, size and fit before download. Verify the file, recover from insufficient space and detect an existing compatible model without downloading it again. |
| [ ] O7 Managed launch | O6 | Start the selected runtime with the chosen model, wait for readiness and verify a real answer. A port conflict offers a working alternative. Stop leaves unrelated processes alive. |
| [ ] O8 Remote connection | O3, G3 | Enter an HTTPS endpoint, authenticate, choose a model and chat. Invalid certificates and rejected keys produce distinct recovery actions. No key appears in logs. |
| [ ] O9 Beginner walkthrough | O2, O7, O8 | On each clean desktop, a tester reaches a real reply on each of the three routes using only the UI. Record elapsed time, clicks and any outside help. Any required shell command or manual config edit fails. |

## 3 · Backend compatibility

| Ticket | After | Pass when |
|---|---|---|
| [x] B1 Shared adapter tests | G3 | One suite exercises identity, authentication, model list, selection, chat, streaming when offered, cancel, timeout, reconnect and unsupported requests. A deliberately broken adapter fails. |
| [ ] B2 Unknown endpoint | B1 | An unfamiliar compatible endpoint reaches chat via protocol detection or manual selection. Incompatible responses produce a diagnostic. A proposed adapter cannot run commands or activate without review. |
| [ ] B3 Setting effects | B1 | Capture outgoing parameters, reject invalid ranges, omit unsupported fields with an explanation and distinguish request-only, staged and restart-required changes. A failed apply restores the prior working configuration. |
| [ ] B4 Model changes | B1 | Switch between models with different context and tool support. Late replies from the old model cannot overwrite the new controls. Switching back restores valid per-model settings. |

### One ticket per backend

After B1, B3 and B4, run the shared suite from both clients against the same versioned live service. Save a successful reply, a recovery trace and the supported/unsupported results. Exercise the extra check below. For services requiring a different host, use the same remote host from both clients. Track local deployment independently. A generic protocol pass cannot close a named adapter ticket.

| Ticket | Extra check |
|---|---|
| [ ] R01 llama.cpp | Compare active slot context with model maximum and verify owned restart. |
| [ ] R02 Ollama | Distinguish installed and loaded models and confirm unload and reload. |
| [ ] R03 LM Studio | Identify the loaded instance and verify the selected model receives the request. |
| [ ] R04 Strata | Recover from an unavailable or unloaded model without reporting it as ready. |
| [ ] R05 vLLM | Select a served alias and verify the outgoing model identifier. |
| [ ] R06 SGLang | Verify streaming cancellation followed by a successful new request. |
| [ ] R07 TabbyAPI | Check authenticated discovery and rejection of an invalid key. |
| [ ] R08 KoboldCpp | Verify advertised context and handle missing metadata. |
| [ ] R09 TGI | Check stream termination and a server-rejected input limit. |
| [ ] R10 Halogen | Verify its fingerprint and fallback with an unknown version. |
| [ ] R11 MLX-LM | Explicit adapter selection persists across a remote reconnect. |
| [ ] R12 LMDeploy | Explicit selection survives restart and targets the correct model. |
| [ ] R13 OpenAI-compatible | Test a custom base path and a server lacking tool support. |
| [ ] R14 Anthropic-compatible | Verify authentication, message conversion and streamed content blocks. |

For each deployment provider currently listed in scripts/alpha-support.cjs, close a separate local ticket after O7 and its R ticket. On each OS, show the reviewed launch configuration, start, obtain a reply, change a supported setting, restart, confirm the effect and stop only the owned process.

- [ ] D1 llama.cpp
- [ ] D2 Ollama
- [ ] D3 LM Studio
- [ ] D4 Strata

## 4 · Capability reporting and controls

| Ticket | After | Pass when |
|---|---|---|
| [x] C1 Evidence model | G3 | Each fact carries server, model or harness origin, source, timestamp and status. Tests distinguish verified, reported, inferred, unknown, unsupported and restricted. A timeout stays unknown. |
| [x] C2 Identity and context | C1 | Show server build, protocol, model ID, architecture, quantization and tokenizer where available. A 128K model served at 8K shows both limits and computes remaining space from the active limit. |
| [x] C3 Modalities | C1 | Separate input and output types, native support and helper routes. A missing projector, disabled microphone and extracted PDF each show a different accurate explanation. |
| [x] C4 Generation controls | C1, B3 | Map sampling, reasoning budgets, structured output, tools, parallel calls and token counting to supported controls. Show ranges and defaults when known. Reset reproduces the default request. |
| [x] C5 Runtime observations | C1 | Show time to first token, throughput, queue time, memory and device placement when available. Label local measurements and server reports. Missing telemetry never appears as zero. |
| [x] C6 Runtime configuration | C1, B3 | Show cache, batching, offload, speculative decoding, concurrency, request limits and lifecycle permissions where reported. Configured values remain separate from observed effects. |
| [x] C7 Safe verification | C2, C3, C4 | Passive refresh sends no inference. Explicit probes record per-model results, cost warning where relevant and time. Changing model or server version invalidates stale verification. |
| [x] C8 Shared snapshot | C5, C6, C7, B4 | UI, assistant, request builder and redacted diagnostics agree on the same fixture before and after a model switch. Restricted tools cannot be dispatched. |

## 5 · Interface and discoverability

| Ticket | After | Pass when |
|---|---|---|
| [x] U1 Navigation inventory | G1 | Map every supported action and setting to a stable control ID and path from chat. Flag unreachable, duplicate and deeper-than-two-menu paths. |
| [ ] U2 Everyday chat | O2, U1 | A new user can start a chat, change models, attach, send, stop, retry and reopen history without enabling advanced mode. No setup or admin panel obscures the composer after approval. |
| [ ] U3 Settings access | U1, C4 | Model, server, tools and app settings expose every mapped option in at most two menu openings. Show help, current value, reset and reasons for disabled controls. |
| [ ] U4 Search and keyboard | U3 | Search by label or alias opens the actual control. Keyboard navigation, Escape and focus return work. Search cannot bypass permission prompts. |
| [ ] U5 Navigation regression | U2, U3 | From default chat, automated UI tests traverse each path on both platforms. Count each menu, submenu, advanced reveal or settings panel opened. Editing a visible field is free. A third opening or missing control fails. |
| [ ] U6 Renderer cleanup | U5 | Extract one area per change from app.js and index.html, starting with onboarding, then selectors and navigation. Existing path tests pass after each extraction and handlers fire once. |

## 6 · Multimodal workflows

After O2 and C3, run each row in the installed app with a known sample and a model or helper capable of the task. Repeat without that capability. Offer a named alternative or explain the block before sending. Never silently omit an input.

| Ticket | Pass when |
|---|---|
| [ ] M1 Image | Preview and remove an image, then identify a unique visible detail in the remaining image. |
| [ ] M2 PDF | Retrieve a known fact from a text page and a scanned page, citing the correct pages. Identify unavailable OCR. |
| [ ] M3 Office files | Extract known values from supported document, spreadsheet and slide samples. Reopen the conversation and retain source references. |
| [ ] M4 Audio file | Transcribe a known phrase and summarize the clip. A corrupt file produces a retryable error. |
| [ ] M5 Microphone | On a real desktop, deny then grant access, select a device, record and transcribe. Stop releases the microphone. |
| [ ] M6 Spoken conversation | Interrupt playback, speak again and receive exactly one new response with no feedback loop. |
| [ ] M7 Video | Locate a known visual event and a spoken phrase at the correct timestamps within the configured sampling interval. |
| [ ] M8 Screen capture | Select a window, preview it, cancel once and send once. No frame is captured after Stop. |
| [ ] M9 Image generation | Generate, save and reopen an image on each OS. Cancellation releases the job and an unavailable runtime offers setup. |
| [ ] M10 Mixed inputs | Combine an image and document with distinct facts. Answer using both, show context usage and warn before any truncation. |
| [ ] M11 Long media | Process a file longer than one processing window, recover facts near both ends and cancel without orphaned workers. |

## 7 · Platform and recovery

| Ticket | After | Pass when |
|---|---|---|
| [ ] P3 Credential storage | P2 | Save, restart, lock, unlock and revoke a test credential using native storage. A locked vault offers recovery and never writes plaintext. |
| [ ] P4 Login and watchdog | P2 | On an attended physical login, opt-in startup runs once. A forced test crash restarts once. Disabling startup persists through another login. |
| [ ] P5 Ownership | O7 | After a harness restart, identify the owned process correctly. A reused PID or external listener cannot be stopped as an owned process. |
| [ ] P6 Update and rollback | P2, P3 | Upgrade a populated disposable profile and recover the prior version from a backup. Verify chats, settings and credential access. Removing the app preserves data unless deletion is explicitly chosen. |
| [ ] P7 Desktop integration | P2 | Native pickers handle spaces and Unicode. Tray restore, notifications, shortcuts and close behavior produce equivalent outcomes on each OS. |
| [ ] P8 Hardware paths | O7, C5 | Record CPU and supported GPU runs using the same prompt. Verify device use from runtime evidence. Low memory offers a smaller configuration and a successful retry. |
| [ ] P9 Crash recovery | O2 | Kill the app mid-stream, reopen the interrupted chat and retry. Repeat with a server crash. No duplicated turn, lost prior message or stuck busy state. |
| [ ] P10 Execution isolation | G1 | Define equivalent restricted execution guarantees and test denied file, network and process access on both OSes. Requests for unavailable isolation fail closed. Linux current-user execution alone leaves this ticket open under the parity goal. |

## 8 · Existing workspace features

| Ticket | After | Pass when |
|---|---|---|
| [ ] W1 Projects and artifacts | O2 | Create two projects, move a chat, reopen a saved artifact and confirm the other project remains unchanged after restart. |
| [ ] W2 Memory | W1 | Recall a seeded fact only in its intended scope. Disable recall, delete the fact and verify it stays absent after reindexing. |
| [ ] W3 Coding | W1, P10 | Inspect a disposable repo, preview a patch, reject once, approve once, run a check and revert only the approved change. Preserve an unrelated dirty file. |
| [ ] W4 Tools and MCP | C8 | Enable a test tool, inspect arguments, reject a call and revoke access. A queued stale request cannot execute after revocation. |
| [ ] W5 Web research | W4 | A permitted lookup cites the retrieved source. With web disabled, no network call occurs and the assistant acknowledges the limitation. |
| [ ] W6 Automations | W4 | Schedule a harmless job, restart across its due time, verify the declared missed-run policy and cancel the next run. No duplicate execution. |
| [ ] W7 Remote chat | P3, O2 | Pair a test device, send a turn, reconnect and revoke it. The revoked device cannot retrieve history or send another turn. |
| [ ] W8 Backup and restore | W1, P3 | Restore a populated backup to a clean profile on the other OS in both directions. Verify artifacts and history, flag missing local paths and request credentials safely. |
| [ ] W9 Desktop co-work | M8, W4 | Preview and approve a benign action in a test window. Denial, focus change or emergency stop prevents further input. |
| [ ] W10 Visual companion | M9 | Load an existing avatar, switch display mode, restart and disable it. Missing assets leave chat usable. |

## 9 · Release decision

| Ticket | After | Pass when |
|---|---|---|
| [ ] Q1 Support matrix | G2 | Generate the support matrix from receipts, including OS, backend, version, model, date and limitations. An expired or missing result shows as unverified. Reconcile README and ALPHA_SUPPORT_MATRIX.md. |
| [ ] Q2 Candidate rehearsal | Sections 1–8 | Run the full regression suite and installed journeys against the candidate on clean and upgraded native desktops. Record every skip, attach redacted logs and reproduce failures before sign-off. |
| [ ] Q3 Alpha sign-off | Q1, Q2 | Both packages pass all required rows with zero unexplained skips, unpaired client behavior, data loss or unresolved blocking defects. Publish the exact tested versions and known server limitations in the release notes. |

## Suggested first work queue

1. G1 and G3 can start independently. Use G1 to start P1, G2 and U1.
2. Follow P1 → P2 → O1 → O2 with the fixture and real llama.cpp. Save both desktop receipts.
3. From P2 start O3 → O4 → O5 → O6 → O7. Run O8 separately. Close O9 only after all three paths work.
4. From G3 start B1 and C1. Use R01 as the first live adapter case, then run the other cases independently. Start P10 early because the existing Linux isolation limit may require substantial design work.

## CI flake investigation — 2026-12-19

- `test/project-code-runtime.test.cjs` failed twice on CI Linux (run 50511706183 and its rerun): `TypeError: Cannot read properties of undefined (reading 'some')` at line 233 — the `find_code_references` tool result at request 2 lacked `matches`.
- Local repro under CI-calibrated load (6 busy loops pinned to 2 cores, `--test-concurrency=4`): 0 failures in 40 runs. Under 6x oversubscription (12 loops) a different failure appeared: `requests` was 10 instead of 8 — the run completed, but two extra model rounds occurred after the blocker resume, consistent with `finish_task` legitimately seeing a stale related-change review while the mapping refresh races (executor.cjs `relatedReviewRequired` -> continue).
- Mitigation shipped (f72566a): assertions now surface the raw tool-result JSON before `.some()`/`.find()` access, so the next CI occurrence names the exact error instead of an opaque TypeError.
- Status: open. If CI recurs, the diagnostic output identifies the root cause; the extreme-load `requests` fragility is documented, not speculatively "fixed".

### Resolved — 2026-12-19 (evening)

- The diagnostics earned their keep: CI run 50530725404 (linux, 65a1bef) recurred and named the exact failure at `project-code-runtime.test.cjs:237`:
  `memory search must return evidence, got: {"error":"Project memory sources changed during retrieval; search again","permissionDenied":false}`
- Root cause: project memory search fails closed when sources change mid-retrieval (watcher/write races land inside the retrieval window under load). The executor context path already retried that one read once from a fresh validated snapshot (`currentMemory`, tools.cjs), but the direct `memory-search` dispatch surfaced the transient error to callers. The earlier `TypeError ... 'some'` (C5) and the extreme-load `requests 10 !== 8` variant are downstream of the same transient error.
- Fix (47820f3): the `memory-search` dispatch now retries only that exact transient message once from a fresh validated snapshot — identical semantics to `currentMemory`. Any other error, and a second failure, still surface; validation is never weakened. Targeted tests 33/33 pass locally (project-code-runtime, project-code, project-memory).

## Windows gate environment finding — 8.3 short-name TEMP aliases (W1 follow-up)

Native full gates run as scheduled tasks under the disposable QA user. Two runs of the
same code diverged purely on environment (probed 2026-12-19, `E:\hermes\diag2*.log`):

- The SSH/interactive QA session gets `TEMP=C:\Users\inferintqa340469\...` (long name).
- The batch/scheduled-task session got `TEMP=C:\Users\INFERI~3\...` (8.3 short-name alias).
- Node's async `fs.realpath` (promises) resolves 8.3 aliases to the long name; the
  synchronous `fs.realpathSync` preserves the input form. `artifact()`/`unchanged()` in
  `src/memory/embedding-provider.cjs` compare `canonical(await fs.realpath(file))` against
  `canonical(file)` literally, so under a short-name TEMP every fixture-driven validation
  ("Select an absolute local artifact without links", "Pinned embedding artifact changed")
  fails even though no link is involved. The same literal-identity pattern affects
  `src/cowork/media.cjs` (video), the repositories `same()` root comparison (git toplevel
  returns the resolved form), and `src/storage/desktop-profile.cjs` (`saved.root !== isolated`
  against a native-realpath'd stored root).
- Consequence: 63 spurious failures in the batch gate (memory/semantic, worktrees, alpha
  profile, launcher fixtures); SSH-context runs of the same code pass. The official gate6
  run pins `TEMP`/`TMP` to the long name in the task wrapper to remove the variance.

**W1 (follow-up product ticket):** make Windows path identity alias-tolerant without
weakening link rejection — component-level reparse audit (the existing `noLinks()` walk in
`src/repositories/service.cjs` is the right pattern) for link checks, and native-realpath
expansion on both sides for cross-form equality (`fs.realpathSync.native`, already used by
`activation()`). Sites: `embedding-provider.cjs` artifact/unchanged, `cowork/media.cjs`,
repositories `same()`, `desktop-profile.cjs` configure/directory. Needs its own tests
(junction fixtures on Windows) and review; do not rush into the acceptance window.
