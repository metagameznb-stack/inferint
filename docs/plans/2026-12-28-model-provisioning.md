# Model provisioning — capability questionnaire, HF minimal models, unified model swap

Direction (Mike, 2026-12-28): do NOT package models. Ask on install what the user wants set up (vision, speech, image, etc.) and provision from Hugging Face based on the minimum model requirements already configured. After the fact, when a capability's model is unavailable, offer "model not available — download minimal and set up now?". The minimal model downloads from HF, and adding any new model for any capability becomes an easy switch under the model-swap button: browse to the new model's folder, or ask for an assessment and recommendation.

Supersedes the model-bundling question deferred in `2026-12-28-environment-prep.md` (P5). Climb-plan methodology applies.

## 1. Target state (observable)

1. **Install-time questionnaire.** First run (or Setup.cmd) asks which capabilities the user wants: chat, vision, speech (recognition + speaking), image generation, embeddings. Nothing downloads without this answer.
2. **Minimal provisioning.** For each chosen capability, the app resolves the minimum model profile that fits the observed hardware (existing `setup-fit` requirements), downloads the pinned minimal model from Hugging Face with checksum verification, and wires it into the capability panel. Receipts recorded per model.
3. **On-demand prompt.** Any capability panel whose selected source is missing/offline/unsupported offers "Model not available — download minimal and set up now?" One approval → provision → wired. No silent downloads, ever.
4. **Unified model swap.** The existing model-swap button (0.54.4 desktop picker) gains two routes for any capability:
   - **Browse to folder** — point at an existing local model (GGUF/safetensors folder); app assesses it (format, size vs hardware, capability match) and offers to adopt.
   - **Assessment & recommendation** — the currency pipeline produces a cited shortlist for that capability scope ranked against observed hardware; user picks; app provisions it.
5. Done = clean-PC journey: bare install → questionnaire → downloads → every chosen capability works, with receipts; swap-to-folder and swap-to-recommendation both proven live.

## 2. Research verdict (durable facts — verified in repo, citable)

The machinery mostly exists; this workstream is wiring + policy, not new invention:

- **Minimum model requirements already exist:** `src/optimization/setup-fit.cjs` catalogs minimum profiles with measured GGUF sizes and memory allowances (qwen3-4b 2.50 GB/6 GiB, qwen2.5-3b 2.10 GB/4.5 GiB, qwen3-0.6b 0.40 GB/2 GiB) and `fit()` accounts for observed hardware including unified-memory APU detection. This is "the ones we have set up now."
- **HF download + verification already exists:** `src/deployment/setup-model.cjs` downloads from HF with pinned repo revisions and per-file SHA-256 (`pins` table), streams with hash verification, and reads GGUF headers post-download. Proven mechanism — provisioning reuses it rather than inventing a downloader.
- **HF assessment already exists:** `src/optimization/model-currency.cjs` scans HF per capability scope (chat=text-generation, vision=image-text-to-text, speech=automatic-speech-recognition, embeddings=sentence-similarity, image=text-to-image), estimates on-disk footprint (shard-sum vs min-quantization rules), infers fit against observed hardware with visible arithmetic, and ranks a cited shortlist. Advisory-only invariant: no model-family or parameter-count gates; never installs anything.
- **HF API semantics are documented** (inferint-qa skill `references/huggingface-api.md`): list/detail/tree endpoints, no benchmark scores available (never fabricate quality), `safetensors.totalFileSize` is an upper bound across quantizations.
- **Model swap button exists:** 0.54.4 desktop picker switches the shared primary model in-thread (MODEL_SWITCHING.md). The new routes extend this surface, not replace it.
- **Capability panels exist with source-selection patterns:** Vision (resident-first + Gemma 4 E2B on-demand secondary), Speech (resident-first + Nemotron/Magpie/Kokoro profiles), image generation. Each already distinguishes resident/local-fallback/custom — provisioning plugs into "custom/local" as a first-class managed source.
- **Boundary to preserve:** downloads are files; activation still flows through existing model/profile/worker custody rules. Provisioning never loads weights into a running server by itself.

## 3. Build order (each phase independently shippable)

