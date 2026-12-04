# H4 automation source qualification

Started 2026-12-03 local; finalized 2026-12-04. Baseline: `1ba3eb0`, branch
`codex/alpha-0.54.0`. Source only; installed production remains 0.54.3.

## Implemented scope

Reminders, approved native-read/skill reports and existing automated project
check recipes can be scheduled from desktop/full portal. Natural language creates
a draft, followed by a date/scope/limit preview and explicit owner confirmation.
The runtime owns sealed definitions, versioned approvals, occurrence claims and
inbox output. One coordinator admits background work, respects interactive priority
and preserves uncertainty without replay. H5+ remains proposed.

No external message delivery, new shell recipes, executable skill plugins,
device control, child agents, sleep wake-up or pre-sign-in service is introduced.
Migration is schema 9 with checked backups. Active schedules are not silently
reconstituted from deployment/setup packages. [Usage, limits and rollback](../AUTOMATIONS.md).

## Verification

- Full bounded-concurrency regression run: **1,496 passed**, zero failed/skipped,
  268.57 seconds. Local log: `.cache/automations-full-suite.log`.
- Final automation/host checks: **25 passed**, including final confirmation
  revocation and browser-context separation. Local log:
  `.cache/automations-final-focused.log`. These are affected checks after the
  full run, not additional distinct full-suite cases.
- Final action-contract plus automation/host check batch: **26 passed** (the same
  25 automation/host cases plus one inventory check). Log:
  `.cache/automations-finish-focused.log`.
- Syntax, action-contract/preload synchronization and whitespace checks passed.

Meaningful cases include DST missing/repeated local times, weekly/fractional
zones, malformed dates and contradictory recurrence; no job from a draft or
question; expired/changed/revoked approvals; encrypted text; exact-once claims;
missed-run coalescing and clock jumps; restart/late callbacks; atomic result
publication under a simulated write failure; pause/remove/run-now semantics;
inference deferral and interactive cancellation; model-token/round limits;
uncertain cancelled checks remaining for review; source/tool/model permission
changes and schema-8 backup integrity.

## Actual source desktop, portal and restart

`node scripts/check-remote-full.cjs` passed in an isolated profile at
`.cache/remote-full-0152829f-7d6a-40cb-830f-e760d176e6ef/`.

This exercises actual Electron, the shared renderer, authenticated HTTP/SSE,
protected execution, native check workers and process termination. The model
reply, Tailscale configuration and owner approval click are fixtures. There is
no public tunnel or physical mobile-device claim.

Observed results:

- Portal description “Remind me in 10 minutes…” creates only a draft until
  preview/confirmation; approved Run now publishes its exact text in the inbox.
- The shared automation dialog fits a 390-pixel viewport; dynamic help audit
  has no uncovered controls.
- A scheduled check invokes the approved focused recipe and actual host-managed
  HTTP smoke workflow; both return real current verification evidence.
- A scheduled report uses the primary route through the protected runtime with
  the reviewed 512-token reply limit and no file/command/device tools offered.
- Paused schedules and their three completed occurrences/inbox results survive
  restart without model or check replay.
- Existing chat, file transfer, project evidence, model switching, queued-input
  and recovery journeys continue to pass.

Final context/revocation-guard acceptance also passed at
`.cache/remote-full-77890d87-19f5-47c0-ae4a-ea2083fce301/`
(launcher log `.cache/automations-final-app.log`). Final documentation and small
inbox-navigation polish were completed on 2026-12-04; its final UI receipt is
`.cache/remote-full-9ba6dc78-2c7c-4667-b872-1b48b13fee8b/`
with launcher log `.cache/automations-final-ui.log`; source and restart both passed.

## Existing local-model drafting probe

`scripts/qualify-automation-drafts.cjs --run` uses the existing Qwen3.5 4B Q4_K_M
model and pinned llama.cpp b11960 server, in a new loopback process/profile.
Context is 32,768. RAM/GPU/disk admission and periodic resource checks run before
and during the probe. The owned server is confirmed stopped. No model download,
production-server interruption or actual schedule creation occurs.

- Model SHA-256: `00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4`.
- Server SHA-256: `81f65c6681d66099e5d48757aa2c050ba958dc43816e584f0bb4181eb7c910d8`.

Earlier probes exposed invalid JSON, extra scheduling fields, date-format errors
and a contradictory daily schedule containing weekday restrictions. These were
rejected or remained unapproved drafts; no job ran. The calendar validator now
rejects daily/weekday contradictions, and model drafting reuses bounded repair
with strict examples. Common relative/today/tomorrow reminders and informational
questions use deterministic handling instead of depending on small-model JSON.

Final production drafting-path probe passed **3/3 fixed cases**: one weekday-report
case used the real 4B model; tomorrow-reminder and question-not-consent cases used
the deterministic path. This is not three independent model-quality successes
or a general natural-language scheduling benchmark. All schedules still need
human date/scope review. The earlier failed probes remain preserved locally.

Final raw report:
`.cache/automation-drafts-40f65b7b-e87d-48c6-98ab-237c1b877868/report.json`.
Earlier probes: `automation-drafts-d55b11cc-*`, `automation-drafts-bf46afea-*`
and `automation-drafts-cbb4f29b-*` under `.cache`.

## Remaining acceptance and production boundary

Physical phone browsers, independent-PC deployment, public-network operation,
additional model/server families and long-duration field use remain alpha-group
acceptance work. A fixture approval click does not establish ergonomics of every
owner decision. Model output is not proof of factual correctness; approved project
checks establish only their recorded checks.

No production installer/profile/startup/tunnel change or GitHub push is part of
H4. Installed ASAR SHA-256 remains
`0d7f4974e88faafaf9c2f9c40fd9a09bff4790a2f67f3dc8ba5f6b426bd81bbd`. Schedules remain
source-qualified until an installer is separately packaged and accepted.
