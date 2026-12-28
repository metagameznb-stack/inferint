# Environment preparation — install-time discovery → dependency/driver install

Direction (Mike, 2026-12-28): "We need to install dependencies and drivers as needed and ensure the environment is prepped based on what we find on install." This plan turns the current advisory-only boundary into a consented preparation pipeline. Climb-plan methodology applies (`climb-plan` skill): each phase is an independently shippable camp with its own verification.

## 1. Target state (observable)

On a clean Windows PC:

1. Install Inferint. First run discovers hardware, OS, and existing runtimes (this already works — see §2).
2. The app presents a concrete **prep plan**: what is missing versus what the chosen backend needs — e.g. "RTX 5070 Ti needs a CUDA 12 runtime build (none installed)", "GPU driver 32.0.15.x is below the 528.xx minimum for the recommended backend", "VC++ redistributable absent", "model bundle not present".
3. The user approves items (individually or all). The app installs from checksum-pinned sources through the existing native worker custody path, verifies each artifact, records a receipt per item, and rolls back on failure.
4. First inference then works with only user clicks (approvals), no manual downloads.

Done = a clean-PC acceptance journey (independent machine, mirrors the alpha qualification process) passes end-to-end: bare Windows → discovered → prepped → working inference.

## 2. Research verdict (durable facts — verified in repo, citable)

- **Discovery already exists and is evidence-based.** `src/platform.cjs` enumerates GPUs via nvidia-smi (win32 + linux), `Win32_VideoController` (win32 fallback), DRM sysfs (linux, incl. unified-memory APU signature); CPU/AVX2/RAM; listening endpoints. `src/backend-compatibility.cjs` reads LM Studio runtime manifests — including `minimum_driver_version`, `gpu.targets` (compute capability) and `deviceTargets` (gfx targets) — and `assess()` produces per-GPU-category advice (blackwell / legacy / modern / amd-ROCm / intel-Vulkan / apple-Metal) with candidate runtimes and suggested commands.
- **The current boundary is explicit and deliberate.** Code and docs state discovery "does not grant runtime installation or process authority" and the setup flow "does not install missing runtimes, models, dependencies or drivers" (`docs/AUTOMATIC_SERVER_SETUP.md`). This plan changes that boundary **under consent**, never silently.
- **A proven install pattern already exists as advice.** The compatibility layer surfaces `lms runtime get "llama.cpp:cuda12"` / `lms runtime select <id>` commands for users to run manually. Phase 2 turns exactly these into app-executed, consented actions.
- **Deployment capture reproduces configured setups but excludes runtimes.** `Setup.cmd` packages (app + speech/vision/embedding runtimes) copy to a destination PC without installing anything missing (`docs/CONFIGURED_DEPLOYMENT.md`). Prep fills precisely this hole.
- **Two risk classes must stay separate.**
  - *User-writable runtime builds* (llama.cpp CUDA/Vulkan/ROCm variants): plain downloads into user space — automatable with consent.
  - *OS-level drivers/system packages* (GPU drivers, VC++ redist): vendor-packaged, often need elevation — guided-first, elevation always prompts, never silent.
- **Driver requirements are already machine-readable** in runtime manifests (`minimum_driver_version`), and observed driver versions are already collected (nvidia-smi `driver`, Win32_VideoController `DriverVersion`, DRM kernel driver). Gap analysis needs no new discovery primitive for the common path.
- **Model strategy is decided:** no packaged models — provisioning comes from Hugging Face minimal-model downloads via `2026-12-28-model-provisioning.md`; prep-plan carries models as an item kind referencing that plan.

## 3. Build order (each phase independently verifiable and shippable)

1. **Phase 1 — prep-plan contract (gap analysis, advisory only).** Extend `backend-compatibility.cjs` (or a new `src/environment/prep-plan.cjs`) to compute *required vs observed*: required framework/target per GPU category, required minimum driver API vs observed driver, OS dependency presence (VC++ redist on Windows), runtime-build presence, model presence. Output is a typed prep-plan record: `{item, kind: runtime|driver|osdep|model, required, observed, gap, source, riskClass, reversible}`. Fixture-unit-tested; no installs. **Camp value even if nothing else ships: better, concrete advice replacing prose recommendations.** Riskiest uncertainty is deliberately NOT here — discovery is proven.
2. **Phase 2 — consent + install execution.** Prep-plan UI on the first-run/managed-runners surface; per-item explicit approval (matching the existing native launch confirmation pattern); install executed through the native worker with custody checks; checksum verification of every downloaded artifact; per-item receipts; failure → rollback + honest receipt (never a fabricated success). Live proof on a scratch target.
3. **Installer/first-run integration.** Hook prep into `Setup.cmd` and the first-run discovery screen: after environment approval, offer the prep plan; resume-from-camp semantics (interrupted prep restarts at unverified items only). Models are provisioned via the model-provisioning plan (`2026-12-28-model-provisioning.md`): no bundles; HF minimal-model downloads driven by the install-time capability questionnaire.
4. **Phase 4 — driver class.** Minimum-driver detection vs vendor requirements (manifest field + nvidia-smi/Win32 observed versions); guided vendor download links first; optional consented auto-install **with elevation prompt always visible**; post-install re-verification of the observed driver version (evidence, not assumption).
5. **Phase 5 — clean-PC acceptance.** Independent-machine qualification journey (the alpha process): bare Windows → first run → prep plan → approvals → installs → working inference. Receipts pinned under `docs/qualification-*/`.

Decisions made for this plan (steerable):
- **Windows-first** (production install platform; Linux discovery already exists and Phase 1 produces Linux prep-plans too, install execution lands Windows-first).
- **Drivers: guided + consented, never silent, elevation always prompted.**
- **Runtime builds: consented auto-install acceptable** (user-writable, checksum-pinned).
- **Model strategy decided (Mike, 2026-12-28): no packaged models.** Install-time capability questionnaire + Hugging Face minimal-model provisioning replaces bundling; see `2026-12-28-model-provisioning.md`. Prep-plan carries models as an item kind sourced from that plan.

## 4. Safety model (non-negotiable)

- Discovery stays **read-only** until explicit consent. Nothing installs, elevates, or downloads without a user-visible approval.
- Every install: visible source, checksum verification, recorded receipt, rollback path where the vendor allows. Unverifiable artifact = refusal, not warning.
- Never install over or restart a working/resident server without the existing drain/health-gate discipline.
- Advice honesty survives: "unverified" labels carry into prep-plan items; a gap that cannot be verified is reported as unknown, never guessed.
- Risk-class separation (§2) is enforced in the contract, not by convention.
- The resident lifeline and other hosts' processes remain untouchable by any prep path.

## 5. Verification per phase

- Unit: fixture tests for prep-plan computation (required-vs-observed matrices per GPU category, driver-version comparison, missing-dep detection), gated by `TMPDIR=/tmp node --test test/*.test.cjs` (0 fail) + CI on push.
- Live: scratch-target proofs for install execution (Phase 2+), receipts written from real runs only.
- Final: clean-PC acceptance journey (Phase 5) as the qualification gate.