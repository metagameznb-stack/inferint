"use strict";

// Cold startup has no live allocation measurements. Reuse the existing bounded
// native-portfolio admission for its mapped shape; never turn Unknown into a
// fabricated full-resource qualification or accept an arbitrary runner profile.
const path = require("node:path");
const S = require("../runner-settings.cjs");
const P = require("../optimization/portfolio-policy.cjs");
const C = require("../optimization/constraints.cjs");
// Only arguments covered by the cold-start envelope may use the estimated path.
// In particular, a saved native recipe is evidence, not a licence to silently
// accept a new allocator, draft model, multimodal projector or remote device.
function mappedArgs(args) {
  const values = new Set([
    "--model",
    "--alias",
    "--host",
    "--port",
    "--parallel",
    "--threads",
    "--threads-batch",
    "--batch-size",
    "--ubatch-size",
    "--n-gpu-layers",
    "--cache-type-k",
    "--cache-type-v",
    "--flash-attn",
    "--reasoning",
    "--cache-ram",
    "--ctx-checkpoints",
    "--ctx-size",
  ]);
  const switches = new Set(["--kv-offload", "--jinja", "--slots", "--perf"]);
  const seen = new Set();
  if (!Array.isArray(args)) return false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (seen.has(flag)) return false;
    seen.add(flag);
    if (switches.has(flag)) continue;
    if (
      !values.has(flag) ||
      typeof args[++i] !== "string" ||
      args[i].startsWith("--")
    )
      return false;
  }
  return true;
}
const samePath = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  (process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b));

async function admit(resources, profile, connection = {}) {
  const assessment = await resources.evaluateProfile(profile, connection, [], {
    fresh: true,
  });
  if (assessment.feasibility === "feasible")
    return { allowed: true, method: "shared-resource-solver", assessment };
  const held = (reason) => ({
    allowed: false,
    method: "cold-start-held",
    reason,
    assessment,
  });
  if (assessment.violations?.length) return held("Known resource violation");
  const control = resources.getControl?.(),
    model = connection.models?.[0]?.id;
  const binding = model && control?.binding(profile.base, model),
    before = binding?.lastKnown;
  if (
    connection.kind !== "llama.cpp" ||
    binding?.kind !== "llama.cpp" ||
    ["unloaded", "recovery-required"].includes(binding.status) ||
    !before?.recipe
  )
    return held("No matching previously observed native recipe");
  const recipe = before.recipe;
  if (
    !samePath(recipe.command, profile.command) ||
    !samePath(recipe.cwd, profile.cwd || path.dirname(profile.command)) ||
    JSON.stringify(recipe.args) !== JSON.stringify(profile.args) ||
    Object.keys(profile.environment || {}).length
  )
    return held("The observed recipe no longer matches the selected profile");
  const args = profile.args;
  if (
    !mappedArgs(args) ||
    !/^b11960(?:-|$)/.test(before.version || "") ||
    S.readFlag(args, ["--reasoning"]).value !== "off" ||
    S.readFlag(args, ["--cache-ram", "-cram"]).value !== "0" ||
    S.readFlag(args, ["--ctx-checkpoints", "--swa-checkpoints", "-ctxcp"])
      .value !== "0" ||
    Number(S.readFlag(args, ["--parallel", "-np"]).value) !== 1 ||
    args.some((a) =>
      /^--(?:rpc|lora|mmproj|control-vector|tensor-split|split-mode|override-kv|model-draft|spec-draft-model)(?:=|$)/.test(
        a,
      ),
    ) ||
    ![null, "none"].includes(S.readFlag(args, ["--spec-type"]).value)
  )
    return held("Cold-start recipe is outside the mapped native envelope");
  try {
    const defs = control.view(profile.base, model).settings;
    const snapshot = await resources.collect({
      base: profile.base,
      model,
      binding,
      profile,
      captured: {
        ...before,
        recipe: { ...recipe, pid: null, startedAt: null },
      },
      definitions: defs,
      fresh: true,
    });
    snapshot.current = { ...snapshot.current };
    snapshot.current.gpu_layers =
      snapshot.current.gpu_layer_mode === "all"
        ? snapshot.model.geometry.layers + 1
        : Math.min(
            snapshot.current.gpu_layers,
            snapshot.model.geometry.layers + 1,
          );
    snapshot.current.speculative = "none";
    const context = Number(S.readFlag(args, ["--ctx-size", "-c"]).value);
    if (snapshot.current.context_tokens !== context)
      return held("Explicit context differs from the observed recipe");
    const bound = P.envelope({
      kind: "llama.cpp",
      context,
      minimumContext: 2048,
      snapshot,
      policy: resources.store.state.resourcePolicy || {},
      nativeConfig: { contextCheckpoints: 0 },
    });
    if (!bound.admissible)
      return held(
        "Current hardware or mapped native bounds do not admit startup",
      );
    const live = require("../optimization/watchdog.cjs").inspect(
      await resources.platform.sample(),
      resources.store.state.resourcePolicy || {},
    );
    for (const pool of bound.assessment.pools) {
      const current = live.pools.find((p) => p.id === pool.id);
      if (
        !current ||
        current.totalBytes !== pool.totalBytes ||
        C.poolBudget(
          current,
          C.policy(resources.store.state.resourcePolicy || {}),
        ).usableBytes < pool.estimatedPeakBytes
      )
        return held("Resource headroom changed during startup admission");
    }
    return {
      allowed: true,
      method: "bounded-native-portfolio-startup/1",
      confidence: "estimated",
      assessment: bound.assessment,
      scope: bound.scope,
      artifactFingerprint: snapshot.model.fingerprint,
      engineFingerprint: snapshot.engine.fingerprint,
      hardwareFingerprint: snapshot.hardwareFingerprint,
    };
  } catch (error) {
    return held(error.message);
  }
}

module.exports = { admit };
