# Expanded User Setup Journey — Design Spec

Status: design landed — P1 journey scaffold implemented 2026-12-26. Grounded in a read-only audit of Inferint 0.54.4 and the
Hermes Agent persistence/briefing setup on this box (2026-12-26).

**Guiding principle:** open-ended tasks are presented as orientation tours — *here's the page
this lives in, and here's what you need to do to get good use out of it* — not as rigid setup
wizards.

## 1. Goal

Split Inferint setup into two tiers so a basic user gets basic stuff immediately, and
anything "beyond a new user" is reached through an explicit **Advanced** entry that opens a
walkthrough, UI-driven setup for everything else.

- **Tier 1 — Install journey (basic):** zero → connected → chatting with baseline tools.
- **Tier 2 — Expanded setup (advanced):** a guided, step-tracked journey covering everything
  not in the install journey.

Two headline expanded capabilities (per product direction):

1. **Always-on persistence pipeline** — a quick, easy enable of a Hermes-style always-on
   stack (boot auto-start + stable model port + independent watchdog). **Not a walkthrough:**
   a single low-friction action with sensible defaults; the user never hand-edits systemd or
   cron.
2. **Deep research pipelines** — scheduled research runs that *turn out information
   outcomes* (cited briefing/report artifacts delivered to a channel or file), modeled on
   the Hermes daily-briefing pipeline.

## 2. Tier 1 — Install journey (keep, tighten)

Current state (verified): `src/renderer/index.html` `#onboarding` ("First-time setup") with
three paths, driven by `showSetup()` in `src/renderer/app.js`:

- **Local:** hardware-fit suggestion (`setup-hardware-fit`) → optional guided llama.cpp
  install (`setup-install-runtime`, phased progress) → GGUF picker (`pick-runner-model`,
  `setup-model-list`) → shared runner-profile editor dialog → start → auto-rediscover.
- **Existing server:** bounded 128-endpoint loopback scan (`discover`, 15s retry) → candidate
  review → `approve-environment`.
- **Remote:** HTTPS form, key stored in OS protected storage → `connect` → `approveRemote`.

After approval the workspace unlocks and the user picks a model and chats. This is the basic
tier. Keep it; add:

- A clear **"You're set up"** completion state.
- A pointer from completion into the Advanced journey (below), so the two tiers connect.
- Baseline tools available immediately after connect: chat, web research, lexical memory,
  speech, vision.

## 3. Tier 2 — Expanded setup journey (new)

**Entry:** the existing `advancedMode` gate (`Show advanced settings`, IPC `advanced-mode`)
becomes the **Advanced** entry to a *journey dashboard* instead of dropping the user into
cold panels.

**Journey model:** an ordered list of capability walkthroughs. Each walkthrough is an
**orientation tour**, not a setup wizard. It follows a fixed shape:

> **here's the page this lives in** (take the user there / highlight it) → **here's what you
> need to do to get good use out of it** (plain-language usage guidance, plus any minimal
> one-time setup the feature needs before it's useful).

Light progress is kept (which tours the user has seen) so they can resume. The goal is
orientation + enablement — the user leaves knowing where the feature lives and how to use it
well.

Reuse the existing help layer for the plain-language copy: `ui-help.js`, `setting-help.js`,
`setting-tooltips.js`, `ui-tooltips.js`.

The persistence pipeline is a **quick enable** — one tap with sensible defaults, not a
walkthrough (see §4). The remaining capability groups are step-tracked walkthroughs.

**Quick enable:**
- Always-on persistence pipeline *(headline)*

**Walkthrough groups (ordered by value):**
1. Deep research pipeline *(headline)*
2. Managed runners / advanced model control
3. Semantic memory (embeddings)
4. Automations / scheduled work
5. Channels / remote access
6. Projects / autonomous coding
7. Avatars / sprites
8. Backup / recovery / deployment

## 4. Always-on persistence pipeline — quick enable (Hermes model)

**Reference (verified on this box).** Hermes persists as three independent layers:

- **Boot layer:** systemd *user* units with `Linger=yes` autostart at boot without login
  (e.g. `hermes-gateway.service`, `Restart=always`, `RestartSec=5`).
- **Model layer:** the lifeline LLM runs behind a **stable port alias** `127.0.0.1:8084`;
  client config points at the alias, so swapping the engine (loom vs llama.cpp) is a zero
  client-config change. One engine enabled, the other staged as fallback.
- **Recovery layer:** two *independent* 30s watchdog timers, deliberately decoupled from the
  model and from the harness:
  - system `tessera-qwen-watchdog` — deep health probe (model list **and** a real 1-token
    completion, to catch hung-but-listening engines), 4-consecutive-fail threshold, post-start
    grace, free-VRAM gate before restart, maintenance-marker gate, rate-limited alert.
  - user `hermes-watchdog` — restarts the gateway if down + notifies.

**Inferint's quick-enable version.** A single "Make always-on" action with sensible defaults
(stable localhost port alias, auto-start on, watchdog on) provisions, per platform:

- **Linux:** a systemd *user* unit (or system unit with scoped sudo) with
  `Restart=always`/`on-failure`, plus `loginctl enable-linger` so it autostarts at boot.
- **Windows:** a Task Scheduler / startup entry (and optional service wrapper) with the same
  restart policy.

**Watchdog (provisioned, not hand-written):** a periodic scheduler runs a **deep** health
probe (model list + a real 1-token completion), auto-restarts after N consecutive failures,
checks a resource gate (free VRAM/RAM) before restarting, honors a maintenance marker, and
emits a rate-limited alert on failure. Manual "check now" trigger exposed.

Everything is **verified** — Inferint runs the probe/test to confirm the pipeline is actually
up before reporting success. No manual systemd/cron editing at any point.

## 5. Walkthrough 2 — Deep research pipeline (Hermes briefing model)

**Reference (verified).** Hermes daily briefing = gateway-internal cron jobs
(`b0a5fd3e881f` "Daily AI Agent Research Report" `45 2 * * *`; `6a53f23ef678` "Daily Local AI
Research Report" `30 2 * * *`) that:

- do web research (with a web-access gate + retry, and a loud "SKIPPED" advisory rather than
  fabricating when the web is down),
- produce **report artifacts** (`latest.md` canonical body + `report.pdf`, with citations and
  a two-independent-source requirement),
- deliver to a Discord channel (PDF-only: headline + `MEDIA:` path),
- **dedup** against the previous day (`report-dedup.py` forbids reused headlines/URLs;
  continuing stories must be labeled),
- **archive** dated, frontmatter-tagged notes into a vault.

**Inferint's version.** Same walkthrough shape — **where research pipelines live** (the
automations / scheduled-work area) and **what to do to get good use out of them**. That means
standing up a pipeline (on the existing automations/scheduler runtime + web-research
capability) that:

- runs on schedule → deep research → produces a report artifact (markdown + optional PDF, with
  citations + source attribution),
- delivers to the chosen target,
- dedups against the previous run (forbid reused headlines/URLs; label continuing stories),
- archives a dated note.

Guided and verified with a test run before activation. No manual cron wiring.

## 6. Reuse (do not rebuild)

- Onboarding shell (`#onboarding`), hardware-fit + discovery IPCs.
- `advancedMode` gate as the Advanced entry.
- Help system: `ui-help.js`, `setting-help.js`, `setting-tooltips.js`, `ui-tooltips.js`.
- Persistence: `state.json` (atomic, revisioned) + `runtime/runtime.sqlite` (jobs with
  receipts, queue/execution/automation records) + OS-keystore credentials.
- Automations runtime (scheduled work) as the engine for the research pipeline.

## 7. Gaps to build

- Step tracking + progress/state persistence across setup steps (resume-able journey).
- Post-connection guided tour (the journey dashboard) — currently advanced features are
  reachable only by toggling advanced mode and opening panels cold.
- Capability provisioning beyond llama.cpp+GGUF (the persistence + research pipelines).
- OS-level service/watchdog provisioning (per-platform: systemd+linger vs Task Scheduler).

## 8. Implementation phases

- **P1 — Journey scaffold:** dashboard, step tracking, progress persistence, Advanced entry.
- **P2 — Persistence quick-enable:** one-tap provisioning of model service + auto-start +
  watchdog, per-platform, with verification.
- **P3 — Deep research pipeline walkthrough:** scheduled research → report artifact →
  deliver/dedup/archive, with a test run. *(Slices 1-3 landed 2026-12-26: completed
  report fires archive as dated, frontmatter-tagged markdown notes + a canonical
  `latest.md` under the runtime root (`src/automations/report-artifact.cjs`);
  continuing stories are dedup-labelled via `continues-urls`/`continues-headings`
  (`src/automations/report-dedup.cjs`); and a completed report can be routed to a
  reviewed delivery channel — that one channel only, never fanned out — via an
  optional `delivery: {channelId}` on the report definition, delivered best-effort
  through the channel seam with the object-form `{text, subject}` payload (email
  verified as a valid target end-to-end). All additive; none affect fire settlement.
  Completed reports also produce a best-effort PDF sibling (`src/automations/report-pdf.cjs`,
  a dependency-free base-14 writer validated by pdfjs-dist round-trip; the markdown
  note stays canonical). The pre-activation test run remains.)*
- **P4 — Remaining capability walkthroughs:** runners, semantic memory, automations, channels,
  projects, sprites, backup/recovery.