1. **Phase 1 — provisioning contract (advisory, fixture-tested).** ✅ DONE (`src/optimization/provisioning.cjs` + `test/provisioning.test.cjs`, 10 tests). A typed plan record per capability: `{capability, minimumProfile, requiredBytes, memoryBytes, observedPresence, gap, pinnedRepo, pinnedFile, sha256, source, fitArithmetic}`. Computed from `setup-fit` requirements + observed hardware + local model inventory. Pure functions, fixture tests, no network in unit tests. Camp value: concrete "what's missing and what minimal fits" replaces guesswork in every capability panel.
2. **Phase 2 — install-time questionnaire + provisioning execution.** ✅ DONE (`7de8982` backend: `src/deployment/provision.cjs` + 4 IPC handlers + store state; `dcec9df` renderer: onboarding questionnaire + dashboard prompts; gate 2482/0). First-run capability selection persisted to state; each chosen capability provisions through the `setup-model` pinned-download path with checksum verification, disk-space precheck (`setup-fit`), per-model receipts, refusal memory.
3. **Phase 3 — "model not available" prompt.** ✅ DONE (shipped with Phase 2c: dashboard provisioning card shows "model not available — download <minimal> and set up now?" per missing capability; Download minimal / Not now; refusals persist via `provisioning-refuse`, no nag loop).
4. **Phase 4 — model-swap routes.** ✅ DONE (`b56378f`): "⇄ Swap…" beside the model selector (desktop-only) with browse-to-file assessment (`provisioning-assess-file` → format/architecture/size-vs-RAM/capability guess, honest unknowns) and Get-recommendations jump to the existing Model currency research + verified adoption. Known limit: one-click adopt of a browsed local GGUF as launch model still routes through the Model servers profile editor (settings-transaction custody preserved).
5. **Phase 5 — clean-PC acceptance.** ✅ DONE (receipts pinned under `docs/qualification-provisioning-2026-12-28/`, clean run on TheComputer at `7501222`: chat/speech/vision provisioned from scratch with SHA-256-verified downloads, receipts end the nag loop, both swap routes proven, zero failed steps). Bare install → questionnaire → downloads → capabilities work → both swap routes proven. Receipts pinned under `docs/qualification-*/`.
   **RUN STATUS (TheComputer, WSL2, RTX 5070 Ti, E: drive only):** the journey machinery is proven live — chat pinned download SHA-256-verified with receipt and present-skip on replan; consent dialogs name the real file/size; refusals persist; browse-to-file assesses real GGUFs; recommendations return cited shortlists; the Phase 3 prompt copy renders per capability. Acceptance runs exposed and fixed four provisioning bugs: (1) consent not wired at the handler level (`feaee28`); (2) non-GGUF files adopted then rejected post-download (`68d498c`); (3) unknown adoption architecture blocking verified GGUF (`ebc2954`); (4) component shards (mmproj/mtp/LoRA/dspark/dhook) adopted as models + download-ranked shortlists missing the catalog-minimum families (`9c009ed`, `f41a77c`). Final policy fixes: strictly minimal adoption (only verified files within the planned budget; planned family preferred — `whisper-small` over a larger Persian fine-tune) and receipts mark capabilities present so the plan never nags in a loop. Remaining open items: embeddings/image live resolution unproven (image generation needs a non-GGUF runtime path — out of the GGUF installer's scope); variant-selection policy (family-preferred vs largest-within-budget) is now family-preferred, Mike to confirm.

## 4. Safety model (non-negotiable)

- **No models in the package** (direction). Everything arrives by consented download or user-pointed folder.
- **Every download:** pinned repo revision + SHA-256 verification; verification failure = refusal, not warning; receipt per model; disk-space precheck before starting.
- **No silent downloads.** Questionnaire answer or explicit prompt approval gates every transfer. Refusals persist.
- **No fabricated quality claims.** Currency shortlists cite sources and show fit arithmetic; benchmark/quality stays unknown; HF provides none.
- **Files ≠ activation.** Provisioning downloads and registers; loading into servers/workers keeps existing custody, drain and health-gate rules.
- **Unknown stays unknown.** Hardware evidence gaps produce "cannot verify" items, never optimistic defaults.

## 5. Verification per phase

- Unit: fixture tests for the provisioning contract (fit arithmetic, gap detection, pin resolution), gated by `TMPDIR=/tmp node --test test/*.test.cjs` (0 fail) + CI.
- Live: scratch-target download proofs with real checksums (Phase 2+); receipts from real runs only.
- Final: clean-PC acceptance journey (Phase 5).