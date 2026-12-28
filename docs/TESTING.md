# Inferint Testing Guide — the full set, end to end

Three tiers, run them in order: **Tier 1** gates prove the code, **Tier 2** live-app harnesses prove the shipped app against a real model, **Tier 3** is the human walkthrough of everything a user touches. A change is not "tested" until the tier appropriate to it is green, and acceptance-level work additionally pins a receipt (see §6).

---

## 0. Environment & prerequisites

**Boxes**
- **tessera** (this Linux box, Strix Halo / gfx1151) — primary dev + proof box. Repo: `~/.hermes/cache/scratch/inferint-linux/repo`.
- **The Computer** (Windows 11, RTX 5070 Ti, WSL2) — Windows-side verification; WSL2 sleeps, wake it before use. Windows-only blockers are tracked in master-doc item 16.

**Inference servers**
- **Resident lifeline: `127.0.0.1:8084`** (Qwen4-35B-A3B, systemd `tessera-ornith`). This is the agent's lifeline — **never kill, restart, or point a harness at it.** Manual testing MAY connect to it as a normal connection (read-only inference traffic is fine); harnesses must never target it.
- **Qual server: `127.0.0.1:18089`** (Qwen3-14B Q4_K_M, `systemctl --user start inferint-qual-llama.service` when needed). Currently inactive — start it only when a proof needs the 14B.
- Harnesses spin up their **own dedicated runners** on scratch ports (e.g. 18502/18503) with isolated data roots; that is by design.

**Launching the app manually**
- Shim: `~/.local/bin/inferint` (boots the latest build from the working repo via electron).
- Desktop entry: `/usr/share/applications/local.inferint.harness.corepreview.desktop`.
- From source: `npm start` in the repo (needs `node_modules` — run `npm ci` first if missing).

**Pinned toolchain**
- Node v24.14.0: `~/.hermes/tools/node-v24.14.0-linux-x64/bin` (gates must run on this; other versions drift).
- Gate environment: `TMPDIR=/tmp`, `umask 022`.
- Native module fixture build must precede the suite (see Tier 1).

---

## 1. Tier 1 — automated gates (headless, no display, no model)

The full gate runs every test file (`test/*.test.cjs` + `test/*-app.cjs` service-level coverage) — 290+ files, ~2,400 tests.

```bash
cd ~/.hermes/cache/scratch/inferint-linux/repo
export PATH="$HOME/.hermes/tools/node-v24.14.0-linux-x64/bin:$PATH"
export TMPDIR=/tmp; umask 022
node scripts/build-native.cjs --test-fixtures   # build the native fixture first
node scripts/ci-platform-gate.cjs               # the actual gate
```

Suite-only variant (skips platform gating):

```bash
node --test --test-concurrency=2 --test-reporter=tap test/*.test.cjs
```

**Expected:** exit 0; `fail 0` (current baseline ≈ 2,416 pass / 0 fail / 18 skipped). Any `fail` > 0 blocks everything downstream.

**CI:** every push to `main` runs "Platform source and package gates" (Linux + Windows). Check with `gh run list --limit 3`. A green local gate + green CI = Tier 1 done.

---

## 2. Tier 2 — live-app qualification harnesses

Each harness boots the REAL app (headless CDP or visible XWayland) against a dedicated runner and writes a receipt under `.cache/<proof>/`. Run one at a time; visible-app harnesses need a logged-in graphical session (they auto-detect `XAUTHORITY`).

| Harness | Command | Proves | ~Time |
|---|---|---|---|
| Endurance soak | `./scripts/run-soak.sh` | 8 h / 100 real requests, RSS stability, zero failures | ~8 h (`--rehearse` = short smoke) |
| Skills acceptance | `./scripts/run-skills-acceptance.sh` | item 10: import → derive → review gate (real native dialog) → version-bound activate → reuse pin → rollback → malicious/credential refusal → real-folder import | ~10 min |
| Help-layer OS proof | `./scripts/run-help-layer-os-proof.sh` | item 20: real OS key injection (Alt+1/3, Ctrl+/, Shift+?, Ctrl+Shift+N) + tooltip persistence across restart | ~2 min |
| Coding DoD | `node scripts/qualify-coding-dod-live.cjs --run` | item 14: segmented execution, crash recovery, receipts | ~15 min |
| Segmented execution | `node scripts/qualify-segmented-execution-live.cjs --run` | long tasks survive interruption and resume | ~10 min |
| Runner recovery | `node scripts/qualify-runner-recovery-live.cjs --run` | app recovers when the inference runner dies mid-run | ~5 min |
| Two-layer UX | `./scripts/run-two-layer-proof.sh` | item 19: simple/advanced layer split, collapse forces chat | ~2 min |
| Guided setup | `./scripts/run-guided-setup-proof.sh` | first-run onboarding + environment detection | ~2 min |
| Channels panel | `./scripts/run-channels-panel-proof.sh` | item 6: channels UI, connect flow, owner-key rule | ~2 min |
| Web deliver | `./scripts/run-web-deliver-proof.sh` | research digest delivery path | ~2 min |
| Real-model QA | `node test/qualify-real-model.cjs` | end-to-end answers against a real model (needs `INFERINT_QUALIFY_BASE_URL` / `_MODEL` / `_PROMPT` env) | ~5 min |

