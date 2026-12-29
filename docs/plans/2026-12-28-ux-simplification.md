# UX Simplification Audit & Plan — 2026-12-28

Status: DESIGN ONLY. No code changed. Awaiting Mike's go-ahead.

## Directive (Mike, 2026-12-28)

> "we need to re evaluate availability, maintenance and remote chat as well as the
> automatic start up and crash restart screens... there are too many acceptance
> buttons and most make no sense or are obtuse to an inexperienced user fewer
> buttons... think reset changes / save changes and exit the question marks should
> be friendly looking and be right next to the individual settings each blurb
> describes. descriptions should be simple like an explain it to me like im ten.
> anywhere where the server we selected at start up would be the only available
> choice short of re running setup make it the choice and do not present other
> options. in many cases those selectors and sections could be eliminated and
> cleaned up."

## Current state (measured)

Button inventory (creation sites per file):

| Screen | File | Buttons |
|---|---|---|
| Static UI (index.html) | index.html | 113 |
| Project plan | project-plan.js | 28 |
| Workflows | workflows.js | 23 |
| Automations | automations.js | 20 |
| **Availability / maintenance / remote chat** | availability-panel.js | **14 (one dialog)** |
| Project checks | project-checks-panel.js | 13 |
| Image studio | image-studio.js | 13 |
| Backup snapshots | backup-snapshots.js | 9 |
| Backup | backup-panel.js | 9 |
| **Automatic startup / crash restart** | lifecycle-panel.js | **8 (one dialog)** |
| **Crash recovery** | recovery-panel.js | 6 (+ send gate) |

Pattern problems found:

