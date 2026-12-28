"use strict";
const { models } = require("./inference-server.cjs");
const [first, second] = models;
// Independent wire examples. Explicit launch adapters must stay anonymous on the wire.
const cases = {
  "llama.cpp": {
    "/props": {
      build_info: "b11960",
      default_generation_settings: { n_ctx: 8192 },
    },
  },
  ollama: {
    "/api/version": { version: "0.5.1" },
    "/api/tags": { models: models.map((name) => ({ name })) },
    "/api/ps": { models: [{ name: second, context_length: 8192 }] },
  },
  lmstudio: {
    "/api/v1/models": {
      models: models.map((key) => ({
        key,
        type: "llm",
        loaded_instances: [{ id: key, config: { context_length: 8192 } }],
      })),
    },
  },
  strata: {
    "/v1/status": { service: "strata", engine: "fixture", loaded: true },
  },
  loom: {
    "/v1/models": {
      object: "list",
      data: models.map((id) => ({
        id,
        object: "model",
        context_length: 8192,
        loom: { registration: "ready", device: "amdgpu", pool: "fixed" },
      })),
    },
    "/v1/status": {
      object: "list",
      data: models.map((id) => ({
        id,
        context_length: 8192,
        loom: { registration: "ready" },
      })),
      server: { worker_count: 8, held_requests: 0 },
    },
  },
  vllm: {
    "/version": { version: "0.12.0" },
    "/v1/models": {
      object: "list",
      data: models.map((id) => ({
        id,
        object: "model",
        root: "/models/" + id,
        owned_by: "vllm",
        max_model_len: 8192,
      })),
    },
  },
  sglang: {
    "/model_info": {
      model_path: "/models/qwen",
      served_model_name: first,
      is_generation: true,
    },
    "/server_info": {
      version: "0.5.8",
      model_path: "/models/qwen",
      max_total_num_tokens: 16384,
      internal_states: [],
    },
  },
  tabbyapi: {
    "/.well-known/serviceinfo": {
      software: {
        name: "TabbyAPI",
        repository: "https://github.com/theroyallab/tabbyAPI",
      },
      api: { openai: { relative_url: "/v1" } },
    },
  },
  koboldcpp: {
    "/api/extra/version": { result: "KoboldCpp", version: "1.0", llm: true },
    "/api/v1/model": { result: first },
  },
  tgi: {
    "/info": {
      router: "text-generation-router",
      version: "3.0",
      model_id: first,
      max_total_tokens: 8192,
      max_input_tokens: 4096,
    },
  },
  halogen: {
    // Halogen's health probe requires a llama-shaped props response.
    "/props": { build_info: "backend" },
    "/health": {
      version: { api: "1", engine: "1" },
      checkpoint_format: "gguf",
      cache_counters: "/cache",
      drafters_available: ["serial", "mtp"],
      engine: { responds: true },
    },
  },
  "mlx-lm": {},
  lmdeploy: {},
  "openai-compatible": {},
  "anthropic-compatible": {},
};
module.exports = cases;
