"use strict";
// loom-serve owned-process control driver.
//
// Research-grounded (docs/plans/2026-12-28-inference-source-adapters.md, Phase 3):
//  - loom-serve (hrx-loom, ROCm/IREE) serves SOURCE-DEFINED models. Config is launch-time
//    only: `loom-serve --model=<card.json> --preset=<name> --device=<uri> --pool_backing=
//    fixed|elastic --memory_bytes=<size> --listen=<host:port> --heartbeat_ms=<n>`. There is
//    no live-reload endpoint for these flags, so safe reload = drain -> stop -> relaunch
//    with staged argv -> health-gate -> verify runtime readback -> rollback on failure.
//  - Detect: process argv (/proc/<pid>/cmdline) is the ground-truth current-flags source;
//    /v1/status + /v1/models cross-check runtime identity (model id, context_length,
//    loom.registration).
//  - Readiness gate: /v1/status (loom exposes NO /health; the service file is explicit that
//    a /health probe would misjudge the server). /v1/status returns {object:"list",data:[...]}.
//  - Drain: loom exposes no running-request gauge, so drain is readiness-gated on /v1/status
//    and the ControlService busy gate remains the in-flight safety net (stated in scope).
//
// The pure helpers (detectArgs / rewriteArgs / writeLoomFlag) are fixture-testable without a
// running loom-serve; the process machinery reuses the shared identity-safety invariants
// (pid+startedAt+command+args identity; SIGTERM/taskkill; endpoint-release poll; health-gated
// launch) from owned-process.cjs.

const { createOwnedProcess, readFlag } = require("./owned-process.cjs");

// Recognised loom-serve entrypoint. `loom-serve` (or loom-serve.exe on Windows).
const LOOM_ENTRIES = /^loom-serve(?:\.exe)?$/i;

// A memory budget as loom expresses it: digits with an optional size suffix (e.g. 72gib).
// We stage the literal token loom expects rather than guessing unit semantics; loom itself
// validates the value at launch and the health gate catches a rejection.
const MEMORY_RE = /^\d+(?:\.\d+)?\s*(?:gib|mib|kib|g|m|k|b|bytes)?$/i;
const POOL_BACKING = ["fixed", "elastic"];

// Write a loom flag in `--name=value` form (loom's documented style), replacing prior
// occurrences. Returns a fresh argv; never mutates the input.
function writeLoomFlag(args, name, value) {
  const out = args.filter((a) => a !== name && !a.startsWith(name + "="));
  out.push(name + "=" + value);
  return out;
}

// DETECT: parse a loom-serve launch argv into the settings the harness observes. Absent
// flags stay null (unknown is never guessed).
function detectArgs(args) {
  const model = readFlag(args, ["--model"]);
  const preset = readFlag(args, ["--preset"]);
  const device = readFlag(args, ["--device"]);
  const pool = readFlag(args, ["--pool_backing"]);
  const mem = readFlag(args, ["--memory_bytes"]);
  const listen = readFlag(args, ["--listen"]);
  const heartbeat = readFlag(args, ["--heartbeat_ms"]);
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    model: model.value || null,
    preset: preset.value || null,
    device: device.value || null,
    pool_backing: pool.value || null,
    memory_bytes: mem.value || null,
    listen: listen.value || null,
    heartbeat_ms: num(heartbeat.value),
  };
}

// STAGE: apply staged changes to a launch argv, preserving every other flag. Rejects
// malformed values before any mutation (the caller re-validates via readback too).
function rewriteArgs(args, changes) {
  let out = args.slice();
  if (changes.memory_bytes != null) {
    const m = String(changes.memory_bytes).trim();
    if (!MEMORY_RE.test(m)) throw new Error("memory_bytes must be a size token like 72gib");
    out = writeLoomFlag(out, "--memory_bytes", m);
  }
  if (changes.preset != null) {
    const p = String(changes.preset).trim();
    if (!p) throw new Error("preset must be non-empty");
    out = writeLoomFlag(out, "--preset", p);
  }
  if (changes.pool_backing != null) {
    const pb = String(changes.pool_backing);
    if (!POOL_BACKING.includes(pb)) throw new Error("pool_backing must be one of: " + POOL_BACKING.join(", "));
    out = writeLoomFlag(out, "--pool_backing", pb);
  }
  return out;
}

