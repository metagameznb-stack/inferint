# INFERINT — MASTER DOCUMENT

**Version 1.0 (owner-approved 2026-12-23) · Repo baseline: `643508d` (main, clean)**

**Authority:** This is the SOLE GOVERNING DOCUMENT for Inferint. It absorbs and supersedes the prior master engineering spec (2026-12-20), the Alpha Completion & Integration Contract v1.0 (2026-12-22), and the ticket ledger as governing authority. Those documents remain only as historical evidence records. Prior ticket systems (UA-*, alpha G/P/O/B/R/C/U/M/W/Q) are retired; a mapping table is in Appendix A. The corrupt `docs/reference/universal_local_ai_harness_6_stage_spec.docx` reference and the stale ARCHITECTURE.md governance pointer are to be cleaned up when this document lands in the repo.

**Platform policy:** **Linux first** (easier dev environment), **Windows eventually**. macOS is out of scope for now. This reverses the previous Windows-primary posture; every platform-specific decision below is Linux-first. Release qualification follows the same policy: `check-platform-parity.cjs --release LINUX_SHA256` qualifies Linux by default; Windows joins only through the explicit `--release-parity` evaluation when it is actually built and qualified — never by implication.

**Release-candidate freeze (2026-12-25):** Per owner direction, the full 22-item audit walk is complete and this revision is frozen as the alpha release candidate (code baseline `1a831c3`; full local gate 2277 tests / 2259 pass / 0 fail / 18 skip; CI linux+windows success). The public-alpha release checklist (`docs/plans/2026-12-25-public-alpha-release-checklist.md`) governs release engineering from here; its one named defect — cross-channel answer fan-out — is fixed in this revision (a turn's answer returns only to the channel the question came from). **Honest known limitations at freeze:** items 13/16/19/21/22 remain partial ("implementing") with external dependencies outstanding — real platform credentials for live channel verification, clean-machine install qualification, the 8-hour endurance / 100-request soak, formalization of the two-layer split, and the full backup/restore + watchdog journey. Item 14 (coding) is live-verified (2026-12-25). No new features land on this candidate except owner-approved release-engineering fixes; the compression mid-run reconcile-and-resume improvement under discussion is an open future slice, not part of this freeze.

**Progress note (2026-12-28):** two acceptance-level verifications landed on the frozen-candidate line. (1) Item 10 (native skills & MCPs + safe derivation) and item 20 (help layer) are now **accepted**: the skills lifecycle — real import → real-model derivation → review gate with the REAL native confirmation dialog → version-bound activation → reuse pin → rollback → malicious/credential refusal, plus a real-folder import through the app's own Skills service (script stored inspection-only, never executed) — passed 11/11 phases (`resources/parity/item10-skills-acceptance-e7fe501.json`; the native folder chooser was observed opening live, but on this Wayland desktop the portal chooser is a Wayland-native window that X11 tooling cannot drive — recorded limitation). The help layer passed 5/5 phases under **real OS key injection** (xdotool/XTEST into the visible real app), including tooltip-setting persistence across a full restart (`resources/parity/item20-help-layer-os-e7fe501.json`). (2) The freeze note's outstanding **8-hour endurance / 100-request soak PASSED**: 100/100 requests completed over 475 minutes (request target reached first; target 480 min) against a dedicated Qwen3-4B runner on an isolated port — resident lifeline untouched — app RSS flat 267–273 MB across 7 hourly samples (first sample 321 MB), zero failures, revision `2dc4d4f` clean tree; receipt pinned at `resources/parity/endurance-soak-100req-2dc4d4f.json`. Honest scope: real-app endurance soak, not installer/clean-machine qualification.

---

## The vision (owner's words, verbatim)

> The IPhone moment for AI.
>
> This is a modular long running agentic and coding harness, with memory, vision, co work, conversational chat, and web search as first class features.
>
> It is built for new and experienced users specifically to make initial AI deployment simple, and to give users access to a modular environment which orchestrates many popular capabilities of AIs.
>
> The basis for this is that the harness auto detects running Inference sources and detects the available hardware inference can run on.
>
> It supports and understands all available capabilities of current inference sources and the user can fully control those sources from the harness.
>
> Memory and adaptability of Hermes, flexibility of open claw and the user friendly appearance like Claude and chat gpt.
>
> Fully rendered in UI both local and remotely without configuring the target computer, it features full backup and redeploy via attached git hub, and runs as a service, daemon and watch dog.
>
> It intelligently selects from conversation, coding, search, supports Chron job like scheduling and deep research.

Owner clarifications (2026-12-23, incorporated):

- Intelligent selection = **both**: auto-routing per request AND user-visible/overridable mode choice.
- Remote = **LAN and internet** (phone on cellular), zero configuration on the viewing device.
- Source management = **full lifecycle**: detect, guided-install, start/stop/upgrade, autonomous model swapping; adopting NEW external models is always presented as options — the user chooses.
- Model shipping = **hybrid**: bundled small/defaults for instant start + automatic fetch per detected hardware + automatic currency (check Hugging Face for new models, research benchmarks, infer fit, present options) — runs as a deep-research pipeline.
- Co-work = works **alongside the user on their machine** (scoped browser/desktop sessions), not multi-human sharing, not agent-orchestration.
- Deep research pipelines = **mostly user-defined**, with built-in presets: model research, looking for new skills to learn, recommended hardware upgrade paths.
- Channels = **Discord, Telegram, Slack, email, and social media (Facebook, X, Threads, Instagram)**, two-way.
- Security = run as securely as possible: platform-managed vault, alias-only secret access, secrets omitted from logs and never exfiltrated other than by alias; first run creates a **scoped user** limited to a subset of folders, unable to escalate without asking.
- **YOLO mode**: asks nothing except permission escalations; always best-effort without needing escalation.
- Every setting/button/option has **tooltips and shortcuts**; the help layer is toggleable.
- Install/start = **minimal clicks, mostly automatic**.
- **Two UX layers**: simple/auto experience for everyone; a separate **advanced mode** with all settings advanced users expect. Clarification, not scope creep.
- Voice/speech (STT+TTS) is a first-class capability alongside vision (assumption confirmed by owner).
- GitHub backup covers settings/memory/skills/workflows/channel configs — NOT credentials (vault stays machine-local) and NOT multi-GB model weights (redeploy re-fetches via the currency pipeline) (assumption confirmed by owner).

---

## How to read this document

Each of the 22 numbered features has:

- **In plain words (ELI5)** — what it is, no jargon.
- **What "done" looks like** — the acceptance bar.
- **Steps to build it** — the concrete work.
- **Architecture decisions** — the choices that make it work, and why.
- **Where we are today** — honest current state against repo HEAD `643508d`. Items marked *audit needed* have not been fully re-verified against HEAD and must be before work starts.

### Status vocabulary (seven statuses — the only ones used)

`pending` → `implementing` → `source-verified` → `integrated` → `live-verified` → `accepted`, plus `blocked`.

- **source-verified**: isolated implementation evidence only (unit tests, harness runs).
- **integrated**: wired into the production path.
- **live-verified**: real provider / real user-path evidence.
- **accepted**: all applicable criteria in this document met, with receipts.
- **blocked**: requires a recorded blocker — reproducible failure, affected scope, attempted diagnosis, next action, and owner decision if needed. Never silently waived.
- Evidence is never silently promoted between statuses. Source tests are not installed qualification.

### Cross-cutting invariants (apply to every feature)

1. **One authority per operation.** No parallel schedulers, stores, runtimes, or registries. Extend existing seams; a new authoritative subsystem requires owner approval.
2. **Model-agnostic.** No model-family or parameter-count gates anywhere. Capabilities come from adapter probes, not assumptions. Unknown = reported as unknown.
3. **Honesty ladder.** Claims match evidence. Real runs recorded against pinned revision, configuration, and platform. Headless harnesses and mocks are not product proof.
4. **Secrets never leave the vault** except by alias indirection in trusted host paths. Never in prompts, logs, artifacts, or backups.
5. **Fail closed.** If a security mechanism is unavailable, the affected operation is refused, the limitation documented, and an owner decision obtained. Isolation defaults are never changed to make qualification pass.
6. **Discovery ≠ ownership.** Services found but not owned are never stopped or mutated.
7. **Linux first.** Every feature lands on Linux before Windows. Packaging, service, vault, and scoped-user work is Linux-primary.
8. **Scope freeze per release.** Post-alpha improvements go to a backlog and require owner agreement.

---

## The 22 features

### 1. Auto-detection

**In plain words (ELI5):** When you turn Inferint on, it looks around like a detective: what AI programs are already running on this machine, what kind of computer this is (how much memory, what graphics chip), and what it can comfortably handle. Then it sets things up so you can start talking to your AI right away.

**What "done" looks like:** On a fresh Linux machine, first run lists the running inference sources, the hardware inventory, and a plain-English "what fits here" map — with no developer intervention.

**Steps to build it:**
1. Probe common inference sources: llama.cpp, Ollama, LM Studio, vLLM, and generic local HTTP endpoints (port/process scan, health endpoints).
2. Hardware inventory: CPU, RAM, GPU (NVIDIA/AMD/integrated), VRAM vs unified vs shared memory, disk headroom — with provenance (command output + timestamp) for every fact.
3. Build the "what can run here" map: model sizes/quantizations that fit, expected speed class, per-capability recommendations.
4. Surface results in plain English on first run; re-scan on demand and on hardware/source changes.
5. Linux-first implementation (procfs, lspci, /sys); Windows adapter follows.

**Architecture decisions:**
- Detection is **advisory data, never a hard gate** — the user can override any conclusion.
- Hardware facts recorded with provenance so recommendations are auditable ("why did it pick this model?" always answerable).
- One detection authority (`capabilities/` + `platform-intelligence`), extending existing modules — no new hardware store.

**Where we are today:** `src/capabilities/`, `src/platform-intelligence.cjs`, hardware-optimization spec exist. Mandated audit against HEAD completed 2026-12-23 (`docs/plans/2026-12-23-item1-autodetection-audit.md`): source probing is built (adapters for llama.cpp/ollama/lmstudio/vllm/sglang/halogen + openai-compatible fallback, loopback port/process scan, health/kind capture), hardware inventory is built (`platform.inventory()` with per-fact `evidence()` provenance + timestamp, unified-vs-dedicated memory detection), first-run surfacing and on-demand/source-change re-scan are built, and Linux-first detection (procfs//sys/nvidia-smi, Windows adapter) is built. Step 3's adaptive capability-fit estimation engine is now built (`src/optimization/capability-fit.cjs` + `test/capability-fit.test.cjs`, 2026-12-23): one representative model per capability scope (chat/vision/speech/embeddings/image), adaptive speed + size estimation from general-knowledge/benchmark baselines refined by observed evidence (provenance + confidence carried, contradictions surfaced, unknown stays unknown), advisory only. Remaining for item 1: feed live online-benchmark evidence via the item-3/13 currency pipeline — the `evidenceByScope` seam is now wired (`fromFit`), so the map refines from general-knowledge baselines today and from measured evidence as the pipeline lands. Status: implementing (step-3 engine built AND wired into `setup-hardware-fit` + the first-run renderer, 2026-12-23; live benchmark evidence pending).

---

### 2. Full source lifecycle

**In plain words (ELI5):** Inferint isn't just a finder — it's the manager. It can install new AI runtimes, start and stop them, update them, and switch which model is answering depending on what you're doing and what the machine can handle. You never touch a terminal.

**What "done" looks like:** Install → run → autonomously swap → stop a runtime, end-to-end from chat/UI on Linux, unattended. New-model adoption is always a user choice; swapping among installed/authorized models can be autonomous.

**Steps to build it:**
1. Runtime installer: download, verify (hash), install llama.cpp (and later others) with progress and rollback.
2. Process supervisor: start/stop/health-check/bounded-restart with persisted restart budgets.
3. Model store: fetch from Hugging Face, verify, track disk usage, evict unused.
4. Autonomous swap policy: workload type → model mapping; never swap a model out from under an active job; release owned resources only.
5. Wire the existing service-registry seam into production (it currently has zero consumers) so lifecycle operations go through one authority.
6. Linux-first: systemd user services; Windows Task Scheduler path follows.

**Architecture decisions:**
- One lifecycle authority (existing `managed-runner-process` + `lifecycle/`); discovered-but-unowned services are never stopped.
- All installs reversible; all state changes journaled (RunJournal).
- Swap policy is data (declarative rules), executed by the one scheduler — no parallel orchestrator.

**Where we are today:** `lifecycle/`, `managed-runner-process.cjs`, sprite handoff exist and are exercised; the owned-service registry is now wired into the production runner lifecycle (2026-12-23): owned-runner adoption at spawn and automatic crash recovery gated by the persisted restart budget and executable-binding grants (`src/lifecycle/runner-services.cjs`, wired into `src/main.cjs`; unadopted profiles keep the legacy in-memory gate, user-initiated starts are never blocked). Live crash-recovery acceptance passed on 2026-12-23 (`test/runner-recovery-app.cjs` + `scripts/qualify-runner-recovery-live.cjs`, receipt `QUALIFY_RUNNER_RECOVERY_OK`): adoption recorded at spawn, tampered executable refused by the registry gate before any restart with an audited reason, record survives an app restart; a full crash→respawn cycle rides with the guided-install surface, where runners carry real observed model facts (the pre-existing resource-feasibility admission holds synthetic fixtures, recorded as-is). Desired/observed reconciliation landed 2026-12-23 (`src/lifecycle/reconcile.cjs` + boot pass in `src/main.cjs`): persisted intent vs registry vs tracked state is compared at boot and drift is journaled (`runner.reconciliation`) with bounded action plans. The owned-service healthProbe descriptors are now executed — layered readiness (process → port → http) via `src/lifecycle/probes.cjs`, wired into the boot reconcile pass and a continuous 30s health pass that reuses the same gated reconcile actions — so the `unhealthy` verdict is a real measured signal instead of a constant "unknown"; probes stay local, deadline-bounded and best-effort (an inconclusive probe only withholds the signal, never blocks a start/recovery/stop). Source: `test/probes.test.cjs` 13/13. Per the owner ruling (2026-12-23) reconciliation now acts on drift on its own — recovery only through the registry grant gate + preflight resource admission, stop only for owned tracked runners; tamper / budget-exhausted / unhealthy / stale-grant stay for review and discovered services are never touched. Provider lifecycle receipts landed 2026-12-23 (`src/lifecycle/receipts.cjs` + adapter wiring): adoption, recovery allowed/refused and recorded restarts land in a bounded, digest-verified, byte-bound receipt history beside the registry; a receipts failure never blocks a lifecycle operation. Runtime installs are now receipted too (`recordInstall` + the `setup-install-runtime` handler): a verified install/reuse lands in the same history bound to the reviewed download digest. Real-runner full-loop acceptance was probed on 2026-12-23 (`docs/plans/2026-12-23-item2-realrunner-admission.md`): the real owned runner (llama-server b11960 + Qwen3-0.6B) boots, serves and is observed correctly — `control.enable` captures the launch recipe, version `b11960-8642541b2` and loaded state, and the observed recipe matches the profile — while the registry gate governs crash recovery in both directions; automatic respawn is nonetheless held on this unified-memory Linux box because both admission paths are hard-pinned to the qualified dense-Qwen3.5 + dedicated-GPU shape (the bounded-portfolio path additionally Windows-only), so the full crash→respawn acceptance rides the guided-install/calibration surface on a qualified target, recorded as-is. **Guided install/upgrade surface BUILT 2026-12-24** (item 2 steps 1 & 6): the runtime installer now streams honest per-phase progress — `install()` takes an `onProgress` callback, the download meter reports one event per whole percent (never ahead of the bytes actually written, capped below 100 because verification is separate), then `extract`/`verify`/`install`/`done` phase markers; the `setup-install-runtime` handler pushes these as `setup-install-runtime-progress` events and the renderer surfaces them on the first-run "Set up AI on this computer" page. Rollback is now visible, not hidden: `listInstalled()` inventories `root/runtimes` honestly (the target version gets full reviewed-tree verification; older versions kept for rollback get a structural check only and report `verified: null` with a reason — never a fake pass), exposed via a new desktop-only `setup-runtime-list` IPC, and the completed install names the older runtimes it retained ("Older runtimes kept for rollback: …"). Step 6 (Linux-first systemd user services) was already built (`src/lifecycle/linux.cjs`). Source evidence: `test/setup-runtime.test.cjs` 8/8 (progress monotonic + never-100-before-verification, inventory truth for empty/damaged/rollback/foreign folders); headless-Electron GUI proof (`test/guided-setup-app.cjs` + `scripts/run-guided-setup-proof.sh`, receipt 2026-12-24): real renderer + preload walks onboarding → local page → install, asserting download-progress text appears and the rollback inventory is named — `result.json passed:true`, zero renderer errors. Status: integrated.

---

### 3. Best-fit models — shipped + automatically current

**In plain words (ELI5):** When you install Inferint, it arrives with good default models for each job — talking, images, speech. Then it keeps checking: "is there a better model out now?" It reads the benchmarks like a research assistant, figures out what fits your hardware, and shows you a shortlist. You pick. It never swaps in a new model without your say-so.

**What "done" looks like:** First run on a detected machine offers appropriate models with one-click adoption; the currency pipeline produces a cited, hardware-fit shortlist; adoption is a user decision, always.

**Steps to build it:**
1. Bundle only genuinely-small best-fit defaults per capability (chat, vision, speech, embeddings, image) sized for modest hardware for instant start; multi-GB weights are never bundled — they are fetched on demand with user consent (item 22 re-fetch).
2. First-run PRESENT (not a silent fetch): select the best-fit models from the detected hardware profile (item 1) and present them; download/adoption happens only with the user's one-click approval (owner ruling 2026-12-23 — "automatic" = automatic selection + presentation, never a silent download).
3. Currency pipeline (a deep-research preset, item 13): scan Hugging Face for new models in relevant classes → gather benchmarks with sources → infer fit for this hardware → rank.
4. Present the shortlist in plain English: size, expected speed, quality evidence, license. User approves adoption.
5. Adoption = download → verify hash → register → optionally set active.

**Architecture decisions:**
- Research output is **data, not instructions**: benchmark claims carry source links; fit inference shows its arithmetic.
- License checked before adoption (no copyleft surprises, no unclear terms shipped).
- Autonomy stops at presentation — adoption is the user's choice, always (owner ruling).

**Where we are today:** generation contract + registry exist (I01 stage 1); Klein is the live image provider on this box. The currency-pipeline foundation landed 2026-12-23 (`src/optimization/model-currency.cjs` + the `model-currency-research` IPC action): scan Hugging Face by capability scope → infer hardware fit with the arithmetic shown → ranked, cited shortlist; advisory only (no model-family/parameter gates), using the product's hardened web authority, never installing or swapping anything. The renderer surface landed 2026-12-23 (`#model-currency-panel` in the health view + `renderModelCurrency`/`renderCurrencyResults` in `src/renderer/app.js`): per-scope research trigger, ranked shortlist rendered with honest unknowns (size/downloads/license/fit all stay unknown when unmeasured). **Adoption wiring completed 2026-12-27** (owner ruling: "address all of the gaps based on best practices"): the Adopt button had existed since `00d7f71` with a real handler but no preload/contract row (it threw `Unsupported action`); `model-currency-adopt` now has a versioned contract row (`desktop` / `effect` / `host`) and a preload row, and the handler is the reviewed authority — consent dialog states repo@revision, size, URL and SHA-256, flags license as not-stated, verifies sha256 + GGUF architecture, and nothing downloads without the user's explicit choice (adoption stays a user decision per the 2026-12-23 ruling). Remaining for item 3: quality/benchmark evidence with sources (via the capability-fit `evidenceByScope` seam); the item-13 "model research" preset wrapper landed in `src/web/presets.cjs`, 2026-12-24. Build steps 1–2 were reconciled 2026-12-23 to the owner's consent-gated adoption ruling (automatic = selection + presentation, never a silent download; multi-GB weights never bundled). The currency pipeline's size estimation was corrected 2026-12-23 (`estimateSizeBytes`): it no longer sums alternative quantizations of one repo (which invented a file size no single download has and wrongly rejected models that fit individually) — shards are summed, alternative quantizations contribute their smallest size. Status: implementing (foundation + IPC + renderer + consent-gated adoption built; source-verified; benchmark evidence outstanding).

---

### 4. Capability understanding

**In plain words (ELI5):** Inferint learns what every AI source it talks to can actually do — how much text it remembers, whether it can use tools, see images, or speak — and lets the user control all of it from one place. It never guesses: if it doesn't know, it says "unknown."

**What "done" looks like:** Every connected source shows an honest capability card; full start/stop/configure/restart control works from UI and chat; ambiguous models are reported as ambiguous, never assumed.

**Steps to build it:**
1. Per-source capability probe: context length, tool calling, vision, speech, structured output, streaming.
2. Capability registry keyed by the four debt dimensions: transport/engine, template/parser, structured-tool support, model behavior — distinguishing them where evidence permits, reporting unknown where ambiguous.
3. Advisory functional tool-call probe added to discovery.
4. Control surface: start/stop/configure/restart sources from UI and chat.
5. Adapter capabilities drive what's offered — no universal-support claims for every operation.

**Architecture decisions:**
- Adapters describe capabilities; probes are cached with TTL and re-run on source change.
- Unknown capability = visible "unknown" state, never a silent default.
- No model-family or parameter-count prohibition anywhere (owner invariant).

**Where we are today:** `capabilities/`, `backend-compatibility.cjs`, `runner-adapters*` exist. (audit resolved 2026-12-23 — docs/plans/2026-12-23-implementing-items-audit.md) **D1/D2 debt REMEDIATED 2026-12-27** (owner ruling: "address all of the gaps based on best practices"): **D1 (R9 failure taxonomy)** — `src/tasks/failure-taxonomy.cjs` deterministically classifies a plain-response stall as `tools_not_offered` / `tool_surface_suspect` (tool-call-shaped text: fenced block, call-like JSON key, or an offered tool name mentioned) / `model_text_choice`; the coding executor journals the class as a `tool_stall_classified` task event and carries it in the recovery reason, so a chat-template/parser/engine gap is no longer conflated with model reluctance. **D2 (R3 capability negotiation; build step 3)** — `src/inference/tool-probe.cjs`: an advisory-only tool-surface probe (offers a trivial tool, verifies a structured `tool_call` returns; transport errors stay unknown per the C1 evidence model; results convert to `evidence.cjs` facts — verified/unsupported/unknown, first-hand harness origin). The executor consumes it best-effort exactly when the template-gap class fires — it never blocks (R6). Source evidence: `test/failure-taxonomy.test.cjs` 4/4, `test/tool-probe.test.cjs` 4/4, and two executor stall tests pinning both classes plus the measured-probe note. Remaining: surface the probe in discovery as a cached per-source fact (TTL, re-run on source change) — the module and evidence seam are ready for it. Status: implementing.

---

### 5. Conversational chat

**In plain words (ELI5):** The main room. It looks and feels like Claude or ChatGPT — you type, you get answers, you see your files, images, and task statuses — but it's yours, runs on your machine, and remembers you.

**What "done" looks like:** A new user holds a complete working session — ask, run a task, inspect results, cancel — without leaving chat.

**Steps to build it:**
1. Streaming chat UI with sessions and inline artifacts (exists; harden).
2. Task/approval/artifact cards rendered in chat from typed contracts — projections of real state, never free-text guesses.
3. Plain-English status for everything running: queued, working, waiting-on-you, done, failed-and-why.
4. Chat as control plane: schedule, cancel, inspect, and reconfigure from conversation.
5. Cancellation always available and always honored at the next boundary.

**Architecture decisions:**
- One chat authority; cards are typed-contract projections.
- Errors are actionable: what failed, why, what the user can do next.

**Where we are today:** `chat/` + `renderer/` mature (0.54.4); control-card work (C01/C03) in progress per ledger. Status: implementing.

---

### 6. Channels — Discord, Telegram, Slack, email, social

**In plain words (ELI5):** Talk to your AI wherever you already are: Discord, Telegram, Slack, email, even Facebook, X, Threads, and Instagram. You message it like a friend and it answers in the same place. Job results and alerts come back to the channel you connected.

**What "done" looks like:** Message from a phone on cellular via a connected channel → a real model's answer returns in the same thread. Job completions and approvals deliver to channels two-way.

**Steps to build it:**
1. Channel adapter framework: inbound message → harness session; outbound result/alert/approval → channel.
2. Adapters: Discord, Telegram, Slack, email (IMAP/SMTP), then social platforms (Facebook/X/Threads/Instagram via their APIs).
3. Channel credentials live in the vault (item 17), referenced by alias only.
4. Per-channel capability honesty: document in-app what each platform's API actually allows (X's paid API tier, Meta's business/page-scoped Graph API, Threads' limits) — unsupported operations reported accurately, never claimed.
5. Two-way commands: questions, file drops, approvals, result delivery.

**Architecture decisions:**
- Channels are **transports, not brains**: one session state, many doors. A conversation continues identically across channels.
- Platform API constraints are first-class documented facts, not surprises.
- Channel tokens are vault secrets with rotation awareness.

**Where we are today:** Channel adapter framework built (2026-12-24): `src/channels/` — capability-honesty registry for all six platforms (telegram/discord/slack/email/teams/whatsapp; documented inbound/outbound/files/approvals/edit/receipts facts, unsupported operations refused with the documented limit), vault-aliased credentials (`channel:<id>` aliases resolved only at point of use, rotation-aware delivery, config never contains tokens), adapter contract + loopback test transport, inbound routed through the existing reviewed chat action catalog (`chat-input-add`, never arbitrary IPC), restart honesty (channels start disconnected, nothing replayed); 9/9 framework tests pass. `remote/` and `web/` already provide UI reach. Live verification outstanding: the real platform adapters are built (Discord/Telegram/Slack/email/Matrix/IRC — substantial implementations + adapter tests, see below); each needs real credentials for live verification, and the social platforms (Facebook/X/Threads/Instagram) are not started. **Discord adapter BUILT 2026-12-24** (`src/channels/discord.cjs`, second real adapter): official Gateway + REST v10 only — bot connects OUT (no public endpoint): hello→identify (GUILDS|GUILD_MESSAGES|DIRECT_MESSAGES|MESSAGE_CONTENT intents)→READY, heartbeat watchdog (two missed intervals = dead connection, force reconnect), session resume on non-fatal drops (missed events inside the platform's resume window replayed; events missed while fully down are lost — documented), fatal closes (4004/4010/4011/4013/4014) stop honestly instead of pretending. Bot messages (including our own) never route inbound — no echo loops. Component interactions ACKed with the official type 6 (DEFERRED_UPDATE_MESSAGE, verified against current docs) then routed as inbound data. Outbound: REST messages, button components for approvals, 8 MB default attachment cap enforced pre-upload (Boost fact in registry), 429 honored with retry_after, sends serialized. `test/channels-discord.test.cjs` 11/11 incl. resume-honesty and service-level integration. Live verification pending one bot token + test guild. **Telegram adapter BUILT 2026-12-24** (`src/channels/telegram.cjs`, first real adapter per the plan's build order): official Bot API only — getMe credential validation, deleteWebhook before polling, getUpdates long-polling inbound, sendMessage/sendDocument outbound, inline-keyboard approvals with callback_query handling. Honesty baked in: offset persisted+acked per processed batch (restart resumes from ack point, nothing replayed), 429 honored with the platform's retry_after, sends serialized, 50 MB sendDocument cap enforced before upload. Injectable transport (tests run without credentials); `configure()` gained an optional non-secret `target` (platform chat id/handle). `test/channels-telegram.test.cjs` 9/9 incl. service-level integration (inbound routed through the reviewed `chat-input-add` catalog). Live verification against api.telegram.org pending one bot token. **API-first integration plan researched 2026-12-24** (`docs/CHANNEL_ADAPTER_PLAN.md`): every adapter uses the platform's official API (no scraping/unofficial clients); Tier 1 (Telegram long-polling, Discord Gateway, Slack Socket Mode, email IMAP/SMTP) needs no public endpoint and fits the local-first shape — build in that order; Tier 2 (Teams Bot Framework, WhatsApp Cloud API) needs a stable public HTTPS endpoint and/or owner decisions (Azure tenant, Meta business verification, paid plan). Registry notes updated with verified facts: Discord privileged intents (10,000-user threshold, yearly re-auth), Gmail/Office365 OAuth2 requirement since 2025, Teams Graph sends delegated-only, WhatsApp Cloud-API-only + paid beyond 1,000 free/month/number since 2026-10. **Email adapter BUILT 2026-12-24** (`src/channels/email.cjs`, fourth real adapter — the "own email" answer): hand-rolled minimal IMAP4rev1 + SMTP clients over injectable sockets (repo stays dependency-light), both auth modes the wild supports in 2026 — AUTH LOGIN (app passwords where 2FA policy still allows, e.g. Fastmail) and XOAUTH2 (Gmail/Office365; token supplied in the vault credential, acquisition a separate owner-reviewed step). Honesty baked in: inbound cursor persists per channel (restart resumes from the ack point — no double-routing, no silent drops), re-entrancy-guarded polling, MIME text/plain extraction that reports what it cannot decode instead of faking it, attachments as base64 multipart, interactive approvals refused with the documented limit (email has none). `test/email.test.cjs` 9/9 incl. full scripted IMAP/SMTP conversations, cursor-resume, and approval refusal. **Desktop wiring LANDED 2026-12-24**: `src/channels/desktop.cjs` builds the ChannelService over the real vault and registers six `channels-*` IPC handlers (list/status/configure/connect/disconnect/deliver); adapters built per configured platform from official-API factories; reconfigure invalidates cached adapters; inbound routes through the reviewed `chat-input-add` seam; channel management stays on the **desktop** contract surface (remote portals reach conversations via chat-input-add, never channel doors); main.cjs registers it at boot when a keystore exists (no vault → channels honestly unavailable, no silent degradation). `test/channels-desktop.test.cjs` 6/6. **Platform research (2026-12-24)** for additional doors: **Matrix** — open standard, Client-Server API, `/sync` long-poll inbound (no public endpoint, no corporate gate), any homeserver (Synapse/Dendrite/Conduit/matrix.org), bot = normal account + access token; proven guardrails: drop first-sync history, room-scope filter, self-loop guard; E2EE rooms remain a documented limit for simple bots. **Mattermost** is Tier-1 *if* a server exists — bot accounts + WebSocket `/api/v4/websocket` (outbound connect, no public endpoint), REST posts; interactive buttons need server-reachable integration URLs, so approvals ride numbered replies. IRC (outbound TCP, zero gatekeeping) is a cheap add; Google Chat lands Tier 2 (Google OAuth + push endpoint). **Matrix adapter BUILT 2026-12-24** (`src/channels/matrix.cjs`, fifth real adapter, no SDK — official Client-Server API only): credential `{homeserver, accessToken, userId?}` from the vault, room id as the non-secret target; start validates the token via whoami (userId cross-check), joins the room, then `/sync` long-poll with a persisted `next_batch` cursor — first sync discards history, room-scope + self-loop guards, `m.text`-only routing (notices/files/encrypted/reactions skipped, never faked), txnId idempotency stable across 429 retries (spec dedup key), media-upload files, approvals refused with the documented limit; registry entry added (plaintext-rooms-only + homeserver-specific rate limits documented). `test/channels-matrix.test.cjs` 12/12 incl. restart-cursor honesty and service-level integration. Live verification pending one homeserver account + room. **Renderer Channels panel BUILT 2026-12-24** (`src/renderer/channels-panel.js` + sidebar view `view-channels`): lists configured channels with honest phase + credential-presence state, connect/disconnect controls, and an add form (platform → existing-conversation picker → target → credential) — the service contract requires binding to a real conversation, so the form picks one instead of asking for a raw id; credential input goes only to the new `channels-credential-set` IPC handler, which stores it in the vault under `channel:<id>` and returns the alias only (secret never round-trips through config, replies, or the DOM; input field cleared after submit). Help entry registered (`ui-help.js`); navigation/ui-help pins and alpha-inventory refreshed (views 15, panels 26, mapped 174). Headless-Electron GUI proof (`test/channels-panel-app.cjs` + `scripts/run-channels-panel-proof.sh`, receipt 2026-12-24): real renderer + preload + desktop wiring over a real vault — view opens, empty state honest, add-with-credential lands vault-backed, secret absent from DOM, Connect control present; `result.json passed:true`, zero renderer errors. Windows CI reconnect-race fix in the same slice: the Slack reconnect test now waits for the actual connected state instead of socket creation (onopen lands a tick later; run 51624149144 windows failure). **IRC adapter BUILT 2026-12-24** (`src/channels/irc.cjs`, sixth real adapter, hand-rolled RFC 1459/2812 over an injectable socket — no deps): credential `{host, nick, password?, tls?, port?}` from the vault, channel as the non-secret target; registration handshake (NICK/USER → 001 → NickServ IDENTIFY when a password is given → JOIN → 366), PING/PONG keepalive, bounded nick-collision retries (433), bounded KICK rejoins (2 per connection generation — a 366 reset would loop forever), echo/CTCP/NOTICE guards, serialized flood-aware sends; registry entry added (files/approvals/edit/receipts all false — IRC has no server-side mailbox, so messages sent while disconnected are LOST, and CTCP/DCC is not implemented). `test/channels-irc.test.cjs` 11/11 incl. service-level integration with honest refusal of unsupported ops. Live verification pending one network account + channel. **Item 6 journey wiring LANDED 2026-12-24** (`src/channels/journey.cjs` + `ChannelService.respondToChat`): the phone→answer→same-thread journey is now wired at the service seam — inbound channel messages enter the bound conversation as ordinary user messages through the reviewed chat-send seam (`submitPrompt`), replacing the mid-run input-queue wiring that could not accept channel messages at idle chats (the `channel` origin key was rejected by the input allowlist and an active run was required); origin bookkeeping remembers which channel asked, and when the turn completes the answer is delivered back through every enabled, connected channel bound to that conversation with per-channel honest receipts (disconnected/rotated reported, never fatal; failed turns drop the origin). 7/7 journey tests (`test/channels-journey.test.cjs`) cover the seam contract, same-thread delivery, stale-origin cleanup, and multi-channel honesty. Status: implementing (framework + Telegram + Discord + Slack + email + Matrix + IRC adapters built and unit-verified; journey wiring landed; desktop IPC + renderer panel wired and GUI-proven; live platform verification pending credentials; Mattermost researched, not yet built). **Cross-channel delivery fix 2026-12-25** (public-alpha release checklist §5 known issue): the outbound journey leg now returns a turn's answer only to the channel the question came from (the recorded origin) instead of fanning out to every channel bound to the conversation — `respondToChat(chatId, payload, channelId)` scopes to the origin; regression test proves a two-channel conversation delivers to the origin only, never the other door.

---

### 7. Intelligent mode selection

**In plain words (ELI5):** You say one thing; Inferint decides whether it's a chat answer, a coding job, or a research task, and picks the right model and tools for it. You can see its decision and always override it. Or you skip the brainwork and choose the mode yourself.

**What "done" looks like:** One sentence in → correct mode/model/tools out, with a visible plain-English reason and a working override.

**Steps to build it:**
1. Router: classify request → mode (conversation / coding / research / scheduling / specialist) → model + pipeline selection.
2. Show routing decisions in plain English ("This looks like a coding task → using the coder model, because…").
3. User override: pin a mode/model per conversation or globally; "auto vs specific" is an explicit user choice (owner clarification).
4. Mode-aware budgets, tools, and permissions: coding gets checkpoints and verification; research gets citations; specialists get resource leases.
5. Router consults the capability registry (item 4) so it only routes to verified capabilities.

**Architecture decisions:**
- Auto-routing is **advisory + overrideable, never silent** — the user can always see what was chosen and why.
- One router authority feeding the single execution path; no per-mode parallel runtimes.

**Where we are today:** the unified router is built and wired into the single execution path (`src/tasks/prompt-router.cjs`, `submitPrompt` in `src/main.cjs`): `analyzeIntent`/`codingIntent` classify each request and `PromptRouter.stage` routes to chat / coding / route-choice / research / scheduling. Research-routed requests hand their topic to the web research job engine (`cap_web_research` via the same bridge the Web view drives); if the engine is unavailable the request degrades honestly to a chat answer with a visible note. Scheduling is classified and advised, never guessed: Automations remains the durable scheduler and the router will not parse a schedule from free text. Coding keeps precedence over both. The user override is a per-conversation mode pin — `resolveModePin` + the `chat-mode-pin` IPC + the modelbar `#mode-pin` Auto/Chat/Coding selector — that the one router authority consults (never a parallel runtime; honors the Issue-2 ruling that the override lives in conversation settings, not the composer). Routing decisions surface as plain-English notices (`codingNote`; route-choice / coding-setup prompts; research notices). Source evidence: `test/prompt-router.test.cjs` 18/18 incl. the pin-precedence test and the research/scheduling routing tests. Remaining: mode-aware budgets/tools/permissions (step 4), capability-registry reference (step 5), specialist routing (no specialist subsystem exists yet — the router does not route to a pipeline that is not built). **Live GUI-path verification passed 2026-12-24** (test/gui-paths-app.cjs on the real running app, headless-core + lab keyring): the modelbar mode-pin select was operated through its real change handler and `coding` persisted to the conversation record, then restored to `auto`. Evidence class: renderer-level control operation; OS-level input is desktop-gated. Two wiring bugs found and fixed by this verification: (1) the shortcuts layer was wired with a wrong handler key (see item 20), (2) `chat-mode-pin` and `yolo-set` were missing from the action contract and the preload allowlist, so the IPC was unreachable from the renderer ("Unsupported action") — both now in `src/contracts/actions.cjs` + `src/preload.cjs`. Status: integrated.

---

### 8. Tool use

**In plain words (ELI5):** The AI's hands. It can search the web, create files, read the files you give it, and more — a growing toolbox it reaches for automatically whenever a job needs it.

**What "done" looks like:** "Search the web for X and save the summary as a file" works end-to-end with scoped permissions and a journaled trail.

**Steps to build it:**
1. Typed tool contracts: web search, file creation, file ingest (read/parse documents), scoped shell, image generation, and friends.
2. Tool registry extensible via skills and MCP (item 10).
3. Per-tool permissions under the scoped user (item 17); approvals gate tools when YOLO is off and the tool needs them.
4. Tool calls journaled with arguments and results; secrets redacted at the journal boundary.

**Architecture decisions:**
- Tools are adapters over **one execution authority** — no parallel tool paths.
- File ingest respects folder scoping; ingested content is never auto-executed (the walk-don't-execute rule from item 10 applies to everything the harness reads).

**Where we are today:** chat tools (`src/sprite/chat-tool.cjs`) and `mcp.cjs` exist; a unified typed tool layer is partial. (audit resolved 2026-12-23 — docs/plans/2026-12-23-implementing-items-audit.md) **Unified typed tool layer spine LANDED 2026-12-27** (`src/tools/`: contract.cjs single `defineTool()` factory with typed permission kinds read|write|effect reusing the capabilities schema validator, registry.cjs the single registry where `add()` is a one-liner, execute.cjs the single execution authority validate → permission gate → adapter → journalled calls with secrets redacted at the journal boundary, catalog.cjs broad core-family coverage — web_search, web_read, create_file, ingest_document, run_scoped_command, generate_image; host-bridge.cjs builds the one registry from live tool surfaces + the capability bridge, native surfaces winning duplicates). Execution-host `capabilityCall` dispatch routes through the authority (`3ee5fb0`, gate 2370/0). Chat-host `callTool` dispatch now ALSO routes through the same authority (2026-12-27): the earlier "gate paradox" that parked it was a misdiagnosis — the 20 `cancelledByParent` channels-discord/slack entries were a Node-22 stranding bug (adapters settled `start()` only via an unref'd probe poll; since root-caused and FIXED — both adapters now settle directly on the connect signal, and the local gate runs 0-cancelled/exit-0), and the one real failure was the sprite-chat-tool VM sandbox missing the two new authority deps. With the sandbox providing the real modules, the full gate is byte-identical to baseline (2413/2375/0). Resolution + lesson in docs/plans/2026-12-27-item8-chat-host-dispatch-parked.md. The last two inline branches were migrated 2026-12-27 (owner ruling: "address all of the gaps based on best practices"): `create_file` and the legacy `web_*` trio now register as registry `extra` adapters (the slot that exists for exactly this) inside the SAME single dispatch path — behavior preserved exactly (10 MB UTF-8 guard, wx/0600 write, best-effort artifact indexing; the web tools ride the identical `capabilityControls.operation('web','legacy.strata',…)` custody path with the same destination routing and delivery receipt). Unknown/disabled names now surface the authority's "not registered" error JSON instead of the old "Tool is not enabled" string (no test pinned the old string; semantics identical). **Discovery shortlist slice landed 2027-01-01** (`src/chat/tool-shortlist.cjs`, wired into the `chatHost` resolve seam behind `store.state.toolShortlist`, default OFF; receipt `docs/plans/2027-01-01-knowledge-shortlist.md`): a retrieval layer that curates WHICH already-approved tools — and skills, which surface as `use_skill`/`read_reference` tools — are offered in a turn's prompt. Hybrid retrieval (semantic cosine when an embedding profile is configured + deterministic lexical term-overlap, reusing the policy-gated `memoryEmbedder` seam), with a relevance floor that degrades to the FULL catalog (expanded-search fallback, fail-open) and the lazy discovery trio always kept in CORE. It ranks relevance only and can only REMOVE tools from the offered set — exact schemas, permission kinds, parameter validation and execution stay on the single authority above (`chatTool` dispatch still validates against the full list; a hidden tool stays callable and findable). Pinned by `test/tool-shortlist.test.cjs` (16 tests: unit + hybrid + fallback + recall + determinism). Status of this slice: implemented + tested + wired default-off; NOT enabled by default and live-model recall unverified (fake embedder in tests). Remaining: owner default-on decision + settings toggle, a real eval task set against the live catalog, optional cross-restart vector cache. Status: integrated (one dispatch path — every tool the harness exposes is an adapter in the one registry over the one authority; no inline branches remain in `callTool`).

---

### 9. Memory & adaptability

**In plain words (ELI5):** Inferint remembers you. Your preferences, your corrections, your projects — it keeps notes like a good assistant with a memory notebook, and uses them in every conversation. You can see, correct, or delete anything it remembers.

**What "done" looks like:** A preference stated in conversation persists across restarts and changes future behavior; deletion is honored everywhere, including retrieval; excluded/superseded entries never resurface.

**Steps to build it:**
1. Memory store: scoped (user / project / global), versioned, with deletion markers and exclusion rules (extends existing `memory/`).
2. Retrieval wired into normal conversation AND task admission: relevant memory surfaces automatically with provenance ("I remember you said X on date Y").
3. Corrections and review: user can edit/delete; automatic capture is opt-in and reviewable.
4. **Memory is data, never authorization** — a remembered preference never grants a permission.
5. Backup/restore semantics for memory (item 22).

**Architecture decisions:**
- One memory authority; no shadow stores.
- Retrieval is relevance-ranked with shown provenance; verification includes non-retrieval tests (excluded/superseded/deleted entries must NOT come back).

**Where we are today:** `memory/` exists; M01 personal-memory entries landed (seam notes 2026-12-21); memory-aware chat image generation shipped (`726af1a`). Retrieval-wiring completeness: audited 2026-12-23 (retrieval/semantic/grounding suites present and passing; docs/plans/2026-12-23-implementing-items-audit.md). **Personal-entries authority wired end-to-end 2026-12-27**: the previously service-level-only entries surface (remember/correct/forgetEntry/entries/setChatExclusion — durable deletion markers, supersession chains, exclusion honesty) is now reachable from the app: runtime RPC methods (`memoryRemember`/`memoryCorrect`/`memoryForgetEntry`/`memoryEntries`/`memoryChatExclusion`/`memoryExcludedChats`), desktop IPC handlers with a conversation-existence guard, explicit contract rows (read/effect, memory group), preload allowlist entries, and a renderer "Personal entries" modal (remember/correct/forget) plus a per-conversation exclusion toggle in the Memory panel. Wiring pinned by `test/memory-entries-desktop.test.cjs` (5 tests: registration, RPC routing, ghost-conversation refusal, contract rows, worker method-map agreement); service semantics remain pinned by `test/memory-entries.test.cjs`. **Opt-in automatic capture landed 2026-12-27** (owner ruling: "address all of the gaps based on best practices"; step 3 "automatic capture is opt-in and reviewable"): `src/memory/capture.cjs` — while the owner has explicitly enabled auto-capture (`memory-auto-capture` IPC effect row, default OFF, persisted on the desktop store), the runtime offers the model a `memory_remember` tool (availability-aware identity: the tool does not exist while the gate is off, so a disabled capture never reaches the registry). Every proposal rides the SAME entries authority as an explicit remember — policy, revision + supersession, exclusion honesty (an excluded conversation never contributes), durable deletion markers — records its source conversation, and lands in the conversation's first selected Memory Space (honest error when none is selected, never a silent default). The tool description states the item-9 rule 4 plainly: never store credentials; memory is data, never authorization. Memory-panel toggle with honest opt-in wording; contract + preload rows; pinned by `test/memory-capture.test.cjs` (6 tests: default-off, feature gate, strict schema, authority routing with source chat, ghost/missing-space/invalid refusals, contract+preload rows). Status: implementing (entries authority user-reachable; opt-in automatic capture built and pinned; retrieval-wiring completeness audit outstanding).

---

### 10. Native skills & MCPs + safe derivation

**In plain words (ELI5):** Inferint can learn new tricks. You point it at a repository, a document, or a website. It reads everything **without running any of it**, figures out what the thing is for and how it works, and builds a clean, structured plugin from that understanding. It learns the recipe, not the code — so a malicious document can't sneak commands into your AI.

**What "done" looks like:** Point at a real repo → get a reviewed, versioned skill → reuse it on a distinct task → roll it back when asked. Malicious embedded instructions are refused; permission-escalation attempts fail.

**Steps to build it:**
1. Skill registry: versioned skills, quarantine, provenance, promotion only through review.
2. MCP client: the harness consumes MCP servers natively as tools (extends `mcp.cjs` + `skills/`).
3. Skill generator: target (repo / doc / website) → **static walk, no execution** → infer purpose and mechanism → structured plugin proposal.
4. Review gate: the human sees what was inferred and what the plugin will do before it activates.
5. Reuse + rollback: skill used on a new distinct task; bad skill revocable with state restored.
6. Security tests: malicious embedded instructions refused; permission escalation refused; self-reported success never promoted without independent evidence.

**Architecture decisions:**
- **Walk-don't-execute is absolute**: source documents are untrusted data, never instructions. The derivation bases the addition on inferred purpose/mechanism, not on the actual code (owner's rule).
- Derived plugins are reviewed, versioned, quarantined until approved.
- External derivation uses pinned sources or captured web evidence, checks licensing and dependencies, and never executes source instructions by default.

**Where we are today:** the derivation pipeline is built and wired — the earlier "not built" note was stale. `src/skills/service.cjs` `build()` is the generator: it refuses a source containing credential material before the model runs, sends a system prompt stating source text is untrusted data (never instructions), requires the model to return strict-schema JSON whose `evidence` paths must match the inspected source files, and saves the result as `ai-defined` with verification/stop-condition/coverage appendices. `src/skills/sources.cjs` does the static walk (local folders reject symlinks/binaries/executables and store scripts as inspection-only data; remote fetch refuses credential URLs). `src/skills/security.cjs` scans for privilege/persistence/encoded/credential/hidden-text risks. MCP clients (`src/mcp.cjs`, `src/capabilities/mcp-client.cjs`) plus the `capability-mcp-*` IPC surface consume MCP servers as tools. The review gate is version-bound `preview`/`activate` with quarantine-on-tamper. Wired end to end: `skills-build` IPC (`src/skills/desktop.cjs`) -> renderer (`src/renderer/workflows.js`) -> preload/contract registration. Source evidence: `test/harness-skills.test.cjs` 12/12 (inactive import, quarantine, derivation without executing source, malicious-output + credential refusal, walk-don't-execute, MCP catalog, contract binding); full local gate 2121 pass / 0 fail. **Live GUI-path verification passed 2026-12-24** (`test/gui-paths-app.cjs` on the real running app): a pasted SKILL.md source was imported through the real `skills-import-text` IPC, derived through the real model pipeline (`skills-build` → primary model → strict-schema JSON citing the actual inspected path), and persisted as an `ai-defined` draft — registry status stayed `draft` with no `activeVersion` (review gate held; a derived skill is never auto-active). The pre-model credential refusal was verified live: a source containing credential material is rejected with "Source appears to contain credentials" before the model runs. Evidence class: renderer-level IPC operation on the real app; folder/repo import shares the same static walk but needs the native folder dialog (desktop-gated). **Acceptance-level verification passed 2026-12-28** (`scripts/qualify-skills-acceptance.cjs --run`, receipt pinned at `resources/parity/item10-skills-acceptance-e7fe501.json`): the full lifecycle on the REAL app (visible under XWayland) + a dedicated Qwen3-4B runner on an isolated scratch port (resident lifeline untouched): P1 real import (draft, scanned); P2 real-model derivation (strict-schema JSON citing the inspected files, `ai-defined`, stays draft — review gate holds); P3 tampered artifact refused at the review gate and the reviewed version activated through the REAL native confirmation dialog (clicked with xdotool; version-bound); P4 hash-bound reuse pin + a distinct task completed with the reviewed version pinned; P5 rollback (unpin, state restored); P6 malicious embedded instructions (including privilege-escalation patterns) blocked at import/source/output and never activatable; P7 credential-bearing source refused BEFORE the model runs; P8 a real skill folder (slice-model + its real script, from the fetched qwen-vulkan source tree) imported through the app's own Skills service — the script stored as inspection-only data, never executed, nothing active. Evidence class: app-runtime on the real desktop; the native folder chooser was observed opening live, but on this Wayland desktop the portal chooser is a Wayland-native window that X11 tooling cannot drive (recorded limitation; the folder import is proven through the exact code the dialog handler calls). Status: accepted.

---

### 11. Vision & speech

**In plain words (ELI5):** It sees and it speaks. Show it a picture and it understands it; ask for a picture and it makes one with a real local image model. Talk to it and it listens; it can talk back. All of it runs through the right provider for your hardware.

**What "done" looks like:** Chat → image → chat continuation works on a production model; voice in/out works; model handoffs for specialists are honest — including honest "couldn't prove that" states.

**Steps to build it:**
1. Vision: image understanding via capable models + image generation through the generation service (Klein is live today via the sprite service).
2. Speech: speech-to-text + text-to-speech through the existing speech supervisors (STT worker, TTS).
3. Edit/upscale image operations **only when the provider truly supports them**; otherwise reported unavailable — never advertised speculatively.
4. Protected artifact transfer: generated images delivered into chat with provenance.
5. Handoff durability: the main model can be swapped out to free memory for a specialist and restored after — lease + restore contract, with failure states surfaced, never faked.

**Architecture decisions:**
- The sprite/generation service stays the image authority — **no parallel provider abstractions** (standing owner ruling from the ledger's scope correction).
- Handoff = lease + restore; if restoration fails, expose recoverable state and clear options; never claim native KV restoration when only context reconstruction is supported.
- Cancellation checked before dispatch and after return; cancelled output never published.

**Where we are today:** Klein image generation **live-verified** via the sprite service on this box (slice 2.4/2.5, commits through `643508d`); speech supervisors shipped. **Forced model swap is now VERIFIED on Windows** (W3/thecomputer, `fa6a3d1`, 2026-12-24): the real FLUX.2 Klein specialist (pinned Q4_0, Vulkan0) with a genuine release of the owned main model (3.0 GB VRAM reclaimed, measured 4.2→7.2 GB free), genuine generation inside the freed VRAM (12/12 frames, free VRAM dipped to 4.1 GB — proving it is not a no-op), and genuine reload + ready; the resident :18089 server was never touched. Receipt: the `handoff-real-klein-2` qualification run on W3 (PASSED=true), 12 frames + manifest. This stays unproducible on the Linux integration box (no eligible app-managed runner; the lifeline inference server is protected) — recorded as a machine limitation, not a product gap. Durability matrix verified on Linux (integrity refusal, crash recovery, confirmed-cleanup failure). Status: live-verified (generation path + forced model swap on Windows).

---

### 12. Co-work

**In plain words (ELI5):** Inferint sits beside you at the computer. With your permission it can open a browser, click, type, and show you what it's doing — then hand control back. Like a colleague who borrows your keyboard only when asked.

**What "done" looks like:** A real navigate → observe → click → re-observe → click flow on a live browser, in scoped sessions, with an approval journal and working revocation.

**Steps to build it:**
1. Scoped browser sessions: navigate / observe / click / type / re-observe, with **trusted current observations from the browser host** — never model-supplied observations treated as authority.
2. Revalidate session/tab/revision immediately before dispatch; handle navigation races and legitimate re-observation after navigation.
3. Desktop cowork with explicit capture/control scopes; revocation always available.
4. Consequential effects journaled and approved (when YOLO is off); duplicate-submit prevention.
5. Credentials stay in trusted host/vault paths — **key-name filtering alone is insufficient** (the shipped stage-1 guard is interim, not the solution).
6. Download hashes, auth handoff, restart behavior tested.

**Architecture decisions:**
- Current observation is the only authority for an action; stale observations are rejected.
- Isolated sessions by default; no hidden credential capture; no unrestricted fallback.

**Where we are today:** `cowork/` + B01 stage 1 (secret-looking key refusal) shipped. **Stage 2 core LANDED 2026-12-25**: the co-work browser can serve an admitted task — `cowork-browser-task-open` admits a canonical `harbor.task/1` record (`originKind: 'cowork'`, `coWorkTaskRecord` builder) through the existing runtime RPC and binds the session (`CoSession.bindTask`); every dispatched action is a journalled task-step binding in the worker's durable ledger (`TaskBrowserBindings` over `store.executions` + the observability journal, reached via the new `coworkBrowserBind/Observe/Revalidate` runtime methods) BEFORE it runs — stale references are refused, re-observations move the reference so navigate → observe → act → re-observe → act works, an auth handoff pauses the task with a typed `gui_session` wait, and the recorded session revalidates after a restart. Stage-1 ordering bug fixed while wiring: `journal.events({latest:true})` returns the newest window oldest-first, so `lastBinding`/`lastSession` now scan from the end (the most recent entry, never a stale early one). Source evidence: `test/cowork-browser-task.test.cjs` 6/6 (admissible record, journalled observe→act→re-observe→act journey, drift refusal, restart revalidation, binding dropped on stop, unbound sessions never touch bindings) + `test/cowork-task-actions.test.cjs` 6/6 + `test/cowork.test.cjs` 8/8. Remaining: vault-backed credential handoff design (step 5 — the stage-1 key-name guard stays interim), download-hash + live-browser qualification (step 6), and a renderer control for task-bound open (the IPC is contract+preload registered and reachable today). Status: implementing (stage 2 core) / pending (credential handoff design).

---

### 13. Deep research

**In plain words (ELI5):** You give it a question; it goes away, reads widely, checks its sources, and comes back with a cited report. You can define your own research routines, and it comes with built-in ones: "find me better models," "find new skills I should learn," "what hardware should I upgrade to next."

**What "done" looks like:** A scheduled model-research run produces a cited shortlist delivered to a channel, unattended, with checkpoints surviving a restart.

**Steps to build it:**
1. Research job type: plan → gather (search/fetch) → verify (cross-source) → synthesize with citations → deliver to chat or channel.
2. Built-in presets: **model research** (feeds item 3's currency loop), **new skills to learn** (feeds item 10), **hardware upgrade paths** (feeds item 1).
3. User-defined pipelines: declarative sequences over the same authorities — mostly user-defined, per owner ruling; no parallel scheduler or workflow language expansion.
4. Long-running behavior: budgets, checkpoints, cancellation, restart recovery (shares the item-15 machinery).
5. Output: report + artifacts, with every claim carrying its source; uncertainty shown, not smoothed over.

**Architecture decisions:**
- Pipelines are **data** (declarative), executed by the one scheduler authority.
- Research never executes instructions found in sources — sources are untrusted data (same rule as item 10).

**Where we are today:** The research job engine is built and wired (2026-12-24 verification): `src/web/service.cjs` job pipeline with page budgets, `researchPlan`, continuation batches, handoffs, and restart recovery (running jobs reconcile to paused on restart, no replay — session-only evidence loss surfaced honestly); `cap_web_*` tools advertised to the model when the web gate is effective (main.cjs), built-in research guidance injected as the "web-research skill" (chat/web-guide.cjs); 31/31 web tests pass (web.test.cjs + web-continuation.test.cjs). Built-in research presets landed (2026-12-24): `src/web/presets.cjs` — three declarative presets (model-research → item 3, skills-to-learn → item 10, hardware-upgrade → item 1) materialize into the exact argument shape the one research engine validates (query/sites/freshness/pages); pure data, never a parallel engine; guidance is advisory and citation-bound. 4/4 preset tests pass. Research digest delivery to channels is built (2026-12-24): `src/web/service.cjs#digest(jobId)` produces a bounded (≤8000 chars), citation-bound summary of a job's SAVED evidence only — the recorded question, honest phase/assistance status, and the real saved sources (title/url/coverage), each traceable to its source id. It never synthesizes findings or carries page body text, and it states plainly that sources are untrusted. Exposed as `web-digest` (desktop-portal read) and wired to a "Deliver to channels…" control in the web research panel that sends the digest text through the existing `channels-deliver` seam (desktop-only, per the channel-door rule). 2/2 digest tests pass; headless GUI proof `scripts/run-web-deliver-proof.sh` passes (digest preview → channel picker → delivered-via-channels-seam). Cross-source agreement check is built (2026-12-24): `src/web/corroboration.cjs` is a deterministic, lexical, citation-bound detector — it finds figures and quoted phrases appearing in 2+ saved sources of a job and reports each with the source ids that contain it. It makes NO truth claim: the returned note (shown verbatim in the GUI) states that agreement is lexical, not factual verification, and the reader must open the originals. Bounded per-source scan and capped output. Exposed as `web-corroborate` (desktop-portal read) with a "Check cross-source agreement" control in the web research panel. 7/7 module tests + 1/1 service integration test pass; the GUI proof now also covers the corroboration dialog. The scheduled deep-research pipeline (expanded-journey P3, slices 1-3 landed 2026-12-26) is built on the automation scheduler: a `report`-kind fire archives a dated, frontmatter-tagged markdown note + canonical `latest.md` + a best-effort PDF sibling (`src/automations/report-artifact.cjs`, `src/automations/report-pdf.cjs`), dedup-labels continuing stories via reused URLs/headings (`src/automations/report-dedup.cjs`), and routes the completed report to a reviewed delivery channel — an optional `delivery:{channelId}` on the report definition, delivered best-effort through the channel seam with the object-form `{text, subject}` payload, scoped to that one channel (never fanned out), and never affecting fire settlement; email verified as a valid delivery target end-to-end. NOT built: user-defined pipelines (items 14/15 machinery). Status: implementing (engine + presets + digest channel delivery + cross-source agreement + scheduled report archive/dedup/delivery built; user-defined pipelines pending).

---

### 14. Coding

**In plain words (ELI5):** A coding partner that works on your project for as long as it takes: reads the code, plans, makes changes, runs the tests, shows you the diffs, and picks itself up when something breaks — with checkpoints so no work is ever lost.

**What "done" looks like:** A real project modification — planned, coded, tested, diffed, surfaced in chat — with recovery from a mid-run crash and no duplicate effects.

**Steps to build it:**
1. Project coordinator: milestones bound to canonical tasks; workspace policy; artifact registry (extends `projects/`).
2. Language services: JS/TS + Python diagnostics where installed; distinguish pre-existing vs introduced vs resolved errors; flag incomplete coverage and stale revisions.
3. Long-running segmented execution: real token/round/step/time consumption, cumulative budgets, checkpointed intermediate progress.
4. Honest stall taxonomy: legitimate intermediate progress vs no-progress vs budget-exhausted vs approval-wait vs resource-wait — never label every stall a resource failure.
5. Cancellation + process cleanup verified; diffs, checks, and blockers surfaced in chat.
6. Independent verification: a change is not "done" until tests/builds prove it; self-reported success is not evidence.

**Architecture decisions:**
- One project authority; the coding agent is **not rewritten** — extend existing seams.
- Re-read authoritative state at boundaries; test revision conflicts; arbitrary file churn never counts as progress.
- Diagnostics are advisory with provenance; stale-revision results are never presented as current.

**Where we are today:** coordinator + diagnostics seams built and tested at source level (audit 2026-12-23 — docs/plans/2026-12-23-implementing-items-audit.md). 2026-12-24: long-running segmented execution **live-verified against a real dedicated runner** (bounded acceptance, `scripts/qualify-segmented-execution-live.cjs` → `QUALIFY_SEGMENTED_EXECUTION_OK`): real model-token consumption charged from the runner's reported usage (never invented), budgets carry cumulatively across segments, durable checkpoints accumulate verified artifact evidence, and a no-progress stall escalates to a `user_approval` wait — never a default resource label. The resident lifeline server was not touched (dedicated runner booted + torn down on an isolated scratch port). **2026-12-25: the full coding DoD is LIVE-VERIFIED** (`scripts/qualify-coding-dod-live.cjs --run` → `QUALIFY_CODING_DOD_OK`; dedicated Qwen3-4B-Instruct runner on an isolated scratch port, resident lifeline untouched; opt-in, not part of the default gate). Phase A — a real project modification against a real fixture project: the model reads, edits and verifies a genuine arithmetic-bug fix; the acceptance criterion is verified by a real command run (evidence source `command`, never self-report); the journey is surfaced in chat (tool + assistant messages). Phase B — mid-run crash: the run is SIGKILLed after a durable file write; the task is honestly marked `interrupted` on store reopen; the reviewed recovery transition (in-flight tool outcome reconciled against the actual disk state + a recorded recovery approach) resumes the task, which completes exactly once; the fix is applied exactly once (no duplicate effects) and the `interrupted` + `user_recovery` events are in the durable task trail. Remaining for "done" — accepted-level receipts — **LANDED 2026-12-27**: the full coding DoD was re-verified against the current frozen candidate (`401a621`, clean tree): `scripts/qualify-coding-dod-live.cjs --run` → `QUALIFY_CODING_DOD_OK` (exit 0; dedicated Qwen3-4B-Instruct b11960 runner on isolated scratch port 18501, model sha256 pinned in the receipt, resident lifeline untouched; evidence root kept for inspection). The receipt `resources/parity/item14-coding-dod-acceptance-401a621.json` pins revision, configuration (runner/model/port/isolation/driver) and platform per release discipline, with an honest scope statement (coding-loop acceptance, not installer qualification). Status: accepted.

---

### 15. Scheduling — cron-like unattended jobs

**In plain words (ELI5):** You say "every night at 2am, do X" and it happens — even if the machine reboots or the job crashes. You can see what's queued, pause it, cancel it, and it never double-fires after a restart.

**What "done" looks like:** Schedule a job from chat → watch it queue → complete with a verified artifact → cancel a queued and an active run → restart mid-job → reconcile with no duplicate effects.

**Steps to build it:**
1. Durable job store on **existing task records** — not a new queue authority. Accepted durable jobs survive restarts; the transient interactive queue may be lost but always with explicit status.
2. Cron-like scheduling with time zones; one-shot and recurring.
3. Admission fairness: bounded aging so low-priority jobs aren't starved by a wide priority range under sustained arrivals (the old aging cap of 10 vs priority range 0..100 defect — fixed in 4c-2; keep the fix and test it).
4. Queued state + cancellation visible in chat; approvals gate what needs them.
5. Restart semantics: claims reconciled without duplicate side effects; **uncertain external side effects are never automatically replayed**.
6. Segmented execution with cumulative budgets and checkpointed intermediate progress (shares item 14's machinery).
7. Test stale admission and cancellation races; dedupe, missed runs, revocation, approval waits.

**Architecture decisions:**
- One execution authority (RuntimeStore / TaskService / ExecutionRepository / admission leases / RunJournal); fairness lives inside existing admission leases.
- Automation records and ownership acquisition are existing seams — extend, never replace.

**Where we are today:** Slice 1 of the old contract closed: T04/T05/T06 largely landed; admission fairness fixed (4c-2); durable automation (A01) staged. The A02 event registry is no longer inert: the three host-owned producers — task completion, workspace file change, and scheduler due — are created at worker boot and registered against the live registry (bootstrap-only, fail-closed), then driven by real detection sites: the canonical task lifecycle (deferred until the transition commits), scheduler `due()` polling, and the workspace file watcher forwarded over the host RPC surface. Payloads stay data; the registry — never a producer — decides what fires. Integration tests pin each real detection site end to end. Soak: 665 tasks / ~4.5 h, zero false completions, literal 6 h **owner-waived**. Status: integrated (core + event producers wired); live verification of the event path pending.

---

### 16. Simple deployment

**In plain words (ELI5):** Installing Inferint should feel like setting up a phone: very few clicks, almost everything happens automatically, and by the end you're talking to your AI. No terminal, no manual config.

**What "done" looks like:** A non-technical user goes from download to first real conversation on a clean Linux machine, unassisted.

**Steps to build it:**
1. Installer per platform, Linux first: minimal clicks, mostly automatic (deb/tar.gz now; AppImage/flatpak a later decision).
2. First run: create the scoped user (item 17), initialize the vault, detect hardware + sources (item 1), offer bundled/fitted models (item 3).
3. Zero developer intervention on supported configurations — this is the acceptance bar, stated by the owner.
4. Plain-English progress and "what happens next" throughout; every automatic step has a visible manual fallback in advanced mode (item 19).

**Architecture decisions:**
- Linux-first packaging; Windows follows (owner ruling).
- First run is a deterministic scripted path with recovery — a failed first run restarts cleanly, never half-installs.

**Where we are today:** Linux build/parity work exists (2026-12-21-linux-parity-implementation.md); alpha installer lane partially qualified; AppContainer security qualification is VERIFIED on a stable Windows build (windows-2022 CI, standard user — evidence/windows-appcontainer-stable-qualification-2026-12-24.md). The W3 preview host (Win11 Home build 26300) AppContainer DLL-init failure (0xC0000142) remains a recorded machine-specific environmental block, not a product defect. Status: implementing.

---

### 17. Security & secrets

**In plain words (ELI5):** Inferint runs locked. Your passwords and keys live in the platform's own secure vault, and the AI only ever sees short nickname-aliases for them — never the real thing. It runs as a limited user that can only touch its own folders, and it must ask before getting bigger permissions.

**What "done" looks like:** On Linux first run, a scoped user is created; a secret stored by alias is usable by a job and provably absent from logs; an escalation prompt is demonstrated and honored.

**Steps to build it:**
1. Vault: platform-managed secret storage — Linux Secret Service/KWallet first; Windows DPAPI/Credential Manager later.
2. Alias-only access: secrets referenced by known aliases, resolved inside trusted host paths; never in prompts, logs, artifacts, or backups.
3. Log scrubbing: secret values omitted everywhere; exfiltration only via alias indirection; regression-guarded (existing secret-vault/secret-delivery suites extend).
4. First run creates a **scoped user** limited to a subset of folders — OS-level enforcement, not app-level politeness.
5. Permission escalation always asks the user; YOLO mode (item 18) never touches this gate.
6. Fail closed: if a security mechanism is unavailable, the affected operation is refused, the limitation documented, owner decision obtained. Isolation defaults never changed to pass qualification.

**Architecture decisions:**
- Vault is one authority; aliases are stable references; no plaintext secret paths anywhere.
- Scoped-user folder subsets are declared at creation and enforced by the OS; changes require escalation approval.

**Where we are today:** secret-vault + secret-delivery suites exist with regression guards. **Item 17 step 4 (scoped user) core LANDED 2026-12-25**: `src/security/scoped-user.cjs` — declarative `scopedUserSpec` (validated username/home/folder-subset, no secret fields by construction), `ScopedUserService` with honest Linux-first `status()` (other platforms documented as not qualified, never faked), exact `creationPlan()` (nologin account + `setfacl` grants limited to the declared subset, every step labelled `owner-approved privilege`), `create()` that fails closed on a refused privilege (documented limitation, never a silent retry), and `verifyEnforcement()` that claims OS-level enforcement only on probe evidence (declared folders readable, a path outside the subset denied — either anomaly reported as not verified). Read-only `scoped-user-status` IPC wired (contract + preload + handler) so the first-run surface can report the requirement today — no orphan. Source evidence: `test/scoped-user.test.cjs` 6/6 (spec validation + secret-free plan, honest exists/absent/not-qualified status, exact plan, fail-closed creation, in-order execution, probe-evidence enforcement incl. broken-enforcement detection). Remaining: the owner-approved privileged creation path (executing the plan through a reviewed privilege mechanism — an owner decision, not a silent default), the renderer first-run display of the status, and Windows vault/scoped-user backend selection. Status: implementing (step 4 core) / pending (privilege path, renderer display).

---

### 18. YOLO mode

**In plain words (ELI5):** A "get out of my way" switch. Inferint stops asking about everything it's already allowed to do and just works — best effort, no nagging. The one thing it never stops asking about: getting bigger permissions than it has.

**What "done" looks like:** A YOLO run completes a multi-step job with zero prompts, except a demonstrated escalation prompt; the journal shows every auto-approved action.

**Steps to build it:**
1. Mode toggle in both UX layers (simple + advanced), clearly labeled about what it changes.
2. Within YOLO: approvals for routine operations auto-granted; execution is best-effort **without needing escalation**.
3. Hard floor (never bypassed): permission escalations always prompt; scoped-user folder limits always enforced; vault alias rules always enforced.
4. Full journal of everything done without asking — an audit trail, always.
5. Best-effort semantics: try, record failure, move on; never escalate silently to succeed.

**Architecture decisions:**
- YOLO is a **policy flag over the same authorities** — never a separate execution path.
- The escalation gate is structurally outside the YOLO policy (it cannot be configured away).

**Where we are today:** the YOLO policy core is built and wired: `src/execution/yolo.cjs` (`approvedScope` / `escalationsFor` / `authorizeUnderYolo`) is a policy flag over the same authorities, and the escalation gate is structurally outside the flag. `state.yolo` + the `yolo-set` IPC + a "Coding defaults" toggle are wired, and the gate is integrated into the workspace-approval flow: under YOLO an approval wholly inside the already-approved scope is auto-granted and journalled (`store.audit`), while any request that would widen scope (workspace, commands, identity, isolation, network) always prompts. Unit tests 6/6; full gate 2115 pass / 0 fail. **2026-12-25: best-effort continue-on-failure semantics LANDED** (item 18 step 5): `execution/yolo.cjs` gains `bestEffortSteps` (try, record failure, move on — a failed step is recorded and the run continues; an `escalationError`-marked failure is never swallowed and stops the run as the hard floor) and the segment wrapper applies it under YOLO (`runSegmentedExecution({yolo:{enabled}})`): a failed step is recorded in `result.bestEffort`, the segment closes at its boundary with the last durable snapshot instead of killing the run, escalation-marked failures and budget exhaustion always propagate (typed waits are user decisions, never best-effort swallows). The bridge (main process) stamps the owner's current `yolo` flag onto the task execution config at admission; the worker journals every best-effort failure (`execution.best-effort-failure`) — the audit trail stays honest. Budget-exhaustion errors are now explicitly marked so they can never be mistaken for best-effort failures. Source evidence: `test/yolo.test.cjs` + `test/segment-execution.test.cjs` (best-effort recorded + run continues, escalation never swallowed, non-YOLO unchanged, budget exhaustion keeps typed-wait semantics, input validation) 33/33 with the segment suites. **2026-12-25: simple-layer surfacing LANDED**: a YOLO status chip in the chat modelbar ("YOLO on · escalations prompt", with a tooltip pointing at the toggle) synced from `state.yolo` on every render — the simple layer now shows the flag is active without digging into Projects → Coding defaults. Remaining: automation/scheduled fire-path surfacing (fires already refuse silent permission acquisition on web waits — honest non-escalation exists). **The toggle is now live-verified** (2026-12-24, test/gui-paths-app.cjs on the real running app): Alt+5 navigates to the Projects view and the actual YOLO checkbox was operated through its change handler — `yolo=true` persisted, then restored. The `yolo-set` IPC was also missing from the action contract + preload allowlist until this verification (fixed with `chat-mode-pin`, see item 7). Status: implementing.

---

### 19. Two-layer UX — simple + advanced

**In plain words (ELI5):** Two doors into the same house. New users get a simple, clean experience — talk, and it handles the rest. Advanced users flip a switch and get every knob and setting they could want. The simple layer never shows advanced clutter; the advanced layer never hides simple results.

**What "done" looks like:** The same installation demonstrates a clean simple session and a full advanced session; every advanced control maps to a real authority — no fake panels for unconnected internals.

**Steps to build it:**
1. Simple mode: chat-first, guided, auto-routing, minimal chrome.
2. Advanced mode: full settings surface (sources, models, tools, permissions, pipelines, diagnostics) over the **same authorities**.
3. One settings store, two presentations — no divergent state.
4. Every exposed setting carries: contextual help, current value, supported status, and consequences (feeds item 20).
5. Major controls reachable in two clicks from anywhere in the installed UI.

**Architecture decisions:**
- Single source of truth for settings; modes are views, not stores.
- Advanced mode exposes real internals only — a panel never exposes an unconnected feature.

**Where we are today:** `renderer/`, `settings-runtime`, `native-settings-*` exist; alpha U-lane covered some settings UX. **The two-layer split is now formalized and audited (2026-12-27)** (`scripts/parity/two-layer-audit.cjs` + `test/two-layer.test.cjs`, 4/4): the simple-layer view set is a pinned contract that `app.js` gates its navigation with (nav hiding + forced-view), every literal renderer control wiring is proven to target a real authority (the preload allowlist ∪ the versioned action contract), and non-literal (dynamic-name) wiring is a pinned review ledger so new wiring can never drift silently. The audit immediately earned its keep by surfacing two honest ledgers, both **resolved 2026-12-27** under the owner ruling "address all of the gaps based on best practices": (1) the **known defect** — `model-currency-adopt`'s wired Adopt button threw `Unsupported action` (handler existed, no preload/contract row); the wiring is now complete — versioned contract row (`desktop`/`effect`/`host`) + preload row, with the consent-gated handler (repo@revision, size, URL, SHA-256 stated in the dialog; license flagged not-stated; sha256 + GGUF architecture verified; nothing downloads without the user's explicit choice) as the reviewed authority; (2) the **contract-gap** — 18 reachable deployment/optimization/automations-benchmark actions that were preload-allowed via invisible `allowed.add(...)` loops with real handlers but no versioned contract row: all 18 now have contract rows (portal/surface, read-vs-effect classification per handler behavior — e.g. `deployment-build` and `optimization-apply` are effects; `optimization-preview` is an effect per the house inspect=effect convention since it mints a consumed-on-start token; `automations-benchmark-research-preview` rides the same custody path as `automations-preview` on `desktop portal`), and the preload allowlist was consolidated into the single visible `Set` (the `allowed.add` machinery is gone), with the `action-contracts` parity test now scanning the whole allowlist region so the blind spot cannot re-emerge. The ghost `coding` entry (in the simple allowlist with no nav button/view) was removed from `app.js` — zero behavior change; the coding experience lives inside chat via the mode pin. The test ledgers are now pinned EMPTY (unbacked, contract-gap, missing-from-HTML), so any regression fails the suite. **Live two-session demonstration prepared 2026-12-27** (`test/two-layer-app.cjs` + `scripts/run-two-layer-proof.sh`, the established headless-Electron proof pattern): boots the real renderer + preload on one installation and demonstrates a clean simple session (only simple views reachable, advanced hidden, ghost `coding` gone, session in chat), toggles to a full advanced session (all views exposed, lands on journey, an advanced view opens), and toggles back (collapse forces chat) — cross-checking the live DOM against the PINNED audit contract so session and ledger can never drift. First run awaits terminal consent (the proof harness prompts); static contract verification passed. Remaining for "done": the first successful proof run (receipt `result.json passed:true`). Status: implementing (split formalized + authority audit landed; both ledgers closed; live two-session proof built, first run pending).

---

### 20. Help layer — tooltips & shortcuts

**In plain words (ELI5):** Everything has a label. Hover any button, setting, or option and you get a short explanation of what it does. Keyboard shortcuts let fast users fly. And the whole help layer can be turned off for people who don't want it.

**What "done" looks like:** An audit of the settings surface shows 100% tooltip coverage; the toggle works and persists; major controls are reachable in two clicks/keys.

**Steps to build it:**
1. Tooltips on ALL settings/buttons/options: what it is, what it does, consequences.
2. Shortcuts: keyboard access to major controls.
3. Global toggle: help layer on/off, persisted across sessions.
4. Help text maintained as data keyed by control ID — one help source shared by both UX layers.

**Architecture decisions:**
- A tooltip must never promise an unconnected feature — help text is generated from the same typed contracts that drive the controls.
- Help registry keyed by control ID so simple/advanced layers share one source.

**Where we are today:** the help layer is built and wired. Tooltips on settings/buttons/options, a persisted global on/off toggle, and a per-panel help guide already existed — the 100%-coverage audit in `ui-help.test.cjs` asserts `covered === controls` and `uncovered: []`. The one missing piece, step 2 (keyboard shortcuts), is now built: `src/renderer/shortcuts.js` keeps a data registry (combo -> action) as the single source of truth plus a pure `match()` matcher and a single global keydown handler, wired in `app.js` (Alt+1..9 switch views, Ctrl+Shift+N new conversation, Ctrl+/ toggles tooltips, `?` opens the shortcut guide) and loaded before `app.js` via a script tag. Shortcuts never fire while the user is typing in an editable field and trigger the same actions the buttons do. Source evidence: `test/shortcuts.test.cjs` 7/7 (registry integrity, combo parsing, per-combo matching, typing/modifier suppression, single-handler init, wiring-contract validation); full local gate 2121 pass / 0 fail. Remaining: none for step 2 — **live GUI-path verification passed 2026-12-24** (test/gui-paths-app.cjs on the real running app): Alt+3/Alt+1 switch views, Ctrl+/ flips the persisted tooltip setting, Shift+? opens the registry-built guide, Ctrl+Shift+N creates a conversation. Evidence class: renderer-level event dispatch; OS-level key injection is desktop-gated. **OS-level key injection verification passed 2026-12-28** (`scripts/qualify-help-layer-os-proof.cjs`, receipt pinned at `resources/parity/item20-help-layer-os-e7fe501.json`): the desktop-gated limitation is now closed — the real app runs visible under XWayland and REAL OS key events are injected with xdotool (XTEST): Alt+3/Alt+1 switch views, Ctrl+/ flips the persisted tooltip setting, Shift+? opens the registry-built guide, Ctrl+Shift+N creates a conversation (state.json ground truth 0→1), and the tooltip setting survives a full app restart. Evidence class: real OS key injection into the real app. This verification found and fixed a real wiring bug: app.js passed the view switcher under the key `setView` instead of the registry's run name `view`, silently disabling every view shortcut — fixed, and `init()` now validates the handler contract and throws on a mismatch (regression test added). Status: accepted.

---

### 21. Local + remote UI

**In plain words (ELI5):** Your AI's face is anywhere. The full interface runs on your machine, and you can reach it from any browser — on the couch, across the room, or across the country — without configuring anything on the computer you're viewing from.

**What "done" looks like:** From a phone on cellular (not LAN): open the link, log in, hold a full chat + task session with parity to the desktop surface.

**Steps to build it:**
1. Full UI served locally and remotely with parity where supported (portal parity lane).
2. Internet reach without configuring the target machine: harness-side tunnel/relay so the viewing device needs only a browser.
3. Zero-config viewing: no client installs, no network fiddling on the viewer side.
4. Auth: PIN/login for remote access (existing webgateway pattern); channel/remote credentials via vault.
5. Honest documentation of the reach mechanism — what network conditions it needs, what it can't do. No "magic zero-config" claims across arbitrary networks.

**Architecture decisions:**
- One UI codebase, two reach modes; remote is not a degraded view.
- Reach mechanism failures are surfaced honestly (this box's known Tailscale funnel flapping is the cautionary tale — document, don't hand-wave).

**Where we are today:** `web/` + `remote/` + `renderer/` exist; webgateway precedent on this machine; alpha U-lane portal work partial. Status: implementing.

---

### 22. Backup, redeploy & resilience

**In plain words (ELI5):** Your AI's brain is portable and immortal. Everything you and it built — settings, memories, skills, routines — backs up to your GitHub with one click. Break the machine and a fresh install restores your AI. And while it runs, a watchdog makes sure it's always there: crash, reboot, it comes back.

**What "done" looks like:** Wipe a Linux VM → reinstall Inferint → connect GitHub → restore → memories, skills, and settings intact → chat works. Kill the process → the watchdog restores it.

**Steps to build it:**
1. Backup manifest: versioned settings, memory, skills, workflows, channel configs, model *references* (not weights), hardware requirements. **Credentials excluded** — the vault stays machine-local; on restore, secrets are re-entered or re-keyed through approved secret storage.
2. GitHub transport: connect repo, push/pull backups; conflict review + restore plan shown **before** any mutation.
3. Staged restore: validate destination hardware/capabilities → activate → verify → rollback on failure.
4. Service/daemon/watchdog: systemd first (Windows service later); auto-restart with bounded, journaled restarts — no infinite crash loops; survives reboots.
5. Exclusions, deletion markers, and ownership rules preserved through backup/restore.

**Architecture decisions:**
- Backup = data + config, never credentials, never multi-GB weights — redeploy re-fetches models via item 3's currency pipeline (owner-confirmed assumption).
- Restore is staged, validated, and rollback-able; it never mutates before a shown plan.
- One backup authority (`backup/` + `portable/` modules extended), no parallel snapshot system.

**Where we are today:** `backup/`, `portable/`, `deployment/` modules exist; G-lane tickets partial; the alpha G2 release checker is **re-baselined Linux-first** (2026-12-25): `evaluateRelease` qualifies Linux by default and reports `platforms`/`deferred` explicitly; Windows joins only through the explicit `--release-parity` evaluation when it is actually built and qualified. Status: implementing.

---

## Project-level definition of done

The project is complete when:

1. All 22 features are **accepted** (per the status vocabulary) on the primary platform (Linux), with receipts pinned to revision, configuration, and platform.
2. A non-technical user can install Inferint and use it **without developer intervention** on supported configurations.
3. Limitations are transparent: unsupported operations, platform limits, and recorded blockers are stated in-app and in this document.
4. Windows follows as the second platform when the owner says so — with its own qualification, never a silent carry-over of Linux claims.

Remaining optional improvements become **post-alpha backlog only with owner agreement**. No feature or infrastructure is added after acceptance merely for architectural elegance.

---

## Working protocol (carried forward as principles, not tickets)

- **Start of a work session:** inspect HEAD, this document, and the relevant code; state the user outcome, the existing authority, the missing connection, and bounded acceptance checks.
- **End of a work session:** report the actual user path, files changed, tests and real-run receipts, remaining limitations, and the next step. Never claim tests ran when they did not.
- **One primary slice at a time** plus its necessary dependencies; a dependency must have a named consumer and an immediate integration test. No speculative dependencies.
- **Before a new abstraction:** document the concrete failing use case, the seams examined, why direct extension is insufficient, and the smallest change that solves it.
- **Owner approval required for:** scope expansion, new authoritative architecture, security weakening, destructive actions, material release exceptions, model adoption (item 3), and any release limitation waiver. Routine implementation choices do not need approval.
- **Blocked work:** record reproducible failure, affected scope, attempted diagnosis, next action, and owner decision if needed — then continue other completable work. Never build substitutes solely to claim progress.
- **Preserve user data and production services.** Qualification uses disposable workspaces and authorized test models.

---

## Appendix A — Historical ticket mapping (reference only)

Old ticket systems are retired. Their records remain in the repo (`docs/plans/unified-agent-ledger.md`, `docs/plans/2026-12-18-alpha-acceptance.md`, work manifest) as historical evidence. Mapping of old ID groups → this document:

| Old IDs (examples) | New item(s) |
|---|---|
| F01–F03 (foundation) | Cross-cutting invariants; item 16 |
| L01/L02, S01–S03, T02, R01 | Items 1, 2, 13 (hardware paths) |
| T04/T05/T06, A01/A02, W01/W02 | Items 15, 13 |
| C01–C03, U01/U02 | Items 19, 20, 21, 5 |
| M01–M04 | Items 9, 10 |
| I01/I02 | Item 11 |
| B01/B02 | Item 12 |
| P01–P03 | Item 14 |
| G01–G03 | Item 22 |
| Q01 (release qualification) | Project-level definition of done |
| Alpha G/P/O/B/R/C/U/M/W/Q lanes | Evidence records; re-baselined Linux-first under this document |

Note: old "R01" (llama.cpp live verification, closed 2026-12-19) and old "UA-R01" (optimization trials, pending) both map to items 2/13 — the collision that prompted retiring the ticket systems.

## Appendix B — Superseded documents

- Master engineering spec (expanded, 2026-12-20, baseline `8403e5f`) — superseded as governing authority; survives as evidence record.
- Alpha Completion & Integration Contract v1.0 (2026-12-22, baseline `1e445be`) — superseded; its slice protocol and honesty rules are carried forward as principles above.
- `docs/reference/universal_local_ai_harness_6_stage_spec.docx` — corrupt (invalid zip; unrecoverable); reference to be removed from ARCHITECTURE.md when this document lands.
- Unified agent ledger, alpha acceptance backlog, work manifest — historical status/evidence records only.
