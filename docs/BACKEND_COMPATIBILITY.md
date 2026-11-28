# Backend compatibility — Inferint 0.11.0

The dashboard now includes a deterministic Backend compatibility module. Model capability declarations are not treated as proof that the installed runtime executes those capabilities correctly.

## Evidence and advice

- NVIDIA compute capability is queried using nvidia-smi compute_cap during hardware inventory. Unsupported queries remain unknown. An RTX 50-series name can supply an explicitly labelled family inference, never a fabricated compute capability.
- For local LM Studio, runtime manifests and next-load preferences are located beneath the verified listener executable's ancestry. Running backend identities come from descendant executable paths, independently of preferences. Process command lines and API credentials are not collected for this feature.
- Installed packages, selected next-load defaults and running backends appear separately. A new selected default does not clear a mismatch while an old backend is still running. Offline evidence is labelled stale.
- Runtime metadata is bounded and narrowly projected. CLI suggestions use fixed commands and validated package identifiers; the renderer inserts text rather than executable HTML. The panel does not execute installation or selection commands or grant process authority.

| Hardware evidence | Advice |
|---|---|
| Blackwell / RTX 50-series | Prefer LM Studio CUDA12; require an architecture-matched package, appropriate driver and actual model feature tests. CUDA11 produces a mismatch warning. A family label does not establish the toolkit minor version. |
| Maxwell / Pascal / Volta, known CC below 7.5 | Warn about CUDA13. Suggest only an installed CUDA12 candidate whose manifest explicitly lists that GPU target. Do not suggest a generic latest CUDA12 download for legacy hardware. Otherwise evaluate a verified legacy build, Vulkan support, or CPU. |
| Turing / Ampere / Ada / Hopper | Match architecture and driver requirements; avoid upgrading purely because the version number is higher. |
| Older, unknown or future architectures | Keep compatibility unverified; CPU baseline and explicit vendor/build verification. |
| Non-NVIDIA GPU | No CUDA recommendation; runner-specific Vulkan/ROCm/HIP/Metal/Intel support must be verified. |
| Mixed GPU generations | Separate advice for each device; no universal CUDA upgrade assumed. |

Minimum-driver metadata remains explicitly a CUDA driver-API requirement, not a NVIDIA display-driver version. This release does not compare those incompatible numbering schemes or certify the driver from a CUDA-family label. Unlisted manifest targets are unverified; PTX coverage is not invented. Linux process inspection has fixture-level coverage only; this release was validated on Windows. Native LM Studio x64 runtime naming is curated; other layouts/architectures remain unknown.

## This PC: CUDA12 migration

Official lms runtime get listed llama.cpp-win-x86_64-nvidia-cuda12-avx2@2.71.0 as compatible. It was installed alongside the existing 2.41.0 CUDA11 package, then selected with the official CLI. Previous preferences and model configuration were archived in E:/agent/runner-lab/evidence/cuda12-upgrade/ . The same model was unloaded/reloaded with its captured configuration. Original runtime remains installed for rollback.

Both 64x64 and 448x448 vision tests passed after migration (0.26 / 0.14 seconds). JSON Schema, reasoning, streaming chat/discovery and Inferint native reload/checkpoint/identifier-recall passed afterward. The running CUDA12 descendant executable and selected preference were independently confirmed. The upgrade changes both CUDA variant and package version; it proves this installed replacement resolves the tested failure, not which single low-level kernel/version caused the old failure.

## Validation

116 automated tests passed, including mixed/legacy/unknown hardware, next-load versus active-runtime disagreement, unavailable metadata, credential-free process ancestry and runtime identifier validation. Packaged UI test against the live LM Studio API passed with no renderer errors and showed the actual running CUDA12 process, next-load selection, compute capability 12.0 and installed packages. Reports/screenshots: E:/agent/runner-lab/backend-ui-0110/ . Earlier failure isolation: LMSTUDIO_FAILURE_INVESTIGATION_2026-11-07.md . No Linux hardware or older GPU was available for native execution validation.

## References

- https://lmstudio.ai/blog/lmstudio-v0.3.15 — RTX 50-series / CUDA12.8 support.
- https://developer.nvidia.com/blog/navigating-gpu-architecture-support-a-guide-for-nvidia-cuda-developers — CUDA13 removes pre-7.5 architecture compilation support.
- https://docs.nvidia.com/datacenter/tesla/drivers/latest/cuda-toolkit-driver-and-architecture-matrix.html — toolkit, driver and architecture distinctions.
- https://lmstudio.ai/docs/cli/runtime/runtime — official runtime management commands.
- https://lmstudio.ai/docs/developer/openai-compat/structured-output — supported JSON Schema request format.


## Environment changes are manual

Model downloads, inference-server installation/upgrades, GPU drivers, accelerator backends and other environment components must be recommendations, never automatic remediation. Show a simple copyable command only when its syntax, operating system, source and target component are established. Explain what it changes, prerequisites (including privileges and CLI availability), compatibility uncertainty, restart requirements and download location. Respect the configured storage drive; do not imply a command uses E: when the upstream CLI chooses its own storage.

The user copies and executes the command outside Inferint. Copying is not consent to execute, and discovery/reconnection must never trigger an installation. If there is no sufficiently verified command (especially a hardware-specific driver), provide the official instructions and identify what remains unknown instead of inventing an installer command. Avoid remote-script execution shortcuts. Existing reviewed controls for an already configured runner remain separate from environment installation or upgrades.

Current implementation exposes copy buttons for the existing curated LM Studio runtime commands. Other component types still require curated platform-specific guidance; no generic driver/model/server install command is fabricated.
