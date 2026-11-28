'use strict';

// This qualification runs real disposable Windows processes. The only scheduled
// task it can optionally register is named from its fresh test data directory.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const { LifecycleService, read } = require('../src/lifecycle/service.cjs');
const { atomic } = require('../src/core.cjs');
const root = process.env.INFERINT_LIFECYCLE_TEST_ROOT;
if (
  process.platform !== 'win32' ||
  !root ||
  !path.isAbsolute(root) ||
  fs.existsSync(root)
)
  throw Error('Choose a fresh absolute Windows test directory');
fs.mkdirSync(path.join(root, 'src'), { recursive: true });
fs.writeFileSync(
  path.join(root, 'src/main.cjs'),
  '// Probe application identity\n',
);
const framework = path.join(
  process.env.SystemRoot,
  'Microsoft.NET/Framework64/v4.0.30319',
);
const probe = path.join(root, 'Probe.exe');
cp.execFileSync(
  path.join(framework, 'csc.exe'),
  [
    '/nologo',
    '/target:winexe',
    '/out:' + probe,
    '/reference:System.Web.Extensions.dll',
    path.resolve(__dirname, 'fixtures/LifecycleProbe.cs'),
  ],
  { stdio: 'inherit', windowsHide: true },
);
const children = [];
const store = { root, state: { profiles: [] }, audit() {} };
const taskMode = process.argv.includes('--task');
const service = new LifecycleService({
  store,
  app: { isPackaged: false, getPath: () => probe, getAppPath: () => root },
  ...(taskMode ? {} : { runTask: async () => {} }),
  launch(command, args) {
    const child = cp.spawn(command, args, {
      windowsHide: true,
      stdio: 'ignore',
    });
    child.on('error', (error) => {
      throw error;
    });
    children.push(child);
  },
});
const wait = async (fn, timeout = 45000) => {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const result = fn();
    if (result) return result;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw Error('Timed out: ' + service.status().monitor?.message);
};
const count = () =>
  fs.existsSync(path.join(root, 'starts.txt'))
    ? Number(fs.readFileSync(path.join(root, 'starts.txt')))
    : 0;
const killProbe = () => {
  const receipt = read(path.join(root, 'probe.json'));
  assert.equal(receipt.executable.toLowerCase(), probe.toLowerCase());
  try {
    process.kill(receipt.pid);
  } catch (e) {
    if (e.code !== 'ESRCH') throw e;
  }
};

(async () => {
  let registered = false;
  try {
    await service.apply(
      service.prepare({ enabled: true, startAtLogin: taskMode }).token,
    );
    registered = taskMode;
    await wait(
      () => count() === 1 && service.status().monitor?.state === 'running',
    );
    if (taskMode) {
      const raw = await service.runTask(
        `$s=New-Object -ComObject Schedule.Service;$s.Connect();$t=$s.GetFolder('\\').GetTask('${service.taskName}');@{xml=$t.Xml;runLevel=$t.Definition.Principal.RunLevel}|ConvertTo-Json -Compress`,
      );
      const task = JSON.parse(raw);
      assert.equal(task.runLevel, 0);
      assert.ok(task.xml.includes('<LogonTrigger>'));
      assert.ok(task.xml.includes('<LogonType>InteractiveToken</LogonType>'));
      assert.ok(task.xml.includes('InferintSupervisor.exe'));
    }
    // Kill only the fixture process recorded by the probe, then verify two retries.
    killProbe();
    await wait(
      () => count() === 2 && service.status().monitor?.state === 'running',
    );
    killProbe();
    await wait(
      () => count() === 3 && service.status().monitor?.state === 'running',
    );
    killProbe();
    await wait(() => service.status().monitor?.state === 'needs_review');
    assert.equal(count(), 3);
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(count(), 3);
    fs.appendFileSync(
      path.join(root, 'src/main.cjs'),
      '// Updated application\n',
    );
    service.resume();
    await wait(() => /changed/.test(service.status().monitor?.message || ''));
    assert.equal(count(), 3);
    await service.apply(
      service.prepare({ enabled: true, startAtLogin: taskMode }).token,
    );
    await wait(
      () => count() === 4 && service.status().monitor?.state === 'running',
    );
    // A simulated Windows session-end signal holds relaunch during teardown.
    // Expire only the test timestamp to model a later sign-in without rebooting.
    service.sessionEnding();
    await wait(() => service.status().monitor?.state === 'session_ending');
    killProbe();
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(count(), 4);
    atomic(service.file, {
      ...service.policy(),
      sessionEndingAt: Date.now() - 31000,
    });
    await wait(
      () => count() === 5 && service.status().monitor?.state === 'running',
    );
    assert.equal(service.status().monitor.launches, 1);
    service.pause();
    await wait(() => service.status().monitor?.state === 'paused');
    killProbe();
    await new Promise((r) => setTimeout(r, 3000));
    assert.equal(count(), 5);
    fs.writeFileSync(
      path.join(root, 'result.json'),
      JSON.stringify(
        {
          passed: true,
          realNativeSupervisor: true,
          realDisposableApplication: true,
          initialStartAndTwoRetries: true,
          retriesExhaustedWithoutFourthStart: true,
          changedAppBlocked: true,
          reviewedReconfigurationRestarted: true,
          pausePreventedRestart: true,
          simulatedCleanSessionEndHeldLaunch: true,
          freshAllowanceAfterSessionEnd: true,
          actualRebootNotPerformed: true,
          actualSignInTaskRegisteredAndInspected: taskMode,
          noProductionSettingsChanged: true,
        },
        null,
        2,
      ),
    );
  } finally {
    try {
      await service.apply(
        service.prepare({ enabled: false, startAtLogin: false }).token,
      );
      registered = false;
    } catch (error) {
      fs.writeFileSync(path.join(root, 'cleanup-error.txt'), error.stack);
    }
    try {
      killProbe();
    } catch {}
    for (const child of children) {
      try {
        child.kill();
      } catch {}
    }
    if (registered)
      throw Error('Temporary task cleanup needs review: ' + service.taskName);
  }
})().catch((error) => {
  fs.writeFileSync(path.join(root, 'error.txt'), error.stack);
  console.error(error);
  process.exitCode = 1;
});
