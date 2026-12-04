"use strict";
// A private supervisor, not a server. Parent disconnect cancels only its native
// child and records cleanup before exiting; no global GPU/runner operations.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { spawn } = require("node:child_process"),
  { atomic } = require("../core.cjs");
let started = false,
  cancelled = false,
  child = null,
  job = null;
const send = (value) =>
  new Promise((resolve) => {
    if (!process.connected) return resolve();
    try {
      process.send(value, () => resolve());
    } catch {
      resolve();
    }
  });
const state = (extra) => {
  if (job)
    atomic(path.join(job.directory, "worker-state.json"), {
      workerPid: process.pid,
      nativePid: child?.pid || null,
      at: new Date().toISOString(),
      ...extra,
    });
};
function cancel() {
  cancelled = true;
  if (child && child.exitCode === null && child.signalCode === null)
    child.kill();
}
process.on("disconnect", cancel);
process.on("message", async (message) => {
  if (message?.type === "cancel") {
    cancel();
    return;
  }
  if (started || message?.type !== "run") return;
  started = true;
  job = message.job;
  let cleaned = true;
  try {
    if (
      !path.isAbsolute(job?.directory) ||
      !path.isAbsolute(job?.executable) ||
      !Array.isArray(job?.frames) ||
      job.frames.length !== 12
    )
      throw Error("Invalid private generation job");
    state({ status: "running", cleaned: false });
    for (let index = 0; index < job.frames.length; index++) {
      if (cancelled) throw Error("Avatar generation cancelled");
      const frame = job.frames[index],
        file = path.join(job.directory, index + ".png"),
        reference =
          index === 0 ? job.references : [path.join(job.directory, "0.png")];
      const args = [...job.args, "-o", file, "-p", frame.prompt];
      for (const ref of reference) args.push("-r", ref);
      send({
        type: "progress",
        phase:
          "Generating " +
          (index + 1) +
          "/" +
          job.frames.length +
          " · " +
          frame.name,
      });
      const fd = fs.openSync(
        path.join(job.directory, "native.log"),
        "a",
        0o600,
      );
      try {
        await new Promise((resolve, reject) => {
          child = spawn(job.executable, args, {
            shell: false,
            windowsHide: true,
            cwd: path.dirname(job.executable),
            stdio: ["ignore", fd, fd],
          });
          state({ status: "running", cleaned: false, index });
          const timeout = setTimeout(
              () => {
                cancel();
              },
              30 * 60 * 1000,
            ),
            memory = setInterval(() => {
              if (os.freemem() < 2 * 1024 ** 3) cancel();
            }, 2000);
          // Node emits close even when spawn fails. Wait for it before claiming that
          // model memory is released, rather than racing error against cleanup.
          let spawnError = null;
          child.once("error", (error) => {
            spawnError = error;
          });
          child.once("close", (code, signal) => {
            clearTimeout(timeout);
            clearInterval(memory);
            child = null;
            state({ status: "running", cleaned: false, index });
            code === 0 && !cancelled && !spawnError
              ? resolve()
              : reject(
                  spawnError ||
                    Error(
                      cancelled
                        ? "Avatar generation cancelled"
                        : "Local generation exited with " +
                            (signal || code) +
                            "; inspect its log",
                    ),
                );
          });
          if (cancelled) cancel();
        });
      } finally {
        fs.closeSync(fd);
      }
    }
    state({ status: "completed", cleaned: true });
    await send({ type: "complete" });
  } catch (e) {
    if (child && child.exitCode === null && child.signalCode === null) {
      cancel();
      cleaned = false;
    }
    state({
      status: cancelled ? "cancelled" : "failed",
      cleaned,
      error: String(e.message).slice(0, 1000),
    });
    await send({ type: "failed", message: e.message, cleaned });
  } finally {
    // This one-job supervisor owns no work after native close and the durable
    // marker. Explicit exit also closes Windows IPC handles after parent loss.
    if (process.connected) process.disconnect();
    process.exit(cleaned ? 0 : 1);
  }
});
