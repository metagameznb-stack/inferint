"use strict";
// Opt-in source qualification. The daemon, profile and port are private to this run.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  net = require("node:net");
const { spawn, execFileSync } = require("node:child_process"),
  { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const core = require("../src/core.cjs");
const { ControlService } = require("../src/control/service.cjs");
const { createDrivers } = require("../src/control/drivers.cjs");
const { modelProfile } = require("../src/inference/model-profile.cjs");
async function run() {
  const {
    OLLAMA_BIN: command,
    OLLAMA_MODELS: models,
    OLLAMA_TEST_MODEL: model,
  } = process.env;
  if (
    !command ||
    !models ||
    !model ||
    !path.isAbsolute(command) ||
    !path.isAbsolute(models) ||
    !fs.statSync(command).isFile() ||
    !fs.statSync(models).isDirectory()
  )
    throw Error(
      "Set OLLAMA_BIN, OLLAMA_MODELS and OLLAMA_TEST_MODEL to an installed runtime, model directory and local tag",
    );
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const host = "127.0.0.1:" + socket.address().port,
    base = "http://" + host;
  await new Promise((resolve) => socket.close(resolve));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-r02-"));
  const child = spawn(command, ["serve"], {
    stdio: "ignore",
    windowsHide: true,
    env: {
      ...process.env,
      HOME: root,
      USERPROFILE: root,
      OLLAMA_HOST: host,
      OLLAMA_MODELS: models,
      OLLAMA_NO_CLOUD: "1",
      OLLAMA_CONTEXT_LENGTH: "4096",
      OLLAMA_NUM_PARALLEL: "1",
      CUDA_VISIBLE_DEVICES: "-1",
      ROCR_VISIBLE_DEVICES: "-1",
    },
  });
  let launchError;
  child.once("error", (e) => (launchError = e));
  const trace = [],
    operations = [];
  try {
    const inspect = () => core.inspect(base);
    let c;
    for (let i = 0; i < 100; i++) {
      if (launchError || child.exitCode !== null)
        throw launchError || Error("Test daemon exited");
      try {
        c = await inspect();
        if (c.kind === "ollama") break;
      } catch {}
      await wait(100);
    }
    assert.equal(c?.kind, "ollama");
    const selected = (c) => c.models.find((m) => m.id === model);
    assert(selected(c)?.ollama.installed, "Choose an installed Ollama model");
    const digest = c.native.tags.models.find((m) => m.name === model).digest;
    assert(digest);
    const store = new core.Store(path.join(root, "profile"));
    store.state.connections = [{ ...c, id: "test" }];
    store.save();
    const request = async (endpoint, route, body) => {
      assert.equal(endpoint, base);
      assert.equal(route, "/api/generate");
      assert.equal(body.model, model);
      const r = await fetch(base + route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000),
      });
      assert(r.ok, "Ollama lifecycle HTTP " + r.status);
      const data = await r.json();
      assert(data.done);
      operations.push(body.keep_alive === 0 ? "unload" : "load");
      return data;
    };
    const service = new ControlService({
      store,
      inspect,
      drivers: createDrivers({ store, inspect, request }),
    });
    await service.enable(base, model);
    const state = async (step, loaded) => {
      const live = await inspect(),
        entry = selected(live);
      assert.equal(child.exitCode, null);
      assert.equal(live.version, c.version);
      assert(entry.ollama.installed);
      assert.equal(entry.loaded, loaded);
      assert.equal(
        live.native.tags.models.find((m) => m.name === model).digest,
        digest,
      );
      assert.equal(entry.context, loaded ? 4096 : null);
      assert.equal(modelProfile(live, model, service).context, entry.context);
      trace.push({
        step,
        installed: true,
        loaded: entry.loaded,
        context: entry.context,
      });
      return live;
    };
    async function apply(action) {
      const preview = await service.preview({ base, model, action });
      const result = await service.apply(preview.token);
      assert(result.ok);
      return state(action, action !== "unload");
    }
    await state("discovery", false);
    assert.deepEqual(operations, []);
    const loaded = await apply("load");
    const chat = async (
      live,
      signal = AbortSignal.timeout(60000),
      onDelta = () => {},
    ) =>
      core.complete(
        { ...live, model },
        "",
        [{ role: "user", content: "Reply with just OK. /no_think" }],
        { signal, onDelta, maxTokens: 256, generation: { temperature: 0 } },
      );
    let streamed = false;
    const reply = await chat(loaded, undefined, () => {
      streamed = true;
    });
    assert(streamed && reply.content.trim());
    const cancel = new AbortController();
    await assert.rejects(
      chat(
        loaded,
        AbortSignal.any([cancel.signal, AbortSignal.timeout(30000)]),
        () => cancel.abort(),
      ),
      () => cancel.signal.aborted,
    );
    await assert.rejects(
      chat(loaded, AbortSignal.timeout(1)),
      /timeout|timed out|abort/i,
    );
    await assert.rejects(
      service.preview({ base, model, patch: { threads: 4 } }),
      /Unsupported|unavailable/,
    );
    await apply("unload");
    assert.throws(() => service.assertCanSend(base, model), /unloaded/);
    await apply("load");
    const fresh = await apply("reload");
    assert.deepEqual(operations, ["load", "unload", "load", "unload", "load"]);
    const recovered = await chat(fresh);
    assert(recovered.content.trim());
    await apply("unload");
    const desktop = process.argv.includes("--desktop");
    if (desktop)
      execFileSync(
        process.execPath,
        [path.join(__dirname, "first-answer-app.cjs"), base],
        {
          stdio: "inherit",
          env: { ...process.env, INFERINT_R02_DESKTOP: "1" },
        },
      );
    const receipt = {
      at: new Date().toISOString(),
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      version: c.version,
      model,
      digest,
      desktop,
      report: selected(c).ollama,
      trace,
      operations,
      streamed,
      cancelled: cancel.signal.aborted,
      timeout: true,
      reconnected: true,
      authentication: "Local daemon, no API key",
      unsupported: "Thread setting rejected by lifecycle controls",
      reply: recovered.content.slice(0, 60),
    };
    const json = JSON.stringify(receipt, null, 2);
    if (process.env.INFERINT_R02_RECEIPT)
      fs.writeFileSync(process.env.INFERINT_R02_RECEIPT, json + "\n", {
        flag: "wx",
      });
    console.log(json);
  } finally {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      const closed = once(child, "close");
      child.kill();
      const timer = setTimeout(() => child.kill("SIGKILL"), 8000);
      try {
        await closed;
      } finally {
        clearTimeout(timer);
      }
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
