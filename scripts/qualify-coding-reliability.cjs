"use strict";
// Explicit post-fix replay, not a fresh benchmark or held-out quality score.
// Reuses original server/corpus pins; explicit model/context variants are labelled.
// It only owns new test data
// and a new loopback server. Production profiles and running servers are untouched.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"),
  { spawn } = require("node:child_process"), { once } = require("node:events");
const core = require("../src/core.cjs"), { PlatformAdapter } = require("../src/platform.cjs"),
  { guard, sourceHash } = require("./benchmark-project-coding.cjs"),
  { freePort, runCase, sha } = require("./project-benchmark/harness.cjs"),
  { cases } = require("./project-benchmark/fixtures.cjs");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fileHash(file) {
  const hash = crypto.createHash("sha256");
  for await (const bytes of fs.createReadStream(file)) hash.update(bytes);
  return hash.digest("hex");
}
async function main() {
  const option = name => process.argv[process.argv.indexOf(name) + 1];
  if (!process.argv.includes("--run") || !process.argv.includes("--config") || !process.argv.includes("--output"))
    throw Error("Use --run --config <M6 local config> --output <new .cache directory> [--context 16384|32768] [--model-id <pinned model>] [--cpu-moe] [--task-minutes 1..10] [--multimodal]");
  const config = JSON.parse(fs.readFileSync(option("--config"), "utf8")),
    originalPath = path.resolve(config.followupFrom || ".cache/m6-coding-20261202", "report.json"),
    original = JSON.parse(fs.readFileSync(originalPath, "utf8")),
    modelId = process.argv.includes("--model-id") ? option("--model-id") : "qwen35-4b",
    model = config.models.find(m => m.id === modelId),
    priorPin = original.models.find(m => m.id === model?.id),
    root = path.resolve(option("--output"));
  if (!root.startsWith(path.resolve(".cache") + path.sep) || fs.existsSync(root))
    throw Error("Choose a new output directory under this repository .cache");
  if (!model || original.fixtureHash !== sha(JSON.stringify(cases)))
    throw Error("A configured model and unchanged corpus pins are required");
  const expectedModelHash = priorPin?.sha256 || model.sha256;
  if (!/^[a-f0-9]{64}$/.test(expectedModelHash || "")) throw Error("A new model variant requires an explicit SHA-256 pin");
  if (await fileHash(model.file) !== expectedModelHash || await fileHash(config.server) !== original.server.sha256)
    throw Error("Model/server no longer matches original qualification pins");
  const pin = priorPin || { id: model.id, family: model.family, quantization: model.quantization,
    file: path.basename(model.file), bytes: fs.statSync(model.file).size, sha256: expectedModelHash, source: model.source };
  const context = process.argv.includes("--context") ? Number(option("--context")) : original.settings.context;
  if (![16384, 32768].includes(context)) throw Error("Choose the original 16384 context or the explicit 32768 comparison");
  const taskMinutes = process.argv.includes("--task-minutes") ? Number(option("--task-minutes")) : original.settings.taskMinutes;
  if (!Number.isInteger(taskMinutes) || taskMinutes < 1 || taskMinutes > 10) throw Error("Choose a task budget from 1 to 10 minutes");
  const cpuMoe = process.argv.includes("--cpu-moe");
  const multimodal = process.argv.includes("--multimodal");
  const chainOnly = process.argv.includes("--multimodal-chain-only");
  if (chainOnly && !multimodal) throw Error("A chain-only replay requires --multimodal");
  let projector;
  if (multimodal) {
    const p = model.projector;
    if (!p || !/^[a-f0-9]{64}$/.test(p.sha256 || "") || await fileHash(p.file) !== p.sha256)
      throw Error("Multimodal replay requires a verified projector SHA-256 pin");
    projector = { file: path.basename(p.file), bytes: fs.statSync(p.file).size, sha256: p.sha256, source: p.source };
  }
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, ".coding-reliability-probe"), "Owned disposable post-fix replay");
  const platform = new PlatformAdapter(), settings = { ...original.settings, context, taskMinutes },
    report = { schema: "inferint.coding-reliability-probe/1", started: new Date().toISOString(),
      scope: multimodal ? "Real-model multimodal backend replay using trusted images and recorded/generated speech; no physical-device or general accuracy qualification." : "Post-fix replay of two previously observed persistence workloads plus real-model planning. No fresh holdout, paired comparison or general quality claim.",
      originalReportSha256: await fileHash(originalPath), sourceHash: sourceHash(),
      probeSha256: await fileHash(__filename), model: pin, server: original.server,
      mode: multimodal ? "multimodal" : "coding", ...(projector ? { projector } : {}),
      originalSettings: original.settings,
      settingsChanges: {
        ...(context === original.settings.context ? {} : { context: { from: original.settings.context, to: context } }),
        ...(taskMinutes === original.settings.taskMinutes ? {} : { taskMinutes: { from: original.settings.taskMinutes, to: taskMinutes } }),
        ...(modelId === "qwen35-4b" ? {} : { model: { from: "qwen35-4b", to: modelId } }),
        ...(cpuMoe ? { expertPlacement: { from: "GPU", to: "CPU" } } : {}),
      },
      settings, resources: [], results: [] };
  const save = () => core.atomic(path.join(root, "report.json"), report);
  let child, timer, sampling = false;
  const resourceAbort = new AbortController();
  const sample = async () => { report.resources.push(await guard(platform, root)); };
  save();
  try {
    // Reserve extra launch headroom for the larger cache. This is conservative
    // admission padding, not a prediction of actual KV-cache allocation.
    report.additionalContextAdmissionBytes = context > original.settings.context ? 2 * 1024 ** 3 : 0;
    const modelBytes = fs.statSync(model.file).size;
    // CPU-expert variants still reserve GPU space for dense weights, cache and
    // work buffers. Their full model size is separately admitted against RAM.
    const launch = await guard(platform, root, (cpuMoe ? 4 * 1024 ** 3 : modelBytes) + report.additionalContextAdmissionBytes + (projector?.bytes || 0));
    if (cpuMoe && launch.ramAvailableBytes < 8 * 1024 ** 3 + modelBytes * 2 + report.additionalContextAdmissionBytes)
      throw Error("MoE probe paused: insufficient RAM for model and protected launch reserve");
    report.resources.push(launch);
    report.cpuExpertOffload = cpuMoe;
    const port = await freePort(), base = "http://127.0.0.1:" + port,
      slots = path.join(root, "slots"), log = fs.openSync(path.join(root, "server.log"), "w");
    fs.mkdirSync(slots);
    const args = ["--model", model.file, "--alias", model.id, "--host", "127.0.0.1", "--port", String(port),
      "--ctx-size", String(settings.context), "--parallel", "1", "--threads", String(settings.threads),
      "--threads-batch", String(settings.threads), "--batch-size", "512", "--ubatch-size", "256",
      "--n-gpu-layers", "99", "--cache-type-k", "f16", "--cache-type-v", "f16", "--flash-attn", "on",
      "--jinja", "--reasoning", "off", "--chat-template-kwargs", '{"enable_thinking":false}',
      "--cache-ram", "0", "--ctx-checkpoints", "0", "--slots", "--slot-save-path", slots];
    if (cpuMoe) args.push("--cpu-moe");
    if (multimodal) args.push("--mmproj", model.projector.file);
    report.launchArguments = args.map(a => a === model.file ? "[pinned model]" : a === model.projector?.file ? "[pinned projector]" : a);
    child = spawn(config.server, args, { cwd: path.dirname(config.server), windowsHide: true, stdio: ["ignore", log, log] });
    fs.closeSync(log);
    child.on("error", e => resourceAbort.abort(e));
    const sampleResource = async () => {
      if (sampling) return;
      sampling = true;
      try { await sample(); } catch (e) { report.resourceStop = e.message; resourceAbort.abort(e); child.kill(); }
      finally { sampling = false; }
    };
    timer = setInterval(sampleResource, 5000);
    const readyBy = Date.now() + 180000;
    let ready = false;
    while (Date.now() < readyBy) {
      resourceAbort.signal.throwIfAborted();
      if (child.exitCode !== null) throw Error("Owned server exited before readiness");
      try { ready = (await fetch(base + "/health", { signal: AbortSignal.timeout(1500) })).ok; } catch {}
      if (ready) break;
      await sleep(300);
    }
    if (!ready) throw Error("Owned server readiness timed out");
    const connection = { base, model: model.id, kind: "llama.cpp", version: "b11960", context: settings.context };
    if (multimodal) {
      report.multimodalHarnessSha256 = await fileHash(path.join(__dirname, "multimodal-harness.cjs"));
      report.multimodal = await require("./multimodal-harness.cjs").run({
        connection, root, sample, chainOnly,
        signal: AbortSignal.any([resourceAbort.signal, AbortSignal.timeout(taskMinutes * 60000)]),
        update: value => { report.multimodal = value; save(); },
      });
    } else {
    const store = new core.Store(path.join(root, "planning")), chat = store.newChat("probe", model.id),
      projects = new (require("../src/projects/service.cjs").ProjectSpecs)({ store }),
      planner = require("../src/projects/planner.cjs"), recovery = require("../src/projects/proposal-recovery.cjs");
    let p = projects.create({ chatId: chat.id, name: "Offline reading list", idea: "Build a local reading list that saves titles and URLs and survives an app restart. Ask what is missing before coding." });
    p = projects.save({ projectId: p.id, expectedRevision: p.revision, spec: { ...p.spec,
      questions: [{ text: "Where should reading lists be stored?", blocking: true, answer: "" }] } });
    let attempts = 0;
    try {
      p = await projects.brainstorm({ projectId: p.id, expectedRevision: p.revision, text: "Store the list in a JSON file in the project directory. Keep it offline and do not add accounts." }, async (snapshot, signal, feedback) => {
        attempts++;
        const reply = await core.complete(connection, "", recovery.repairMessages(planner.messages(snapshot), feedback), {
          maxTokens: 2048, generation: settings.generation,
          signal: AbortSignal.any([signal, resourceAbort.signal, AbortSignal.timeout(120000)]),
        });
        core.atomic(path.join(root, "planning-attempt-" + attempts + ".json"), reply);
        return planner.parse(reply);
      });
      report.planning = { passed: !!p.proposal && !p.acceptance && !chat.taskRecord, attempts, recovery: p.proposal?.recovery,
        observedQuestionIds: p.proposal?.spec.questions.map(q => q.id), reviewRequired: true };
    } catch (e) { report.planning = { passed: false, attempts, error: e.message }; }
    save();
    for (const id of ["09-save-state", "19-json-store"]) {
      resourceAbort.signal.throwIfAborted();
      await sample();
      const erased = await fetch(base + "/slots/0?action=erase", { method: "POST", signal: AbortSignal.timeout(5000) });
      if (!erased.ok) throw Error("Cannot reset owned slot cache");
      console.log(JSON.stringify({ id, state: "starting" }));
      const result = await runCase({ c: cases.find(c => c.id === id), arm: "updated", root: path.join(root, id), connection, python: config.python, settings, sample });
      report.results.push(result); save();
      console.log(JSON.stringify({ id, solved: result.solved, execution: result.execution, reason: result.reason }));
    }
    }
  } catch (e) { report.error = e.message; }
  finally {
    clearInterval(timer);
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit"); child.kill();
      await Promise.race([exited, sleep(20000)]);
    }
    report.serverStopConfirmed = !child || child.exitCode !== null || child.signalCode !== null;
    report.sourceUnchanged = sourceHash() === report.sourceHash;
    report.ended = new Date().toISOString();
    report.passed = !report.error && report.serverStopConfirmed && report.sourceUnchanged && (multimodal ? report.multimodal?.passed : report.planning?.passed && report.results.length === 2 && report.results.every(r => r.solved));
    save();
  }
  console.log(JSON.stringify({ root, passed: report.passed, error: report.error, planning: report.planning, ...(multimodal ? { cases: report.multimodal?.cases.map(c => ({ id: c.id, passed: c.passed, error: c.error })) } : {}) }));
  if (!report.passed) process.exitCode = 1;
}
if (require.main === module) main().catch(e => { console.error(e.stack); process.exitCode = 1; });
