"use strict";
// Shared owned-process control machinery for inference-source drivers.
//
// Extracted from the vLLM driver so SGLang / TGI / generic OpenAI-compatible sources
// reuse the SAME identity-safety invariants (the ones the llama.cpp family already relies
// on): pid+startedAt+command+args identity, SIGTERM/taskkill, endpoint-release poll,
// health-gated launch, drain-before-stop. Families differ only in (a) which executables
// they accept, (b) their flag vocabulary, and (c) their health/readiness paths — all of
// which are injected per family, so this module stays family-agnostic.

const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => JSON.parse(JSON.stringify(x));

function createOwnedProcess({ platform, store, request, audit = () => {}, children = new Map() }) {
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

  // DETECT the running process identity + argv. `isEntrypoint(basename, args)` gates the
  // family (e.g. vLLM/`python -m vllm...`, SGLang/`python -m sglang.launch_server`, TGI).
  async function processRecipe(c, isEntrypoint) {
    if (!["win32", "linux"].includes(platform.platform))
      throw new Error("Local process takeover is not qualified on platform " + platform.platform);
    const p = await platform.processAt(Number(new URL(c.base).port));
    if (!p.pid?.value || !p.executable?.value || !p.startedAt?.value || !Array.isArray(p.arguments?.value))
      throw new Error("Process identity/arguments are unavailable");
    const base = path.basename(p.executable.value);
    if (!isEntrypoint(base, p.arguments.value))
      throw new Error("Only a directly identified server process can be process-managed");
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

  // SAFE STOP: identity re-check, then SIGTERM (win32: taskkill /T /F), then wait for the
  // endpoint to release. Owned children are killed directly.
  async function stopProcess(b, recipeOf) {
    let now;
    const owned = children.get(b.id);
    try {
      now = await recipeOf(b);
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
    if (platform.platform === "win32")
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

  // RELOAD: health-gated relaunch. `healthPaths` are probed in order after spawn (e.g.
  // /health liveness then /health_generate readiness). Confirms the new listener is the
  // child we spawned before returning.
  async function launch(b, recipe, { healthPaths, recipeOf }) {
    const p = await platform.processAt(Number(new URL(b.base).port));
    if (p.pid?.value) throw new Error("Endpoint occupied; refusing to launch a duplicate");
    const log = path.join(store.root, "runner-control", "process-" + b.id + ".log");
    fs.mkdirSync(path.dirname(log), { recursive: true });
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
      for (const hp of healthPaths) {
        const r = await request(b.base + hp);
        if (!r || r.ok === false) throw new Error("Health gate not ready: " + hp);
      }
      const observed = await recipeOf(b);
      if (observed.pid !== child.pid) throw new Error("New endpoint is not the launched child");
      b.authority.recipe = observed;
      store.save();
      return true;
    });
  }

  // DRAIN: gate on readiness. If `idleProbe` is supplied (a function returning the running
  // request count, or null when unknown), also require it to be 0. When no idle gauge is
  // exposed by the source, this is a readiness-gated drain and the ControlService busy gate
  // remains the in-flight safety net (stated honestly in each driver's scope).
  async function drainGate({ readyPath, idleProbe, timeout = 120000, pollMs = 600 }) {
    const deadline = Date.now() + timeout;
    let last = "not ready";
    while (Date.now() < deadline) {
      try {
        const health = await request(readyPath);
        if (health && health.ok !== false) {
          if (!idleProbe) return true;
          const running = await idleProbe();
          if (running === 0) return true;
          if (running !== null) last = `running=${running}`;
          else last = "ready but running-unknown";
        } else last = "not ready";
      } catch (e) {
        last = e.message;
      }
      await wait(pollMs);
    }
    throw new Error("Drain timed out: " + last);
  }

  return { poll, processRecipe, processMatches, stopProcess, launch, drainGate };
}

// Shared argv helpers (both `--flag value` and `--flag=value` forms).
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

function writeFlag(args, names, value) {
  const out = args.filter((a) => !names.some((name) => a === name || a.startsWith(name + "=")));
  out.push(names[0], String(value));
  return out;
}

module.exports = { createOwnedProcess, readFlag, writeFlag, wait, clone };