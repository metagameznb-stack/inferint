# Inferint 0.40.0 qualification and deployment

Candidate qualification: 2026-11-28. Actual reboot/sign-in acceptance and production
promotion: 2026-11-29. The normal production launchers select 0.40.0; releases
0.38.0 and 0.36.0 are retained. The first production app launch remains pending.
See [the deployment record](DEPLOYMENT.md).

## Changes qualified

- A conversation recovery report separates retained data, context reconstruction/
  native-load/reuse evidence, partial output and uncertain external actions.
- Host and protected-runtime acquisition/queue dispatch reject continuation while
  relevant unresolved effects or deliveries remain.
- Current owner reconciliation and reviewed saved-reply discard do not replay an
  external operation or start model inference.
- Optional current-user Windows supervision provides sign-in startup, independent
  model-free restart, file pins, process identity/heartbeat, bounded retry, Pause/
  Resume and notification-area controls.
- Related runner selection is a separate complete-profile/executable grant with
  fresh resource, port and late-shutdown/transaction checks. A narrow mapped
  cold-start path keeps its confidence explicitly estimated and pins the model,
  runtime dependencies and hardware; other unknown cases stay blocked.
- Packaged startup approval hashes actual archive bytes using Electron's
  `original-fs`, matching the independent native monitor's hash.
- Clean session-end notification holds launch during teardown without unpausing
  the policy and records a fresh allowance for a subsequent session.
- README, user/feature/recovery/developer manuals, documentation index and annotated
  core/recovery/startup reading paths describe actual limits.

## Results

| Check | Result and scope |
| --- | --- |
| Final backend regression | **964 passed, 0 failed, 0 skipped**; 197.6 seconds in the maintained Windows environment, including the three Windows timestamp regression checks |
| Focused lifecycle | **15 passed**, including cold-start resource/thermal checks and changed/unmapped recipe rejection; queue/execution coverage is included in the full suite |
| Actual recovery app fixture | Main/preload/renderer plus real protected checkpoint/queue; saved partial reply retained, report checked, two blockers separately reviewed, stale discard rejected, zero model requests before review, exactly one after explicit continuation |
| Actual startup UI | Explicit setup prompt opens locally, reviewed apply, real notification-area controls, close keeps app alive, pause/resume/disable; model simulated and monitor relaunch mocked to avoid restarting the test harness |
| Native monitor fixture | Real compiled monitor and disposable app; initial start plus two retries, exhaustion, changed-app rejection, reapproval, pause, simulated session-end hold and fresh allowance |
| Windows task integration | Temporary current-user logon task registered, XML/principal inspected for interactive/unelevated operation and removed by the fixture |
| Web continuation regression | Automatic and manual actual-app/utility-process flows pass; pairing rejection, original-job continuation and duplicate prevention remain intact; site/model/Chrome transport simulated |
| Source/schema integrity | **281 source files and 8 schema files** match the final archive; no mismatches |
| Resource integrity | **519 files, 7,183,388,297 bytes**, including embedding pins; no mismatches and relocatable manifests verified |
| Actual packaged smoke | Fresh isolated profile, successful exit, 12 views and functioning bridge; no renderer errors |
| Final real-model packaged journey | Both phases pass on this archive: Chat with text/PDF/image OCR, bounded native Optimize and Apply, verified Coding, actual process restart, portable Restore, retained original bytes, no Coding replay and a real follow-up answer |
| Final packaged speech/vision | Passed on this archive; controlled inputs, not physical microphone/camera qualification |
| Distribution | ZIP64, **611 files / 6,294,916,054 bytes**; every entry hash verified; configured user data excluded |
| Actual packaged crashes | Two verified main-process terminations; native monitor restarts the exact package, cold-starts the selected real model, retains an interrupted streaming reply and recovery report, and leaves the saved conversation unchanged without automatic replay |
| Related-runner lifetime | The runner exited with the crashed app on this Windows path; the restarted app admitted and launched one ready replacement. Surviving-listener preservation remains separately covered by the focused lifecycle test, not claimed as this run's observed outcome |
| Production preparation | Every production data/backup file hash matched; launchers retained at 0.38.0. A real premature-promotion invocation was rejected without changing either launcher |
| Actual reboot/sign-in | Windows boot time changed; the actual packaged app and its selected real model started after sign-in, retained interrupted output/reporting, and left the conversation unchanged without automatic replay; temporary tasks/processes cleaned up |
| Production promotion | Both launchers and the owned notification shortcut now target 0.40.0; all 139 data/backup files verified, production state unchanged, older releases retained |
| Visual review | Painted recovery and startup dialogs inspected; checkbox alignment, wrapping and recovery-note layout refined and fixture rechecked |

