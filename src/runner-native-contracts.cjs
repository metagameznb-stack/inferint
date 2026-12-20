"use strict";
// Native exceptions live with adapter contracts, rather than shared consumers.
// Metadata and generated catalogs do not widen these version-specific mappings.
const qualifiedCpp = (c) => /^b11960(?:-|$)/.test(c.version || "");
const cppTokenizer = {
  encodeSource: "Runner /tokenize; no inference",
  decodeSource: "Runner /detokenize; IDs are specific to this tokenizer",
  measureSource:
    "Runner chat template + tokenizer (text input); request overhead may vary",
  routes: ["/tokenize", "/detokenize", "/apply-template"],
  encode: async (request, text, { special = false } = {}) =>
    (
      await request("/tokenize", {
        content: text,
        add_special: false,
        parse_special: special,
      })
    ).tokens,
  decode: async (request, tokens) =>
    (await request("/detokenize", { tokens })).content,
  measure: async (request, messages, tools, connection) => {
    const result = await request("/apply-template", {
      model: connection.model,
      messages,
      ...(tools.length ? { tools } : {}),
      add_generation_prompt: true,
    });
    if (typeof result.prompt !== "string") throw Error("Template unavailable");
    return (
      await request("/tokenize", {
        content: result.prompt,
        add_special: false,
        parse_special: true,
      })
    ).tokens;
  },
};
function cpp(c) {
  return {
    dashboard: {
      perSlot: true,
      slots: true,
      flags: DASHBOARD_FLAGS,
      skipRows: ["context.per_slot", "runner.parallel"],
    },
    contextSemantics: "total",
    slots: c.props?.total_slots ?? 1,
    tokenizer: cppTokenizer,
    sampling: qualifiedCpp(c)
      ? [
          "temperature",
          "top_p",
          "top_k",
          "min_p",
          "repeat_penalty",
          "repeat_last_n",
          "presence_penalty",
          "frequency_penalty",
          "seed",
        ]
      : ["temperature", "top_p"],
    kvFormats: qualifiedCpp(c) ? ["f16", "q8_0", "q4_0"] : ["f16"],
    kvControl: true,
    dependencyCalibration: qualifiedCpp(c),
    slotRequest: { field: "id_slot", cacheField: "cache_prompt" },
    nativeSlotFamily: "llama.cpp.slot",
    nativeSlotProtocol: qualifiedCpp(c) ? "llama.cpp.slot/b11960" : null,
    toolTemplateMeasurement: true,
  };
}
function ollama(c, { model, binding }) {
  const info=c.native?.shows?.[model]?.model_info;
  return {
    ...(info?.["tokenizer.ggml.pre"]==="qwen2" && info?.["tokenizer.ggml.model"]==="gpt2"
      ? {tokenizer:{routes:["/api/show"],localBpe:true}} : {}),
    modelAliases: [binding?.authority?.nativeSettingsModel?.instanceId].filter(Boolean),
    targetModel: binding?.authority?.nativeSettingsModel?.instanceId || binding?.authority?.optimization?.instanceId || model,
    modelLimit: require("./inference/ollama-state.cjs").inventory(c.native, model).modelLimit ?? c.models?.find(m=>m.id===model)?.ollama?.modelLimit ?? null,
    modelFields: c.native?.shows?.[model]?.model_info ?? null,
    modelFieldsSource: "Ollama /api/show model_info",
    toolOverheadUnmeasured: true,
  };
}
function lmstudio(c, { model, binding }) {
  return {
    modelAliases: [
      binding?.authority?.instanceId,
    ].filter((v) => typeof v === "string"),
    targetModel: binding?.authority?.instanceId || model,
    modelLimit:
      c.native?.lmModels?.models?.find(
        (m) => m.key === (binding?.authority?.modelKey ?? model) || m.loaded_instances?.some(i=>i.id===model),
      )?.max_context_length ?? null,
  };
}
module.exports = { cpp, ollama, lmstudio };

const DASHBOARD_FLAGS = [
  [
    "capacity",
    "Total context requested",
    ["--ctx-size", "-c", "--max-context"],
  ],
  ["capacity", "Request slots requested", ["--parallel", "-np"]],
  [
    "compute",
    "GPU layers requested",
    ["--gpu-layers", "--n-gpu-layers", "-ngl"],
  ],
  ["compute", "Flash attention requested", ["--flash-attn", "-fa"]],
  ["compute", "Generation CPU threads", ["--threads", "-t"]],
  ["compute", "Prompt CPU threads", ["--threads-batch", "-tb"]],
  ["compute", "Batch size", ["--batch-size", "-b"]],
  ["compute", "Micro-batch size", ["--ubatch-size", "-ub"]],
  [
    "compute",
    "Speculative draft model requested",
    ["--model-draft", "-md"],
  ],
  [
    "compute",
    "Speculative draft token limit requested",
    ["--draft-max", "--draft"],
  ],
  [
    "compute",
    "Speculative draft token minimum requested",
    ["--draft-min"],
  ],
  ["compute", "GPU devices", ["--device", "-dev"]],
  ["cache", "KV key format", ["--cache-type-k", "-ctk"]],
  ["cache", "KV value format", ["--cache-type-v", "-ctv"]],
  ["cache", "KV format", ["--kv"]],
  ["cache", "Unified KV cache", ["--kv-unified"]],
  ["model", "Model file", ["--model", "-m", "--native"]],
  ["model", "Vision projector", ["--mmproj", "-mm"]],
  ["model", "Model alias", ["--alias", "-a"]],
  ["model", "Reasoning mode requested", ["--reasoning", "-rea"]],
  ["model", "Reasoning output requested", ["--reasoning-format"]],
  ["model", "Jinja templates", ["--jinja", "--no-jinja"]],
  ["server", "Listen address", ["--host"]],
  ["server", "Port", ["--port"]],
  ["server", "Allowed browser origins", ["--cors-origins"]],
  [
    "server",
    "Cross-origin credentials",
    ["--cors-credentials", "--no-cors-credentials"],
  ],
  ["server", "Slot monitoring endpoint", ["--slots", "--no-slots"]],
  ["server", "Configuration file", ["--config"]],
];

function strata() {
  return {
    dashboard: {
      slots: true,
      nativeContext: true,
      flags: DASHBOARD_FLAGS,
      skipRows: ["context.per_slot", "runner.parallel"],
    },
  };
}
module.exports.strata = strata;
