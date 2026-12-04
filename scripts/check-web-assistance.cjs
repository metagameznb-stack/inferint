"use strict";
// Launch only an isolated source profile. All network/model responses are fixtures.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { spawn } = require("node:child_process");
async function main() {
  const cwd = path.resolve(__dirname, ".."),
    mode = process.argv.includes("--automatic")
      ? "auto"
      : process.argv.includes("--manual")
        ? "manual"
        : "portal",
    root = path.join(cwd, ".cache", "web-" + mode + "-" + crypto.randomUUID()),
    env = { ...process.env, INFERINT_WEB_APP_DIR: root };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  const log = path.join(cwd, ".cache", "web-" + mode + "-latest.log"),
    fd = fs.openSync(log, "w");
  await new Promise((resolve, reject) => {
    const child = spawn(
      require("electron"),
      [
        path.join(
          cwd,
          "test",
          mode === "portal"
            ? "web-portal-app.cjs"
            : mode === "auto"
              ? "web-auto-app.cjs"
              : "web-app.cjs",
        ),
      ],
      { cwd, env, windowsHide: true, stdio: ["ignore", fd, fd] },
    );
    const timer = setTimeout(() => child.kill(), 90000);
    child.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      fs.closeSync(fd);
      code === 0
        ? resolve()
        : reject(Error("Web journey failed: " + root + "; log: " + log));
    });
  });
  const result = JSON.parse(fs.readFileSync(path.join(root, "result.json")));
  if (!result.passed) throw Error("Missing success receipt");
  console.log(JSON.stringify({ ...result, artifacts: root }, null, 2));
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
