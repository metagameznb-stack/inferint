# YaRN and modular setting compatibility

Controls are grouped into Generation, Context/concurrency, Compute, KV cache, Context extension/YaRN and Advanced YaRN tuning. Each setting remains its own module field. A setting may be conditional, unsupported, or unknown. Unsupported/unknown compatibility disables all its inputs, including reset/default controls; the reason remains visible. Required settings are checked both by the widgets and by transaction validation. Offline observations disable editing. A future runner adapter can attach per-setting compatibility evidence without rewriting the widgets.

YaRN controls cover scaling method, extension factor, original context, extrapolation mix, attention magnitude and fast/slow correction. Linear scaling is visible but disabled for the current profile. Values come only from observed command-line flags. Missing flags stay unknown; documented sentinel defaults are selectable requests, not invented current values.

The initial conditional profile matches GGUF architecture qwen35, name Qwen3.5-4B and native context 262144, with llama.cpp b11960. RoPE frequency overrides disable the factor control to avoid conflicting configurations. Model identity is metadata-based, not a cryptographic validation of the weights. Other model/build pairs and unmapped runner adapters show grey controls with a reason.

Primary evidence:
- Installed llama-server b11960 --help exposes --rope-scaling, --rope-scale, --yarn-orig-ctx, --yarn-ext-factor, --yarn-attn-factor, --yarn-beta-slow and --yarn-beta-fast.
- [Qwen model documentation](https://huggingface.co/Qwen/Qwen3.5-4B#processing-ultra-long-texts) documents 262144 native context, factor 4 and up to 1010000 tokens, and warns that static scaling can affect short-text behavior. Its deployment examples cover other frameworks; those examples alone do not validate llama.cpp.
- A separate local b11960 process successfully applied YaRN factor 2 with original context 262144 through Inferint's checkpoint/restart/health/model verification. Short inference recalled the saved identifier with YaRN retained across Q8/Q4/F16 KV reloads. This verifies flags, startup and short inference, not million-token allocation or long-context quality.

Effective context bound under an explicit YaRN factor is min(native context * factor, documented extended maximum), intersected with any explicit runner bound. Slot multiplication applies only to llama.cpp total context. Original context must be 0 (runner selects model training context) or the observed native context. Tuning ranges without a runner-reported maximum remain labelled editor policy. Hardware headroom is assessed separately. Apply extension settings, then refreshed context controls expose the new effective ceiling; nothing automatically increases context or reloads the user's model merely by displaying the dashboard.

## Reload review correction (0.9.1)

Reload/load review includes staged settings. Previously the separate Reload button sent an empty patch, so it successfully restarted the old configuration while the staged YaRN choices disappeared. The original user transaction and observed command line confirmed there were no YaRN flags. Failed apply preserves the draft; unload refuses to silently discard it. Missing scaling flags now read "No explicit scaling flag", with source text explaining that runtime scaling is unreported. No enabled state is inferred from an earlier UI selection.