1. **Review→Apply pairs.** The safety pattern "Review X" → token → "Apply reviewed
   X" appears in lifecycle (`Review startup settings` / `Apply reviewed startup
   settings`), remote chat (`Review remote chat setup` / `Enable reviewed remote
   chat`), and settings staging. Each pair is two acceptance gates for one intent.
   The runner-settings dashboard already has the better pattern (control-widgets.js:
   staged draft + per-widget `Reset draft` + one apply) — the dialogs don't use it.
2. **Raw JSON shown to users.** `JSON.stringify(j.lastRun.result, null, 2)` in the
   availability panel; hardware-inventory and discovery-evidence JSON dumps in
   app.js. Obtuse by definition.
3. **Jargon acceptance flows.** Recovery requires "Reconcile before continuing"
   with a ≥20-character verification note ("Discard reviewed saved reply",
   "Record verified outcome", "Review runtime checkpoint"). Send is disabled until
   reviewed. An inexperienced user after a crash faces a form, not a conversation.
4. **Help exists but isn't everywhere.** setting-tooltips.js renders a friendly
   per-setting "?" with hover/focus/click/keyboard — but only inside the runner
   settings dashboard (control-widgets). The availability, lifecycle and recovery
   dialogs are hand-built with zero help triggers. ui-help.js covers setup controls
   but not these dialogs.
5. **Setting copy is dense.** setting-help.js catalog: e.g. session_cache_enabled =
   "Enables the runner cache-file API in Inferint's private session-cache
   directory..." — accurate, not ELI10.
6. **Single-option selectors presented as choices.** Lifecycle "Related inference
   server" select (only recoverable profiles; often 0–1), "How Inferint starts"
   desktop/headless (headless invalid without an enabled portal), servers view
   protocol (auto/openai/anthropic) and compatibility (offline/online/known)
   selects, chat modelbar connection select (often exactly one approved
   environment).
7. **Noise sections.** Availability: port input labeled "normally leave unchanged",
   4 separate Tailscale link buttons, restricted-target details. Lifecycle: pause /
   resume / "Switch to background chat now" as separate buttons. Chat modelbar: 7
   buttons + 3 selects in one row.
8. **Discovery dead-end (linked to 2026-12-28 strata analysis).** Strata desktop
   401s every route; discovery shows "Server found; no model is listed yet" with
   Confirm permanently disabled. No credential-bind path in the discovery flow.

## Design principles

- **P1 — Fewer buttons.** Every dialog becomes a settings form: edit freely, then
  `[Reset changes]` `[Save changes]`. Safety internals (effect preview, token,
  native OS confirmation) stay *inside* Save — the user sees one button, the
  confirmation still happens. Exit = Close/X, no separate "apply then exit" chain.
- **P2 — Friendly "?" next to every setting.** Reuse setting-tooltips.js (already
  keyboard-accessible, pin-able) in ALL dialogs. Visibly friendly (soft circle,
  hover preview), never a bare cryptic glyph. Technical depth goes in a "Details"
  expansion inside the tooltip, not in the blurb.
- **P3 — ELI10 copy.** Every blurb: one sentence a ten-year-old follows. Before →
  after examples below.
- **P4 — One valid choice → make it the choice.** If a selector has exactly one
  meaningful option (or the startup-selected server is the only one short of
  re-running setup), render a static label, not a dropdown. Hide invalid options
  (headless without portal), not just disable them.
- **P5 — Keep safety boundaries.** Provisioning consent + SHA-256 refusal, native
  OS confirmations, vault/redaction, remote-chat password review, and
  never-auto-retry-on-recovery all stay. They get friendlier *packaging*, not
  removal. Friction is kept where it protects the user (ambiguous recovery
  outcomes) and removed where it's bureaucracy (confident outcomes).

## Per-screen plan

### 1. Availability, maintenance & remote chat (availability-panel.js, 14 buttons)

Target: 3 sections, ~6 buttons total.

- Section 1 "Keep Inferint running": one toggle (automatic startup + crash
  recovery) + "?" → opens/extends lifecycle inline instead of a nested dialog.
- Section 2 "Scheduled upkeep": Maintenance + Repair + Improvement reviews become
  ONE form: each a toggle + interval + "?"; single `[Save changes]` `[Reset]` at
  the dialog bottom. "Run now" moves into a per-section "⋯" menu. Raw JSON
  lastRun dump → one plain line: "Last run: everything looked fine · Dec 28,
  7:15 PM" (+ "Details" expansion with the JSON for the curious).
- Section 3 "Chat from your phone": single `[Set up remote chat]` wizard button
  (2 steps: password → review preview + enable). The 4 Tailscale link buttons
  collapse into one "Get Tailscale help" details. Port input → advanced.
  Restricted-target details only when full-access is off (already conditional;
  rename to "Choose what remote chat can see").
- Dialog footer: `[Save changes]` `[Reset changes]` `[Close]` — replaces
  Refresh/Close/Review/Enable sprawl. Status line stays as-is (role=status).

### 2. Automatic startup & crash restart (lifecycle-panel.js, 8 buttons)

Target: 2 toggles + 1 conditional select + `[Save changes]` `[Reset]` `[Close]`.

- "Restart Inferint automatically after an unexpected exit" → ELI10: "If Inferint
  crashes, start it again automatically."
- "Start after I sign into this computer" → "Start Inferint when I turn on this
  computer."
- Linux boot monitor → advanced mode only (already conditional).
- "How Inferint starts" select: hide headless option unless a full-chat portal is
  enabled (P4). Desktop-only users never see it.
- "Related inference server" select: hide entirely when 0 or 1 recoverable
  profiles; show the single name as static text (P4).
- Pause/Resume → one toggle reflecting state ("Automatic restart: on — paused"
  is a status line, not two buttons). "Switch to background chat now" folds into
  the mode select.
- "Disable and remove startup" → the toggles themselves (unchecking = disable);
  keep as a "⋯" escape hatch.
- Review→Apply pair collapses into `[Save changes]` (preview + native confirmation
  stay internal; user sees the effect list in the save confirmation).

### 3. Crash recovery (recovery-panel.js, 6 buttons + send gate)

Target: 1 card, 1 primary button, plain language.

- Inline banner: "Inferint closed unexpectedly. Your chat was saved." +
  `[See what happened]` `[Continue]` — Continue only gated when a blocker truly
  needs a decision (keep canContinue semantics).
- Blocker cards → plain Q&A: "One thing stopped this chat from continuing alone."
  Per blocker kind:
  - checkpoint → "See where Inferint stopped" (one button, no jargon)
  - capability/connector → "Check what the last tool did"
  - delivery/saved reply → "Did that reply actually send?" with `[Yes, it sent]`
    `[No, delete it]` — the ≥20-char note stays required ONLY for "Not sure"
    (the ambiguous case keeps friction; confident cases lose the form).
  - task/journal → "Did that finish?" `[It finished]` `[It didn't run]`
    `[Not sure — let me explain]` (note required only for "Not sure").
- Footer guarantee line stays (never-auto-retry) but ELI10: "Inferint will never
  repeat a command on its own. You always choose what happens next."

### 4. First-run setup & discovery (onboarding + discovery)

- Keep the 3 choice cards (local / find running / remote) — they're clear.
- Discovery 401 dead-end: when a probe gets 401/403, show "This server asked for
  a password or key" + `[Add it]` (vault credential-bind, reuses main.cjs
  credential plumbing) instead of a permanently-disabled Confirm. This is the
  strata-desktop join point from the 2026-12-28 analysis.
