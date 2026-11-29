"use strict";

// Real, isolated packaged crash/sign-in acceptance. No mocked model, monitor or
// native confirmation when --prepare is used. --prepare-backend records its
// explicit test setup separately when desktop automation is unavailable.
// This script never restarts Windows: the owner chooses
// when it is safe to reboot. --arm-boot installs a disposable verification task.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const { Store, atomic } = require("../src/core.cjs");
const { LifecycleService, winQuote } = require("../src/lifecycle/service.cjs");
const { PlatformAdapter } = require("../src/platform.cjs");
const root = path.resolve(__dirname, "..");
const version = require("../package.json").version;
const qualification = path.join(root, "docs/qualification-" + version);
const exe = path.join(root, "dist-" + version, "win-unpacked/Inferint.exe");
const archive = path.join(path.dirname(exe), "resources/app.asar");
const platform = new PlatformAdapter();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (file) =>
  JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const hash = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
// Windows PowerShell 5 serializes CIM DateTime as /Date(epochMilliseconds)/;
// explicit ToString('o') returns ISO instead. Compare actual epoch values and
// reject missing/unreadable timestamps rather than treating NaN as an old boot.
function windowsTimestamp(value) {
  if (typeof value !== "string") throw Error("Windows timestamp is missing");
  const ms = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(value);
  const time = ms
    ? Number(ms[1])
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})$/.test(
          value,
        )
      ? Date.parse(value)
      : NaN;
  if (!Number.isSafeInteger(time) || Math.abs(time) > 8640000000000000)
    throw Error("Unreadable Windows timestamp: " + value);
  return time;
}
async function ps(code) {
  return platform.powershell("$ErrorActionPreference='Stop'\n" + code);
}
const boot = async () =>
  (
    await ps(
      '(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString("o")',
    )
  ).trim();
async function wait(fn, label, timeout = 180000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await pause(400);
  }
  throw Error("Timed out: " + label);
}
function load(dir) {
  dir = path.resolve(dir || ".");
  assert.ok(
    dir.startsWith(qualification + path.sep + "startup-"),
    "Choose an isolated startup qualification directory",
  );
  assert.equal(
    fs.readFileSync(path.join(dir, ".isolated-test"), "utf8"),
    "startup-" + version,
  );
  const plan = read(path.join(dir, "plan.json"));
  assert.equal(plan.dir, dir);
  assert.equal(plan.archiveSha256, hash(archive), "Candidate archive changed");
  return plan;
}
const save = (plan) => atomic(path.join(plan.dir, "plan.json"), plan);
const policyFile = (plan) => path.join(plan.dir, "lifecycle/config.json");
const heartbeat = (plan) => {
  try {
    return read(path.join(plan.dir, "lifecycle/heartbeat.json"));
  } catch {
    return null;
  }
};
function service(plan) {
  return new LifecycleService({
    store: {
      root: plan.dir,
      state: read(path.join(plan.dir, "state.json")),
      audit() {},
      save() {},
    },
    app: { isPackaged: true, getPath: () => exe, getAppPath: () => archive },
    supervisor: path.join(
      path.dirname(archive),
      "app.asar.unpacked/src/native/InferintSupervisor.exe",
    ),
  });
}

