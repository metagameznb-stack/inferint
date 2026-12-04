"use strict";
// Explicit local qualification. Owns only new loopback servers and disposable
// profiles. A persisted manifest freezes corpus/settings before model inference.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  { spawn, spawnSync, execFileSync } = require("node:child_process");
const { cases } = require("./project-benchmark/fixtures.cjs");
const { runCase, freePort, sha } = require("./project-benchmark/harness.cjs");
const {
  summarize,
  qualify,
  markdown,
} = require("./project-benchmark/report.cjs");
const { atomic } = require("../src/core.cjs"),
  { PlatformAdapter } = require("../src/platform.cjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function selectFixtures({
  pilot = false,
  followup = false,
  pilotTask = "01-clamp",
  prior = null,
} = {}) {
  if (pilot && followup)
    throw Error("Choose pilot or explicit post-fix follow-up");
  if (followup) {
    if (
      !prior ||
      prior.pilot ||
      prior.fixtureIds?.length !== 20 ||
      !qualify(prior).matrixComplete ||
      prior.fixtureHash !== sha(JSON.stringify(cases))
    )
      throw Error(
        "Follow-up requires the complete original matrix and unchanged corpus",
      );
    return cases.filter((c) =>
      ["09-save-state", "19-json-store"].includes(c.id),
    );
  }
  const selected = pilot
    ? cases.filter((c) => c.id === pilotTask && c.split === "development")
    : cases;
  if (!selected.length)
    throw Error("Pilot tasks must belong to the development split");
  return selected;
}
function sourceHash() {
  const entries = [];
  for (const base of ["src", "scripts/project-benchmark"]) {
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else entries.push([p.replaceAll("\\", "/"), sha(fs.readFileSync(p))]);
      }
    };
    walk(base);
  }
  entries.push([
    "scripts/benchmark-project-coding.cjs",
    sha(fs.readFileSync(__filename)),
  ]);
  return sha(JSON.stringify(entries.sort()));
}
async function fileHash(file) {
  const h = crypto.createHash("sha256");
  for await (const b of fs.createReadStream(file)) h.update(b);
  return h.digest("hex");
}
async function guard(platform, root, loadingBytes = 0) {
  const s = await platform.sample(),
    gpu = s.gpus.find((g) => g.vendor === "NVIDIA"),
    free =
      (gpu?.memoryTotalBytes.value || 0) - (gpu?.memoryUsedBytes.value || 0),
    disk = fs.statfsSync(root);
  if (s.ramAvailableBytes.value < 8 * 1024 ** 3 + loadingBytes * 2)
    throw Error("Benchmark paused: insufficient protected RAM headroom");
  if (
    !gpu ||
    free <
      2 * 1024 ** 3 + (loadingBytes ? loadingBytes * 1.4 + 2 * 1024 ** 3 : 0)
  )
    throw Error("Benchmark paused: insufficient observed GPU headroom");
  if (disk.bavail * disk.bsize < 5 * 1024 ** 3)
    throw Error("Benchmark paused: insufficient disk reserve");
  return {
    at: s.at,
    ramAvailableBytes: s.ramAvailableBytes.value,
    gpuUsedBytes: gpu.memoryUsedBytes.value,
    gpuTotalBytes: gpu.memoryTotalBytes.value,
    hostRssBytes: process.memoryUsage().rss,
  };
}
async function main() {
  const configFile = process.argv[process.argv.indexOf("--config") + 1];
  if (!process.argv.includes("--run") || !configFile)
    throw Error("Use --run --config <local configuration JSON>");
  const config = JSON.parse(fs.readFileSync(configFile)),
    root = path.resolve(config.output),
    allowed = path.resolve(".cache") + path.sep;
  if (!root.startsWith(allowed) || fs.existsSync(root))
    throw Error(
      "Select a new disposable output directory under this repository .cache",
    );
  if (!Array.isArray(config.models) || config.models.length < 2)
    throw Error("Configure at least two real models");
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, ".project-benchmark"),
    "Owned disposable project benchmark",
  );
  const platform = new PlatformAdapter(),
    python =
      config.python ||
      execFileSync("python", ["-c", "import sys;print(sys.executable)"], {
        encoding: "utf8",
      }).trim(),
    settings = {
      taskMinutes: 2,
      generation: { temperature: 0, seed: 42, max_tokens: 1024 },
      context: 16384,
      threads: 8,
      ...config.settings,
    };
  if (
    !Number.isInteger(settings.taskMinutes) ||
    settings.taskMinutes < 1 ||
    settings.taskMinutes > 3 ||
    !Number.isInteger(settings.context) ||
    settings.context < 8192 ||
    settings.context > 16384 ||
    !Number.isInteger(settings.threads) ||
    settings.threads < 1 ||
    settings.threads > 8 ||
    settings.generation.temperature !== 0 ||
    settings.generation.seed !== 42 ||
    settings.generation.max_tokens !== 1024
  )
    throw Error(
      "Use bounded M6 settings: 1–3 minutes, 8K–16K context, 1–8 threads and the fixed greedy seeded generation",
    );
  const pilot = process.argv.includes("--pilot"),
    followup = process.argv.includes("--follow-up");
  let prior = null,
    priorReport = null;
  if (followup) {
    const previous = path.resolve(config.followupFrom || ".");
    if (
      !previous.startsWith(allowed) ||
      !fs.existsSync(path.join(previous, ".project-benchmark"))
    )
      throw Error("Choose a marked original run for follow-up");
    priorReport = path.join(previous, "report.json");
    prior = JSON.parse(fs.readFileSync(priorReport));
  }
  const selected = selectFixtures({
    pilot,
    followup,
    pilotTask: config.pilotTask,
    prior,
  });
  const report = {
    schema: "inferint.project-benchmark/1",
    started: new Date().toISOString(),
    pilot,
    followup: followup
      ? {
          originalReportSha256: await fileHash(priorReport),
          originalSourceHash: prior.sourceHash,
          scope:
            "Post-fix regression of the two multi-step persistence workloads; not a new held-out comparison",
        }
      : null,
    sourceHash: sourceHash(),
    fixtureHash: sha(JSON.stringify(cases)),
    fixtureIds: selected.map((c) => c.id),
    settings,
    host: {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpu: os.cpus()[0].model,
      totalRam: os.totalmem(),
      node: process.version,
      python: execFileSync(python, ["--version"], { encoding: "utf8" }).trim(),
    },
    baseline:
      "Same protected runtime and verifier, project features disabled; not a historical build",
    models: [],
    results: [],
    resources: [],
    limitations: [
      "Single seeded pass; no significance claim",
      "Project-owned public corpus; heldout means excluded from pilot/tuning",
      "Keyword project memory enabled; vector model not loaded",
      "Native template/tokenizer preflight; actual provider usage is recorded",
      "Global RAM/VRAM readings include other applications; host RSS excludes child processes",
    ],
  };
  for (const m of config.models) {
    const st = fs.statSync(m.file);
    report.models.push({
      id: m.id,
      file: path.basename(m.file),
      bytes: st.size,
      sha256: await fileHash(m.file),
      family: m.family,
      quantization: m.quantization,
      ...(m.template ? { templateSha256: await fileHash(m.template) } : {}),
    });
  }
  const serverPin = {
    file: path.basename(config.server),
    sha256: await fileHash(config.server),
    version: (() => {
      const r = spawnSync(config.server, ["--version"], {
        encoding: "utf8",
        windowsHide: true,
      });
      if (r.status !== 0) throw Error("Cannot identify server version");
      return (r.stdout + r.stderr).trim();
    })(),
  };
  report.server = serverPin;
  if (
    prior &&
    (JSON.stringify(prior.settings) !== JSON.stringify(settings) ||
      prior.server.sha256 !== serverPin.sha256 ||
      JSON.stringify(
        prior.models.map((m) => [m.id, m.sha256, m.templateSha256]),
      ) !==
        JSON.stringify(
          report.models.map((m) => [m.id, m.sha256, m.templateSha256]),
        ))
  )
    throw Error(
      "Follow-up must retain original model/server pins and settings",
    );
  atomic(path.join(root, "manifest.json"), { ...report, results: undefined });
  const save = () => {
    report.groups = summarize(report.results);
    atomic(path.join(root, "report.json"), report);
    fs.writeFileSync(path.join(root, "REPORT.md"), markdown(report));
  };
  save();
  let active = null,
    timer = null,
    sampling = false;
  try {
    for (const model of config.models) {
      report.resources.push(
        await guard(platform, root, fs.statSync(model.file).size),
      );
      const port = await freePort(),
        base = "http://127.0.0.1:" + port,
        log = fs.openSync(path.join(root, model.id + "-server.log"), "w");
      const args = [
        "--model",
        model.file,
        "--alias",
        model.id,
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--ctx-size",
        String(settings.context),
        "--parallel",
        "1",
        "--threads",
        String(settings.threads),
        "--threads-batch",
        String(settings.threads),
        "--batch-size",
        "512",
        "--ubatch-size",
        "256",
        "--n-gpu-layers",
        "99",
        "--cache-type-k",
        "f16",
        "--cache-type-v",
        "f16",
        "--flash-attn",
        "on",
        "--jinja",
        "--reasoning",
        "off",
        "--chat-template-kwargs",
        '{"enable_thinking":false}',
        "--cache-ram",
        "0",
        "--ctx-checkpoints",
        "0",
        "--slots",
        "--slot-save-path",
        path.join(root, model.id + "-slots"),
      ];
      if (model.template)
        args.push("--chat-template-file", path.resolve(model.template));
      fs.mkdirSync(path.join(root, model.id + "-slots"));
      active = spawn(config.server, args, {
        cwd: path.dirname(config.server),
        windowsHide: true,
        stdio: ["ignore", log, log],
      });
      active.once("error", (e) => {
        report.launchError = e.message;
      });
      fs.closeSync(log);
      report.models.find((m) => m.id === model.id).launchArguments = args.map(
        (a) => (a === model.file ? "[pinned model]" : a),
      );
      const deadline = Date.now() + 180000;
      let ready = false;
      while (Date.now() < deadline && active.exitCode === null) {
        try {
          const r = await fetch(base + "/health", {
            signal: AbortSignal.timeout(1500),
          });
          if (r.ok) {
            ready = true;
            break;
          }
        } catch {}
        await sleep(300);
      }
      if (!ready)
        throw Error("Owned model server did not become ready: " + model.id);
      const connection = {
        base,
        kind: "llama.cpp",
        version: "b11960",
        model: model.id,
        context: settings.context,
      };
      report.resources.push(await guard(platform, root));
      timer = setInterval(async () => {
        if (sampling) return;
        sampling = true;
        try {
          report.resources.push(await guard(platform, root));
        } catch (e) {
          report.resourceStop = e.message;
          active?.kill();
        } finally {
          sampling = false;
        }
      }, 5000);
      for (const [i, c] of selected.entries()) {
        for (const arm of i % 2
          ? ["updated", "baseline"]
          : ["baseline", "updated"]) {
          if (report.resourceStop) throw Error(report.resourceStop);
          report.resources.push(await guard(platform, root));
          // Erase only our own server's cache between independent workspaces.
          const erase = await fetch(base + "/slots/0?action=erase", {
            method: "POST",
            signal: AbortSignal.timeout(5000),
          });
          if (!erase.ok)
            throw Error(
              "Cannot reset owned inference slot cache: " +
                (await erase.text()),
            );
          console.log(
            JSON.stringify({
              model: model.id,
              task: c.id,
              split: c.split,
              arm,
              state: "starting",
            }),
          );
          const result = await runCase({
            c,
            arm,
            root: path.join(root, model.id, c.id + "-" + arm),
            connection,
            python,
            settings,
            sample: async () => {
              report.resources.push(await guard(platform, root));
            },
          });
          report.results.push(result);
          save();
          console.log(
            JSON.stringify({
              model: model.id,
              task: c.id,
              arm,
              state: result.execution,
              solved: result.solved,
              seconds: Math.round(result.durationMs / 1000),
              reason: result.error,
            }),
          );
        }
      }
      clearInterval(timer);
      timer = null;
      active.kill();
      await Promise.race([
        new Promise((r) => active.once("exit", r)),
        sleep(20000),
      ]);
      if (active.exitCode === null && active.signalCode === null)
        throw Error("Owned inference process stop unconfirmed");
      active = null;
    }
  } catch (e) {
    report.error = e.stack;
  } finally {
    clearInterval(timer);
    if (active) {
      active.kill();
      await Promise.race([
        new Promise((r) => active.once("exit", r)),
        sleep(20000),
      ]);
      report.serverStopConfirmed =
        active.exitCode !== null || active.signalCode !== null;
    }
  }
  report.ended = new Date().toISOString();
  report.sourceUnchanged = sourceHash() === report.sourceHash;
  report.qualification = qualify(report);
  report.completed =
    !report.error &&
    Object.values(report.qualification)
      .filter((v) => typeof v === "boolean")
      .every(Boolean);
  save();
  console.log(
    JSON.stringify({
      root,
      completed: report.completed,
      qualification: report.qualification,
    }),
  );
  if (!report.completed) process.exitCode = 1;
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
module.exports = { guard, sourceHash, selectFixtures };
