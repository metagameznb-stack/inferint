"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  vm = require("node:vm"),
  { EventEmitter } = require("node:events");

async function execute(file, modules, { argv = [], env = {}, fetch } = {}) {
  const filename = path.resolve(__dirname, "..", file),
    module = {},
    errors = [],
    logs = [];
  const load = (id) => modules[id] ?? require(id);
  load.main = module;
  const context = {
    require: load,
    module,
    process: {
      platform: "win32",
      argv: [process.execPath, filename, ...argv],
      env,
    },
    console: {
      log: (...args) => logs.push(args),
      error: (e) => errors.push(e),
    },
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    fetch,
  };
  context.global = context;
  await vm.runInNewContext(fs.readFileSync(filename, "utf8"), context, {
    filename,
  });
  return { exitCode: context.process.exitCode ?? 0, errors, logs };
}

for (const outcome of [
  "abort",
  "resolve",
  "unrelated",
  "wrong-route",
  "before-delta",
]) {
  test("R03 live driver handles cancellation outcome: " + outcome, async () => {
    let calls = 0,
      discoveries = 0,
      contextFetch;
    const core = {
      async inspect() {
        discoveries++;
        return {
          kind: "lmstudio",
          models: [
            { id: "inferint-a", context: 4096, loaded: true },
            { id: "inferint-b", context: 8192, loaded: true },
          ],
        };
      },
      async complete(c, _key, _messages, options) {
        calls++;
        const model =
          calls === 2 && outcome === "wrong-route" ? "inferint-b" : c.model;
        await contextFetch("http://127.0.0.1:19234/v1/chat/completions", {
          body: JSON.stringify({ model }),
        });
        if (calls === 2 && outcome === "before-delta")
          throw new DOMException("Unrelated abort", "AbortError");
        options.onDelta("OK");
        if (calls === 2) {
          if (outcome === "unrelated")
            throw Error("Decoder failed after abort");
          if (outcome !== "resolve") options.signal.throwIfAborted();
        }
        return { content: "OK" };
      },
    };
    // Capture the wrapper installed by the live script, just as core uses global.fetch.
    const module = {},
      errors = [],
      logs = [];
    const load = (id) => (id === "../src/core.cjs" ? core : require(id));
    load.main = module;
    const context = {
      require: load,
      module,
      process: {},
      AbortController,
      AbortSignal,
      console: {
        log: (...args) => logs.push(args),
        error: (e) => errors.push(e),
      },
      fetch: async (_url, init) => ({
        clone: () => ({ text: async () => init.body }),
      }),
    };
    context.global = context;
    contextFetch = (...args) => context.fetch(...args);
    const filename = path.join(__dirname, "live-lmstudio-r03.cjs");
    await vm.runInNewContext(fs.readFileSync(filename, "utf8"), context, {
      filename,
    });
    if (outcome === "abort") {
      assert.equal(context.process.exitCode, undefined);
      assert.deepEqual(errors, []);
      assert.equal(calls, 3);
      assert.equal(discoveries, 2);
      assert.equal(logs.filter((args) => args[0] === "cancelled").length, 1);
    } else {
      assert.equal(context.process.exitCode, 1);
      assert.equal(calls, 2);
      assert.equal(
        logs.some((args) => args[0] === "cancelled"),
        false,
      );
      assert.match(
        errors[0].message,
        {
          resolve: /resolved after cancellation/,
          unrelated: /Decoder failed/,
          "wrong-route": /inferint-a/,
          "before-delta": /Unrelated abort/,
        }[outcome],
      );
    }
  });
}