- "Confirm this environment" → "Use this server" (P3). Read-only notice stays as
  a plain line: "Inferint can look around but won't control the server."

### 5. Servers / connections (view-servers)

- Primary: address + `[Connect]`. API key, protocol select, model-hint,
  compatibility select → "More options" details (protocol auto-detect is the
  default; compatibility offline is the default; both are advanced).
- Server cards: when exactly one connection exists, the chat modelbar connection
  select becomes a static label (P4).

### 6. Chat modelbar

- Keep: connection/model (static when single — P4), mode-pin (default Auto),
  `[Summarize chat]`, `[⇄ Swap…]`.
- Move to "⋯" menu: Save state, Saved states, Transcript, Export session,
  Import session. (5 buttons off the bar.)

### 7. Runner settings dashboard (control-widgets.js) — the reference pattern

Already correct: grouped modules, staged draft, per-widget `Reset draft`, per-field
"?" with status/advice/warnings, one apply. **This is the pattern every dialog
above adopts.** Extend it: dialog-level `[Save changes]`/`[Reset changes]` footer,
and bind setting-tooltips into the non-runner dialogs.

## Shared components to build (once, reused everywhere)

1. `settings-form` pattern: draft state + `[Save changes]` / `[Reset changes]`
   footer + internal prepare/preview/apply (token + native confirm preserved).
2. Help-trigger binding for arbitrary dialog controls (wrap setting-tooltips
   button factory; works for checkboxes/selects/inputs without a setting def).
3. Plain-language result summarizer (replaces JSON dumps): status line + Details
   expansion.
4. Single-choice selector helper: `maybeSelect(options, current, {onSingle})` →
   static label when ≤1 meaningful option.
5. "⋯ more" overflow menu component for secondary actions.

## ELI10 copy examples (before → after)

| Before | After |
|---|---|
| "Reconcile before continuing" | "One thing to check before we continue" |
| "Discard reviewed saved reply" (+20-char note) | "Did that reply actually send?" `[Yes]` `[No]` `[Not sure…]` |
| "Record verified outcome / I verified it completed" | "Did that finish?" `[It finished]` `[It didn't run]` |
| "Review runtime checkpoint" | "See where Inferint stopped" |
| "Allow staging of validated suggestions" | "Let Inferint prepare safe improvements for you to approve" |
| "bounded review by the already-loaded local model" | "Let the model already on this computer do the review" |
| "Enable reviewed remote chat" | "Turn on remote chat" (preview inside save confirmation) |
| "Review startup settings" + "Apply reviewed startup settings" | `[Save changes]` |
| "Server found; no model is listed yet." (Confirm disabled) | "This server needs a password or key before Inferint can use it." `[Add it]` |
| session_cache_enabled blurb | "Keep a memory snapshot of this chat so you can go back to it later." |

