"use strict";
// Generic owned-process control driver for the OpenAI-compatible inference family.
//
// One config-driven module covers SGLang, TGI, and generic OpenAI-compatible servers.
// Families differ only in: which executables they accept, their flag vocabulary, and their
// health/readiness paths — all captured in FAMILIES below. The shared owned-process
// machinery (identity safety, drain, health-gated launch) lives in owned-process.cjs.
//
// Research-grounded (docs/plans/2026-12-28-inference-source-adapters.md + server docs):
//  - SGLang: `python -m sglang.launch_server` / `sglang serve`; flags --context-length,
//    --mem-fraction-static, --tp-size; /server_info cross-check; /health + /health_generate.
//  - TGI: `text-generation-launcher --model-id`; flag --max-total-tokens; /info cross-check;
//    /health. (TGI archived 2026 — treated as frozen.)
//  - Generic: any explicitly-owned OpenAI-compatible server; /v1/models + /health.
//
// Config is launch-time only for all of these → safe reload = drain -> stop -> relaunch
// staged argv -> health-gate -> verify readback. No live-reload endpoint exists.

const { createOwnedProcess, readFlag, writeFlag } = require("./owned-process.cjs");

const isPy = (base) => /^(?:python[0-9.]*|pythonw\.exe)$/i.test(base);

const FAMILIES = {
  sglang: {
    // `sglang serve ...` OR `python -m sglang.launch_server ...`
    isEntrypoint: (base, args) =>
      /^sglang(?:\.exe)?$/i.test(base) || (isPy(base) && args.some((a) => /sglang[.]launch_server/.test(a))),
    contextFlags: ["--context-length"],
    memoryFlags: ["--mem-fraction-static"],
    tpFlags: ["--tp-size", "--tensor-parallel-size", "--tp"],
    servedFlags: ["--served-model-name"],
    info: { path: "/server_info", contextField: "context_length" },
    healthPaths: ["/health", "/health_generate"],
    drainReady: "/health_generate",
    idleProbe: null, // no stable running-req gauge exposed; readiness-gated drain
  },
  tgi: {
    isEntrypoint: (base) => /^text-generation-launcher(?:\.exe)?$/i.test(base),
    contextFlags: ["--max-total-tokens"],
    memoryFlags: [],
    tpFlags: [],
    servedFlags: [],
    info: { path: "/info", contextField: "max_total_tokens" },
    healthPaths: ["/health"],
    drainReady: "/health",
    idleProbe: null,
  },
  generic: {
    // Explicit local ownership is the gate; accept any directly-identified server.
    isEntrypoint: () => true,
    contextFlags: ["--max-model-len", "--ctx-size"],
    memoryFlags: [],
    tpFlags: [],
    servedFlags: ["--served-model-name"],
    info: { path: "/v1/models", contextField: null },
    healthPaths: ["/health", "/v1/models"],
    drainReady: "/health",
    idleProbe: null,
  },
};

const INT = (id, label, min, max) => ({ id, label, type: "integer", min, max, scope: "reload" });
const FLOAT = (id, label) => ({ id, label, type: "number", min: 0, max: 1, scope: "reload" });

function defsFor(fam) {
  const defs = [INT("context_tokens", "Served context / token budget", 1, 10485760)];
  if (fam.memoryFlags.length) defs.push(FLOAT("gpu_memory_utilization", "Static memory fraction"));
  if (fam.tpFlags.length) defs.push(INT("tensor_parallel_size", "Tensor parallel size", 1, 64));
  return defs;
}

// DETECT: parse a launch argv into the settings the harness controls (absent -> null).
function detectArgs(args, fam) {
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  const ctx = fam.contextFlags.length ? readFlag(args, fam.contextFlags) : { value: null };
  const mem = fam.memoryFlags.length ? readFlag(args, fam.memoryFlags) : { value: null };
  const tp = fam.tpFlags.length ? readFlag(args, fam.tpFlags) : { value: null };
  return {
    context_tokens: num(ctx.value),
    gpu_memory_utilization: mem.value != null ? Number(mem.value) : null,
    tensor_parallel_size: num(tp.value),
  };
}