// Loopback CDP is a test-only transport to the unchanged packaged renderer/IPC.
// It is never enabled in a production launcher or copied into desktop-data.
async function client(plan) {
  const target = await wait(async () => {
    try {
      return (
        await (
          await fetch("http://127.0.0.1:" + plan.debugPort + "/json/list")
        ).json()
      ).find(
        (t) =>
          t.type === "page" &&
          /\/src\/renderer\/index\.html$/.test(t.url.replaceAll("\\", "/")),
      );
    } catch {
      return null;
    }
  }, "packaged renderer CDP");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let seq = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data),
      item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    clearTimeout(item.timer);
    message.error
      ? item.reject(Error(message.error.message))
      : item.resolve(message.result);
  };
  socket.onclose = () => {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(Error("CDP closed"));
    }
    pending.clear();
  };
  const evaluate = async (expression) => {
    const id = ++seq;
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error("CDP evaluation timed out"));
      }, 240000);
      pending.set(id, { resolve, reject, timer });
      socket.send(
        JSON.stringify({
          id,
          method: "Runtime.evaluate",
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
    });
    if (result.exceptionDetails)
      throw Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text,
      );
    return result.result.value;
  };
  return {
    evaluate,
    call: (name, payload) =>
      evaluate(
        "window.inferint.call(" +
          JSON.stringify(name) +
          "," +
          JSON.stringify(payload) +
          ")",
      ),
    close: () => socket.close(),
  };
}
async function appIdentity(plan, pid = heartbeat(plan)?.pid) {
  assert.ok(Number.isSafeInteger(pid) && pid > 0, "Missing main-process PID");
  const raw = await ps(
    'Get-CimInstance Win32_Process -Filter "ProcessId=' +
      pid +
      '" | Select-Object ProcessId,ExecutablePath,CommandLine,CreationDate | ConvertTo-Json -Compress',
  );
  const row = raw.trim() ? JSON.parse(raw) : null;
  assert.equal(
    row?.ExecutablePath?.toLowerCase(),
    exe.toLowerCase(),
    "Main process path mismatch",
  );
  assert.ok(
    row.CommandLine.includes(plan.profileArg),
    "Main process profile mismatch",
  );
  assert.ok(!row.CommandLine.includes("--type="), "Refuse a helper PID");
  const matches = JSON.parse(
    await ps(
      `@(Get-CimInstance Win32_Process -Filter "Name='Inferint.exe'" | Where-Object {$_.ExecutablePath -eq ${quote(exe)} -and $_.CommandLine.Contains(${quote(plan.profileArg)}) -and -not $_.CommandLine.Contains('--type=')} | Select-Object -ExpandProperty ProcessId) | ConvertTo-Json -Compress`,
    ),
  );
  assert.deepEqual(
    Array.isArray(matches) ? matches : [matches],
    [pid],
    "Duplicate lab main process",
  );
  return row;
}
async function ready(plan) {
  return wait(async () => {
    try {
      return (
        await fetch(plan.base + "/health", {
          signal: AbortSignal.timeout(2000),
        })
      ).ok;
    } catch {
      return false;
    }
  }, "real selected runner readiness");
}
async function runnerIdentity(plan) {
  const p = await platform.processAt(plan.port);
  assert.equal(p.executable.value?.toLowerCase(), plan.command.toLowerCase());
  assert.deepEqual(
    p.arguments.value,
    plan.runnerArgs,
    "Listening process recipe changed",
  );
  assert.ok(
    p.pid.value && p.startedAt.value,
    "Runner process identity incomplete",
  );
  const native = JSON.parse(
    await ps(
      'Get-CimInstance Win32_Process -Filter "ProcessId=' +
        p.pid.value +
        '" | Select-Object ParentProcessId | ConvertTo-Json -Compress',
    ),
  );
  return {
    pid: p.pid.value,
    startedAt: p.startedAt.value,
    command: p.executable.value,
    parentPid: native.ParentProcessId,
  };
}
async function quiet(plan, api) {
  await wait(
    async () => !(await api.call("bootstrap")).busyChatIds.length,
    "no automatic model turn",
  );
  const first = await api.call("bootstrap");
  const rows = first.chats.map((c) => ({ id: c.id, messages: c.messages }));
  await pause(6000);
  const next = await api.call("bootstrap");
  assert.deepEqual(
    next.chats.map((c) => ({ id: c.id, messages: c.messages })),
    rows,
    "Saved conversation changed without explicit continuation",
  );
  assert.equal(next.busyChatIds.length, 0);
  return { chats: rows.length, noAutomaticTurn: true };
}

// Preserve the one global notification activation shortcut while using a lab
// profile. Qualification may temporarily retarget it; cleanup restores its bytes.
function preserveShortcut(dir) {
  const file = path.join(
    process.env.APPDATA,
    "Microsoft/Windows/Start Menu/Programs/Inferint task notifications.lnk",
  );
  const exists = fs.existsSync(file),
    backup = path.join(dir, "notification-shortcut.lnk");
  if (exists) fs.copyFileSync(file, backup);
  return { file, backup, existed: exists, sha256: exists ? hash(file) : null };
}
function restoreShortcut(plan) {
  const s = plan.shortcut;
  if (s.existed) {
    assert.equal(hash(s.backup), s.sha256);
    if (fs.existsSync(s.file) && hash(s.file) !== s.sha256) {
      const bytes = fs.readFileSync(s.file);
      assert.ok(
        bytes.includes(Buffer.from(plan.profileArg, "utf16le")) ||
          bytes.includes(Buffer.from(plan.profileArg)),
        "Refuse to overwrite an unexpected notification shortcut",
      );
    }
    fs.copyFileSync(s.backup, s.file);
    assert.equal(hash(s.file), s.sha256);
  } else if (fs.existsSync(s.file)) {
    // Only remove the lab's activation link; never delete an unexpected target.
    const bytes = fs.readFileSync(s.file);
    assert.ok(
      bytes.includes(Buffer.from(plan.profileArg, "utf16le")) ||
        bytes.includes(Buffer.from(plan.profileArg)),
      "Notification shortcut changed ownership",
    );
    fs.unlinkSync(s.file);
  }
}