// Extract loom's in-flight request gauge (server.held_requests) from a /v1/status body.
// Returns null when absent/unknown (never assumed idle).
function heldRequestsFromStatus(body) {
  const held = body && typeof body === "object" ? body.server?.held_requests : undefined;
  return typeof held === "number" ? held : null;
}

function createDrivers(context) {
  const { get } = context;
  const owned = createOwnedProcess(context);
  const isEntrypoint = (base) => LOOM_ENTRIES.test(base);
  const recipeOf = (b) => owned.processRecipe({ base: b.base }, isEntrypoint);

  // Unwrap a `get` result (parsed JSON, or {body}) and read loom's status block.
  async function statusOf(base) {
    try {
      const st = await get(base + "/v1/status");
      const body = st && typeof st === "object" && st.body !== undefined ? st.body : st;
      if (body && Array.isArray(body.data) && body.data.length) return body.data[0];
    } catch {
      /* status endpoint optional for detect */
    }
    return null;
  }

  const loom = {
    defs: [
      { id: "memory_bytes", label: "Memory budget (--memory_bytes)", type: "string", scope: "reload" },
      { id: "preset", label: "Model preset (--preset)", type: "string", scope: "reload" },
      { id: "pool_backing", label: "Pool backing (--pool_backing)", type: "string", scope: "reload" },
    ],
    actions: ["reload"],
    scope: "Explicit-local loom-serve process restart; drain via /v1/status readiness + server.held_requests idle gauge",

    authorize: async (c) => ({ mode: "explicit-local-process-control", recipe: await owned.processRecipe(c, isEntrypoint) }),

    // DETECT: current flags from launch argv, cross-checked against /v1/status runtime identity.
    read: async (c, b) => {
      const recipe = await recipeOf(b);
      if (!owned.processMatches(recipe, b.authority.recipe))
        throw new Error("Authorized process changed; re-authorize controls");
      const detected = detectArgs(recipe.args);
      const status = await statusOf(c.base);
      const listed = Array.isArray(c.models) ? c.models.some((m) => m.id === b.model) : false;
      return {
        loaded: true,
        busy: null,
        context: status?.context_length ?? null,
        modelLimit: status?.context_length ?? null,
        values: {
          memory_bytes: detected.memory_bytes,
          preset: detected.preset,
          pool_backing: detected.pool_backing,
        },
        recipe,
        model: b.model,
        version: c.version,
        listed,
        registration: status?.loom?.registration ?? null,
        sources: {
          memory_bytes: "Observed launch flag --memory_bytes",
          preset: "Observed launch flag --preset",
          pool_backing: "Observed launch flag --pool_backing",
        },
        public: {
          pid: recipe.pid,
          command: recipe.command,
          args: recipe.args,
          model: detected.model,
          device: detected.device,
          listen: detected.listen,
          heartbeat_ms: detected.heartbeat_ms,
        },
      };
    },

    // STAGE validation happens in rewriteArgs; no cross-field constraints for loom.
    validateChanges: () => {},

    // SAFE RELOAD: drain (readiness + idle via server.held_requests) -> stop -> relaunch
    // with staged argv -> health-gate on /v1/status.
    execute: async (b, before, changes) => {
      const idleProbe = async () => {
        try {
          const st = await get(b.base + "/v1/status");
          const body = st && typeof st === "object" && st.body !== undefined ? st.body : st;
          return heldRequestsFromStatus(body);
        } catch {
          return null;
        }
      };
      await owned.drainGate({ readyPath: b.base + "/v1/status", idleProbe });
      const args = rewriteArgs(before.recipe.args, changes);
      await owned.stopProcess(b, recipeOf);
      await owned.launch(b, { ...before.recipe, args }, { healthPaths: ["/v1/status"], recipeOf });
    },

    verify: async (c, b, before, changes) => {
      if (!Array.isArray(c.models) || !c.models.some((m) => m.id === b.model))
        throw new Error("Runner/model identity mismatch");
      const actual = await loom.read(c, b);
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
      await owned.launch(b, before.recipe, { healthPaths: ["/v1/status"], recipeOf });
    },
  };

  return { loom };
}

module.exports = { createDrivers, detectArgs, rewriteArgs, writeLoomFlag, heldRequestsFromStatus, LOOM_ENTRIES };