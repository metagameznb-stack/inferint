# Inferint 0.40.0 candidate qualification

Date: 2026-11-28. This is a Windows x64 candidate, not a production promotion.
The normal production launcher remains 0.38.0; rollback 0.36.0 is retained.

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
  fresh feasible-resource, port and late-shutdown/transaction checks.
- Clean session-end notification holds launch during teardown without unpausing
  the policy and records a fresh allowance for a subsequent session.
- README, user/feature/recovery/developer manuals, documentation index and annotated
  core/recovery/startup reading paths describe actual limits.

## Results

| Check | Result and scope |
| --- | --- |
| Final backend regression | **956 passed, 0 failed, 0 skipped**; 236.3 seconds in the maintained Windows environment |
| Focused recovery/lifecycle | **16 passed** before the complete final run; additional queue/execution coverage is included in the full suite |
| Actual recovery app fixture | Main/preload/renderer plus real protected checkpoint/queue; saved partial reply retained, report checked, two blockers separately reviewed, stale discard rejected, zero model requests before review, exactly one after explicit continuation |
| Actual startup UI | Explicit setup prompt opens locally, reviewed apply, real notification-area controls, close keeps app alive, pause/resume/disable; model simulated and monitor relaunch mocked to avoid restarting the test harness |
| Native monitor fixture | Real compiled monitor and disposable app; initial start plus two retries, exhaustion, changed-app rejection, reapproval, pause, simulated session-end hold and fresh allowance |
| Windows task integration | Temporary current-user logon task registered, XML/principal inspected for interactive/unelevated operation and removed by the fixture |
| Web continuation regression | Automatic and manual actual-app/utility-process flows pass; pairing rejection, original-job continuation and duplicate prevention remain intact; site/model/Chrome transport simulated |
| Source/schema integrity | **280 source files and 8 schema files** match the final archive; no mismatches |
| Resource integrity | **519 files, 7,183,388,297 bytes**, including embedding pins; no mismatches and relocatable manifests verified |
| Actual packaged smoke | Fresh isolated profile, successful exit, 12 views and functioning bridge; no renderer errors |
| Visual review | Painted recovery and startup dialogs inspected; checkbox alignment, wrapping and recovery-note layout refined and fixture rechecked |

The final backend run precedes only the last checkbox/layout refinement. That
presentation change received its own final actual-app/visual checks; no backend
behavior was altered afterward. Native qualification is bound to the final rebuilt
helper; source/resource and packaged startup checks are repeated for the final
candidate. Earlier passing runs and the discovered/fixed failures remain local.

## Final archive identity

`dist-0.40.0/win-unpacked/resources/app.asar`

SHA-256:

```text
3023886c2184c8374fd2fedc02b970ee044d131218d3509ac404e18cb8b82fcb
```

Source implementation hash:

```text
111270ff2ad9d0feaf2c5cbfd909f9c5c855a22106ad86e8a4b123d67fc42abc
```

Source plus schema hash:

```text
bcddc7a5bcf32eca6e60fd7f98c39d93d5f4e1d2eda0c4904767024e8d8692ae
```

These hashes are package/code evidence, not a signature or independent security
certification. The executable remains an unsigned preview.

## Important limits

1. **After sign-in, not pre-sign-in.** No headless Windows system service or native
   Linux service was added. The desktop/current-account contract is explicit.
2. **No real reboot or power cut was performed.** The native test exercises the
   clean-session marker transition and real task registration/process launch, not
   an entire Windows boot. Deployment-specific acceptance remains necessary.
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
   fresh isolated profile; temporary test tasks are removed. Production data,
   launcher and recovery policy are not migrated or configured by this candidate.
8. **No documentation claim of an installer promotion.** The Windows unpacked
   candidate is built. Distribution/installer acceptance and production promotion
   are separate actions.

## Local evidence and source control

Raw `tests-full-final.log`, recovery/native/web result JSON, source/resource
integrity JSON, packaged-smoke receipt and painted dialog images are retained in
this local qualification directory. Native/application fixture profiles remain
under `.cache`. They can include machine paths and private diagnostic state and
are intentionally excluded from the GitHub source repository; this Markdown report
is the portable summary. New tests and all source/documentation are versioned.

The older 0.39.0 unpromoted generated build was superseded for space only after
verifying it stopped and preserving its archive/native files/configuration and
receipt. Its archive hash is
`876e329d63edccf17ea73f9a625ebf4ad8b04954724a42441418d91bd523f82c`.
Production 0.38.0 and rollback 0.36.0 remain intact.

See [the implementation plan](../plans/2026-11-28-crash-recovery.md),
[recovery/startup instructions](../RECOVERY_AND_STARTUP.md) and
[the feature reference](../FEATURES.md).
