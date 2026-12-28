"use strict";
// vLLM owned-process control driver — detect flags, stage settings, safe reload.
//
// Research-grounded (docs/plans/2026-12-28-inference-source-adapters.md):
//  - vLLM config is launch-time only (`vllm serve <model> <flags>`); there is NO
//    live-reload endpoint. Safe reload = drain -> stop -> relaunch with staged argv
//    -> health-gate -> verify runtime readback -> rollback on failure.
//  - Detect: process argv (/proc/<pid>/cmdline) is the ground-truth current-flags
//    source; /version + /v1/models + /server_info cross-check the runtime identity.
//  - Drain: /health_generate == 200 AND /metrics vllm:num_requests_running == 0.
//    vLLM exposes no drain endpoint, so drain is composed from these.
//  - Readiness gate after launch: /health (liveness) then /health_generate (readiness).
//
// The pure helpers (detectArgs / rewriteArgs / drainGate) are fixture-testable without
// a running vLLM; the process machinery reuses the same identity-safety invariants as
// the llama.cpp driver (pid+startedAt+command+args identity; SIGTERM/taskkill; endpoint
// release poll; health-gated launch).

const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => JSON.parse(JSON.stringify(x));

// vLLM launch flags we can detect and stage. Bounds mirror the vLLM CLI reference.
const NUM = (id, label, min, max) => ({ id, label, type: "integer", min, max, scope: "reload" });
const FLOAT = (id, label) => ({ id, label, type: "number", min: 0, max: 1, scope: "reload" });

// Recognised vLLM entrypoints. `vllm serve ...`, `vllm ...` (serve is default), or
// `python -m vllm.entrypoints.openai.api_server ...`.
const VLLM_ENTRIES = /^(?:vllm(?:\.exe)?|python[0-9.]*|pythonw\.exe)$/i;

// Read a flag value from an argv list. Supports `--flag value` and `--flag=value`.
function readFlag(args, names) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    for (const name of names) {
      if (a === name && i + 1 < args.length) return { value: args[i + 1], index: i };
      if (a.startsWith(name + "=")) return { value: a.slice(name.length + 1), index: i };
    }
  }
  return { value: null, index: -1 };
}

// Write/replace a flag in argv (last occurrence wins; removes prior occurrences).
function writeFlag(args, names, value) {
  let out = args.filter((a) => {
    for (const name of names) {
      if (a === name || a.startsWith(name + "=")) return false;
    }
    return true;
  });
  out.push(names[0], String(value));
  return out;
}

// DETECT: parse a vLLM launch argv into the settings the harness controls.
// Returns null fields when a flag is absent (unknown stays unknown — never guessed).
function detectArgs(args) {
  const ctx = readFlag(args, ["--max-model-len", "--max_model_len"]);
  const gmu = readFlag(args, ["--gpu-memory-utilization"]);
  const tp = readFlag(args, ["--tensor-parallel-size"]);
  const served = readFlag(args, ["--served-model-name"]);
  const host = readFlag(args, ["--host"]);
  const port = readFlag(args, ["--port"]);
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    context_tokens: num(ctx.value),
    gpu_memory_utilization: gmu.value != null ? Number(gmu.value) : null,
    tensor_parallel_size: num(tp.value),
    served_model_name: served.value || null,
    host: host.value || null,
    port: port.value != null ? Number(port.value) : null,
  };
}

// STAGE: apply staged changes to a launch argv, preserving every other flag.
// Rejects out-of-range values before any mutation (the caller re-validates too).
function rewriteArgs(args, changes) {
  let out = clone(args);
  if (changes.context_tokens != null) {
    if (!Number.isInteger(changes.context_tokens) || changes.context_tokens < 1)
      throw new Error("context_tokens must be a positive integer");
    out = writeFlag(out, ["--max-model-len"], changes.context_tokens);
  }
  if (changes.gpu_memory_utilization != null) {
    const g = changes.gpu_memory_utilization;
    if (typeof g !== "number" || !Number.isFinite(g) || g <= 0 || g > 1)
      throw new Error("gpu_memory_utilization must be in (0, 1]");
    out = writeFlag(out, ["--gpu-memory-utilization"], g);
  }
  if (changes.tensor_parallel_size != null) {
    const t = changes.tensor_parallel_size;
    if (!Number.isInteger(t) || t < 1) throw new Error("tensor_parallel_size must be a positive integer");
    out = writeFlag(out, ["--tensor-parallel-size"], t);
  }
  return out;
}

