"use strict";
// One passive vocabulary for model facts and configurable server/request controls.
// A documented key is not an observed value, a model capability or apply authority.
const { metadata } = require("./model-metadata.cjs");
const EVIDENCE = require("./evidence.cjs");
const MODALITIES = require("./modalities.cjs");
const normalize = (s) =>
  String(s)
    .replace(/^--?/, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
const spec = (
  id,
  label,
  category,
  type,
  names = "",
  controlIds = [],
  extra = {},
) => ({
  id,
  label,
  category,
  type,
  names: names.split(" ").filter(Boolean),
  controlIds,
  ...extra,
});
const LIBRARY = Object.freeze([
  spec(
    "context.native_max",
    "Native model context limit",
    "Context",
    "integer",
    "",
    [],
    { readOnly: true },
  ),
  spec(
    "context.model_max",
    "Advertised model context ceiling",
    "Context",
    "integer",
    "",
    [],
    { readOnly: true },
  ),
  spec(
    "context.input_max",
    "Advertised input-token ceiling",
    "Context",
    "integer",
    "",
    [],
    { readOnly: true },
  ),
  spec(
    "context.active",
    "Active context per request/slot",
    "Context",
    "integer",
    "",
    [],
    { readOnly: true },
  ),
  spec(
    "context.size",
    "Configured context size",
    "Context",
    "integer",
    "--ctx-size --max-context --context-length --max-model-len --contextsize --session-len contextLength max_seq_len num_ctx OLLAMA_CONTEXT_LENGTH HALOGEN_CTX",
    ["context_tokens", "model.context_tokens"],
  ),
  spec(
    "generation.output_max",
    "Advertised output-token ceiling",
    "Generation",
    "integer",
    "",
    [],
    { readOnly: true },
  ),
  spec(
    "generation.max_tokens",
    "Reply-token budget",
    "Generation",
    "integer",
    "max_tokens max_completion_tokens max_output_tokens max_new_tokens num_predict --n-predict --predict --max-new-tokens",
    ["max_tokens"],
  ),
  spec(
    "generation.min_tokens",
    "Minimum output tokens",
    "Generation",
    "integer",
    "min_tokens min_new_tokens",
  ),
  spec(
    "reasoning.effort",
    "Thinking/reasoning effort",
    "Thinking",
    "string",
    "reasoning_effort output_config.effort effort",
  ),
  spec(
    "reasoning.enabled",
    "Thinking mode",
    "Thinking",
    "json",
    "thinking think enable_thinking anthropic_thinking --reasoning",
  ),
  spec(
    "reasoning.budget",
    "Thinking-token budget",
    "Thinking",
    "integer",
    "thinking_token_budget reasoning_budget_tokens thinking.budget_tokens inkling_thinking_budget --reasoning-budget",
  ),
  spec(
    "reasoning.format",
    "Reasoning output format",
    "Thinking",
    "string",
    "reasoning_format --reasoning-format",
  ),
  spec(
    "reasoning.include",
    "Include reasoning output",
    "Thinking",
    "boolean",
    "include_reasoning",
  ),
  spec(
    "sampling.temperature",
    "Temperature",
    "Sampling",
    "number",
    "temperature",
    ["temperature"],
  ),
  spec("sampling.top_p", "Top-p", "Sampling", "number", "top_p", ["top_p"]),
  spec("sampling.top_k", "Top-k", "Sampling", "integer", "top_k", ["top_k"]),
  spec("sampling.min_p", "Min-p", "Sampling", "number", "min_p", ["min_p"]),
  spec(
    "sampling.typical_p",
    "Typical-p",
    "Sampling",
    "number",
    "typical_p typical",
  ),
  spec("sampling.top_a", "Top-a", "Sampling", "number", "top_a"),
  spec("sampling.tfs_z", "Tail-free sampling", "Sampling", "number", "tfs_z"),
  spec(
    "sampling.repeat_penalty",
    "Repetition penalty",
    "Sampling",
    "number",
    "repeat_penalty repetition_penalty",
    ["repeat_penalty"],
  ),
  spec(
    "sampling.repeat_window",
    "Repetition window",
    "Sampling",
    "integer",
    "repeat_last_n repetition_penalty_range",
    ["repeat_last_n"],
  ),
  spec(
    "sampling.presence_penalty",
    "Presence penalty",
    "Sampling",
    "number",
    "presence_penalty",
    ["presence_penalty"],
  ),
  spec(
    "sampling.frequency_penalty",
    "Frequency penalty",
    "Sampling",
    "number",
    "frequency_penalty",
    ["frequency_penalty"],
  ),
  spec("sampling.seed", "Random seed", "Sampling", "integer", "seed", ["seed"]),
  spec(
    "sampling.stop",
    "Stop sequences",
    "Sampling",
    "json",
    "stop stop_sequences",
  ),
  spec("sampling.logit_bias", "Token biases", "Sampling", "json", "logit_bias"),
  spec(
    "sampling.mirostat",
    "Mirostat sampling",
    "Sampling",
    "json",
    "mirostat mirostat_tau mirostat_eta",
  ),
  spec(
    "sampling.dry",
    "DRY repetition sampling",
    "Sampling",
    "json",
    "dry_multiplier dry_base dry_allowed_length dry_penalty_last_n",
  ),
  spec(
    "sampling.xtc",
    "XTC sampling",
    "Sampling",
    "json",
    "xtc_probability xtc_threshold",
  ),
  spec(
    "speculation.mtp",
    "Multi-token prediction (MTP)",
    "Speculation",
    "boolean",
    "--mtp speculativeDraftMtp --speculative-draft-mtp --speculative-config --speculative-algorithm HALOGEN_MTP_HEAD",
  ),
  spec(
    "speculation.enabled",
    "Speculative decoding",
    "Speculation",
    "json",
    "speculative_config --speculative-config --speculative-algorithm --mtp HALOGEN_DRAFTER_DEFAULT speculative_enabled speculativeDraftSimple --speculative-draft-simple --spec-type",
    ["speculation_mode"],
  ),
  spec(
    "speculation.method",
    "Speculation method",
    "Speculation",
    "string",
    "speculative_algorithm --speculative-algorithm speculative_method --spec-type HALOGEN_DRAFTER_DEFAULT",
    ["speculation_mode"],
  ),
  spec(
    "speculation.draft_model",
    "Draft model",
    "Speculation",
    "string",
    "draft_model --model-draft speculativeDraftModel --speculative-draft-model --speculative-draft-model-path",
    ["draft_model_path"],
  ),
  spec(
    "speculation.draft_tokens",
    "Draft-token count",
    "Speculation",
    "integer",
    "num_speculative_tokens speculative_num_draft_tokens --draft --draft-max --draft-n --speculative-num-draft-tokens speculativeDraftMaxTokens HALOGEN_MTP_DEPTH",
    ["draft_tokens"],
  ),
  spec(
    "speculation.acceptance",
    "Draft acceptance thresholds",
    "Speculation",
    "number",
    "--draft-p-min --speculative-accept-threshold-single --speculative-accept-threshold-acc speculativeDraftMinContinueProbability",
  ),
  spec(
    "cache.quantization",
    "KV-cache precision",
    "Memory/cache",
    "string",
    "kv_cache_dtype --kv-cache-dtype --kv OLLAMA_KV_CACHE_TYPE",
    ["kv_format"],
  ),
  spec(
    "cache.key_precision",
    "KV key precision",
    "Memory/cache",
    "string",
    "--cache-type-k",
    ["model.kv_key_type"],
  ),
  spec(
    "cache.value_precision",
    "KV value precision",
    "Memory/cache",
    "string",
    "--cache-type-v",
    ["model.kv_value_type"],
  ),
  spec(
    "cache.prefix",
    "Prefix/prompt caching",
    "Memory/cache",
    "boolean",
    "enable_prefix_caching --enable-prefix-caching --disable-radix-cache cache_prompt",
  ),
  spec(
    "cache.offload",
    "KV offload",
    "Memory/cache",
    "json",
    "--kv-offload --no-kv-offload kv_offloading_backend --kv-offloading-backend",
    ["kv_gpu_offload"],
  ),
  spec(
    "compute.flash_attention",
    "Flash attention",
    "Compute",
    "json",
    "--flash-attn flash_attn OLLAMA_FLASH_ATTENTION",
    ["flash_attention"],
  ),
  spec(
    "compute.gpu_layers",
    "GPU/CPU layer placement",
    "Compute",
    "json",
    "--gpu-layers --n-gpu-layers --gpulayers gpu n_gpu_layers",
    ["gpu_layers", "gpu_layer_mode"],
  ),
  spec(
    "compute.devices",
    "Device selection",
    "Compute",
    "json",
    "--device --devices --tensor-split CUDA_VISIBLE_DEVICES HIP_VISIBLE_DEVICES",
    ["gpu_devices"],
  ),
  spec(
    "compute.memory_fraction",
    "GPU memory fraction",
    "Compute",
    "number",
    "--gpu-memory-utilization --mem-fraction-static",
  ),
  spec(
    "compute.parallel",
    "Concurrent requests/slots",
    "Compute",
    "integer",
    "--parallel --max-num-seqs OLLAMA_NUM_PARALLEL parallel",
    ["parallel", "runner.parallel"],
  ),
  spec(
    "compute.threads",
    "CPU generation threads",
    "Compute",
    "integer",
    "--threads num_thread",
    ["threads", "runner.threads"],
  ),
  spec(
    "compute.prefill_threads",
    "CPU prefill threads",
    "Compute",
    "integer",
    "--threads-batch",
    ["threads_batch"],
  ),
  spec(
    "compute.batch",
    "Batch size",
    "Compute",
    "integer",
    "--batch-size --max-num-batched-tokens num_batch",
    ["batch_size"],
  ),
  spec(
    "compute.microbatch",
    "Micro-batch size",
    "Compute",
    "integer",
    "--ubatch-size",
    ["ubatch_size"],
  ),
  spec(
    "context.rope_scaling",
    "RoPE/context-extension method",
    "Context extension",
    "json",
    "--rope-scaling rope_scaling",
    ["rope_scaling"],
  ),
  spec(
    "context.rope_factor",
    "Context-extension factor",
    "Context extension",
    "number",
    "--rope-scale rope_scaling.factor",
    ["rope_scale"],
  ),
  spec(
    "context.yarn_original",
    "YaRN original context",
    "Context extension",
    "integer",
    "--yarn-orig-ctx yarn_orig_ctx rope_scaling.original_max_position_embeddings",
    ["yarn_orig_ctx"],
  ),
]);
const BY_ID = new Map(LIBRARY.map((d) => [d.id, d]));
const pathValue = (o, path) =>
  path
    .split(".")
    .reduce((v, k) => (v != null && Object.hasOwn(v, k) ? v[k] : undefined), o);
const numeric = (v) => Number.isSafeInteger(v) && v > 0;
function valueOK(v, type) {
  return type === "integer"
    ? Number.isSafeInteger(v)
    : type === "number"
      ? typeof v === "number" && Number.isFinite(v)
      : type === "json"
        ? v !== undefined
        : v !== null && typeof v === type;
}
function resolve(schema, value, seen = new Set()) {
  if (!value || typeof value !== "object" || seen.has(value)) return null;
  if (!value.$ref) return value;
  if (!value.$ref.startsWith("#/")) return null;
  seen.add(value);
  return resolve(
    schema,
    value.$ref
      .slice(2)
      .split("/")
      .reduce(
        (v, k) => v?.[k.replaceAll("~1", "/").replaceAll("~0", "~")],
        schema,
      ),
    seen,
  );
}
// Project only settings declarations, never request bodies or server-side code.
function schemaSettings(schema, source) {
  let currentRoute = "";
  const result = [],
    skip = new Set([
      "model",
      "messages",
      "input",
      "conversation",
      "tools",
      "tool_choice",
      "stream",
      "stream_options",
    ]);
  let visited = 0;
  function walk(node, prefix = "", depth = 0) {
    if (++visited > 3000 || depth > 4 || result.length >= 512) return;
    node = resolve(schema, node);
    if (!node?.properties) return;
    for (const [key, raw] of Object.entries(node.properties)) {
      if (
        !/^[a-zA-Z_][a-zA-Z0-9_-]{0,100}$/.test(key) ||
        ["constructor", "prototype", "__proto__"].includes(key) ||
        (!prefix && skip.has(key))
      )
        continue;
      const d = resolve(schema, raw);
      if (!d) continue;
      const name = prefix ? prefix + "." + key : key,
        type = [
          "number",
          "integer",
          "string",
          "boolean",
          "array",
          "object",
        ].includes(d.type)
          ? d.type
          : "json",
        validation = require("../native-settings-validation.cjs").project(
          Object.fromEntries(
            Object.entries(d).filter(
              ([key, value]) =>
                [
                  "type",
                  "minimum",
                  "maximum",
                  "exclusiveMinimum",
                  "exclusiveMaximum",
                  "minLength",
                  "maxLength",
                  "minItems",
                  "maxItems",
                  "uniqueItems",
                ].includes(key) &&
                (["string", "number", "boolean"].includes(typeof value) ||
                  (Array.isArray(value) && value.length < 8)),
            ),
          ),
        );
      const item = {
        scope: "request",
        key: name,
        type,
        source,
        route: currentRoute,
        liveSchema: true,
        ...(validation.schema && Object.keys(validation.schema).length
          ? { validation: validation.schema }
          : {}),
        ...(["number", "boolean", "string"].includes(typeof d.default) &&
        String(d.default).length <= 512
          ? { documentedDefault: d.default }
          : {}),
      };
      if (
        Array.isArray(d.enum) &&
        d.enum.length <= 64 &&
        d.enum.every((v) => ["string", "number", "boolean"].includes(typeof v))
      )
        item.options = d.enum;
      for (const [from, to] of [
        ["minimum", "min"],
        ["maximum", "max"],
      ])
        if (Number.isFinite(d[from])) item[to] = d[from];
      if (!result.some((v) => v.key === name && v.route === currentRoute))
        if (
          Buffer.byteLength(JSON.stringify(item)) < 8192 &&
          result.reduce(
            (n, item) => n + Buffer.byteLength(JSON.stringify(item)),
            0,
          ) <
            128 * 1024
        )
          result.push(item);
      if (type === "object") walk(d, name, depth + 1);
    }
  }
  for (const [route, op] of Object.entries(schema?.paths || {}).slice(
    0,
    1000,
  )) {
    try {
      require("./definitions.cjs").route(route);
    } catch {
      continue;
    }
    const post = op?.post,
      body = resolve(schema, post?.requestBody),
      request = resolve(schema, body?.content?.["application/json"]?.schema);
    if (
      !/(?:chat|messages|completions)(?:\/|$)/.test(route) &&
      !["messages", "conversation", "input"].some(
        (key) => resolve(schema, request?.properties?.[key])?.type === "array",
      )
    )
      continue;
    currentRoute = route;
    walk(request);
  }
  return result;
}
function mergeSettings(base = [], extras = []) {
  const result = [...base],
    seen = new Set(base.map((s) => s.scope + ":" + s.key));
  for (const d of extras)
    if (!seen.has(d.scope + ":" + d.key)) {
      seen.add(d.scope + ":" + d.key);
      result.push(d);
    }
  return result;
}
function discover(
  c,
  model,
  {
    catalog,
    detail = null,
    control = null,
    generation = {},
    launch = null,
    helpers = {},
    checkedAt = c.checked || null,
  } = {},
) {
  const selected = c.models?.find((m) => m.id === model);
  if (!selected) throw Error("Choose a listed model");
  const observedAt = checkedAt || new Date().toISOString();
  const registry = require("../runner-adapters.cjs");
  catalog ??= registry.settings(c.kind, { ...c, model });
  const settings = catalog?.settings || [],
    features = LIBRARY.map((d) => ({
      ...d,
      names: undefined,
      controlIds: undefined,
      status: "unknown",
      value: null,
      evidence: [],
      settings: [],
      current: [],
      control: {
        available: false,
        method: null,
        reason: "No mapped and authorized control established",
      },
    })),
    byId = new Map(features.map((f) => [f.id, f])),
    captured = control?.observation?.captured || control?.captured || {},
    definitions = control?.settings || [];
  // C4: parallel tool calls and structured output are server-declared
  // capabilities; both start unknown like every LIBRARY row and stay silent
  // until the server reports them — absence is never a false negative.
  for (const d of [
    {
      id: "generation.parallel_tools",
      name: "Parallel tool calls",
      category: "Generation",
      type: "boolean",
      key: null,
      aliases: ["parallel_tool_calls"],
    },
    {
      id: "generation.structured",
      name: "Structured output",
      category: "Generation",
      type: "boolean",
      key: null,
      aliases: ["response_format", "json_schema", "grammar"],
    },
  ]) {
    const f = {
      ...d,
      names: undefined,
      controlIds: undefined,
      status: "unknown",
      value: null,
      evidence: [],
      settings: [],
      current: [],
      control: {
        available: false,
        method: null,
        reason: "No mapped and authorized control established",
      },
    };
    features.push(f);
    byId.set(f.id, f);
  }
  // C1: every fact carries origin, source, timestamp and status. Meaning-derived
  // defaults stay overridable so server-health reports are not model metadata.
  const annotate = (entry) => {
    const m = EVIDENCE.forMeaning(entry.meaning);
    return {
      ...entry,
      origin: entry.origin || m.origin,
      status: entry.status || m.status,
      at: entry.at || observedAt,
    };
  };
  function add(id, value, source, meaning = "reported", extra = {}) {
    const f = byId.get(id);
    if (!f || !valueOK(value, f.type)) return;
    if (typeof value === "string") value = value.slice(0, 4096);
    if (value && typeof value === "object") value = metadata(value);
    const entry = annotate({ value, source, meaning, ...extra });
    f.evidence.push(entry);
    const priority =
      extra.priority ??
      ({
        active: 6,
        "inferint-request": 5,
        reported: 4,
        configured: 3,
        "model-metadata": 2,
        advertised: 2,
        "reported-default": 1,
      }[meaning] ||
        0);
    if (priority > (f._priority ?? -1)) {
      f._priority = priority;
      f.value = value;
      f.status =
        meaning === "model-metadata" || meaning === "advertised"
          ? "advertised"
          : meaning === "configured" || meaning === "inferint-request"
            ? "configured"
            : "observed";
    }
    if (
      ["active", "configured", "inferint-request", "reported-default"].includes(
        meaning,
      )
    )
      f.current.push(entry);
  }
  for (const d of LIBRARY) {
    const f = byId.get(d.id),
      aliases = new Set(d.names.map(normalize));
    for (const s of settings)
      if (s.capability === d.id || aliases.has(normalize(s.key))) {
        f.settings.push({
          scope: s.scope,
          key: s.key,
          type: s.type,
          min: s.min,
          max: s.max,
          options: s.options,
          source: s.source || "Adapter declaration",
          liveSchema: s.liveSchema === true,
        });
        if (f.status === "unknown") f.status = "documented";
      }
    const definition = definitions.find(
      (s) =>
        d.controlIds.includes(s.id) &&
        s.available !== false &&
        s.editable !== false,
    );
    if (definition) {
      f.control = {
        available: control.authorized === true,
        method: definition.scope || "native-control",
        settingId: definition.id,
        reason: control.authorized
          ? "Existing scoped control; fresh review is still required"
          : "Enable scoped controls before applying",
      };
    }
    for (const id of d.controlIds)
      if (Object.hasOwn(captured.values || {}, id))
        add(
          d.id,
          captured.values[id],
          captured.sources?.[id] || "Mapped native control readback",
          "reported",
        );
    for (const name of d.names)
      if (Object.hasOwn(generation, name))
        add(
          d.id,
          generation[name],
          "Inferint request preset",
          "inferint-request",
        );
  }
  const roots = [
    ["model.metadata", selected.metadata || {}],
    ["model.advertised", selected.advertised || {}],
    ["model detail", metadata(detail || {})],
    ["Ollama /api/show", c.native?.shows?.[model]?.model_info || {}],
  ];
  function flatten(value, base, depth = 0, out = []) {
    if (depth > 7 || out.length > 2000 || !value || typeof value !== "object")
      return out;
    for (const [k, v] of Object.entries(value).slice(0, 1000)) {
      const p = base ? base + "." + k : k;
      out.push({ path: p, key: k, value: v });
      if (v && typeof v === "object" && !Array.isArray(v))
        flatten(v, p, depth + 1, out);
    }
    return out;
  }
  const leaves = [];
  for (const [source, root] of roots)
    for (const row of flatten(root, ""))
      leaves.push({
        ...row,
        source: source + "." + row.path,
        modelBound: true,
      });
  for (const row of leaves) {
    const key = normalize(row.key);
    if (
      [
        "num_nextn_predict_layers",
        "num_mtp_layers",
        "mtp_num_layers",
        "mtp_num_hidden_layers",
        "n_predict_layers",
        "nextn_predict_layers",
      ].some(
        (k) =>
          normalize(k) === key ||
          row.key ===
            roots.find(([source]) =>
              row.source.startsWith(source + "."),
            )?.[1]?.["general.architecture"] +
              "." +
              k,
      ) &&
      Number.isSafeInteger(row.value) &&
      row.value >= 0
    )
      add("speculation.mtp", row.value > 0, row.source, "model-metadata", {
        scope: "model",
        qualification:
          "Reported predictor-layer metadata; weights/runtime compatibility unverified",
      });
    if (
      numeric(row.value) &&
      ([
        "nctxtrain",
        "originalmaxpositionembeddings",
        "originalcontextlength",
      ].includes(key) ||
        roots.some(
          ([source, root]) =>
            row.source ===
            source + "." + root["general.architecture"] + ".context_length",
        ))
    )
      add("context.native_max", row.value, row.source, "model-metadata", {
        priority:
          key === "originalmaxpositionembeddings" ||
          key === "originalcontextlength"
            ? 12
            : 10,
      });
    if (
      numeric(row.value) &&
      [
        "maxpositionembeddings",
        "maxcontextlength",
        "contextlength",
        "modelmaxlength",
      ].includes(key)
    )
      add("context.model_max", row.value, row.source, "model-metadata");
    if (numeric(row.value) && key === "maxinputtokens")
      add("context.input_max", row.value, row.source, "model-metadata");
    if (
      numeric(row.value) &&
      (["maxoutputtokens", "maxnewtokenslimit"].includes(key) ||
        (c.protocol === "anthropic" && row.path === "max_tokens"))
    )
      add("generation.output_max", row.value, row.source, "model-metadata");
    if (row.key === "supported" && typeof row.value === "boolean") {
      let id = /(?:^|\.)mtp(?:\.|$)/.test(row.path)
        ? "speculation.mtp"
        : /effort/.test(row.path)
          ? "reasoning.effort"
          : /thinking|reasoning/.test(row.path)
            ? "reasoning.enabled"
            : null;
      if (id) {
        const f = byId.get(id);
        f.evidence.push(
          annotate({
            value: row.value,
            source: row.source,
            meaning: "advertised",
            scope: "model",
          }),
        );
        const option =
          /\.(low|medium|high|xhigh|max|adaptive|enabled|disabled|between_tools)\.supported$/.exec(
            row.path,
          )?.[1];
        if (
          ["unknown", "documented", "advertised-unsupported"].includes(f.status)
        ) {
          if (row.value) f.status = "advertised";
          else if (!option) f.status = "advertised-unsupported";
        }
        if (option && row.value)
          f.options = [...new Set([...(f.options || []), option])];
      }
    }
    if (key === "maxpositionembeddings" && numeric(row.value)) {
      const root = roots.find(([source]) =>
          row.source.startsWith(source + "."),
        )?.[1],
        parent = row.path
          .split(".")
          .slice(0, -1)
          .reduce((v, k) => v?.[k], root),
        scaling =
          parent?.rope_scaling ||
          parent?.rope_parameters ||
          root?.rope_scaling ||
          root?.config?.rope_scaling ||
          root?.model_config?.rope_scaling;
      if (!scaling || scaling.factor === 1)
        add("context.native_max", row.value, row.source, "model-metadata");
    }
    if (
      ["supported_parameters", "parameters_supported"].includes(row.key) &&
      Array.isArray(row.value)
    )
      for (const name of row.value.filter((v) => typeof v === "string"))
        for (const d of LIBRARY)
          if (d.names.map(normalize).includes(normalize(name))) {
            const f = byId.get(d.id);
            f.evidence.push(
              annotate({
                source: row.source,
                meaning: "advertised",
                value: name,
              }),
            );
            if (f.status === "unknown") f.status = "advertised";
          }
    if (
      ["levels", "supported_effort_levels"].includes(row.key) &&
      /effort|reasoning/.test(row.path) &&
      Array.isArray(row.value)
    ) {
      const f = byId.get("reasoning.effort");
      f.options = row.value.filter((v) => typeof v === "string").slice(0, 32);
      f.evidence.push(
        annotate({
          source: row.source,
          meaning: "advertised",
          value: f.options,
        }),
      );
      if (f.status === "unknown") f.status = "advertised";
    }
  }
  if (numeric(selected.context))
    add(
      "context.active",
      selected.context,
      "Selected model active context",
      "active",
    );
  else if (c.models.length === 1 && numeric(c.context))
    add("context.active", c.context, "Runner active context", "active");
  const nativeRoots = [
    [
      "/props defaults",
      c.props?.default_generation_settings?.params ||
        c.props?.default_generation_settings ||
        {},
      "reported-default",
    ],
    ["Strata status", c.kind === "strata" ? c.status : {}, "reported"],
    ["Strata /config", c.native?.strataConfig?.values || {}, "configured"],
    [
      "vLLM server_info",
      c.native?.vllmConfig?.config || c.native?.vllmConfig || {},
      "configured",
    ],
    [
      "SGLang server_info",
      c.native?.sgServer?.server_args ||
        c.native?.sgLegacyServer?.server_args ||
        {},
      "configured",
    ],
    ["LM Studio loaded config", captured.loadConfig || {}, "reported"],
  ];
  if (c.kind === "sglang") {
    const s = c.native?.sgServer || c.native?.sgLegacyServer;
    if (numeric(s?.context_length))
      add(
        "context.size",
        s.context_length,
        "SGLang server_info.context_length",
        "configured",
      );
  }
  if (c.kind === "vllm") {
    const m = c.native?.vllmModels?.data?.find((m) => m.id === model);
    if (numeric(m?.max_model_len))
      add(
        "context.size",
        m.max_model_len,
        "vLLM served max_model_len",
        "configured",
      );
  }
  for (const [source, root, meaning] of nativeRoots)
    for (const row of flatten(root, "")) {
      for (const d of LIBRARY)
        if (
          d.names.some(
            (n) =>
              normalize(n) === normalize(row.path) ||
              normalize(n) === normalize(row.key),
          )
        )
          add(d.id, row.value, source + "." + row.path, meaning);
      if (row.key === "method" && /speculative/.test(row.path)) {
        add("speculation.method", row.value, source + "." + row.path, meaning);
        if (typeof row.value === "string") {
          add(
            "speculation.enabled",
            !["none", "off", "serial"].includes(row.value.toLowerCase()),
            source + "." + row.path,
            meaning,
          );
          if (/^(?:mtp|nextn|draft-mtp)$/i.test(row.value))
            add("speculation.mtp", true, source + "." + row.path, meaning);
        }
      }
      if (row.key === "num_speculative_tokens")
        add(
          "speculation.draft_tokens",
          row.value,
          source + "." + row.path,
          meaning,
        );
    }
  const h = c.native?.halogenHealth;
  if (c.native?.tgiInfo) {
    const t = c.native.tgiInfo;
    if (numeric(t.max_total_tokens))
      add(
        "context.size",
        t.max_total_tokens,
        "TGI /info.max_total_tokens",
        "configured",
      );
    if (numeric(t.max_input_tokens))
      add(
        "context.input_max",
        t.max_input_tokens,
        "TGI /info.max_input_tokens",
        "configured",
      );
  }
  if (h) {
    if (
      Array.isArray(h.drafters_available) &&
      h.drafters_available.includes("mtp")
    ) {
      const f = byId.get("speculation.mtp");
      f.evidence.push(
        annotate({
          source: "Halogen /health.drafters_available",
          meaning: "advertised",
          origin: "server",
          scope: "server",
          value: "mtp",
          qualification:
            "Server advertises MTP; selected-model compatibility and activation are unknown",
        }),
      );
      if (f.status === "unknown" || f.status === "documented")
        f.status = "advertised";
    }
    if (typeof h.drafter === "string")
      add(
        "speculation.method",
        h.drafter,
        "Halogen /health.drafter",
        "reported",
      );
  }
  // Launch profiles are requested configuration, never proof of running behavior.
  if (launch) {
    const args = launch.args || [];
    for (const d of LIBRARY)
      for (const name of d.names.filter((n) => n.startsWith("--"))) {
        const index = args.findIndex(
          (v) => v === name || v.startsWith(name + "="),
        );
        if (index < 0) continue;
        const raw = args[index].includes("=")
            ? args[index].slice(name.length + 1)
            : args[index + 1] && !args[index + 1].startsWith("--")
              ? args[index + 1]
              : true,
          value =
            d.type === "integer" || d.type === "number"
              ? Number(raw)
              : d.type === "boolean"
                ? raw === true || raw === "true" || raw === "1"
                : raw;
        add(d.id, value, "Saved launch profile " + name, "configured", {
          origin: "harness",
        });
      }
    for (const d of LIBRARY)
      for (const name of d.names)
        if (Object.hasOwn(launch.environment || {}, name)) {
          const raw = launch.environment[name];
          add(
            d.id,
            ["integer", "number"].includes(d.type) ? Number(raw) : raw,
            "Saved launch environment " + name,
            "configured",
            { origin: "harness" },
          );
        }
  }
  for (const f of features) {
    f.evidence = f.evidence.slice(0, 12);
    f.settings = f.settings.slice(0, 12);
    if (f.settings.length && !f.control.available) {
      const request = f.settings.find((s) => s.scope === "request"),
        startup = f.settings.find((s) =>
          ["startup", "environment"].includes(s.scope),
        );
      if (request && registry.nativeSettings(c.kind)?.request)
        f.control = {
          available: false,
          method: "reviewed-request-preset",
          reason:
            "A native request preset can be reviewed; individual effect remains unverified",
        };
      else if (startup && registry.nativeSettings(c.kind)?.profile)
        f.control = {
          available: false,
          method: "owned-restart",
          reason:
            "Requires a running Inferint-owned profile and a reviewed restart",
        };
    }
    f.stageable = f.settings.length > 0;
    f.verified = false;
    if (f.id === "generation.max_tokens" && !f.control.available)
      f.control = {
        available: false,
        method: "inferint-reply-budget",
        reason:
          "Use the existing reply-budget control. Native output-token aliases cannot bypass the host budget.",
      };
    f.modelSupport =
      f.id === "speculation.mtp"
        ? f.evidence.some((e) => e.scope === "model")
          ? f.evidence.find((e) => e.scope === "model").value
            ? "advertised"
            : "reported-absent"
          : "unknown"
        : undefined;
    delete f._priority;
    delete f.readOnly;
    delete f.names;
    delete f.controlIds;
  }
  // C2 identity: server build, protocol, model ID, architecture and
  // quantization when available. Each field is a C1 fact (origin, source,
  // timestamp, status); unavailable fields are omitted, never guessed.
  const identity = {};
  const idFact = (key, value, origin, source, status) => {
    if (value === null || value === undefined || value === "") return;
    identity[key] = EVIDENCE.fact({ origin, source, status, value, at: observedAt });
  };
  idFact("build", c.version, "server", "Connection record", "reported");
  idFact("protocol", c.protocol, "harness", "Connection record", "verified");
  idFact("model", model, "harness", "Selected model", "verified");
  {
    const md = { ...(selected.metadata || {}), ...(selected.advertised || {}) };
    let architecture = null,
      archSource = "",
      quantization = null,
      quantSource = "";
    if (c.kind === "ollama") {
      const state = require("./ollama-state.cjs").inventory(c.native || {}, model);
      architecture = state.architecture;
      quantization = state.quantization;
      archSource = quantSource = "Ollama /api/show";
    }
    if (!architecture) {
      const archs = md.architectures;
      if (Array.isArray(archs) && typeof archs[0] === "string") {
        architecture = archs[0];
        archSource = "Model metadata architectures";
      } else if (typeof md.model_type === "string") {
        architecture = md.model_type;
        archSource = "Model metadata model_type";
      }
    }
    if (!quantization) {
      const qc = md.quantization_config;
      if (qc && typeof qc.quant_method === "string") {
        quantization = qc.quant_method;
        quantSource = "Model metadata quantization_config";
      } else if (typeof md.quant_method === "string") {
        quantization = md.quant_method;
        quantSource = "Model metadata quant_method";
      }
    }
    idFact("architecture", architecture, "model", archSource, "reported");
    idFact("quantization", quantization, "model", quantSource, "reported");
    let tokenizer = null,
      tokenizerSource = "";
    try {
      const t = registry.runtime({ ...c, model })?.tokenizer;
      if (t) {
        tokenizer = Array.isArray(t.routes) && t.routes.length ? t.routes : true;
        tokenizerSource =
          t.encodeSource ||
          t.measureSource ||
          t.decodeSource ||
          "Adapter tokenizer routes";
      }
    } catch {
      // Unknown or invalid adapter contract: no tokenizer fact is claimed.
    }
    idFact("tokenizer", tokenizer, "server", tokenizerSource, "reported");
  }
  // C4: generation controls map to server-declared facts. Parallel tool calls
  // come from the chat-template capabilities; structured output is declared by
  // the server settings schema. Neither is guessed from the model name.
  const templateCaps =
    c.props?.chat_template_caps &&
    typeof c.props.chat_template_caps === "object"
      ? c.props.chat_template_caps
      : {};
  if (typeof templateCaps.supports_parallel_tool_calls === "boolean")
    add(
      "generation.parallel_tools",
      templateCaps.supports_parallel_tool_calls,
      "/props chat_template_caps.supports_parallel_tool_calls",
      "model-metadata",
    );
  const structuredDeclared = [...settings, ...definitions].some((s) =>
    /^(response_format|json_schema|grammar|structured)/.test(
      typeof s === "string" ? s : String(s?.id || s?.name || ""),
    ),
  );
  if (structuredDeclared)
    add("generation.structured", true, "Server settings schema", "advertised");
  return {
    schema: "inferint.control-discovery/1",
    model,
    kind: c.kind,
    identity,
    modalities: MODALITIES.build(c, selected, observedAt, helpers),
    checkedAt,
    passive: true,
    features,
    nativeSettingCount: settings.length,
    limitations: [
      "No context allocation or speculative/MTP activation is performed.",
      "Native/training limits, configured context and memory feasibility are different.",
      "A documented setting or HTTP acceptance does not prove an effect.",
    ],
  };
}
module.exports = {
  LIBRARY,
  BY_ID,
  normalize,
  schemaSettings,
  mergeSettings,
  discover,
};