test("Windows driver uses the real Alpha profile through duplicate launch and reopen", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-driver-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const appData = path.join(root, "known-folder"),
    stage = path.join(root, "staged"),
    profile = path.join(appData, "inferint-alpha"),
    production = path.join(appData, "inferint");
  fs.mkdirSync(production, { recursive: true });
  fs.mkdirSync(stage);
  fs.writeFileSync(path.join(stage, "Inferint Alpha.exe"), "fixture");
  fs.writeFileSync(path.join(production, "state.json"), "production sentinel");
  const children = new Map(),
    launches = [];
  function exit(child) {
    child.exitCode = 0;
    child.emit("exit", 0);
  }
  const modules = {
    "./check-platform-release.cjs": {
      check: async () => ({ profile: "alpha" }),
      evaluate: async (url, expression) => {
        if (expression.includes("window.close"))
          setImmediate(() => exit(children.get(Number(url.split("/").at(-1)))));
        return true;
      },
    },
    "node:timers/promises": { setTimeout: async () => {} },
    "node:child_process": {
      execFileSync(exe, args) {
        if (exe.endsWith("powershell.exe")) return appData + "\r\n";
        if (exe === "tasklist.exe") {
          const pid = Number(args[1].split(" ").at(-1));
          return children.get(pid)?.exitCode === null ? String(pid) : "";
        }
        throw Error("Unexpected native command: " + exe);
      },
      spawn(exe, _args, options) {
        const paths = {},
          app = {
            isPackaged: true,
            getPath: (key) => (key === "appData" ? appData : exe),
            setPath: (key, value) => {
              paths[key] = value;
            },
          };
        const P = require("../src/storage/desktop-profile.cjs");
        const selected = P.configure({
          app,
          platform: "win32",
          env: options.env,
          explicit: options.env.INFERINT_DATA_DIR,
          profile: "inferint-alpha",
        });
        assert.equal(selected.root, fs.realpathSync.native(profile));
        fs.writeFileSync(path.join(selected.root, "state.json"), "{}");
        P.confirmed(selected);
        launches.push(options.env);
        const child = Object.assign(new EventEmitter(), {
          pid: 9000 + launches.length,
          exitCode: null,
        });
        children.set(child.pid, child);
        fs.writeSync(
          options.stdio[1],
          "DevTools listening on ws://127.0.0.1:19234/\n",
        );
        if (launches.length === 2) setImmediate(() => exit(child));
        return child;
      },
    },
  };
  const options = {
    argv: [stage, "--disposable-user"],
    env: {
      SystemRoot: process.env.SystemRoot || "C:\\Windows",
      APPDATA: path.join(root, "misleading-env"),
      INFERINT_DATA_DIR: production,
    },
    fetch: async () => ({
      json: async () => {
        const owner = [...children.values()].find((c) => c.exitCode === null);
        return [
          {
            type: "page",
            url: "file:///renderer/index.html",
            webSocketDebuggerUrl: "ws://127.0.0.1/" + owner.pid,
          },
        ];
      },
    }),
  };
  const result = await execute(
    "scripts/check-alpha-desktop-win.cjs",
    modules,
    options,
  );
  assert.equal(result.exitCode, 0, result.errors[0]?.stack);
  assert.equal(launches.length, 3);
  assert(launches.every((env) => env.INFERINT_DATA_DIR === undefined));
  assert.equal(fs.existsSync(profile), false);
  assert.equal(
    fs.readFileSync(path.join(production, "state.json"), "utf8"),
    "production sentinel",
  );
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile, "state.json"), "existing alpha sentinel");
  const refused = await execute(
    "scripts/check-alpha-desktop-win.cjs",
    modules,
    options,
  );
  assert.equal(refused.exitCode, 1);
  assert.match(refused.errors[0].message, /Alpha profile already exists/);
  assert.equal(launches.length, 3);
  assert.equal(
    fs.readFileSync(path.join(profile, "state.json"), "utf8"),
    "existing alpha sentinel",
  );
  const unguarded = await execute(
    "scripts/check-alpha-desktop-win.cjs",
    modules,
    { ...options, argv: [stage] },
  );
  assert.equal(unguarded.exitCode, 1);
  assert.match(unguarded.errors[0].message, /disposable Windows QA user/);
});