**Pass criteria:** exit 0 AND the machine marker (`SOAK_OK`, `SKILLS_ACCEPTANCE_OK`, `HELP_LAYER_OS_OK`, …) AND the receipt's `passed: true`. The `run-*-proof.sh` headless wrappers exec the app harness directly; those harnesses write `result.json` (`passed: true`) into their run root — non-zero exit or `error.txt` = fail.

**Known environment limits (recorded, not bugs):**
- On Wayland desktops the portal folder chooser is a Wayland-native window that X11 tooling cannot drive; skills P8 proves folder import through the app's own service instead (documented in its receipt).
- Model files >2 GiB must be hashed streaming (harnesses do this).

---

## 3. Tier 3 — manual desktop walkthrough

Run on a real session (tessera desktop, or Windows via The Computer). Use the shim or desktop entry. Work top to bottom; each step lists the expected result.

**A. First boot & onboarding**
1. Launch the app. First run shows guided setup; existing installs skip it.
2. Environment detection runs (hardware, servers). Accept defaults.
3. The resident lifeline (`127.0.0.1:8084`) should appear via autodetection; connect to it for all model-dependent steps below.

**B. Help layer (item 20)**
4. `Shift+?` opens the shortcut guide; close it.
5. Hover any control → tooltip appears; `Ctrl+/` toggles tooltips off/on; the setting survives a full restart.
6. `Alt+1` → chat view, `Alt+3` → dashboard, `Ctrl+Shift+N` → new conversation.

**C. Chat (core)**
7. Send a prompt to the connected model; streaming answer appears; Stop works mid-stream.
8. Restart the app; conversation history persists; the lifeline connection re-attaches.

**D. Skills (item 10)**
9. Import a skill folder (must contain `SKILL.md`; keep instructions under ~12k chars) and a pasted skill.
10. Derive from the imported skill → a draft version appears; it stays **draft** until reviewed.
11. Review gate: preview the derived version, then activate through the confirmation dialog. The activation is version-bound.
12. Use the skill in a new conversation (reuse pin); then roll back — selection unpins, state restores.
13. Negative checks: import a skill containing an obvious secret → refused pre-model ("appears to contain credentials"); a tampered active artifact → refused at the review gate (quarantine).

**E. Memory (item 9)**
14. Add a memory entry; search it back. Toggle auto-capture off/on; confirm the toggle persists.

**F. Coding (item 14)**
15. Start a coding task in the coding mode (mode pin holds); attach a small file; interrupt mid-run; resume — segments continue, no duplication.

**G. Web research (item 13)**
16. Run a research job; corroboration counts appear; digest delivers to the conversation.

**H. Channels (item 6)**
17. Open the channels panel; connect a channel. **Owner rule: you type the platform credentials yourself — never paste them to anyone/anything else.** Send and receive a message; the answer returns only to the channel the question came from (no cross-channel fan-out).

**I. Two-layer UX (item 19)**
18. Toggle Simple ↔ Advanced; Advanced exposes the full view set; collapsing back forces the chat view.

**J. Settings & adoption**
19. Model currency / adoption consent screens behave; native settings apply without restart loops.

**K. Backup & resilience**
20. Export a backup archive; restore it into a clean data root; state comes back intact.

**L. Credential handoff (security)**
21. Full plan: `docs/manual-test-plan-credential-handoff.md` — vaulted secrets (`[[vault:...]]` references, no plaintext persistence, echo backstop). Use a **throwaway** secret for every test, never a production credential.

---

## 4. Safety rules (non-negotiable)

- **Never touch the resident lifeline `:8084`** from harnesses; they own their scratch ports and data roots.
- One visible-app harness at a time (window/xdotool contention).
- Gates only with pinned node v24, `TMPDIR=/tmp`, `umask 022`.
- Commit messages: write to a file and `git commit -F <file>` (heredoc messages with lifecycle words get blocked by the gateway filter).
- Credential tests: throwaway secrets only.
- Do not reboot tessera; do not run system-level GPU resets — diagnose and offer options instead.

## 5. Acceptance criteria & receipts

- **Tier 1:** 0 fail locally + CI green.
- **Tier 2:** machine marker + `passed: true` receipt + pinned under `resources/parity/<slug>-<shortrev>.json` after a clean-tree run.
- **Tier 3:** every checkbox above passes on the target box; failures are fixed or recorded as known limitations with an honest scope statement.
- Receipts are evidence, not claims: every asserted field comes from the live run; state what the proof does NOT cover.

## 6. Current receipts (pinned)

- `resources/parity/item10-skills-acceptance-e7fe501.json` — skills lifecycle, 11/11 phases
- `resources/parity/item20-help-layer-os-e7fe501.json` — help layer, 5/5 real-OS-key phases
- `resources/parity/endurance-soak-100req-2dc4d4f.json` — 8 h / 100-request soak, 100/100, 0 failures
- `resources/parity/item14-coding-dod-acceptance-401a621.json` — coding DoD (format precedent)

**Open (external dependencies, unchanged since the 2026-12-25 freeze):** items 13/16/19/21/22 partials — real platform credentials for live channel verification, clean-machine install qualification, Windows blockers, backup/restore + watchdog journey.