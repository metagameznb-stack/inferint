# Recurring evidence reviews

**Unshipped 0.54.0 source:** [Availability and remote chat](AVAILABILITY_AND_REMOTE_CHAT.md)
provides an additional entry point to these same schedule controls. It adds
separate opt-in maintenance and proof-based saved-reply repair schedules. Those
jobs do not replace this optimization-review policy or authorize code changes.

The source application now runs a durable recurring job to review activity evidence and refresh incremental configuration suggestions. The default is **every 15 minutes, while InferInt is running and the model is idle**. This schedules evidence review, not performance experiments or automatic configuration application.

The subsequent [source-aware model corroboration increment](MODEL_CORROBORATION.md) adds a bounded local-model assessment to this job, with selected memory/history and optional enabled web sources. Model support is an additional signal; measured gates remain mandatory. This extends the earlier metadata-only review scope.

## Controls

In Dashboard → Live hardware constraints → Durable activity evidence and suggestions → **Recurring evidence review**, users can:

- Enable or pause recurring reviews.
- Select an interval from 1 to 1,440 minutes.
- Allow or hold automatic staging of validated improvements.
- Run a review now, subject to the same idle and safety checks.
- Inspect the next due time, last outcome and recent run history.

Schedule edits use a revision check. Polling preserves an unfinished interval edit; a concurrent change requires reloading the schedule before saving. Pausing or changing the policy cancels an active review cooperatively and revokes its staging scope. Turning off automatic staging still permits evidence review and validated recommendations. Applying settings remains a separate reviewed lifecycle action.

## Job behavior

An initial review is due when a schedule is first created. Each completed review schedules the next interval from completion. If the application was closed or suspended across multiple intervals, one catch-up review replaces the backlog. This version does **not** install a Windows Task Scheduler task, wake the computer, launch InferInt while closed or provide a separate operating-system service. Persisted preferences and due times resume on the next application launch.

A review:

1. Checks idle state and takes an exclusive durable claim.
2. Copies pending exposed engine/runtime observations into the existing activity ledger.
3. Refreshes approved/scoped model observations and shared resource assessments.
4. Updates evidence-linked measurement/inference suggestions and reviews completed controlled experiments.
5. Stages a qualified single-setting improvement only when the schedule permits it and fresh identity/resource checks still pass.
6. Persists its outcome, progress and next due time.

Model use, configuration transactions or shutdown defer/cancel the job. If a conversation begins mid-review, further probes/staging stop at the next checkpoint. A due review deferred for active use retries after one minute. Completed validation evidence still cannot bypass an Unknown/infeasible resource envelope, a storage gap or the quality policy.

Each review evaluates up to eight distinct target models from existing scoped controls and the approved environment. A durable cursor rotates through larger target sets. When model corroboration is enabled, one recommendation may receive a bounded inference request on the already loaded local model. The job does not load another model, run benchmarks, download dependencies, restart an engine or apply a staged configuration. Hardware telemetry continues on its existing independent cadence.

## Durability and recovery

Schedule policy, revision, next due time, active claim, progress cursor and last outcome live in the existing FULL-synchronous diagnostic database. Run events provide durable history and correlation with the observations/suggestions they produced.

The scheduler checks due work every five seconds. A claim has a three-minute lease renewed every 15 seconds; another owner cannot overlap a live claim. A dead owner or expired lease records an interrupted run and permits one recovery review. A former owner cannot overwrite its replacement's outcome. Scope checks also reject policy revocation by another owner before staging, and a cancelled preview token is removed rather than saved as a staged improvement.

A review has a cooperative one-minute budget. Existing bounded probes can finish before cancellation is observed; this is not a hard wall-clock termination guarantee. Shutdown cancels and awaits active work before closing diagnostic storage. Disabled/not-yet-due checks do not rewrite unchanged schedule state. Storage failures block review claims and data-backed staging through the existing diagnostic-health gate; they never silently reset the schedule.

Private authenticated desktop IPC adds `optimization-review-status`, `optimization-review-configure` and `optimization-review-run`. There is no public diagnostic write/validation API and no external scheduler integration.

## Qualification and scope

[Qualification](qualification-scheduled-review/verification.json): 575/575 native Windows regression checks, 27/27 final focused checks, and the actual desktop main/preload/renderer path passed. The desktop check configured a one-minute interval, ran a review against its controlled adapter, verified durable history and displayed the paused schedule without mutating the engine.

A separate real local Qwen3.5-4B / llama.cpp b11960 / RTX 5070 Ti check completed two reviews with a busy-period deferral. Due times were advanced with an injected clock; this was not a 15-minute real-time soak. The model replied `SCHEDULE_READY`, process/effective settings matched the initial observation, and the owned server stopped. Suggestions remained inferred/measurement-needed because allocation and workload qualification remain incomplete. No real performance optimization or automatic engine application is claimed.

The full regression preceded the final extra UI revision test and unchanged-state write optimization; the final focused checks cover those refinements. Accepted memory/retrieval pins, installed application/profile and prior qualification records are unchanged. The P1 performance-search, quality/stability workers and external/closed-application scheduling remain separate work.