async function prepare(seed, backend = false) {
  const state = read(path.join(path.resolve(seed), "state.json"));
  const p = state.profiles.find((p) => p.base === "http://127.0.0.1:19083");
  assert.ok(p, "A genuine completed native journey is required");
  assert.ok(
    !(await platform.processAt(19083)).pid.value,
    "Qualification port occupied",
  );
  const dir = path.join(
    qualification,
    "startup-" + new Date().toISOString().replace(/[:.]/g, "-"),
  );
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, ".isolated-test"), "startup-" + version);
  const plan = {
    schema: "inferint.startup-lab/1",
    version,
    dir,
    seed: path.resolve(seed),
    archiveSha256: hash(archive),
    debugPort: 19393,
    base: p.base,
    port: 19083,
    profileId: p.id,
    command: p.command,
    runnerArgs: p.args,
    profileArg: "--inferint-profile=" + Buffer.from(dir).toString("base64url"),
    beforeBoot: await boot(),
    shortcut: preserveShortcut(dir),
  };
  const store = new Store(dir);
  store.state.profiles = [{ ...p, recover: true, desiredRunning: false }];
  store.state.connections = state.connections.filter((c) => c.base === p.base);
  store.state.runnerControls = state.runnerControls;
  store.state.resourcePolicy = state.resourcePolicy;
  store.state.optimizationReviewPolicy = {
    ...state.optimizationReviewPolicy,
    enabled: false,
  };
  store.save();
  save(plan);
  // Shell execution can use a hidden automation desktop. An interactive-token
  // task launches the actual confirmation on the signed-in owner's desktop.
  // This one-shot task is removed as soon as the renderer is reachable.
  const setupTask =
    "Inferint-SetupCheck-" +
    crypto.createHash("sha256").update(dir).digest("hex").slice(0, 16);
  await ps(`
$s=New-Object -ComObject Schedule.Service
$s.Connect()
$f=$s.GetFolder([string][char]92)
$name=${quote(setupTask)}
$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$d=$s.NewTask(0)
$d.RegistrationInfo.Description='Inferint isolated startup confirmation '+$name
$d.Principal.UserId=$sid
$d.Principal.LogonType=3
$d.Principal.RunLevel=0
$d.Settings.Enabled=$true
$d.Settings.ExecutionTimeLimit='PT0S'
$d.Settings.DisallowStartIfOnBatteries=$false
$d.Settings.StopIfGoingOnBatteries=$false
$a=$d.Actions.Create(0)
$a.Path=${quote(exe)}
$a.Arguments=${quote([plan.profileArg, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + plan.debugPort].map(winQuote).join(" "))}
$a.WorkingDirectory=${quote(root)}
$task=$f.RegisterTaskDefinition($name,$d,2,$sid,$null,3)
$null=$task.Run($null)
exit 0`);
  const api = await client(plan);
  await ps(
    `$s=New-Object -ComObject Schedule.Service;$s.Connect();$f=$s.GetFolder([string][char]92);$t=$f.GetTask(${quote(setupTask)});if($t.Definition.RegistrationInfo.Description -ne ${quote("Inferint isolated startup confirmation " + setupTask)}){throw 'Foreign setup task'};$f.DeleteTask(${quote(setupTask)},0);exit 0`,
  );
  const review = await api.call("lifecycle-prepare", {
    enabled: true,
    startAtLogin: true,
    runnerProfileId: p.id,
  });
  atomic(path.join(dir, "startup-preview.json"), review);
  if (backend) {
    // Exercise the same real backend registration/pins, with no production
    // profile and no fabricated UI confirmation. The live app supplies its own
    // heartbeat before the actual native monitor is started.
    const svc = service(plan);
    const { ControlService } = require("../src/control/service.cjs");
    const { createDrivers } = require("../src/control/drivers.cjs");
    const { ResourceService } = require("../src/optimization/service.cjs");
    const { Calibration } = require("../src/optimization/calibration.cjs");
    const control = new ControlService({
      store: svc.store,
      drivers: createDrivers({ store: svc.store }),
      onUpdate() {},
    });
    const resources = new ResourceService({
      store: svc.store,
      getControl: () => control,
      calibration: new Calibration({ root: dir }).provider,
    });
    const profile = svc.store.state.profiles.find((row) => row.id === p.id);
    const admission =
      await require("../src/lifecycle/startup-admission.cjs").admit(
        resources,
        profile,
        svc.store.state.connections.find((c) => c.base === p.base),
      );
    assert.equal(admission.allowed, true, admission.reason);
    const preview = svc.prepare({
      enabled: true,
      startAtLogin: true,
      runnerProfileId: p.id,
    });
    svc.previews.get(preview.token).plan.startupEvidence = {
      method: admission.method,
      artifactFingerprint: admission.artifactFingerprint || null,
      engineFingerprint: admission.engineFingerprint || null,
      hardwareFingerprint: admission.hardwareFingerprint || null,
    };
    svc.heartbeat = () => {};
    const startMonitor = svc.startMonitor.bind(svc);
    svc.startMonitor = () => {};
    const result = await svc.apply(preview.token);
    atomic(path.join(dir, "setup-result.json"), result);
    await wait(() => heartbeat(plan)?.pid, "real packaged heartbeat");
    startMonitor();
    plan.setup = {
      method: "isolated-backend-registration",
      nativeConfirmationVerified: false,
      packagedPreparePassed: true,
    };
    save(plan);
  } else {
    // The native confirmation is deliberately left for observed UI automation.
    api
      .call("lifecycle-apply", { token: review.token })
      .then((result) => atomic(path.join(dir, "setup-result.json"), result))
      .catch((error) =>
        atomic(path.join(dir, "setup-error.json"), { error: error.stack }),
      );
    console.log(
      JSON.stringify({ dir, nativeConfirmationPending: true, review }, null, 2),
    );
    await wait(
      () =>
        fs.existsSync(path.join(dir, "setup-result.json")) ||
        fs.existsSync(path.join(dir, "setup-error.json")),
      "native startup confirmation",
      240000,
    );
    api.close();
    assert.ok(
      !fs.existsSync(path.join(dir, "setup-error.json")),
      "Startup setup failed",
    );
    assert.equal(read(path.join(dir, "setup-result.json")).enabled, true);
    plan.setup = {
      method: "packaged-native-confirmation",
      nativeConfirmationVerified: true,
    };
    save(plan);
  }
  api.close();
  // The debug transport is a lab-only setting for the actual native restart.
  const policy = read(policyFile(plan));
  policy.args.push(
    "--web-ui-test",
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=" + plan.debugPort,
  );
  atomic(policyFile(plan), policy);
  restoreShortcut(plan);
  console.log(JSON.stringify({ dir, prepared: true }));
}