The final backend run includes the cold-start and packaged-archive fixes. An
earlier restricted-shell run could not exercise native AppContainer, symlink,
process identity and SQLite/PDF fixtures; its failures are retained separately in
`tests-sandbox-limited.log`. The normal Windows run above is complete, with no
skips. Native qualification is repeated against the final rebuilt helper.

The real packaged startup journey exposed two gaps that source-only tests missed:
an uncalibrated cold runner could never satisfy the full feasibility gate, and
Electron's patched `fs` could not hash `app.asar` as a normal file. Both are fixed.
The bounded estimate remains labelled estimated; it does not fabricate measured
resource coverage. The desktop-control tool could not complete a native dialog
inspection. A backend-installed disposable test policy is explicitly labelled as
such and does not count as a passed native confirmation.

The complete crash lab passed using that explicit backend test setup. Its ordinary
chat connection was discovered and approved in the isolated profile. The previous
native process-control grant was correctly rejected after process replacement;
ordinary chat used the existing bounded generation defaults. Neither an old
control grant nor a source-machine environment approval was silently transferred.
Actual Windows reboot/sign-in passed. The first verifier run held promotion
because PowerShell CIM timestamps use `/Date(epochMilliseconds)/`; the corrected
strict parser handles that form and ISO timestamps, with three regression checks.
The original failed receipt and script pin are retained beside the passing receipt.
An inherited PowerShell module-path issue then held promotion before any launcher
change; explicitly importing the current host's installed utility module resolved
hash-command availability. Both holds preserved production. The guarded promoter
then completed against the unchanged qualified archive and verified backup.

## Final archive identity

`dist-0.40.0/win-unpacked/resources/app.asar`

SHA-256:

```text
0b5d94e5db99237d27cf4eb6bf964c6f8cd5f67244c791c0f34d12d5a48413d1
```

Source implementation hash:

```text
b2681080813b6d5a794023363e12c72a5e817f62ace4a9ae598fa9c24a6c142b
```

Source plus schema hash:

```text
69b994ffd47faffdb828cb68db50595d6b1b18934e87b78dd67f4b4344e2d98d
```

These hashes are package/code evidence, not a signature or independent security
certification. The executable remains an unsigned preview.

Distribution: `dist-0.40.0/Inferint-0.40.0-win-x64.zip`.
SHA-256: `148a34c460741ae2db11f77ddaf7d9af93e583d7d2ad2b6805795c31b5708bff`.

## Important limits

1. **After sign-in, not pre-sign-in.** No headless Windows system service or native
   Linux service was added. The desktop/current-account contract is explicit.
2. **Real reboot/sign-in passed; power cut remains unqualified.** The packaged
   journey qualifies the tested Windows/current-user/model setup. Repeat acceptance
   on another deployment; it is not evidence of pre-sign-in operation.
3. **No generic KV guarantee.** Native state remains restricted to existing
   qualified llama.cpp conditions. The portable fallback rebuilds from saved data.
4. **No replay or external rollback.** Owner assertions record inspected evidence;
   they do not recreate a lost receipt, undo a command, resend a message or prove
   an unknown effect merely because a user chose an outcome.
5. **No hung-process kill.** A live process without a fresh heartbeat stays visible
   as waiting/review. The monitor avoids duplicate launch/unsafe termination.
6. **No broad model/server qualification implied.** Detection/staging/control,
   native deployment, optimization and model modalities retain their individual
   support/evidence limits.
7. **No production startup enabled by tests.** Every app/native fixture uses a
   fresh isolated profile. All qualification tasks have been removed. Production
   data and startup policy are unchanged; the launchers/notification shortcut were
   separately promoted after acceptance.
8. **ZIP64 distribution, not NSIS acceptance.** Every entry in the release ZIP is
   verified. That does not qualify a separate NSIS installer or physical cross-PC
   configured deployment.

## Local evidence and source control

Raw `tests-final.log`, retained preboot logs, recovery/native/web result JSON, source/resource
integrity JSON, packaged-smoke receipt and painted dialog images are retained in
this local qualification directory. Native/application fixture profiles remain
under `.cache`. They can include machine paths and private diagnostic state and
are intentionally excluded from the GitHub source repository; this Markdown report
is the portable summary. New tests and all source/documentation are versioned.

The older 0.39.0 unpromoted generated build was superseded for space only after
verifying it stopped and preserving its archive/native files/configuration and
receipt. Its archive hash is
`876e329d63edccf17ea73f9a625ebf4ad8b04954724a42441418d91bd523f82c`.
Previous production 0.38.0 and rollback 0.36.0 remain intact.

See [the implementation plan](../plans/2026-11-28-crash-recovery.md),
[recovery/startup instructions](../RECOVERY_AND_STARTUP.md) and
[the feature reference](../FEATURES.md).
