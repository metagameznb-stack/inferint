"use strict";
// One bounded parser worker at a time. Terminating it cannot stop a coding run.
const { Worker } = require("node:worker_threads"),
  path = require("node:path");
class Parser {
  constructor() {
    this.tail = Promise.resolve();
    this.active = null;
    this.closed = false;
  }
  parse(files, signal) {
    const run = this.tail
      .catch(() => {})
      .then(async () => {
        if (this.closed) throw Error("Project mapping closed");
        signal?.throwIfAborted();
        const worker = new Worker(path.join(__dirname, "worker.cjs"), {
          resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 },
        });
        this.active = worker;
        let timer, abort;
        try {
          return await new Promise((resolve, reject) => {
            timer = setTimeout(
              () => reject(Error("Project parsing time budget reached")),
              15000,
            );
            abort = () => reject(signal.reason || Error("Mapping cancelled"));
            signal?.addEventListener("abort", abort, { once: true });
            worker.once("error", reject);
            worker.once("exit", (code) => {
              if (code)
                reject(
                  Error("Parser worker stopped within its resource limit"),
                );
            });
            worker.once("message", (r) =>
              r.error ? reject(Error(r.error)) : resolve(r.rows),
            );
            worker.postMessage(files);
          });
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
          await worker.terminate();
          if (this.active === worker) this.active = null;
        }
      });
    this.tail = run;
    return run;
  }
  close() {
    this.closed = true;
    this.active?.terminate();
  }
}
module.exports = { Parser };