async function crash(plan) {
  assert.equal(read(policyFile(plan)).enabled, true);
  let api = await client(plan);
  const first = await appIdentity(plan);
  // First crash proves the monitor plus a cold selected-runner launch together.
  assert.ok(
    !(await platform.processAt(plan.port)).pid.value,
    "Cold test needs an empty port",
  );
  process.kill(first.ProcessId);
  api.close();
  await wait(() => {
    const h = heartbeat(plan);
    return h?.pid !== first.ProcessId && Date.now() - h?.at < 12000;
  }, "native monitor restart");
  api = await client(plan);
  await ready(plan);
  const second = await appIdentity(plan),
    runner = await runnerIdentity(plan);
  assert.notEqual(first.ProcessId, second.ProcessId);
  assert.equal(
    runner.parentPid,
    second.ProcessId,
    "Selected runner was not started by the restarted app",
  );
  // The isolated profile has no environment approval from the source machine.
  // Discover and approve the live lab endpoint through the ordinary harness API.
  const found = await api.call("discover", { port: plan.port });
  assert.equal(found.candidates.length, 1);
  await api.call("approve-environment", found.candidates[0].id);
  const state = await api.call("bootstrap"),
    connection = state.connections.find((c) => c.base === plan.base);
  assert.equal((await api.call("lifecycle-status")).monitor.state, "running");
  // Starting the selected profile does not transfer the old native process
  // control grant. Prove that guard; the streaming test uses ordinary chat and
  // the existing bounded generation defaults, without taking process control.
  await assert.rejects(
    api.call("control-preview", {
      base: plan.base,
      model: "release-qwen",
      patch: { max_tokens: 512 },
    }),
    /Authorized process changed; re-authorize controls/,
  );
  const savedBinding = Object.values(
    read(path.join(plan.dir, "state.json")).runnerControls,
  ).find((b) => b.base === plan.base);
  assert.ok(
    savedBinding.overrides.max_tokens > 0 &&
      savedBinding.overrides.max_tokens <= 1024,
    "Bounded saved generation defaults required",
  );
  const chatId = await api.call("new-chat", {
    connectionId: connection.id,
    model: "release-qwen",
  });
  await api.call("send", {
    id: chatId,
    text: "Print the integers from 1 to 300, one per line. Do not explain or stop early.",
    mode: "chat",
    sourceTools: false,
    attachmentIds: [],
  });
  const partial = await wait(async () => {
    const s = await api.call("bootstrap"),
      c = s.chats.find((c) => c.id === chatId),
      m = c.messages.at(-1);
    return s.busyChatIds.includes(chatId) &&
      m?.status === "writing" &&
      m?.role === "assistant" &&
      m.content?.length > 100
      ? { chat: c, message: m }
      : null;
  }, "real streaming partial response");
  plan.partial = {
    chatId,
    messageId: partial.message.id,
    prefix: partial.message.content.slice(0, 80),
  };
  save(plan);
  process.kill(second.ProcessId);
  api.close();
  await wait(() => {
    const h = heartbeat(plan);
    return h?.pid !== second.ProcessId && Date.now() - h?.at < 12000;
  }, "second actual crash restart");
  api = await client(plan);
  const report = await api.call("recovery-status", { chatId });
  assert.ok(
    report.interrupted.replies >= 1,
    "Recovery report missed the interrupted reply",
  );
  assert.ok(
    report.restored.messages >= 2,
    "Recovery report missed retained conversation data",
  );
  assert.notEqual(
    report.context.state,
    "native_loaded",
    "No native KV snapshot was configured for this test",
  );
  const after = await api.call("bootstrap"),
    saved = after.chats
      .find((c) => c.id === chatId)
      .messages.find((m) => m.id === plan.partial.messageId);
  assert.ok(
    saved.content.startsWith(plan.partial.prefix),
    "Partial output was lost",
  );
  assert.equal(saved.status, "interrupted");
  // Depending on Windows child-process lifetime, the runner can survive or exit
  // with its parent. Both are legitimate: preserve a survivor; otherwise wait
  // for the app's separately admitted replacement, with no old runner left.
  await ready(plan);
  const runnerAfter = await runnerIdentity(plan);
  let serverOutcome = "surviving-server-preserved";
  if (runnerAfter.pid === runner.pid) assert.deepEqual(runnerAfter, runner);
  else {
    const thirdIdentity = await appIdentity(plan);
    assert.equal(runnerAfter.parentPid, thirdIdentity.ProcessId);
    const old = (
      await ps(
        'Get-CimInstance Win32_Process -Filter "ProcessId=' +
          runner.pid +
          '" | Select-Object ExecutablePath | ConvertTo-Json -Compress',
      )
    ).trim();
    assert.ok(
      !old ||
        JSON.parse(old).ExecutablePath?.toLowerCase() !==
          plan.command.toLowerCase(),
      "Old test runner remains alive alongside its replacement",
    );
    serverOutcome = "runner-exited-and-was-restarted";
  }
  await quiet(plan, api);
  const third = await appIdentity(plan);
  plan.crash = {
    passed: true,
    at: new Date().toISOString(),
    first,
    second,
    third,
    runner,
    runnerAfter,
    serverOutcome,
    coldRunnerStarted: true,
    partialRetained: true,
    noReplay: true,
    recoveryReport: report,
  };
  save(plan);
  restoreShortcut(plan);
  api.close();
  console.log(
    JSON.stringify({ dir: plan.dir, crashPassed: true, modelReady: true }),
  );
}