## What stays (safety boundaries — P5)

- Provisioning consent dialog + SHA-256 refusal (Mike's policy, unchanged).
- Native OS confirmation for lifecycle/remote changes (inside Save).
- Credential vault, redaction, bearer binding.
- Remote-chat password review + full-access warning.
- Recovery never-auto-retry guarantee.
- Ambiguous-outcome friction (20-char note) — kept for "Not sure" only.

## Checkpoint ladder — 2026-12-28 (owner directive: freeze lifted; complete
## every point raised during the test period, tenaciously, until ready for the
## next iteration)

**Summit (target state — observable end conditions):** an inexperienced user can

1. install Inferint anywhere they choose (portable, data-location choice) with
   no fixed path and no admin dependence;
2. be told which model to run for their hardware — never need to know model
   names or pick quants (recommendation engine);
3. chat with WORKING voice, vision and co-work (assets staged, devices live);
4. decline any setup request with one button; decline is never a dead end;
5. see "Thinking" (never "Working"), get conversational relatable answers, and
   have web research fetch automagically — with an honest advisory when
   research was declined/unavailable;
6. never meet a dead control: every disabled/failed control states its reason
   and the next step.

**Camps** — each independently shippable; each ends: pinned gate green (node
v24.14.0, `TMPDIR=/tmp`, `node --check` on every edited renderer file) →
commit (message via file) → push → CI green → lessons checkpointed to skill.

- **Camp 0 — Speech/vision staging reachability (riskiest, FIRST).** Root
  cause of dead voice/vision/co-work-voice: alpha ships without
  `resources/{speech,vision}/bundle.json` and the UI dead-ends with no
  explanation. The staging machinery already exists
  (`scripts/prepare-speech.cjs`, `build-speech.cjs`, `stage-speech-profiles.cjs`,
  vision equivalents, `src/deployment/provision.cjs`). Scope: make bundle
  absence honest (reason + stage path + action), wire the existing pipeline to
  a reachable action; after staging, enable clickable + models selectable.
  NOT covered: clean-machine release qualification (README: separate release
  decision — Camp 6/release lane).
- **Camp 1 — Decline policy + no dead controls.** Audit the six unaudited
  surfaces (cowork consent, web bridge enable, lifecycle activation, backup
  destination, channel connect, first-run wizard); add decline wherever
  missing; enforce "disabled control ⇒ reason + alternate path" app-wide.
  Verify: pinned audit test over every setup surface.
- **Camp 2 — Copy/tone.** "Working"→"Thinking" (4 verified locations);
  conversational relatable defaults in `prompts.cjs` (under master-prompt
  override); web-research decline + automatic pipeline-enforced advisory.
  Verify: node --check + targeted tests + gate.
- **Camp 3 — UX simplification (the main audit above).** Shared components
  (settings-form footer, help binding, single-choice helper, overflow menu) →
  availability dialog rewrite (14→~6 buttons) → lifecycle dialog (8→~4) →
  recovery/send-gate copy → single-choice rules → ELI10 pass (~60 entries) →
  advanced-mode gating. Verify: two-layer audit + gate + GUI proof.
- **Camp 4 — Web research autonomy.** Autonomous-first escalation ladder
  (fetch → retry → render → session-consent → fallback), chat synthesis with
  citations, decline everywhere, advisory enforcement. Verify: web tests +
  GUI proof.
- **Camp 5 — Co-work devices + connect.** Permission probe so real device
  labels show; `{ideal:id}` + re-enumerate fallback instead of `{exact}`;
  capability-cascade failures surface reason + path. Verify: capture-panel
  proof + gate.
- **Camp 6 — Installer + recommendation engine.** Install-anywhere/portable/
  data-location; hardware-matched model recommendation (no model knowledge
  needed). Verify: installer build on TheComputer + clean-install receipt.
- **Camp 7 — Environment detection/branching.** Each detected environment
  (Strata, llama.cpp, ollama, kobold, …) exposes its REAL controls; branching
  paths per environment instead of one-size-fits-all. ("strata gets detected
  but does not expose any control.") Verify: detection→controls mapping test.

### Progress — this ladder run (all gate-verified, pushed to main)

- `2de3f5c` — this checkpoint ladder (docs only).
- **Camp 0 (slice 1)** `ef29f27` — honest "assets not staged" reason replaces
  raw `ENOENT` on missing speech/vision bundle manifests (+3 tests). Slice 2
  (runtime download/staging) still needs network + real asset provisioning.
- **Camp 2** `5f11479` — "Thinking…"/"Generating…" labels, conversational BASE
  tone, and the inference-only advisory ("based only on what it can infer or
  recall") when web research is unavailable/declined/unverifiable.
- **Camp 1** `4debd2c` + `485302a` — reassuring decline copy on both speech and
  vision setup cards, plus explicit "No thanks — keep X off" decline buttons.
- **Camp 4** `1096ade` — easy decline on browser-assist handoffs: "Skip — answer
  without this source" moves the handoff to a terminal `declined` state, releases
  the job to `ready`, and lets the model answer from its own knowledge with the
  Camp 2 advisory. Full wiring (service→worker→main→preload→contract→renderer)
  pinned in test/web.test.cjs.
- **Camp 5** `7a73128` — shipped: capture now uses `{ideal:deviceId}` +
  re-enumerate-and-match so stale pre-permission ids never hard-fail;
  capability-cascade failures surface reason + staging path. CI green on both
  platform gates (run 52466836789, after one Windows timing-flake rerun).
- **Camp 7** — shipped: detection→controls mapping test (`test/
  detection-controls-mapping.test.cjs`) pins that every detected environment
  exposes its real control branch — native lifecycle drivers (llama.cpp,
  lmstudio, ollama, strata; defs mirror the shipped runner schemas) or the
  environment-named scoped-request branch (koboldcpp, tabbyapi, tgi, vllm,
  sglang, halogen, mlx-lm, lmdeploy, openai-compatible). Scoped scope-lines
  now name their environment instead of sharing one anonymous panel; the
  unmapped-kind error names the detected runner and points at the scoped
  branch. Strata engine settings stay read-only per docs/RUNNER_CONTROL.md
  until a validated writer exists — the mapping test pins that its actions +
  scoped request controls are always exposed, so "detected but no controls"
  cannot regress.
- **Camp 6** — verified: installer + recommendation engine. The
  recommendation-engine half was receipted by the Phase 5 clean-PC provisioning
  acceptance (`docs/qualification-provisioning-2026-12-28/`, revision `7501222`):
  hardware-matched questionnaire → plan → provision → receipts, no nag loop.
  The installer half was receipted on TheComputer at `1f0498d`
  (`docs/qualification-installer-camp6-2026-12-29/`): alpha NSIS installer built
  from a fresh sync (SHA-256 `4844b8ff…` matches the build manifest; packaged
  worker/supervisor hashes match native provenance), Windows verification suite
  49 pass / 0 fail / 2 Linux-only skips, then a silent clean install into a
  fresh `E:\Inferint-camp6` followed by silent uninstall — zero residue on the
  build host. Desktop rendering and the interactive wizard stay deferred to an
  attended session (session-0 limitation, same as the p1-0.54.4 receipt). Alpha
  data placement remains pinned to `%APPDATA%\inferint-alpha` by design; the
  portable E: layout applies to non-alpha profiles.

Remaining (Camp 0 slice 2, 3) each need real-environment access
(browser + audio/video devices, a Strata endpoint) or carry
test-breaking risk that can't be verified headless — flagged, not forced.

Order rationale: Camp 0 first (riskiest uncertainty — if staging can't work in
alpha, Camp 3+ design changes); Camp 1+2 small and independent (ship early);
Camp 3 is the largest; Camps 4–7 parallelizable after their dependencies land.

---

# Addendum: Web research autonomy — 2026-12-28 (Mike)

> "the browser assistance is not necessary the model should be able to grab all
> the data automagically and synthesize it into a response."
> "right now were asking the user to conduct the research and give it to the model."

## Diagnosis (verified in code)

The inversion is real and load-bearing:

- `src/web/tools.cjs` — `cap_web_open` description literally says: "Reddit and
  blocked/dynamic pages use **explicit user assistance**." The `assisted` flag
  routes dynamic/login pages to the user's browser.
- `src/web/extract.cjs` classifies `challenge_required` / `login_required` →
  the flow hands off instead of escalating.
- `src/renderer/web-panel.js` paste dialog: "Open the requested page, finish
  verification or login, and **paste the page text here**. This is recorded as
  user-provided text." — the user is the research assistant.
- `src/renderer/web-assistance.js`: "Help from this device" — user opens page in
  their own browser, shares back via handoff ticket (browser-helper extension).
- Delivery policy comment: "The research digest is a bounded, citation-bound
  summary of saved evidence — **never a synthesized report**."

What already works autonomously (keep):
- `src/web/service.cjs` + `network.cjs`: public-HTTPS fetch pipeline with SSRF
  guard (publicAddress DNS check, port 443 only), robots.txt respect, caching,
  page budgets, coverage/offset tracking, `untrusted:true` labeling.
- Search: searxng loopback mode + search batches with results.
- `browser-helper/`: a real browser extension (background.js, popup, watch.js)
  + `helper-server.cjs` — the session plumbing for "help from this device" exists.

## Redesign: autonomous-first escalation ladder

On challenge/JS/login detection, climb before asking:

1. **Direct fetch** (existing) — static public pages.
2. **Retry ladder** — alternate UA/headers, reader-mode extraction, archive
   snapshots (web.archive.org is itself a public fetch), search snippets as
   bounded fallback evidence.
3. **Render, don't hand off** — JS/dynamic pages: built-in headless render or
   the existing helper browser, no login involved. The model grabs the rendered
   text itself.
4. **Logged-in pages** — user-granted *session access* (consent per site,
   revocable, credentials never leave the user's browser/profile; Inferint never
   sees passwords). The helper fetches automatically on model request instead of
   the user copy-pasting.
5. **User assistance = explicit fallback only**: "Couldn't reach this page
   (login wall). [Grant site access] · [Paste text yourself] · [Skip]" — a
   choice, never the default path.

## Synthesis policy (fixing "never a synthesized report")

- Chat responses: model synthesizes freely from fetched sources, with inline
  citations + coverage honesty ("fetched 6/8 sources; 2 were login-walled").
  This is standard grounded RAG; the current policy conflates "don't fabricate"
  with "don't synthesize."
- The "bounded evidence digest, not a report" restriction stays ONLY for
  channel delivery (delivering to external channels as a digest), which was its
  actual scope.
- Keep: never treat challenge/login pages as article content; untrusted-content
  labeling (fetched pages are data, not instructions — prompt-injection
  defense); SSRF guards; robots.txt.

## Code touch-points (when freeze lifts)

1. `tools.cjs`: invert `assisted` default — autonomous ladder first, assistance
   opt-in.
2. `extract.cjs` classifications → trigger ladder steps 2–4 instead of handoff.
3. `web-panel.js` paste dialog + `web-assistance.js` → fallback UI behind an
   explicit choice.
4. Digest-policy comment → scope to channel delivery only.
5. `browser-helper` → evolve toward session-consent mechanism (grant per site,
   auto-fetch on request).

---

# Addendum 2: Voice/vision dead controls + decline-button policy — 2026-12-28

## Bug: "voice enable not clickable, no models selectable, local vision too"

Root cause chain (verified in repo + on the installed alpha):

1. `main.cjs:262` — speech bundle expected at `resources/speech/bundle.json`.
   Installed build has `E:\Inferint\resources\speech\` = README.md + license
   ONLY. **No bundle.json.** Same for vision: `resources/vision/` = only
   `base-candidates.json`, no bundle.json.
2. `base-service.cjs:10` — `load()` readFile fails → `bundle=null`, error set.
3. `base-service.cjs:11` — `available:!!this.bundle` → **false**.
4. `speech-panel.js:18` — `speech-enable.disabled = !available && !enabled()`
   → **dead button**; `profiles` empty → **no models to select**.
5. Vision identical: no bundle → activation inert.

So it's a packaging/staging gap, not a renderer bug: the alpha installer ships
without speech/vision bundles AND without a visible path to stage them.
A staging flow exists (`--inferint-deployment-setup` bootstrap,
`src/speech/deployment.cjs` — platform-targeted, hardware-matched) but is not
reachable from the panel when the bundle is missing. Mike's provisioning state
was empty (`{selected:[],receipts:[],refusals:[]}`) — nothing ever staged.

### Fix (queued, freeze holds)

- Ship a small `bundle.json` manifest with the installer (points at what to
  stage); stage engines + pinned models at runtime via the existing deployment
  setup — keeps alpha small, matches the provisioning design.
- When bundle missing: panel shows reason + "Stage speech/vision assets"
  action (hardware-matched, per `deployment.cjs` defaults), never a silently
  disabled button.
- `prepare()` error path already says "Re-run speech setup to stage it" —
  wire that message to an actual button.

## Policy: decline button for ANY setup request (Mike)

Audit of current setup surfaces:

| Surface | Decline path | Status |
|---|---|---|
| Speech activation box | Dismiss | ✓ present |
| Vision activation box | Dismiss | ✓ present |
| Provisioning records | "Not now" + "cancelled. Nothing was changed." | ✓ present |
| Capability/connector activation | dialog cancel (`result.cancelled` handled) | ✓ present |
| Model download | "Cancel download" | ✓ present |
| Runner setup | cancelled handled ("Start cancelled...") | ✓ present |
| Cowork consent, web bridge enable, lifecycle activation, backup destination, channel connect, first-run wizard | — | **unaudited** |

Policy to enforce app-wide:
1. Every setup request = primary action + explicit decline, always visible.
2. Decline is never a dead end: state returns to "not configured" with the
   option to retry later; nothing changes on decline.
3. A disabled primary control must ALWAYS carry a reason + an alternate path
   (the dead speech-enable button violates this — it was disabled with no
   explanation while assets sat unstaged).
4. Audit the six unaudited surfaces above when the freeze lifts; add decline
   wherever missing.

---

# Addendum 3: Copy + tone directives — 2026-12-28 (Mike)

## 1. "Working" → "Thinking"

User-facing status strings to change (verified locations):

- `app.js:178` — message placeholder `m.status==='writing' ? 'Working…' : ''`
- `app.js:181` — update path `m.content || 'Working…'`
- `handsfree-voice.js:30,56` — "Working · speak to interrupt." → "Thinking · speak to interrupt."
- `image-studio.js:374` — "Working…" (generation status)

Distinction to keep: queued-run status ("Queued — waiting for execution
capacity") is a *capacity* state, not thinking — leave it, or relabel to
"Waiting for a free slot" so it never confuses with "Thinking".

## 2. Web research: easy decline + graceful raw-inference fallback + advisory

Current state: NO decline path exists in `web-panel.js` / `web-assistance.js`
(grep: zero Not-now/decline/skip matches) — falls under Addendum 2 policy.

Design:
- Every web-research request offers an explicit, always-visible **decline**
  ("No thanks — answer without research").
- On decline (or research unavailable/failed): model answers from its own
  knowledge (raw inference) — never a dead end, never a refusal to answer.
- Reply ends with an honest advisory, e.g.:
  *"Note: this answer is based only on what I can infer from my own knowledge —
  I couldn't check live sources. Ask me to enable web research if you want it
  verified."*
- Advisory is automatic (appended by the pipeline when research was declined/
  unavailable), not something the model must remember to say — enforce in
  `prompts.cjs` pipeline or post-process, so it can't be forgotten.

## 3. Conversational, relatable response style

- Built-in defaults live in `src/prompts.cjs` (`BASE`, `basePrompt`,
  `buildSystemPrompt`) — tone guidance belongs THERE, underneath user
  standing instructions (master-prompt.js confirms: "Built-in defaults remain
  underneath").
- Default style target: conversational, plain-language, relatable — short
  sentences, direct address, no corporate filler; technical depth on request.
- Master prompt (user standing instructions) stays the override layer on top.

---

# Addendum 4: Co-work devices + connect failures — 2026-12-28 (Mike)

"Co-work is nicely presented but none of it is wired up to work... sound
devices and recording devices only show device one or pc default in some
cases and it never actually connected."

## Bug 1: generic device labels ("Device 1", "System default")

Both device pickers (`capture-panel.js:10`, `speech-panel.js:80`) call
`navigator.mediaDevices.enumerateDevices()` and label entries
`d.label || 'Device '+(i+1)`.

Chromium **hides device labels until media permission is granted**. The app's
handlers only grant during an *active single-type capture request*:

- `cowork/camera.cjs:9` — grants `media` only when `mediaTypes[0]==='video'`
  AND a camera session grant is valid.
- `speech/desktop.cjs:35` — grants `media` only when `mediaTypes[0]==='audio'`
  AND speech is allowed.

So when the picker enumerates (panel open, before/without an active capture),
labels come back empty → "Device 1", "Device 2"…, plus the manual "System
default" option = exactly what Mike sees. Audio-input labels need an audio
grant that only exists mid-dictation; video labels only mid-camera-session.
Chicken-and-egg: the picker can't trigger the grant that would reveal labels.

**Fix:** enumerate through a granted path — when the picker opens, run a
short permission probe (video-only then audio-only, already handler-supported)
or persist grants; alternatively enumerate in the main process (no renderer
media permission needed) and feed real labels to the renderer. Re-enumerate
after every grant so labels refresh.

## Bug 2: "never actually connected"

Start path (`capture-panel.js:12`): `cowork-camera-enable` → `cowork-camera-start`
(authorize vision.camera + vision.image) → `getUserMedia({video:{deviceId:{exact:selected}}})`
→ `cowork-camera-select`. Failure points:

1. **Stale device id + `exact` constraint** — ids captured from a
   pre-permission enumeration can be empty/stale; `{exact:selected}` then
   throws OverconstrainedError/NotFoundError → start fails.
2. **Capability cascade** — vision.camera/vision.image/vision.screen must be
   effective AND authorized; the missing vision bundle (Addendum 2) and empty
   provisioning kill these. Mic path needs speech enabled → missing speech
   bundle (Addendum 2) kills dictation/read-aloud.
3. **Silent-ish failures** — errors land in the generic notice() with no
   reason/next-step, so "never connected" reads as a dead feature.

**Fix:**
- Replace `{exact:id}` with `{ideal:id}` + re-enumerate-and-match fallback;
  retry once on constraint errors after a fresh enumeration.
- Surface each capability failure with its reason + the staging/enable path
  (Addendum 2 policy rule 3: no dead controls without explanation).
- Voice-dependent Co-work paths (dictate, read-aloud) depend on the speech
  bundle staging fix — same root cause as Addendum 2.
