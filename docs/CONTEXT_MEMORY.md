# Context and memory module

Inferint 0.7 displays current input tokens, free input capacity after a reply reservation, per-slot active context, and encode/prefill and decode/generation rates. Missing rates remain unknown. Runner template/tokenizer counts are labelled separately from conservative UTF-8 estimates. Final request usage can differ because server preprocessing adds overhead. Draft counting is automatic only on loopback endpoints.

Each conversation has persistent automatic compression enable/disable and a threshold from 50% to 95%, including reserved reply tokens. Manual compression, progress and cancellation are available. Earlier complete turns are summarized in bounded requests; recent user/assistant/tool groups remain intact. An archive precedes summarization. Failure retains the original. Oversized requests are rejected before inference rather than silently dropping history. Conversation compression changes text; KV quantization changes precision and requires a runner reload.

The token inspector uses llama.cpp public /tokenize and /detokenize APIs with size and vocabulary checks. Other adapters report that no public token-ID endpoint is mapped. No private SDK or guessed API is called. Tokens are model-specific.

Scoped llama.cpp controls expose matched key/value F16, Q8_0 and Q4_0, Flash Attention and GPU KV placement for the validated b11960 build. Quantized KV requires explicit Flash Attention under Inferint policy. Changes go through normal review, checkpoint, restart, health/model verification and rollback. Launch flags are evidence of requested precision, not independent proof of physical allocation. Other runner adapters retain only their mapped controls.

Assessments read bounded GGUF architecture metadata from an observed local model path, or available native metadata. Per-layer KV bytes account for quantization block overhead. Hybrid models include only explicitly identified full-attention layers: recurrent state, checkpoints, alignment and graph/work buffers remain excluded. Missing dimensions yield unknown geometry.

RAM and dedicated VRAM are separate pools. Planning reserves the larger of 2 GiB/15% VRAM and 8 GiB/10% RAM. Stale samples suppress suggestions. Candidates are bounded by model metadata, current slot count, and the effective control bound. The context control uses model and explicit runner limits when available; a fallback policy range is labelled when capability evidence is missing. A model training context is not a promise that the hardware can allocate it. Cache precision can affect quality; candidates require actual load and workload validation. No hardware check is an allocation guarantee.

## Verification on this platform

81 automated tests passed. An isolated b11960 server applied Q8_0, Q4_0 and F16 through the transaction service and recalled INFERINT_KV_7391 after each restart. Public tokenizer round-trip returned the original text. Real summarization reduced measured input from 3,768 to 1,073 tokens, retaining an original archive and complete recent turns. A second leading system message caused a reproducible Jinja failure; request preparation now combines contiguous leading system text, shared by token counting and inference, without rewriting saved history.

## Current values and capability bounds

Current control values come from runtime reports or observed launch flags, with source labels on each control. A launch request does not prove physical placement or backend activation. Unspecified flags remain unknown. Staged changes and Inferint request overrides remain separate from observed runner state.

Context editor bounds use the model metadata maximum (multiplied by selected slots for llama.cpp total context), intersected with any explicit runner capability maximum. The same resolver validates preview and apply, including a changed slot count. Other schema editor ranges remain explicitly policy bounds while runner/model maximums are unreported; they must not be presented as discovered capabilities. Hardware assessments remain advisory and do not redefine model/runner capability maxima.