// A second, disposable task verifies the next real boot. The app's own task is
// the thing under test. Neither task has an elevated or pre-sign-in principal.
async function verificationTask(plan, remove = false) {
  const name =
    "Inferint-RebootCheck-" +
    crypto.createHash("sha256").update(plan.dir).digest("hex").slice(0, 16);
  plan.verificationTask = name;
  const args = [__filename, "--verify-boot", plan.dir].map(winQuote).join(" ");
  const launch =
    "$p=Start-Process -FilePath " +
    quote(process.execPath) +
    " -ArgumentList " +
    quote(args) +
    " -WindowStyle Hidden -PassThru -Wait -RedirectStandardOutput " +
    quote(path.join(plan.dir, "boot-verifier.log")) +
    " -RedirectStandardError " +
    quote(path.join(plan.dir, "boot-verifier-error.log")) +
    ";exit $p.ExitCode";
  const actionArgs =
    "-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand " +
    Buffer.from(launch, "utf16le").toString("base64");
  await ps(`
$s=New-Object -ComObject Schedule.Service
$s.Connect()
$f=$s.GetFolder([string][char]92)
$name=${quote(name)}
$description='Inferint reboot qualification '+$name
$old=$null
try {$old=$f.GetTask($name)} catch { $e=$_.Exception;while($e.InnerException){$e=$e.InnerException};if($e.HResult -notin @(-2147024894,-2147216625)){throw} }
if($old -and $old.Definition.RegistrationInfo.Description -ne $description){throw 'Foreign verification task'}
${
  remove
    ? "if($old){$f.DeleteTask($name,0)}"
    : `
$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$d=$s.NewTask(0)
$d.RegistrationInfo.Description=$description
$d.Principal.UserId=$sid
$d.Principal.LogonType=3
$d.Principal.RunLevel=0
$t=$d.Triggers.Create(9)
$t.UserId=$sid
$t.Delay='PT45S'
$d.Settings.Enabled=$true
$d.Settings.ExecutionTimeLimit='PT12M'
$d.Settings.DisallowStartIfOnBatteries=$false
$d.Settings.StopIfGoingOnBatteries=$false
$d.Settings.MultipleInstances=2
$a=$d.Actions.Create(0)
$a.Path=${quote(path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"))}
$a.Arguments=${quote(actionArgs)}
$a.WorkingDirectory=${quote(root)}
$registered=$f.RegisterTaskDefinition($name,$d,6,$sid,$null,3)
$registered.Xml | Set-Content -LiteralPath ${quote(path.join(plan.dir, "verification-task.xml"))} -Encoding UTF8
`
}
exit 0`);
}
async function arm(plan) {
  assert.equal(plan.crash?.passed, true, "Real packaged crash proof required");
  const release = read(path.join(qualification, "release-acceptance.json"));
  const distribution = read(path.join(qualification, "distribution.json"));
  const preparation = read(
    path.join(qualification, "promotion-preparation.json"),
  );
  assert.ok(
    preparation.completeDataBackupVerified &&
      preparation.archiveSha256 === plan.archiveSha256,
    "Prepare and verify the production backup first",
  );
  assert.ok(
    release.passed &&
      distribution.passed &&
      distribution.allEntryHashesVerified,
  );
  assert.equal(release.archiveSha256, plan.archiveSha256);
  assert.equal(distribution.archiveSha256, plan.archiveSha256);
  const api = await client(plan);
  await quiet(plan, api);
  api.close();
  assert.equal(read(policyFile(plan)).paused, false);
  plan.beforeBoot = await boot();
  plan.armed = new Date().toISOString();
  plan.promoteAfterBoot = true;
  plan.verifierSha256 = hash(__filename);
  plan.promoterSha256 = hash(
    path.join(__dirname, "promote-convergence-release.ps1"),
  );
  plan.shortcutHelperSha256 = hash(
    path.join(__dirname, "promote-release-shortcut.cjs"),
  );
  await verificationTask(plan);
  save(plan);
  restoreShortcut(plan);
  console.log(
    JSON.stringify({
      armed: true,
      dir: plan.dir,
      task: plan.verificationTask,
      beforeBoot: plan.beforeBoot,
      next: "Save work, restart Windows normally, and sign in to this same account. No restart is initiated by this script.",
    }),
  );
}

async function cleanup(plan) {
  const owned = await runnerIdentity(plan).catch(() => null);
  const svc = service(plan),
    review = svc.prepare({ enabled: false, startAtLogin: false });
  await svc.apply(review.token);
  let reachable = false;
  try {
    reachable = (
      await fetch("http://127.0.0.1:" + plan.debugPort + "/json/list", {
        signal: AbortSignal.timeout(2000),
      })
    ).ok;
  } catch {}
  if (reachable) {
    const api = await client(plan);
    await api.evaluate("window.close()").catch((error) => {
      if (error.message !== "CDP closed") throw error;
    });
    api.close();
  }
  await pause(3500);
  // A runner surviving the intentional harness crash is not adopted by the new
  // harness. Cleanup may stop only our recorded exact PID/creation/recipe.
  const current = await runnerIdentity(plan).catch(() => null);
  if (
    current &&
    owned &&
    JSON.stringify(current) === JSON.stringify(owned) &&
    [plan.crash?.runner, plan.crash?.runnerAfter, plan.bootRunner].some(
      (record) => record && JSON.stringify(record) === JSON.stringify(current),
    )
  )
    process.kill(current.pid);
  await wait(
    async () => !(await platform.processAt(plan.port)).pid.value,
    "test runner cleanup",
  );
  await verificationTask(plan, true);
  restoreShortcut(plan);
  plan.cleaned = new Date().toISOString();
  save(plan);
}
async function verify(plan) {
  const result = {
    schema: "inferint.startup-acceptance/1",
    version,
    archiveSha256: plan.archiveSha256,
    passed: false,
    crash: plan.crash,
    setup: plan.setup,
    beforeBoot: plan.beforeBoot,
    verificationScriptSha256: hash(__filename),
    verificationRevision: plan.verifierRevision || 0,
  };
  let api;
  try {
    assert.equal(
      hash(__filename),
      plan.verifierSha256,
      "Verifier changed after reboot was armed",
    );
    assert.equal(
      hash(path.join(__dirname, "promote-convergence-release.ps1")),
      plan.promoterSha256,
      "Promoter changed after reboot was armed",
    );
    assert.equal(
      hash(path.join(__dirname, "promote-release-shortcut.cjs")),
      plan.shortcutHelperSha256,
      "Shortcut helper changed after reboot was armed",
    );
    result.afterBoot = await boot();
    assert.notEqual(
      result.afterBoot,
      plan.beforeBoot,
      "No real Windows reboot observed; sign-out alone is insufficient",
    );
    result.actualBootChanged = true;
    api = await client(plan);
    await ready(plan);
    result.app = await appIdentity(plan);
    result.runner = plan.bootRunner = await runnerIdentity(plan);
    assert.equal(
      result.runner.parentPid,
      result.app.ProcessId,
      "Selected runner was not started by this booted app",
    );
    save(plan);
    assert.ok(
      windowsTimestamp(result.runner.startedAt) >=
        windowsTimestamp(result.afterBoot),
      "Runner predates this boot",
    );
    const status = await api.call("lifecycle-status");
    assert.equal(status.enabled, true);
    assert.equal(status.paused, false);
    assert.equal(status.startAtLogin, true);
    assert.equal(status.monitor.state, "running");
    const state = await api.call("bootstrap"),
      saved = state.chats
        .find((c) => c.id === plan.partial.chatId)
        ?.messages.find((m) => m.id === plan.partial.messageId);
    assert.equal(saved?.status, "interrupted");
    assert.ok(saved.content.startsWith(plan.partial.prefix));
    result.noReplay = await quiet(plan, api);
    result.recoveryReport = await api.call("recovery-status", {
      chatId: plan.partial.chatId,
    });
    assert.ok(result.recoveryReport.interrupted.replies >= 1);
    assert.ok(result.recoveryReport.restored.messages >= 2);
    api.close();
    await cleanup(plan);
    result.cleanupPassed = true;
    result.passed = true;
  } catch (error) {
    result.error = error.stack;
  } finally {
    api?.close();
  }
  result.ended = new Date().toISOString();
  atomic(path.join(plan.dir, "boot-result.json"), result);
  atomic(path.join(qualification, "startup-acceptance.json"), result);
  if (!result.passed) throw Error(result.error);
  if (plan.promoteAfterBoot) {
    const child = cp.spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-File",
        path.join(__dirname, "promote-convergence-release.ps1"),
      ],
      {
        cwd: root,
        windowsHide: true,
        encoding: "utf8",
        timeout: 240000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    fs.writeFileSync(
      path.join(plan.dir, "promotion.log"),
      child.stdout + "\n" + child.stderr,
    );
    assert.equal(
      child.status,
      0,
      "Reboot passed; promotion held. Inspect promotion.log",
    );
    // Record actual deployment status only after the guarded promoter succeeds.
    // The earlier candidate report remains a historical qualification snapshot.
    const deployment = read(path.join(qualification, "deployment.json"));
    assert.ok(
      deployment.launchersPromoted &&
        deployment.actualRebootAccepted &&
        deployment.archiveSha256 === plan.archiveSha256,
    );
    const milestones = read(path.join(root, "docs/milestones.json"));
    milestones.currentPreview = version;
    Object.assign(milestones.release, {
      lastDeployedVersion: version,
      previousRelease: deployment.previous,
      lastDeploymentEvidence: "qualification-" + version + "/deployment.json",
      qualificationEvidence: "qualification-" + version + "/REPORT.md",
      distributionEvidence: "qualification-" + version + "/distribution.json",
      candidateStatus: "windows_crash_and_reboot_qualified_promoted",
      productionFirstLaunchPending: true,
    });
    milestones.recoveryAndAvailability.realRebootQualified = true;
    milestones.recentFeature.status =
      "windows_crash_and_reboot_qualified_promoted";
    atomic(path.join(root, "docs/milestones.json"), milestones);
    const readmeFile = path.join(root, "README.md");
    const readme = fs.readFileSync(readmeFile, "utf8");
    fs.writeFileSync(
      readmeFile,
      readme.replace(
        "**Source candidate: " +
          version +
          ". Existing local production release: " +
          deployment.previous +
          ".**",
        "**Local production release: " +
          version +
          ". Previous release retained: " +
          deployment.previous +
          ".**",
      ),
    );
    fs.writeFileSync(
      path.join(qualification, "DEPLOYMENT.md"),
      "# Inferint " +
        version +
        " deployment\n\n" +
        "Promoted after a real Windows reboot/sign-in on " +
        result.ended +
        ". The actual packaged crash test, selected real-runner startup, partial-output retention and no automatic conversation replay passed. Temporary qualification tasks were removed and the production notification link was retargeted.\n\n" +
        "Every production backup file was hash verified. Previous release " +
        deployment.previous +
        " and the earlier 0.36.0 rollback remain available. Production data was unchanged by promotion; the first production app launch is pending.\n\n" +
        "Archive SHA-256: `" +
        plan.archiveSha256 +
        "`. Read local `startup-acceptance.json`, `distribution.json`, `promotion-preparation.json` and `deployment.json` for the detailed receipts and backup path.\n\n" +
        "Qualification setup: " +
        plan.setup.method +
        "; native confirmation verified: " +
        plan.setup.nativeConfirmationVerified +
        ". This does not qualify a power cut, pre-sign-in service, native Linux, physical cross-PC operation or every model/server.\n",
    );
    const reportFile = path.join(qualification, "REPORT.md");
    const report = fs.readFileSync(reportFile, "utf8");
    fs.writeFileSync(
      reportFile,
      report.replace(
        "\n\nDate:",
        "\n\n**Later deployment:** [actual reboot and promotion record](DEPLOYMENT.md).\n\nDate:",
      ),
    );
  }
  console.log(
    JSON.stringify({
      passed: true,
      dir: plan.dir,
      promoted: plan.promoteAfterBoot,
    }),
  );
}
async function main() {
  assert.equal(process.platform, "win32");
  const [action, dir] = process.argv.slice(2);
  if (action === "--prepare") return prepare(dir);
  if (action === "--prepare-backend") return prepare(dir, true);
  const plan = load(dir);
  if (action === "--crash") return crash(plan);
  if (action === "--arm-boot") return arm(plan);
  if (action === "--verify-boot") return verify(plan);
  if (action === "--cleanup") return cleanup(plan);
  throw Error(
    "Use --prepare <genuine journey directory>, --crash <lab>, --arm-boot <lab>, --verify-boot <lab>, or --cleanup <lab>",
  );
}
module.exports = { windowsTimestamp };
if (require.main === module)
  main().catch((error) => {
    console.error(error.stack);
    process.exitCode = 1;
  });
