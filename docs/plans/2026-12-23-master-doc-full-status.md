# INFERINT — Master Document: Full Status, Permission Gates & Logged Assumptions

**Date:** 2026-12-23 · **HEAD:** `4d904e3` (main, pushed) · **Governing doc:** `docs/MASTER_DOCUMENT.md` (owner-approved v1.0)
**Prepared for:** Mike · **Purpose:** the standing autonomy grant — "complete all work in the master document to the best of your ability, flagging assumptions, and enumerating any cases where my explicit permission is required."

---

## A. Where things stand

Commit chain this arc (all pushed, local qualified gate green at each step):

| Commit | Slice | CI |
|---|---|---|
| `d4d351f` | item-3 foundation: HF scan → fit → ranked cited shortlist | ✅ |
| `611cfe7` | docs: reconcile build steps 1–2 to consent-gated adoption | ✅ |
| `c86eb19` | renderer surface: health-view shortlist panel | ✅ |
| `46680c5` | fix: hardware-fit no longer sums alternative quantizations | ✅ |
| `5ec3851` | docs: CI receipts | ✅ |
| `0b4c358` | sourced per-model evidence (`describeModel`) | ✅ |
| `9c17ecb` | bridge currency evidence → capability-fit seam | ✅ |
| `014f89c` | wire currency evidence into the live capability map | ✅ |
| `62c421a` | deterministic quantization / weight-size search | ✅ |
| `80a8070` | adoption-ready inventory (LFS sha256) + `adoptionPlans()` | ⏳ in progress |
| `4d904e3` | install path can adopt currency descriptors (backend handoff) | ⏳ in progress |

Qualified gate (`scripts/ci-platform-gate.cjs`, node v24.14.0, `TMPDIR=/tmp`): **2107 pass / 0 fail / 18 skip** at `4d904e3`.

---

## B. The 22 items — status and what each still needs

Status vocabulary (from the master doc): `pending → implementing → source-verified → integrated → live-verified → accepted`, plus `blocked`.

