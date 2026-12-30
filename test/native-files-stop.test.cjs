'use strict';
// Regression test for the native file-helper stop path (2026-12-29 review,
// medium finding 6): when the helper ignores SIGTERM, stop must escalate the
// same way src/tasks/workspace.cjs does — taskkill /T /F on Windows,
// process-group SIGKILL on POSIX — instead of leaving an orphaned file
// mutator alive. The spawn is detached on POSIX so the child leads its group.
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../src/execution/native-files.cjs'), 'utf8');

function load({platform, child, kills, execCalls, spawnCalls}) {
  const timers = [];
  const sandbox = {
    require: (p) => {
      if (p === 'node:child_process') return {
        spawn: (...a) => { spawnCalls.push(a); return child; },
        execFile: (...a) => { execCalls.push(a); },
      };
      if (p === './native-runner.cjs') return {helperPath: () => '/fake/InferintWorker'};
      if (p === 'node:path') return path;
      throw Error('unexpected require: ' + p);
    },
    process: {pid: 999, platform, env: {}, kill: (...a) => { kills.push(a); }},
    setTimeout: (fn, ms) => { timers.push({fn, ms}); return timers.length; },
    clearTimeout: (id) => { if (id && timers[id - 1]) timers[id - 1] = null; },
    Buffer,
    module: {exports: {}},
  };
  vm.runInNewContext(source, sandbox);
  return {projectOperation: sandbox.module.exports.projectOperation, timers};
}

function fakeChild() {
  return {
    pid: 4242,
    exitCode: null,
    killed: [],
    unrefed: 0,
    kill(sig) { this.killed.push(sig === undefined ? 'SIGTERM' : sig); },
    unref() { this.unrefed++; },
    stdout: {on() {}, destroy() {}},
    stderr: {on() {}, destroy() {}},
    stdin: {on() {}, end() {}},
    once() {},
  };
}

const workspace = {root: '/tmp/ws', dataRoot: '/tmp/data', config: {verificationPins: {files: []}}, signal: null};

test('POSIX: an ignored SIGTERM escalates to a process-group SIGKILL', async () => {
  const child = fakeChild(), kills = [], execCalls = [], spawnCalls = [];
  const {projectOperation, timers} = load({platform: 'linux', child, kills, execCalls, spawnCalls});
  const settled = projectOperation(workspace, 'write').catch((e) => e);
  assert.equal(spawnCalls[0][2].detached, true, 'child leads its process group on POSIX');
  timers[0].fn(); // 60s deadline -> stop() sends SIGTERM
  assert.deepEqual(child.killed, ['SIGTERM'], 'first stop signal is SIGTERM');
  timers[1].fn(); // 5s unconfirmed -> escalate
  const err = await settled;
  assert.equal(err.code, 'UNRESOLVED_TOOL');
  assert.match(err.message, /unconfirmed/);
  assert.deepEqual(kills, [[-4242, 'SIGKILL']], 'process-group SIGKILL, not a lone signal');
  assert.equal(execCalls.length, 0, 'no taskkill on POSIX');
  assert.ok(child.unrefed >= 1, 'helper unrefed after escalation');
});

test('Windows: an ignored SIGTERM escalates to taskkill /T /F', async () => {
  const child = fakeChild(), kills = [], execCalls = [], spawnCalls = [];
  const {projectOperation, timers} = load({platform: 'win32', child, kills, execCalls, spawnCalls});
  const settled = projectOperation({root: 'C:\\ws', dataRoot: 'C:\\data', config: {verificationPins: {files: []}}, signal: null}, 'write').catch((e) => e);
  assert.equal(spawnCalls[0][2].detached, false, 'no process-group semantics on Windows');
  timers[0].fn();
  timers[1].fn();
  const err = await settled;
  assert.equal(err.code, 'UNRESOLVED_TOOL');
  assert.equal(kills.length, 0, 'no POSIX group kill on Windows');
  assert.equal(execCalls.length, 1, 'taskkill invoked exactly once');
  assert.match(execCalls[0][0], /taskkill\.exe$/);
  // Cross-realm arrays: compare serialized form (values identical, prototypes differ).
  assert.equal(JSON.stringify(execCalls[0][1]), JSON.stringify(['/PID', '4242', '/T', '/F']));
});