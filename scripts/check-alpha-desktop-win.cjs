"use strict";
// Exercise a staged Windows alpha app on native Windows (no WSL/WSL2).
// Mirrors check-alpha-desktop.cjs: first run renders onboarding, a duplicate
// launch exits cleanly while the first stays alive, reopen works, close works,
// and the production profile is never created. Run as a disposable Windows QA
// user with --disposable-user. Electron uses the Windows known folder, ignoring
// APPDATA redirection, so refuse an existing Alpha profile before launching.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync, spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { check, evaluate } = require("./check-platform-release.cjs");

async function until(fn, label) {
  for (let i = 0; i < 150; i++) {
    const result = await fn();
    if (result) return result;
    await wait(150);
  }
  throw Error("Timed out waiting for " + label);
}

function alive(pid) {
  try {
    const out = execFileSync(
      "tasklist.exe",
      ["/fi", "PID eq " + pid, "/fo", "csv", "/nh"],
      { encoding: "utf8", windowsHide: true },
    );
    return out.includes(String(pid));
  } catch {
    return false;
  }
}

async function run(stage, { disposableUser = false } = {}) {
  assert.equal(
    process.platform,
    "win32",
    "Run on native Windows; WSL is not an accepted target",
  );
  assert(
    disposableUser,
    "Run as a disposable Windows QA user with --disposable-user",
  );
  const app = path.resolve(stage),
    exe = path.join(app, "Inferint Alpha.exe");
  assert.ok(fs.existsSync(exe), "Staged app is missing Inferint Alpha.exe");
  assert.equal((await check(app)).profile, "alpha");
  const appData = execFileSync(
    path.join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Environment]::GetFolderPath('ApplicationData')",
    ],
    { encoding: "utf8", windowsHide: true },
  ).trim();
  assert(
    path.isAbsolute(appData),
    "Windows did not report an absolute application data directory",
  );
  const profile = path.join(appData, "inferint-alpha"),
    production = path.join(appData, "inferint"),
    productionExisted = fs.existsSync(production);
  assert(
    !fs.existsSync(profile),
    "Alpha profile already exists; use a clean disposable QA user",
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-win-p2-"));
  const env = {
    ...process.env,
    APPDATA: appData,
    LOCALAPPDATA: path.join(dir, "localappdata"),
    TEMP: path.join(dir, "temp"),
    TMP: path.join(dir, "temp"),
  };
  for (const name of Object.keys(env))
    if (/^(INFERINT_|HARBOR_|ELECTRON_|NODE_OPTIONS)/.test(name))
      delete env[name];
  fs.mkdirSync(env.TEMP, { recursive: true });
  const launched = [];
  function output(log) {
    return fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
  }
  async function launch(n) {
    const log = path.join(dir, n + ".log");
    const fd = fs.openSync(log, "a");
    let child;
    try {
      child = spawn(
        exe,
        [
          "--remote-debugging-address=127.0.0.1",
          "--remote-debugging-port=0",
          "--disable-gpu",
        ],
        {
          cwd: dir,
          env,
          windowsHide: true,
          detached: false,
          stdio: ["ignore", fd, fd],
        },
      );
    } finally {
      fs.closeSync(fd);
    }
    launched.push(child);
    if (n === 2) {
      // Duplicate instance must exit cleanly on its own (single-instance lock).
      const code = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("Duplicate instance did not exit")),
          30_000,
        );
        child.once("exit", (value) => {
          clearTimeout(timer);
          resolve(value);
        });
        child.once("error", reject);
      });
      assert.equal(code, 0, output(log).slice(-500));
      assert.doesNotMatch(
        output(log),
        /FATAL|Trace\/breakpoint|Segmentation fault/,
      );
      return { exited: true };
    }
    const port = await until(() => {
      const text = output(log);
      if (!alive(child.pid))
        throw Error("Alpha stopped before rendering: " + text.slice(-850));
      return text.match(
        /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//,
      )?.[1];
    }, "renderer port");
    const pages = async () =>
      (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    const page = await until(
      async () =>
        (await pages()).find(
          (p) => p.type === "page" && p.url.endsWith("/renderer/index.html"),
        ),
      "alpha window",
    );
    const inspect = () =>
      evaluate(
        page.webSocketDebuggerUrl,
        '(()=>{const node=document.querySelector("#onboarding"),button=document.querySelector("#setup-local");return !!(window.inferint && node?.getClientRects().length && button?.getClientRects().length && !button.disabled && typeof require==="undefined")})()',
      );
    await until(inspect, "visible setup and enabled server picker");
    assert(alive(child.pid));
    assert(fs.existsSync(path.join(profile, "state.json")));
    return { child, pid: child.pid, inspect, pages, page, log, exited: false };
  }
  async function close(owner) {
    await evaluate(
      owner.page.webSocketDebuggerUrl,
      "setTimeout(()=>window.close(),50);true",
    );
    const code = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve("timeout"), 30_000);
      owner.child.once("exit", (value) => {
        clearTimeout(timer);
        resolve(value);
      });
    });
    assert.equal(code, 0, output(owner.log).slice(-500));
  }
  try {
    const first = await launch(1);
    await launch(2);
    assert(alive(first.pid) && (await first.inspect()));
    assert.equal(
      (await first.pages()).filter((p) => p.url === first.page.url).length,
      1,
    );
    await close(first);
    const reopened = await launch(3);
    await close(reopened);
    assert(!launched.some((c) => c.exitCode === null && alive(c.pid)));
    assert.equal(fs.existsSync(production), productionExisted);
    return {
      desktop: "native Windows",
      staged: true,
      firstRun: true,
      duplicateExited: true,
      reopened: true,
      closed: true,
    };
  } finally {
    for (const child of launched) {
      const pid = child.pid;
      if (pid && child.exitCode === null && alive(pid)) {
        try {
          execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
            windowsHide: true,
            stdio: "ignore",
          });
        } catch {}
      }
    }
    await wait(400);
    if (!launched.some((c) => c.exitCode === null && alive(c.pid))) {
      if (launched.length) fs.rmSync(profile, { recursive: true, force: true });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}

if (require.main === module)
  run(process.argv[2], {
    disposableUser: process.argv.includes("--disposable-user"),
  })
    .then(console.log)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
