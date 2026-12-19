"use strict";
// Exercise a staged Debian desktop entry on a real, non-root Linux desktop.
// Only the executable location and a disposable observation wrapper change.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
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
async function run(stage) {
  assert(
    process.platform === "linux" && process.getuid() !== 0,
    "Use a standard Linux desktop account",
  );
  const app = path.resolve(stage, "opt/Inferint Alpha"),
    exe = path.join(app, "inferint-alpha");
  const entry = fs.readFileSync(
    path.resolve(
      stage,
      "usr/share/applications/local.inferint.harness.alpha.desktop",
    ),
    "utf8",
  );
  assert.match(entry, /^Terminal=false$/m);
  assert.match(entry, /^Exec="\/opt\/Inferint Alpha\/inferint-alpha" %U$/m);
  assert.equal((await check(app)).profile, "alpha");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-p2-"));
  const env = {
    ...process.env,
    HOME: dir,
    XDG_RUNTIME_DIR:
      process.env.XDG_RUNTIME_DIR || "/run/user/" + process.getuid(),
  };
  for (const name of Object.keys(env))
    if (/^(INFERINT_|HARBOR_|ELECTRON_|NODE_OPTIONS)/.test(name))
      delete env[name];
  for (const name of ["DATA", "CONFIG", "CACHE", "STATE"])
    env["XDG_" + name + "_HOME"] = path.join(dir, name);
  env.WAYLAND_DISPLAY ||= "wayland-0";
  env.DBUS_SESSION_BUS_ADDRESS ||= "unix:path=" + env.XDG_RUNTIME_DIR + "/bus";
  const profile = path.join(env.XDG_DATA_HOME, "inferint-alpha");
  const desktop = path.join(dir, "alpha.desktop"),
    wrapper = path.join(dir, "observe.sh");
  const launched = [];
  function alive(pid) {
    return fs.existsSync("/proc/" + pid + "/exe");
  }
  async function launch(n) {
    const log = path.join(dir, n + ".log"),
      pidfile = path.join(dir, n + ".pid");
    const status = path.join(dir, n + ".status");
    fs.writeFileSync(
      wrapper,
      '#!/bin/sh\n"$@" --ozone-platform=wayland --remote-debugging-address=127.0.0.1 --remote-debugging-port=0 2>"$HOME/' +
        n +
        '.log" &\nchild=$!\necho "$child" > "$HOME/' +
        n +
        '.pid"\nwait "$child"\necho "$?" > "$HOME/' +
        n +
        '.status"\n',
      { mode: 0o700 },
    );
    async function exited() {
      await until(
        () => fs.existsSync(status) && fs.readFileSync(status, "utf8").trim(),
        "normal exit",
      );
      assert.equal(
        fs.readFileSync(status, "utf8").trim(),
        "0",
        output().slice(-500),
      );
    }
    assert(!/["%\\\n]/.test(exe + wrapper));
    fs.writeFileSync(
      desktop,
      entry.replace(
        '"/opt/Inferint Alpha/inferint-alpha"',
        '"' + wrapper + '" "' + exe + '"',
      ),
    );
    execFileSync("desktop-file-validate", [desktop]);
    execFileSync("gio", ["launch", desktop], { env, stdio: "ignore" });
    const pid = await until(
      () => fs.existsSync(pidfile) && Number(fs.readFileSync(pidfile, "utf8")),
      "desktop activation",
    );
    launched.push(pid);
    const output = () =>
      fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    if (n === 2) {
      await exited();
      assert.doesNotMatch(
        output(),
        /FATAL|Trace\/breakpoint|Segmentation fault/,
      );
      return;
    }
    const port = await until(() => {
      const text = output();
      if (!fs.existsSync("/proc/" + pid + "/exe"))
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
    assert(alive(pid));
    assert(fs.existsSync(path.join(profile, "state.json")));
    return { pid, inspect, pages, page, exited };
  }
  async function close(owner) {
    await evaluate(
      owner.page.webSocketDebuggerUrl,
      "setTimeout(()=>window.close(),50);true",
    );
    await owner.exited();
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
    assert(!launched.some(alive));
    assert(!fs.existsSync(path.join(env.XDG_DATA_HOME, "inferint")));
    return {
      desktop: "GNOME Wayland",
      staged: true,
      firstRun: true,
      duplicateExited: true,
      reopened: true,
      closed: true,
    };
  } finally {
    for (const pid of launched)
      if (
        alive(pid) &&
        fs.readlinkSync("/proc/" + pid + "/exe") === fs.realpathSync(exe)
      )
        process.kill(pid, "SIGTERM");
    await wait(400);
    if (!launched.some(alive)) fs.rmSync(dir, { recursive: true, force: true });
  }
}
if (require.main === module)
  run(process.argv[2])
    .then(console.log)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
