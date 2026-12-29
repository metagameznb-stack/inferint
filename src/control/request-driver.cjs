"use strict";
// Scoped request control for inference-only adapters. No process/model lifecycle
// authority is granted merely to use native fields in Inferint's own requests.
// Camp 7: every inference-only environment names itself in its branch. The scope
// line is what the control dashboard shows, so a scoped environment must never
// present an anonymous, one-size-fits-all panel.
const ENVIRONMENTS = {
  "openai-compatible": "OpenAI-compatible server",
  tabbyapi: "TabbyAPI",
  koboldcpp: "KoboldCpp",
  tgi: "Text Generation Interface",
  vllm: "vLLM",
  sglang: "SGLang",
  halogen: "Halogen",
  "mlx-lm": "MLX-LM",
  lmdeploy: "LMDeploy",
};
function create(info = {}) {
  const kind = String(info.kind || "");
  const env = ENVIRONMENTS[kind] || kind;
  return {
    defs: [],
    actions: [],
    scope: env
      ? env + ": Inferint request settings only; no server lifecycle control"
      : "Inferint request settings only; no server lifecycle control",
    authorize: async (_c, model) => ({
      mode: "inferint-request-settings-only",
      model,
    }),
    read: async (c, b) => {
      const entry = c.models.find((m) => m.id === b.model);
      if (!entry) throw Error("Selected model no longer listed");
      const {
        modelContext,
        modelProperties,
      } = require("../inference/model-profile.cjs");
      const params = modelProperties(c, b.model)?.default_generation_settings
        ?.params;
      return {
        version: c.version,
        model: b.model,
        context: modelContext(c, b.model),
        vocabSize: entry.metadata?.n_vocab ?? null,
        compatibility: require("./generation.cjs").samplerCompatibility(
          params?.samplers,
        ),
        values: {},
        public: { requestOnly: true },
      };
    },
    execute: async () => {
      throw Error("This adapter has no server lifecycle authority");
    },
    verify: async () => {
      throw Error("This adapter has no server lifecycle verifier");
    },
    restore: async () => {
      throw Error("This adapter has no server lifecycle restore operation");
    },
  };
}
module.exports = { create, ENVIRONMENTS };