// DRAIN GATE: compose vLLM's missing drain endpoint from /health_generate + /metrics.
// `runningRequests` reads vllm:num_requests_running from /metrics text. Resolves true
// when the server is ready AND idle; throws on timeout. `request` is injectable for tests.
async function drainGate({ request, timeout = 120000, pollMs = 600, now = Date.now }) {
  const deadline = now() + timeout;
  let last = "not ready";
  while (now() < deadline) {
    try {
      const health = await request("/health_generate");
      const metrics = await request("/metrics");
      const m = /vllm:num_requests_running\s+([0-9.]+)/.exec(metrics || "");
      const running = m ? Number(m[1]) : null;
      if (health && health.ok !== false && running === 0) return true;
      last = running == null ? "ready but running-unknown" : `running=${running}`;
    } catch (e) {
      last = e.message;
    }
    await wait(pollMs);
  }
  throw new Error("Drain timed out: " + last);
}

// Parse vllm:num_requests_running out of Prometheus text format (fixture-friendly).
function runningFromMetrics(text) {
  const m = /vllm:num_requests_running(?:\{[^}]*\})?\s+([0-9.]+)/.exec(text || "");
  return m ? Number(m[1]) : null;
}

function createDrivers(context) {
  const { store, inspect, request, platform, audit = () => {} } = context;
  const children = new Map();

  async function poll(fn, timeout = 180000) {
    const deadline = Date.now() + timeout;
    let last;
    do {
      try {
        return await fn();
      } catch (e) {
        last = e;
        await wait(600);
      }
    } while (Date.now() < deadline);
    throw new Error("Verification timed out: " + last?.message);
  }

  // DETECT the running process identity + argv (ground-truth current flags).
  async function processRecipe(c) {
    if (!["win32", "linux"].includes(platform.platform))
      throw new Error("Local process takeover is not qualified on platform " + platform.platform);
    const p = await platform.processAt(Number(new URL(c.base).port));
    if (!p.pid?.value || !p.executable?.value || !p.startedAt?.value || !Array.isArray(p.arguments?.value))
      throw new Error("Process identity/arguments are unavailable");
    const base = path.basename(p.executable.value);
    if (!VLLM_ENTRIES.test(base))
      throw new Error("Only a directly identified vLLM server can be process-managed");
    if (p.arguments.value.some((a) => a.includes("[REDACTED]")))
      throw new Error("Cannot reconstruct a launch containing redacted credentials");
    return {
      pid: p.pid.value,
      startedAt: p.startedAt.value,
      command: p.executable.value,
      args: p.arguments.value,
      cwd: path.dirname(p.executable.value),
    };
  }

  function processMatches(a, b) {
    return (
      a.pid === b.pid &&
      a.startedAt === b.startedAt &&
      a.command === b.command &&
      JSON.stringify(a.args) === JSON.stringify(b.args)
    );
  }

  async function stopProcess(b) {
    let now;
    const owned = children.get(b.id);
    try {
      now = await processRecipe({ base: b.base });
    } catch (e) {
      if (owned && owned.exitCode === null) {
        owned.kill();
        await poll(async () => {
          if (owned.exitCode === null) throw new Error("Owned child is exiting");
          return true;
        }, 20000);
        return;
      }
      throw e;
    }
    if (!processMatches(now, b.authority.recipe)) {
      if (owned?.pid === now.pid && owned.exitCode === null && now.command === b.authority.recipe.command) {
        owned.kill();
        await poll(async () => {
          if (owned.exitCode === null) throw new Error("Owned child is exiting");
          return true;
        }, 20000);
        return;
      }
      throw new Error("Process identity changed; re-authorize controls");
    }
    if (process.platform === "win32")
      await new Promise((resolve, reject) =>
        execFile("taskkill.exe", ["/PID", String(now.pid), "/T", "/F"], { windowsHide: true, timeout: 15000 }, (e) => (e ? reject(e) : resolve()))
      );
    else process.kill(now.pid, "SIGTERM");
    await poll(async () => {
      const p = await platform.processAt(Number(new URL(b.base).port));
      if (p.pid?.value) throw new Error("Old listener is still present");
      return true;
    }, 20000);
  }

  // RELOAD: health-gated relaunch (/health liveness then /health_generate readiness).
  async function launch(b, recipe) {
    const p = await platform.processAt(Number(new URL(b.base).port));
    if (p.pid?.value) throw new Error("Endpoint occupied; refusing to launch a duplicate");
    const log = path.join(store.root, "runner-control", "process-" + b.id + ".log");
    const fd = fs.openSync(log, "a", 0o600);
    let child;
    try {
      child = spawn(recipe.command, recipe.args, { cwd: recipe.cwd, windowsHide: true, detached: true, shell: false, stdio: ["ignore", fd, fd] });
    } finally {
      fs.closeSync(fd);
    }
    children.set(b.id, child);
    child.on("error", (e) => audit("control.process-error", { id: b.id, error: e.message }));
    if (!child.pid) throw new Error("Runner launch failed");
    b.authority.recipe = { ...clone(recipe), pid: child.pid };
    store.save();
    child.unref();
    await poll(async () => {
      const live = await request(b.base + "/health");
      if (!live || live.ok === false) throw new Error("vLLM liveness not ready");
      const ready = await request(b.base + "/health_generate");
      if (!ready || ready.ok === false) throw new Error("vLLM readiness not confirmed");
      const observed = await processRecipe({ base: b.base });
      if (observed.pid !== child.pid) throw new Error("New endpoint is not the launched child");
      b.authority.recipe = observed;
      store.save();
      return true;
    });
  }

  const vllm = {
    defs: [
      NUM("context_tokens", "Served context limit (--max-model-len)", 1024, 1048576),
      FLOAT("gpu_memory_utilization", "GPU memory utilization"),
      NUM("tensor_parallel_size", "Tensor parallel size", 1, 64),
    ],
    actions: ["reload"],
    scope: "Verified local vLLM process restart; drain via /health_generate + /metrics",

    authorize: async (c) => ({ mode: "explicit-local-process-control", recipe: await processRecipe(c) }),

    // DETECT: current flags from launch argv, cross-checked against runtime identity.
    read: async (c, b) => {
      const recipe = await processRecipe(c);
      if (!processMatches(recipe, b.authority.recipe)) throw new Error("Authorized process changed; re-authorize controls");
      const detected = detectArgs(recipe.args);
      const listed = Array.isArray(c.models) ? c.models.some((m) => m.id === b.model) : false;
      return {
        loaded: true,
        busy: null,
        context: detected.context_tokens,
        modelLimit: detected.context_tokens,
        values: {
          context_tokens: detected.context_tokens,
          gpu_memory_utilization: detected.gpu_memory_utilization,
          tensor_parallel_size: detected.tensor_parallel_size,
        },
        recipe,
        model: b.model,
        version: c.version,
        listed,
        sources: {
          context_tokens: "Observed launch flag --max-model-len",
          gpu_memory_utilization: "Observed launch flag --gpu-memory-utilization",
          tensor_parallel_size: "Observed launch flag --tensor-parallel-size",
        },
        public: { pid: recipe.pid, command: recipe.command, args: recipe.args, served_model_name: detected.served_model_name },
      };
    },

    targetContext: (before, changes) => changes.context_tokens ?? before.values.context_tokens,

    // STAGE: validate before any mutation.
    validateChanges: (before, changes) => {
      if (!before) return;
      if (changes.context_tokens != null && before.modelLimit && changes.context_tokens > before.modelLimit)
        throw new Error("Requested context exceeds the model's reported limit");
    },

    // SAFE RELOAD: drain -> stop -> relaunch with staged argv -> health-gate.
    execute: async (b, before, changes) => {
      await drainGate({ request: (p) => request(b.base + p) });
      const args = rewriteArgs(before.recipe.args, changes);
      await stopProcess(b);
      await launch(b, { ...before.recipe, args });
    },

    verify: async (c, b, before, changes) => {
      if (!Array.isArray(c.models) || !c.models.some((m) => m.id === b.model)) throw new Error("Runner/model identity mismatch");
      const actual = await vllm.read(c, b);
      if (actual.recipe.pid !== b.authority.recipe.pid) throw new Error("Unexpected listening process");
      for (const [id, v] of Object.entries({ ...before.values, ...changes }))
        if (v != null && actual.values[id] !== v) throw new Error(id + " verification mismatch");
      return { values: actual.values, method: "Launch-argument readback of the restarted process", kv: "rebuild" };
    },

    restore: async (b, before) => {
      try {
        await stopProcess(b);
      } catch (e) {
        const p = await platform.processAt(Number(new URL(b.base).port));
        if (p.pid?.value) throw e;
      }
      await launch(b, before.recipe);
    },
  };

  return { vllm };
}

module.exports = { createDrivers, detectArgs, rewriteArgs, drainGate, runningFromMetrics, readFlag, writeFlag };