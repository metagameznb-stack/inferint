'use strict';
// Serial, bounded packaged acceptance. Never switches launchers or uses desktop-data.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {PlatformAdapter} = require('../src/platform.cjs');
const root = path.resolve(__dirname, '..'), version = require('../package.json').version;
const exe = path.join(root, 'dist-' + version, 'win-unpacked/Inferint.exe');
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  if (!process.argv.includes('--run')) throw Error('Use --run for isolated packaged model qualification');
  const output = path.join(root, 'docs', 'qualification-' + version, 'journey-' + new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(output, {recursive: true});
  fs.writeFileSync(path.join(output, '.isolated-test'), 'release-journey-' + version);
  fs.copyFileSync(path.join(root, 'test/fixtures/chat-pdf/spec.pdf'), path.join(output, 'spec.pdf'));
  const platform = new PlatformAdapter(), original = await platform.processAt(11434);
  const identity = p => ({pid: p.pid.value, startedAt: p.startedAt?.value});
  const proof = {version, executable: exe, archiveSha256: digest(path.join(path.dirname(exe), 'resources/app.asar')), started: new Date().toISOString(), phases: [], passed: false};
  try {
    if ((await platform.processAt(19083)).pid.value) throw Error('Private qualification port occupied');
    for (const phase of [1, 2]) {
      const env = {...process.env, INFERINT_DATA_DIR: output, INFERINT_PACKAGE_TEST_DIR: output, INFERINT_RELEASE_PHASE: String(phase),
        INFERINT_RELEASE_RUNNER: 'E:\\agent\\llama.cpp\\b11960-cuda13.4\\llama-server.exe',
        INFERINT_RELEASE_MODEL: 'E:\\agent\\llama.cpp\\models\\Qwen3.5-4B\\Qwen3.5-4B-Q4_K_M.gguf',
        INFERINT_TEST_NODE: process.execPath, INFERINT_RELEASE_PROJECT: path.join(root, '.cache/release-workspaces', path.basename(output))};
      delete env.ELECTRON_RUN_AS_NODE;
      const log = fs.openSync(path.join(output, 'phase-' + phase + '.log'), 'w');
      const code = await new Promise((resolve, reject) => {
        const child = spawn(exe, ['--inferint-self-test', '--release-journey-self-test'], {cwd: root, windowsHide: true, env, stdio: ['ignore', log, log]});
        const timer = setTimeout(() => {child.kill(); reject(Error('Packaged journey timed out'));}, 30 * 60000);
        child.once('error', error => {clearTimeout(timer); reject(error);}); child.once('exit', code => {clearTimeout(timer); resolve(code);});
      }).finally(() => fs.closeSync(log));
      const reportFile = path.join(output, 'journey-' + phase + '.json');
      const report = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile)) : null;
      proof.phases.push({phase, exitCode: code, report: reportFile, passed: report?.passed === true});
      if (code !== 0 || report?.passed !== true || report.version !== version) throw Error('Packaged journey phase ' + phase + ' failed: ' + (report?.error || 'missing receipt'));
      for (let n = 0; n < 40 && (await platform.processAt(19083)).pid.value; n++) await pause(250);
      if ((await platform.processAt(19083)).pid.value) throw Error('Owned test server survived shutdown');
    }
    if (digest(path.join(path.dirname(exe), 'resources/app.asar')) !== proof.archiveSha256) throw Error('Archive changed during qualification');
    if (process.argv.includes('--with-media')) {
      const code = await new Promise((resolve,reject) => {const child=spawn('powershell.exe',['-NoProfile','-File',path.join(root,'scripts/test-app-release.ps1')],{cwd:root,windowsHide:true,stdio:'inherit'});child.once('error',reject);child.once('exit',resolve);});
      if (code !== 0) throw Error('Packaged speech/vision qualification failed');
      proof.packagedMediaPassed = true;
    }
    proof.passed = true;
  } catch (error) {proof.error = error.stack; throw error;}
  finally {
    proof.originalOllamaPreserved = JSON.stringify(identity(original)) === JSON.stringify(identity(await platform.processAt(11434)));
    if (!proof.originalOllamaPreserved) {proof.passed = false; process.exitCode = 1;}
    proof.ended = new Date().toISOString(); fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(proof, null, 2));
    console.log(JSON.stringify({output, passed: proof.passed, error: proof.error}));
  }
}
main().catch(error => {console.error(error.stack); process.exitCode = 1;});
