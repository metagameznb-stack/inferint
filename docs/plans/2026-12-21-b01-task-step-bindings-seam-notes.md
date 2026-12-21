# UA-B01 stage 1 — browser actions bound to canonical task steps (seam map + plan)

## The gap (ledger)
"Isolated sessions exist; binding to canonical task steps with observation
revisions is the gap." Spec B01: connect the isolated browser to task steps;
observations carry session/tab identity, URL, navigation revision and
bounded semantic elements; actions reference the observation revision —
stale elements refused, re-observe; human auth handoff PAUSES the task and
never exposes credentials; persist recoverable session metadata (not
secrets); after restart revalidate page state before action.

## Existing contracts (inspected)
- src/cowork/browser.cjs: epoch counter (navigation/manual input/close),
  observe() -> {snapshot, png, fingerprint, target{kind, epoch, url}},
  perform() re-observes and compares fingerprints ("The page changed.
  Observe and review another action"), consequential/auth labels blocked
  with "Perform this consequential or authentication action yourself"
  (immediate error — no typed wait, no task binding).
- RunJournal (T03): append(kind, detail) hash-chained durable events;
  events({kind, latest}) read-back — the effect authority. No second store.
- T02 lifecycle: commitTransition(row, {status, waitReason}) — blocked +
  typed wait 'gui_session' is the auth-handoff pause; legal from
  active/recovering only.
- Real multi-page browser acceptance needs the live environment (later
  stage, recorded honestly).

## Smallest vertical slice
`src/cowork/task-actions.cjs` — additive module (browser untouched):
1. validateObservation: {sessionId, tabId, url, epoch (navigation revision,
   safe int ≥0), fingerprint (sha256), elements ≤200 bounded} frozen.
2. validateAction: closed type set (navigate/click/type/scroll/submit/
   upload/download/auth_handoff); bounded target/url/text/direction;
   SECRET-LOOKING KEYS REFUSED anywhere in the action (credentials never
   travel through action payloads).
3. TaskBrowserBindings.bind({taskId, observation, action}): canonical task
   must exist AND be running (active/recovering); STALE RULE — the last
   binding for the task must match the observation (epoch + fingerprint),
   else refused "re-observe", never executed; durable journal events
   cowork.browser_action + cowork.session_metadata (recoverable, no
   secrets); auth_handoff pauses the task via commitTransition blocked +
   typed wait 'gui_session' (legal states only; existing waits never
   overwritten).
4. revalidate({taskId, observation}): after restart, the recorded session
   metadata must match the current observation (session/tab identity, epoch,
   fingerprint) before any action — page state is revalidated, not assumed.

## Tests (new test/cowork-task-actions.test.cjs)
- bind records durable journal bindings; lastBinding read-back.
- stale observation (epoch/fingerprint drift) refused.
- auth_handoff pauses with typed wait gui_session; non-running task refused.
- secret-looking action fields refused.
- revalidate: match ok, drift refused, no metadata refused.
- validation: bad fingerprint/epoch/type/elements, unknown task.

## Gate
Focused → adjacent cowork/journal suites → full pinned gate:
baseline 1964/1946/0/18, expected +N tests, exit 0.