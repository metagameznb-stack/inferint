"use strict";
// A smoke success requires a real response from the directly launched process,
// followed by confirmed job termination. Unit-test exit codes alone cannot pass.
const fs = require("node:fs"),
  http = require("node:http"),
  net = require("node:net"),
  { digest } = require("./definition.cjs");
async function free(port) {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", () =>
      reject(
        Object.assign(
          Error("Smoke port is already occupied; nothing was launched"),
          { code: "CHECK_NOT_STARTED" },
        ),
      ),
    );
    server.listen(port, "127.0.0.1", resolve);
  });
  await new Promise((r) => server.close(r));
}
async function get(spec, signal) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: "127.0.0.1",
        family: 4,
        port: spec.port,
        path: spec.path,
        agent: false,
        signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
      },
      (res) => {
        const chunks = [];
        let n = 0;
        res.on("data", (b) => {
          n += b.length;
          if (n > 65536) res.destroy(Error("Smoke response exceeds 64 KiB"));
          else chunks.push(b);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            text: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
  });
}
async function run({ workspace, check, signal, callId, processAt, onStart }) {
  await free(check.http.port);
  let started,
    settled = false,
    report,
    error,
    probe = null,
    ownerPid;
  const previous = workspace.onProcess;
  workspace.onProcess = (row) => {
    previous(row);
    if (row.status === "starting" || row.status === "running") {
      started = row;
      onStart?.(row);
    }
  };
  const done = workspace.command(check.command, { signal, callId }).then(
    (r) => {
      report = r;
      settled = true;
    },
    (e) => {
      error = e;
      settled = true;
    },
  );
  try {
    while (!settled) {
      if (signal.aborted) break;
      if (started && !probe) {
        let pid = started.pid;
        if (started.receipt)
          try {
            const st = fs.lstatSync(started.receipt);
            if (
              st.isFile() &&
              !st.isSymbolicLink() &&
              st.nlink === 1 &&
              st.size < 65536
            ) {
              const native = JSON.parse(fs.readFileSync(started.receipt));
              if (native.status === "running") pid = native.pid;
              else pid = null;
            }
          } catch {
            pid = null;
          }
        if (Number.isSafeInteger(pid))
          try {
            const owner = await processAt(check.http.port);
            if (owner.pid?.value === pid) {
              ownerPid = pid;
              const response = await get(check.http, signal);
              if (
                response.status === check.http.status &&
                response.text.includes(check.http.contains)
              )
                probe = {
                  status: response.status,
                  sha256: digest(response.text),
                  excerpt: response.text.slice(0, 1000),
                  pid,
                  at: new Date().toISOString(),
                };
            }
          } catch {}
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    await done;
    if (error) throw error;
    const terminated = report.native
      ? report.native.pid === ownerPid &&
        report.native.terminationConfirmed === true
      : ["finished", "timeout"].includes(report.status);
    const passed =
      !!probe &&
      terminated &&
      ["finished", "timeout"].includes(report.status) &&
      !signal.aborted;
    return {
      report,
      probe,
      passed,
      terminationConfirmed: terminated,
      reason: passed
        ? "Launched workflow responded as expected and its job ended"
        : "No verified workflow response or confirmed termination",
    };
  } finally {
    workspace.onProcess = previous;
  }
}
module.exports = { run };
