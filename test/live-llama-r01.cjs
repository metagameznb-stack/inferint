"use strict";
// Opt-in. Only the temporary profile and its own child process are modified.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  net = require("node:net");
const { spawn } = require("node:child_process"),
  { once } = require("node:events"),
  assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const core = require("../src/core.cjs");
const { createRuntime } = require("../src/settings-runtime.cjs");
const { modelProfile } = require("../src/inference/model-profile.cjs");
const { ControlService } = require("../src/control/service.cjs");

async function run() {
  const { LLAMA_SERVER: command, LLAMA_MODEL: file } = process.env;
  if (
    !command ||
    !file ||
    ![command, file].every((f) => path.isAbsolute(f) && fs.statSync(f).isFile())
  )
    throw Error("Set LLAMA_SERVER and LLAMA_MODEL to absolute file paths");
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-r01-"));
  const store = new core.Store(root),
    running = new Map(),
    model = "inferint-r01",
    base = "http://127.0.0.1:" + port;
  const p = {
    id: "r01",
    name: "R01",
    runnerKind: "llama.cpp",
    command,
    base,
    desiredRunning: true,
    readyTimeoutMs: 60000,
    args: [
      "--model",
      file,
      "--alias",
      model,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--ctx-size",
      "4096",
      "--parallel",
      "2",
      "--threads",
      "2",
      "--n-gpu-layers",
      "0",
    ],
  };
  store.state.profiles.push(p);
  function launch(profile) {
    assert(!running.has(profile.id));
    const child = spawn(profile.command, profile.args, {
      stdio: "ignore",
      windowsHide: true,
    });
    const entry = { child, profile };
    running.set(profile.id, entry);
    child.once("error", (e) => (entry.error = e));
    child.once("close", () => {
      if (running.get(profile.id) === entry) running.delete(profile.id);
    });
  }
  async function stop(id) {
    const e = running.get(id);
    if (!e) return;
    const closed = once(e.child, "close");
    e.child.kill();
    const timer = setTimeout(() => e.child.kill("SIGKILL"), 5000);
    try {
      await closed;
    } finally {
      clearTimeout(timer);
    }
  }
  function addConnection(c) {
    const prior = store.state.connections.find((x) => x.base === c.base);
    if (prior) Object.assign(prior, c);
    else store.state.connections.push({ ...c, id: "local" });
    store.save();
    return prior || store.state.connections.at(-1);
  }
  const rt = createRuntime({
    store,
    running,
    restarting: new Set(),
    controllers: new Map(),
    audit: (a, d) => store.audit(a, d),
    emit() {},
    push() {},
    spawnRunner: launch,
    stopRunner: stop,
    keyFor: () => "",
    addConnection,
  });
  async function inspect(key = "") {
    for (let i = 0; i < 300; i++) {
      const entry = running.get(p.id);
      if (!entry || entry.error)
        throw entry?.error || Error("Test server exited during startup");
      try {
        const c = await core.inspect(base, key);
        if (
          c.props?.default_generation_settings &&
          c.models.some((m) => m.id === model)
        )
          return c;
      } catch {}
      await wait(200);
    }
    throw Error("Test model readiness timeout");
  }
  function capacity(c, expected) {
    assert.equal(c.kind, "llama.cpp");
    assert.equal(c.props.total_slots, 2);
    assert.equal(c.props.default_generation_settings.n_ctx, expected);
    assert.deepEqual(
      c.slots.map((s) => s.n_ctx),
      [expected, expected],
    );
    const limit = c.models.find((m) => m.id === model).metadata.n_ctx_train;
    assert(Number.isSafeInteger(limit) && limit >= expected);
    assert.equal(modelProfile(c, model).context, expected);
    return {
      perSlot: expected,
      slots: 2,
      total: expected * 2,
      trainingContext: limit,
    };
  }
  try {
    launch(p);
    const c = await inspect();
    addConnection(c);
    assert(await rt.endpointOwned(p));
    const first = running.get(p.id).child.pid;
    const before = capacity(c, 2048);
    const service = new ControlService({
      store,
      inspect: () => core.inspect(base),
      drivers: {},
    });
    const view = await service.enable(base, model, { requestOnly: true });
    assert.equal(
      modelProfile(c, model).tools,
      c.props.chat_template_caps.supports_tools,
    );
    assert(view.settings.every((d) => d.scope === "next-request"));
    assert(view.settings.some((d) => d.id === "top_k" && d.available));
    await assert.rejects(
      service.preview({ base, model, patch: { threads: 4 } }),
      /Unsupported/,
    );
    const plan = await service.preview({
      base,
      model,
      patch: { temperature: 0.1, top_k: 20 },
    });
    assert(!plan.disruptive);
    await service.apply(plan.token);
    const generation = service.generation(base, model);
    async function chat(
      live,
      signal = AbortSignal.timeout(45000),
      onDelta = () => {},
      key = "",
    ) {
      return core.complete(
        { ...live, model },
        key,
        [{ role: "user", content: "Reply with just OK. /no_think" }],
        { generation, maxTokens: 128, signal, onDelta },
      );
    }
    let streamed = false;
    const reply = await chat(c, undefined, () => {
      streamed = true;
    });
    assert(streamed && reply.content.trim());
    assert(!reply.omittedSettings?.length);
    const abort = new AbortController();
    await assert.rejects(
      chat(c, AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]), () =>
        abort.abort(),
      ),
      () => abort.signal.aborted,
    );
    await assert.rejects(
      chat(c, AbortSignal.timeout(1)),
      /timeout|timed out|abort/i,
    );
    for (let i = 0; i < 100; i++) {
      if ((await core.inspect(base)).slots.every((s) => !s.is_processing))
        break;
      await wait(100);
    }
    assert((await core.inspect(base)).slots.every(s=>s.is_processing===false),"slots must be idle before restart");
    const preview = await rt.preview({
      id: p.id,
      patch: { "model.context_tokens": 8192 },
    });
    const result = await rt.transactions.apply(preview.token);
    assert(result.ok);
    assert.equal(result.verification.health, "ok");
    assert.notEqual(running.get(p.id).child.pid, first);
    assert(await rt.endpointOwned(store.state.profiles[0]));
    const fresh = await inspect(),
      after = capacity(fresh, 4096);
    assert.equal(before.trainingContext, after.trainingContext);
    assert.equal(fresh.version, c.version);
    if (process.argv.includes("--desktop")) {
      require("node:child_process").execFileSync(
        process.execPath,
        [path.join(__dirname, "first-answer-app.cjs"), base],
        {
          stdio: ["ignore", "inherit", "inherit"],
          env: { ...process.env, INFERINT_R01_DESKTOP: "1" },
        },
      );
    }
    const recovered = await chat(fresh);
    assert(recovered.content.trim());
    // Exercise advertised sampler changes without exposing an API key in argv.
    await stop(p.id);
    const key = require("node:crypto").randomUUID(),
      keyPath = path.join(root, "test-key");
    fs.writeFileSync(keyPath, key + "\n", { mode: 0o600 });
    launch({
      ...p,
      args: [...p.args, "--api-key-file", keyPath, "--samplers", "temperature"],
    });
    const restricted = await inspect(key);
    assert(await rt.endpointOwned(p));
    await assert.rejects(
      chat(restricted, undefined, undefined, "wrong"),
      /401|unauthorized|authentication|credential|API key/i,
    );
    const accepted = await chat(restricted, undefined, undefined, key);
    assert(accepted.content.trim());
    const omission = accepted.omittedSettings?.find((d) => d.id === "top_k");
    assert.match(omission?.reason || "", /sampler chain/);
    const receipt = JSON.stringify(
      {
        at: new Date().toISOString(),
        node: process.version,
        desktop: process.argv.includes("--desktop"),
        authentication: "invalid key rejected, authenticated chat passed",
        unsupported: omission,
        platform: process.platform,
        arch: process.arch,
        version: c.version,
        model: path.basename(file),
        recoveryTrace: [
          "streamed reply",
          "client cancellation",
          "deadline expired",
          "slots idle",
          "verified replacement listener",
          "slot context read back",
          "new chat reply",
        ],
        applied: generation,
        before,
        after,
        profile: modelProfile(c, model),
        defaults: Object.keys(c.props.default_generation_settings.params),
        modalities: c.props.modalities,
        template: c.props.chat_template_caps,
        requestControls: view.settings
          .filter((d) => d.scope === "next-request" && d.available !== false)
          .map((d) => d.id),
        streamed,
        cancelled: abort.signal.aborted,
        timeout: true,
        ownedRestart: true,
        reconnected: true,
        reply: recovered.content.trim().slice(0, 60),
      },
      null,
      2,
    );
    if (process.env.INFERINT_R01_RECEIPT)
      fs.writeFileSync(process.env.INFERINT_R01_RECEIPT, receipt + "\n", {
        flag: "wx",
      });
    console.log(receipt);
  } finally {
    await stop(p.id);
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
