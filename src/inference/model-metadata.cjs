"use strict";
// Keep useful model advertisements without copying arbitrary provider secrets,
// executable objects or an unbounded model configuration into saved connections.
const EXACT = new Set(
  "context_length max_context_length max_model_len max_input_tokens max_output_tokens max_tokens max_position_embeddings original_max_position_embeddings model_max_length n_ctx_train n_ctx num_ctx rope_scaling rope_parameters factor type rope_type original_context_length num_nextn_predict_layers num_mtp_layers mtp_num_layers n_predict_layers nextn_predict_layers architectures model_type capabilities tools supports_tools tool_calling trained_for_tool_use mtp max_context_tokens modes low medium high xhigh max adaptive disabled between_tools mtp_num_hidden_layers text_config mtp_config supported_parameters supported reasoning thinking effort levels supported_effort_levels thinking_budget budget_tokens temperature top_p top_k min_p presence_penalty frequency_penalty repetition_penalty seed stop speculative_decoding speculative_config speculative_algorithm speculative_method speculative_enabled speculative_draft_model_path speculative_num_draft_tokens method enabled draft_model model num_speculative_tokens max_new_tokens min_tokens max_new_tokens_limit num_hidden_layers num_attention_heads num_key_value_heads head_dim hidden_size quantization_config quant_method bits group_size torch_dtype dtype config model_config generation_config limits defaults parameters parameters_supported".split(
    " ",
  ),
);
function allowed(key) {
  return (
    EXACT.has(key) ||
    /^[a-zA-Z0-9_-]+\.(?:context_length|nextn_predict_layers|mtp_num_layers)$/.test(
      key,
    )
  );
}
function metadata(value) {
  let nodes = 0;
  function visit(v, depth) {
    if (++nodes > 6000 || depth > 9) return undefined;
    if (
      v === null ||
      typeof v === "boolean" ||
      (typeof v === "number" && Number.isFinite(v))
    )
      return v;
    if (typeof v === "string") return v.slice(0, 2048);
    if (Array.isArray(v))
      return v
        .slice(0, 128)
        .map((x) => visit(x, depth + 1))
        .filter((x) => x !== undefined);
    if (v && typeof v === "object") {
      const out = {};
      for (const [k, x] of Object.entries(v).slice(0, 1024)) {
        if (!allowed(k)) continue;
        const next = visit(x, depth + 1);
        if (next !== undefined)
          Object.defineProperty(out, k, { value: next, enumerable: true });
      }
      return out;
    }
    return undefined;
  }
  const out = visit(value, 0) || {};
  if (Buffer.byteLength(JSON.stringify(out)) > 128 * 1024) return {};
  return out;
}
module.exports = { metadata };
