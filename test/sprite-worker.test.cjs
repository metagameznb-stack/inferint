"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { fork } = require("node:child_process");
test(
  "parent disconnect stops only the supervised generation child and records confirmed cleanup",
  { timeout: 15000 },
  async (t) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-worker-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const fake = path.join(directory, "fake-native.cjs");
    fs.writeFileSync(fake, "setTimeout(()=>process.exit(0),20000);");
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    delete env.NODE_OPTIONS;
    const worker = fork(path.resolve("src/sprite/generation-worker.cjs"), [], {
      silent: true,
      windowsHide: true,
      execArgv: [],
      env,
    });
    t.after(() => {
      if (worker.exitCode === null) worker.kill();
    });
    let stderr = "";
    worker.stdout.resume();
    worker.stderr.on("data", (b) => (stderr += b));
    const closed = new Promise((r, j) => {
      worker.once("error", j);
      worker.once("exit", r);
    });
    const progress = new Promise((r, j) => {
      worker.on("message", (m) => {
        if (m.type === "progress") r();
        if (m.type === "failed") j(Error(m.message));
      });
      worker.once("error", j);
      worker.once("close", () =>
        j(Error("Worker closed before progress: " + stderr)),
      );
    });
    worker.send({
      type: "run",
      job: {
        directory,
        executable: process.execPath,
        args: [fake],
        references: [fake],
        frames: Array.from({ length: 12 }, (_, i) => ({
          name: "frame" + i,
          prompt: "fixture",
        })),
      },
    });
    await progress;
    worker.disconnect();
    await closed;
    const receipt = JSON.parse(
      fs.readFileSync(path.join(directory, "worker-state.json")),
    );
    assert.equal(receipt.cleaned, true);
    assert.equal(receipt.status, "cancelled");
    assert.equal(receipt.nativePid, null);
  },
);