| # | Feature | Status | Done | Remaining |
|---|---|---|---|---|
| 1 | Auto-detection | implementing | source probing, hardware inventory w/ provenance, first-run surfacing, re-scan, Linux-first, capability-fit engine wired | feed measured evidence (done via item-3 size bridge); **live online-benchmark evidence** — HF exposes no benchmark scores, so quality stays unknown |
| 2 | Full source lifecycle | implementing (largely built) | registry wired, crash-recovery acceptance passed, reconcile, receipts, runtime-install receipts | remaining lifecycle polish; Windows path follows |
| 3 | Best-fit models — shipped + current | implementing | currency foundation + IPC + renderer, size-estimation fix, evidence layer, capability bridge, deterministic quant search, adoption-ready inventory, install handoff | **adoption handler + renderer adopt button**; item-13 preset wrap; quality/benchmark evidence (blocked — no HF scores) |
| 4 | Capability understanding | implementing · *audit needed* | capabilities/, backend-compatibility, adapters | audit vs HEAD; D1/D2 debt |
| 5 | Conversational chat | implementing | mature chat + renderer | control-card hardening (C01/C03) |
| 6 | Channels (Discord/TG/Slack/email/social) | **pending** | — (new scope) | adapter framework + per-platform adapters — **large new build** |
| 7 | Intelligent mode selection | **pending** | piecemeal routing only | unified router — **large new build** |
| 8 | Tool use | implementing · *audit needed* | chat-tool, mcp | unified typed tool layer |
| 9 | Memory & adaptability | implementing · *audit needed* | memory/, M01 entries | retrieval-wiring completeness audit |
| 10 | Native skills & MCP + safe derivation | **pending** | skills/, mcp exist | derivation pipeline (walk-don't-execute) — **large new build** |
| 11 | Vision & speech | live-verified (generation) / **blocked** (forced swap) | Klein image gen live-verified; speech supervisors | forced swap: recorded blocker (no larger pinned recipe, no eligible runner, lifeline server untouched) |
| 12 | Co-work | implementing (stage 1) / pending (stage 2) | B01 stage-1 secret-key refusal | live browser wiring; vault-backed credential handoff — **security-sensitive** |
| 13 | Deep research | **pending** | web/ + search partial | pipeline engine — **large new build** |
| 14 | Coding | implementing (stage 1) · *audit needed* | projects/, P01 diagnostics | full coordinator |
| 15 | Scheduling | integrated (core) / pending (event producers) | T04/T05/T06, fairness fix, durable automation staged | event producers (A02 inert by design) |
| 16 | Simple deployment | implementing | Linux build/parity, alpha installer lane | **Windows AppContainer DLL-init blocker (Win11 Home 26300) — owner decision** |
| 17 | Security & secrets | implementing (vault suites) / pending (scoped user) | secret-vault + delivery suites w/ regression guards | scoped-user first-run creation — **security-sensitive, new scope** |
| 18 | YOLO mode | **pending** | approval/automation machinery (A01) | YOLO policy flag — **new scope; escalation gate must stay outside it** |
| 19 | Two-layer UX | implementing · *audit needed* | renderer/settings-runtime | formalize simple/advanced split |
| 20 | Help layer (tooltips/shortcuts) | **pending** | theme/ + renderer | systematic tooltip/shortcut layer — new build |
| 21 | Local + remote UI | implementing | web/ + remote/ + renderer, webgateway precedent | portal parity; honest reach documentation |
| 22 | Backup, redeploy & resilience | implementing | backup/, portable/, deployment/; G2 checker | re-baseline Linux-first; staged restore |

---

## C. Cases requiring Mike's explicit permission

The master doc's working protocol (line 578) requires owner approval for: **scope expansion, new authoritative architecture, security weakening, destructive actions, material release exceptions, model adoption (item 3), and any release-limitation waiver.** Mapping that to the current repo:

### C1. Destructive actions
- **Removing the bundled three-model catalogue** (`src/deployment/setup-model.cjs` pins: `qwen3-4b`, `qwen25-3b`, `qwen3-06b`). You ruled the local catalogue "not a desired feature," but deletion is destructive and breaks the existing `setup-install-model` path, so I have **left it intact** pending your explicit sign-off. (Decision needed: keep as instant-start defaults vs. remove.)

### C2. Model adoption (item 3) onto a real machine
- Building the adoption *feature* is routine; actually **adopting/installing a currency model onto a target machine** is "model adoption" per the protocol. I will not download/install a model onto any real target without your go-ahead. (Also: the lifeline inference server on this box must not be touched.)

### C3. Security-sensitive builds (fail-closed; owner decision on mechanisms)
- **Item 17 — scoped-user first-run creation** (OS-level folder enforcement) and **vault backend selection** (Linux Secret Service/KWallet). New scope, security architecture.
- **Item 18 — YOLO mode**: the escalation gate is structurally outside the policy flag and can never be configured away; confirm the boundary before building.
- **Item 12 stage 2 — co-work credential handoff**: must be vault-backed; "key-name filtering alone is insufficient" (shipped stage-1 guard is interim).

### C4. Recorded blockers needing your decision
- **Item 11 — forced model swap**: blocked (no larger pinned recipe, no eligible app-managed runner, lifeline server must not be touched). Blocker recorded; needs your call on how to proceed.
- **Item 16 — Windows AppContainer DLL-init failure** (Win11 Home build 26300): recorded security-qualification blocker requiring an owner decision.

### C5. Material release exceptions / waivers
- Any new **release-limitation waiver** (the prior 6h soak waiver is historical). Nothing pending that I'm aware of.

### C6. New authoritative architecture
- Any build that would stand up a **parallel** store/scheduler/registry instead of extending an existing seam. Per the doc's architecture decisions, channels/router/etc. must extend existing authorities — if a build would instead create a new authority, I'll stop and ask.

> **Note on "scope expansion":** the 22 items ARE the owner-approved scope, so building them is implementing the spec, not scope expansion. The large *pending* builds (items 6, 7, 10, 13, 18, 20 and the scoped-user part of 17) are each substantial multi-slice efforts; I'm treating them as in-scope but will confirm priority/order before sinking hours into any one, since several are security-sensitive or brand-new subsystems.

---

## D. Logged assumptions / hand-waves (for joint review)

Per your standing note — these were hand-waved on available data; review and correct as needed:

1. **Quantization/weight-size filtering lives in the profiling+ranking layer, not the discover query.** The HF models API has no size/quantization filter param, so discovery stays `pipeline_tag`+downloads; one tree-walk per candidate produces the inventory used for fit-vs-budget. *(Alternative: pre-filter client-side after fetch — rejected as wasteful.)*
2. **Determinism = same inputs ⇒ same output** (total-order ranking with repoId tiebreak, filename-sorted inventory, no time/random factors). Live HF state drift is inherent; snapshotting/pinning is a possible future step, not built.
3. **Hardware-first flow already satisfied** by `inspectFit → research(hardware)` using `min(ram, disk)` as the budget.
4. **Bundled catalogue untouched** pending your sign-off (see C1).
5. **`memoryBytes` = file size** reused as the GGUF load estimate in `fromAdoption` — a sourced proxy (GGUF weights ≈ file size), not a measured runtime figure. License stays `null` (unknown) where the descriptor doesn't state it.
6. **Adoption handoff built as descriptor resolution + install capability**; the IPC handler + renderer adopt button are the next slice (not yet wired).
7. **Quality/benchmark evidence stays unknown** — HF exposes no benchmark scores (`model-index` null); fabricating them would violate "unknown stays unknown" + your trust ruling. Size/speed-class evidence is sourced; quality is honestly left unknown.

---

## E. What I'm completing vs. what's gated

**Continuing now (routine, in-flight, no approval needed):**
- Item 3: adoption IPC handler + renderer adopt button (wires `adoptionPlans` → `install`), then item-13 "model research" preset wrap.
- Advancing the *implementing* items with *audit needed* flags (4, 8, 9, 14, 19) against HEAD.

**Gated — will stop and ask (enumerated in §C):**
- Destructive (catalogue removal), model adoption onto a real target, security-sensitive builds (17 scoped user/vault, 18 YOLO boundary, 12 stage-2 credential handoff), recorded blockers (11 forced swap, 16 Windows AppContainer), and any new authoritative subsystem.