// STAGE: apply staged changes to argv, preserving every other flag; bound-check first.
function rewriteArgs(args, fam, changes) {
  let out = args.slice();
  if (changes.context_tokens != null) {
    if (!Number.isInteger(changes.context_tokens) || changes.context_tokens < 1)
      throw new Error("context_tokens must be a positive integer");
    if (!fam.contextFlags.length) throw new Error("This source has no context flag to stage");
    out = writeFlag(out, fam.contextFlags, changes.context_tokens);
  }
  if (changes.gpu_memory_utilization != null) {
    const g = changes.gpu_memory_utilization;
    if (typeof g !== "number" || !Number.isFinite(g) || g <= 0 || g > 1)
      throw new Error("gpu_memory_utilization must be in (0, 1]");
    if (!fam.memoryFlags.length) throw new Error("This source has no memory-fraction flag to stage");
    out = writeFlag(out, fam.memoryFlags, g);
  }
  if (changes.tensor_parallel_size != null) {
    const t = changes.tensor_parallel_size;
    if (!Number.isInteger(t) || t < 1) throw new Error("tensor_parallel_size must be a positive integer");
    if (!fam.tpFlags.length) throw new Error("This source has no tensor-parallel flag to stage");
    out = writeFlag(out, fam.tpFlags, t);
  }
  return out;
}

function createDrivers(context) {
  const { store, request } = context;
  const owned = createOwnedProcess(context);
  const drivers = {};

  for (const [kind, fam] of Object.entries(FAMILIES)) {
    const recipeOf = (b) => owned.processRecipe({ base: b.base }, fam.isEntrypoint);
    const idleProbe = fam.idleProbe
      ? async () => {
          try {
            const m = await request(fam.idleProbe.path);
            const mm = fam.idleProbe.regex.exec(m.body || m || "");
            return mm ? Number(mm[1]) : null;
          } catch {
            return null;
          }
        }
      : null;

    const driver = {
      defs: defsFor(fam),
      actions: ["reload"],
      scope: `Explicit-local ${kind} process restart; drain via ${fam.drainReady}${fam.idleProbe ? " + idle gauge" : " (readiness-gated)"}`,

      authorize: async (c) => ({ mode: "explicit-local-process-control", recipe: await owned.processRecipe(c, fam.isEntrypoint) }),

      // DETECT: current flags from launch argv, cross-checked against the runtime info endpoint.
      read: async (c, b) => {
        const recipe = await recipeOf(b);
        if (!owned.processMatches(recipe, b.authority.recipe))
          throw new Error("Authorized process changed; re-authorize controls");
        const detected = detectArgs(recipe.args, fam);
        let infoContext = null;
        try {
          const info = await request(c.base + fam.info.path);
          const body = info && info.body ? info.body : info;
          if (fam.info.contextField && body && typeof body === "object") infoContext = body[fam.info.contextField] ?? null;
        } catch {
          /* info endpoint optional for detect */
        }
        const listed = Array.isArray(c.models) ? c.models.some((m) => m.id === b.model) : false;
        return {
          loaded: true,
          busy: null,
          context: detected.context_tokens,
          modelLimit: infoContext ?? detected.context_tokens,
          values: detected,
          recipe,
          model: b.model,
          version: c.version,
          listed,
          sources: { context_tokens: `Observed launch flag ${fam.contextFlags[0] || "(none)"}` },
          public: { pid: recipe.pid, command: recipe.command, args: recipe.args },
        };
      },

      targetContext: (before, changes) => changes.context_tokens ?? before.values.context_tokens,

      validateChanges: (before, changes) => {
        if (!before) return;
        if (changes.context_tokens != null && before.modelLimit && changes.context_tokens > before.modelLimit)
          throw new Error("Requested context exceeds the model's reported limit");
      },

      // SAFE RELOAD: drain -> stop -> relaunch with staged argv -> health-gate.
      execute: async (b, before, changes) => {
        await owned.drainGate({ readyPath: b.base + fam.drainReady, idleProbe });
        const args = rewriteArgs(before.recipe.args, fam, changes);
        await owned.stopProcess(b, recipeOf);
        await owned.launch(b, { ...before.recipe, args }, { healthPaths: fam.healthPaths, recipeOf });
      },

      verify: async (c, b, before, changes) => {
        if (!Array.isArray(c.models) || !c.models.some((m) => m.id === b.model))
          throw new Error("Runner/model identity mismatch");
        const actual = await driver.read(c, b);
        if (actual.recipe.pid !== b.authority.recipe.pid) throw new Error("Unexpected listening process");
        for (const [id, v] of Object.entries({ ...before.values, ...changes }))
          if (v != null && actual.values[id] !== v) throw new Error(id + " verification mismatch");
        return { values: actual.values, method: "Launch-argument readback of the restarted process", kv: "rebuild" };
      },

      restore: async (b, before) => {
        try {
          await owned.stopProcess(b, recipeOf);
        } catch (e) {
          const p = await context.platform.processAt(Number(new URL(b.base).port));
          if (p.pid?.value) throw e;
        }
        await owned.launch(b, before.recipe, { healthPaths: fam.healthPaths, recipeOf });
      },
    };

    drivers[kind] = driver;
  }

  return drivers;
}

module.exports = { createDrivers, detectArgs, rewriteArgs, FAMILIES };