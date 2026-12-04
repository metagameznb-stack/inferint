"use strict";
// Repeat the actual source-app planning/restart journey without touching the
// installed app's profile. Only this launcher's child process tree is stopped.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { spawn } = require("node:child_process");
async function main() {
  const milestones = process.argv.includes("--milestones");
  const memory = process.argv.includes("--memory");
  const codeMap = memory || process.argv.includes("--code-map");
  const packaged = process.argv.includes("--packaged");
  const cwd = path.resolve(__dirname, ".."),
    root = path.join(
      cwd,
      ".cache",
      (memory
        ? "project-memory-"
        : codeMap
          ? "project-code-"
          : milestones
            ? "project-milestones-"
            : "project-planning-") + crypto.randomUUID(),
    );
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, ".project-spec-test"),
    "Disposable project planning source-app check",
  );
  const selected = require("./qualification-target.cjs").target(cwd, packaged);
  const env = {
    ...process.env,
    ...selected.env,
    INFERINT_DATA_DIR: root,
    INFERINT_PACKAGE_TEST_DIR: root,
    INFERINT_PROJECT_SPEC_TEST_DIR: root,
    INFERINT_PROJECT_SPEC_NODE: process.execPath,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  const electron = selected.executable;
  for (const restart of [false, true]) {
    const fd = fs.openSync(
      path.join(root, restart ? "restart.log" : "source.log"),
      "w",
    );
    await new Promise((resolve, reject) => {
      const child = spawn(
        electron,
        [
          ...selected.prefix,
          "--inferint-self-test",
          codeMap
            ? "--project-code-self-test"
            : milestones
              ? "--project-milestones-self-test"
              : "--project-spec-self-test",
          ...(memory ? ["--project-memory-self-test"] : []),
          ...(restart ? ["--project-spec-restart"] : []),
        ],
        { cwd, env, windowsHide: true, stdio: ["ignore", fd, fd] },
      );
      let timedOut = false;
      const timer = setTimeout(
        () => {
          timedOut = true;
          if (process.platform === "win32" && child.pid) {
            const killer = spawn(
              path.join(process.env.SystemRoot, "System32", "taskkill.exe"),
              ["/PID", String(child.pid), "/T", "/F"],
              { windowsHide: true, stdio: "ignore" },
            );
            killer.on("error", () => child.kill());
          } else child.kill("SIGKILL");
        },
        memory ? 360000 : 180000,
      );
      child.once("error", (error) => {
        clearTimeout(timer);
        fs.closeSync(fd);
        reject(error);
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        fs.closeSync(fd);
        if (code !== 0 || timedOut)
          reject(Error("Source-app check failed. Logs: " + root));
        else resolve();
      });
    });
    const result = JSON.parse(
      fs.readFileSync(
        path.join(
          root,
          codeMap
            ? restart
              ? "code-restart.json"
              : "code-acceptance.json"
            : milestones
              ? restart
                ? "milestone-restart.json"
                : "milestone-acceptance.json"
              : restart
                ? "project-restart.json"
                : "project-acceptance.json",
        ),
      ),
    );
    selected.verify();
    if (
      !result.passed ||
      result.packaged !== packaged ||
      (packaged && result.archiveSha256 !== selected.proof.archiveSha256)
    )
      throw Error("Application receipt failed: " + root);
  }
  console.log(
    JSON.stringify(
      {
        passed: true,
        ...selected.proof,
        restart: true,
        modelFixture: !codeMap,
        artifacts: root,
      },
      null,
      2,
    ),
  );
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { main };
