'use strict';

// 1. Policy storage. This file owns startup permission, never chat/tool authority.
const fs = require('node:fs');
// Electron's patched fs treats app.asar as a virtual directory. Approval pins
// must hash the actual archive bytes, just as the independent native monitor does.
const rawFs = process.versions.electron ? require('original-fs') : fs;
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { atomic } = require('../core.cjs');
const { notificationProfileArg } = require('../tasks/attention.cjs');
const digest = (file) =>
  crypto.createHash('sha256').update(rawFs.readFileSync(file)).digest('hex');
const fingerprint = (value) =>
  crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const psQuote = (value) => "'" + value.replaceAll("'", "''") + "'";
const winQuote = (value) =>
  '"' + value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';

function read(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  if (
    fs.lstatSync(file).isSymbolicLink() ||
    fs.statSync(file).size > 1024 * 1024
  )
    throw Error('Startup file needs inspection: ' + path.basename(file));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// 2. A runner grant binds the complete launch profile and executable bytes.
// Editing a command, model argument, environment or executable invalidates it.
function runnerGrant(profile) {
  const copy = { ...profile };
  for (const key of [
    'desiredRunning',
    '_attempts',
    'owned',
    'transactionActive',
  ])
    delete copy[key];
  return {
    id: profile.id,
    profileHash: fingerprint(copy),
    executableHash: digest(profile.command),
  };
}

class LifecycleService {
  constructor({
    store,
    app,
    supervisor = null,
    linuxStartup = null,
    windowsStartup = null,
    protectedStorage = () => ({available:true}),
    runTask = null,
    launch = null,
    platform = process.platform,
    now = Date.now,
  }) {
    supervisor ||= path.join(__dirname, '../native/InferintSupervisor'+(platform==='win32'?'.exe':'')).replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep);
    Object.assign(this, { store, app, supervisor, platform, now, protectedStorage });
    this.root = path.join(store.root, 'lifecycle');
    this.file = path.join(this.root, 'config.json');
    this.taskName =
      'Inferint-' +
      fingerprint(platform==='win32'?path.resolve(store.root).toLowerCase():path.resolve(store.root)).slice(0, 16);
    this.linuxStartup = platform==='linux' ? (linuxStartup || new (require('./linux.cjs').LinuxStartup)({name:this.taskName,config:this.file,supervisor})) : null;
    this.windowsStartup = platform==='win32' ? (windowsStartup || new (require('./windows.cjs').WindowsStartup)({config:this.file,supervisor,now})) : null;
    this.runTask =
      runTask ||
      ((script) =>
        new Promise((resolve, reject) =>
          execFile(
            path.join(
              process.env.SystemRoot || 'C:\\Windows',
              'System32/WindowsPowerShell/v1.0/powershell.exe',
            ),
            [
              '-NoProfile',
              '-NonInteractive',
              '-EncodedCommand',
              Buffer.from(script, 'utf16le').toString('base64'),
            ],
            { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 },
            (error, stdout) =>
              error
                ? reject(
                    Error(
                      error.killed
                        ? 'Windows startup registration timed out. Inspect Task Scheduler and retry.'
                        : 'Windows startup registration failed (exit ' +
                            error.code +
                            '). Check Task Scheduler permissions; the new policy remains disabled.',
                    ),
                  )
                : resolve(stdout),
          ),
        ));
    this.launch =
      launch ||
      ((command, args) => {
        const child = spawn(command, args, {
          detached: true,
          windowsHide: true,
          stdio: 'ignore',
        });
        child.on('error', (error) => {
          this.error = error.message;
        });
        child.unref();
      });
    this.previews = new Map();
    this.boot = crypto.randomUUID();
  }

  policy() {
    const p = read(this.file, null);
    if (
      p &&
      (p.schema !== 'inferint.lifecycle/1' ||
        p.dataRoot !== path.resolve(this.store.root) ||
        p.taskName !== this.taskName)
    )
      throw Error('Startup policy does not match this data profile');
    return p;
  }

  // 3. Status is cheap and read-only. A missing process is different from a hang.
  status() {
    try {
      const p = this.policy();
      return {
        supported: ['win32','linux'].includes(this.platform),
        mechanism: this.platform==='linux'?'Linux user-service supervisor':'Windows user-session supervisor',
        starts: p?.launchMode==='headless'?(p?.startAtBoot?'Boot background chat after OS-protected storage unlock':'Background chat after OS-protected storage unlock'):this.platform==='linux'?(p?.startAtBoot?'Boot monitor; desktop waits for sign-in':'After desktop sign-in'):'After Windows sign-in; not before sign-in',
        startAtBoot: !!p?.startAtBoot,
        bootMonitoringSupported: ['win32','linux'].includes(this.platform),
        bootSetup: this.platform==='win32'?'Windows administrator approval and account password; background mode only':'User lingering enabled separately',
        platform: this.platform,
        backgroundModeSupported: ['win32','linux'].includes(this.platform),
        preLoginChatSupported: ['win32','linux'].includes(this.platform)&&p?.launchMode==='headless'&&!!p?.startAtBoot,
        preLoginChatQualified: false,
        launchMode: p?.launchMode || 'desktop',
        headless: read(path.join(this.root,'headless-status.json'),null),
        enabled: !!p?.enabled,
        paused: !!p?.paused,
        startAtLogin: !!p?.startAtLogin,
        runnerProfileId: p?.runner?.id || null,
        helperAvailable: fs.existsSync(this.supervisor),
        taskName: this.taskName,
        monitor: read(path.join(this.root, 'status.json'), null),
        error: this.error || null,
      };
    } catch (error) {
      return {
        supported: ['win32','linux'].includes(this.platform),
        enabled: false,
        error: error.message,
        needsReview: true,
      };
    }
  }

  // 4. Preview -> native confirmation -> apply. No setup runs merely by opening it.
  prepare({ enabled, startAtLogin, startAtBoot = false, runnerProfileId = null, launchMode = 'desktop' }) {
    if (!['win32','linux'].includes(this.platform))throw Error('Automatic startup supports Windows and Linux x64');
    if (typeof enabled!=='boolean'||typeof startAtLogin!=='boolean'||typeof startAtBoot!=='boolean')throw Error('Choose startup and supervision settings');
    if (!enabled&&(startAtLogin||startAtBoot))throw Error('Enable supervision before enabling sign-in startup');
    if(!['desktop','headless'].includes(launchMode))throw Error('Choose desktop or background startup');
    if(startAtBoot&&this.platform==='win32'&&launchMode!=='headless')throw Error('Windows boot startup requires background chat; the desktop opens after sign-in');
    const portalGrant=enabled&&launchMode==='headless'?require('./headless.cjs').portalGrant(this.store.root).grant:null;
    const before = this.policy();
    let runner = null;
    if (runnerProfileId) {
      const profile = this.store.state.profiles.find(
        (p) => p.id === runnerProfileId,
      );
      if (!profile || !profile.recover)
        throw Error(
          'Choose a managed runner profile with crash recovery enabled',
        );
      if (
        !['127.0.0.1', 'localhost', '[::1]'].includes(
          new URL(profile.base).hostname,
        )
      )
        throw Error('Automatic runner launch requires a loopback endpoint');
      runner = runnerGrant(profile);
    }
    if (enabled && !fs.existsSync(this.supervisor))
      throw Error(
        'Build the native supervisor before enabling automatic restart',
      );
    const command = this.app.getPath('exe'),
      appRoot = this.app.getAppPath();
    const archive = this.app.isPackaged
      ? appRoot
      : path.join(appRoot, 'src/main.cjs');
    const plan = {
      schema: 'inferint.lifecycle/1',
      dataRoot: path.resolve(this.store.root),
      taskName: this.taskName,
      enabled,
      paused: false,
      startAtLogin,
      startAtBoot,
      launchMode,
      portalGrant,
      credentialPolicy: 'os-unlock-required',
      runner,
      command,
      args: [
        ...(this.app.isPackaged ? [] : [appRoot]),
        notificationProfileArg(this.store.root),
        ...(launchMode==='headless'?['--inferint-headless-core',...(this.platform==='linux'?['--ozone-platform=headless','--disable-gpu']:[])]:[]),
      ],
      executableHash: enabled ? digest(command) : null,
      archive,
      archiveHash: enabled ? digest(archive) : null,
      supervisor: this.supervisor,
      supervisorHash: enabled ? digest(this.supervisor) : null,
      revision: (before?.revision || 0) + 1,
      configuredAt: new Date(this.now()).toISOString(),
    };
    const token = crypto.randomUUID();
    this.previews.clear();
    this.previews.set(token, {
      plan,
      before: fingerprint(before),
      expires: this.now() + 5 * 60 * 1000,
    });
    return {
      token,
      enabled,
      startAtLogin,
      runner: runner
        ? this.store.state.profiles.find((p) => p.id === runner.id).name
        : null,
      dataRoot: plan.dataRoot,
      executable: command,
      startAtBoot,
      launchMode,
      mechanism: launchMode==='headless'?'Background portal as your current account; waits for OS-protected storage':this.platform==='linux'?'Runs as your current Linux account; desktop waits for sign-in':'Runs as your current Windows account after sign-in',
      effects: [
        ...(launchMode==='headless'?['Start background chat without a desktop window. Wait for OS-protected storage to unlock; never store its password. Desktop and background mode cannot write this profile at the same time.']:[]),
        'Restart Inferint after unexpected exits, with at most two retries per ten minutes.',
        'Closing the window keeps Inferint available only where the desktop provides a notification area.',
        this.platform==='linux'
          ? (startAtBoot?'Register a user boot monitor; requires separately enabled user lingering. Background chat waits for OS-protected storage; desktop mode waits for sign-in.':startAtLogin?'Register a current-user desktop sign-in service.':'Remove this profile’s owned startup unit if present.')
          : startAtBoot?'Ask Windows for administrator approval and this account’s password (not a PIN). Windows stores the credential for a least-privilege boot task; Inferint does not save it.':before?.startAtBoot?'Ask Windows for administrator approval to replace or remove this profile’s boot task.':startAtLogin?'Register a current-user Windows sign-in task.':'Remove this profile’s owned sign-in task if present.',
        runner
          ? 'Launch the selected, unchanged runner only after resource and port checks.'
          : 'Do not automatically launch an additional runner.',
      ],
      limits: [
        launchMode==='headless'?'Background chat waits until the OS password store can open the existing protected data. Physical boot behavior remains unqualified.':'No pre-sign-in chat service is installed; protected secrets must be unlocked in the desktop session.',
        ...(this.platform==='win32'&&startAtBoot?['Windows boot startup requires a password-capable local or domain user account and batch-logon permission. Windows Hello-only, Azure AD-only and expired passwords require another setup. A password change may require startup setup again.']:[]),
        'No interrupted command, tool action or model request is automatically replayed.',
        'A live but unresponsive process is reported for review; it is not killed.',
      ],
    };
  }

  async apply(token) {
    const preview = this.previews.get(token);
    this.previews.delete(token);
    if (
      !preview ||
      this.now() > preview.expires ||
      fingerprint(this.policy()) !== preview.before
    )
      throw Error('Startup preview expired or changed; review again');
    const { plan } = preview;
    if (
      plan.runner &&
      fingerprint(
        runnerGrant(
          this.store.state.profiles.find((p) => p.id === plan.runner.id),
        ),
      ) !== fingerprint(plan.runner)
    )
      throw Error('Runner changed after preview');
    if (
      plan.enabled &&
      (digest(plan.command) !== plan.executableHash ||
        digest(plan.archive) !== plan.archiveHash ||
        digest(plan.supervisor) !== plan.supervisorHash)
    )
      throw Error('Application changed after preview');
    if(plan.enabled&&plan.portalGrant&&fingerprint(require('./headless.cjs').portalGrant(this.store.root).grant)!==fingerprint(plan.portalGrant))throw Error('Portal settings changed after preview');
    // Persist disabled until the OS confirms startup registration/removal. Failed
    // setup cannot accidentally grant a partially configured restart policy.
    const priorBoot=this.policy()?.startAtBoot;
    atomic(this.file, { ...plan, enabled: false });
    const pendingHash=digest(this.file);
    try {
      if(this.platform==='linux')await this.linuxStartup.apply(plan);
      else if(plan.startAtBoot||priorBoot)await this.windowsStartup.apply(plan);
      else await this.runTask(this.taskScript(plan));
      if(digest(this.file)!==pendingHash)throw Error('Startup policy changed during setup; review again');
      if(plan.enabled&&(digest(plan.command)!==plan.executableHash||digest(plan.archive)!==plan.archiveHash||digest(plan.supervisor)!==plan.supervisorHash))throw Error('Application changed during startup setup');
      if(plan.enabled&&plan.portalGrant&&fingerprint(require('./headless.cjs').portalGrant(this.store.root).grant)!==fingerprint(plan.portalGrant))throw Error('Portal settings changed during startup setup');
    } catch (error) {
      this.error = error.message;
      throw error;
    }
    atomic(this.file, plan);
    this.error = null;
    this.store.audit('lifecycle.configured', {
      enabled: plan.enabled,
      startAtLogin: plan.startAtLogin,
      runnerProfileId: plan.runner?.id || null,
    });
    if (plan.enabled) {
      this.heartbeat();
      if(this.platform==='linux'&&(plan.startAtLogin||plan.startAtBoot)){
        try{await this.linuxStartup.start(plan);}catch(error){atomic(this.file,{...plan,enabled:false});this.error=error.message;throw error;}
      }else this.startMonitor();
    }
    return this.status();
  }

  // 5. Task Scheduler uses an interactive, unelevated token. Only our own task
  // may be replaced or removed; an unexpected existing task fails closed.
  taskScript(plan) {
    const name = psQuote(this.taskName);
    const exe = psQuote(this.supervisor);
    const args = psQuote('--config ' + winQuote(this.file));
    // Task lookup: only an actual missing task is a permitted no-op.
    const lookup = `
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$s=New-Object -ComObject Schedule.Service
$s.Connect()
$f=$s.GetFolder([string][char]92)
$name=${name}
$description='Inferint user-session supervisor '+$name
$old=$null
try { $old=$f.GetTask($name) }
catch {
  $taskError=$_.Exception
  while($taskError.InnerException) { $taskError=$taskError.InnerException }
  if($taskError.HResult -notin @(-2147024894,-2147216625)) { throw }
}
if($old -and $old.Definition.RegistrationInfo.Description -ne $description) {
  throw 'Existing task is not owned by this profile'
}
`;
    // Register only a user logon trigger with the current interactive token.
    const operation =
      !plan.enabled || !plan.startAtLogin
        ? 'if($old) { $f.DeleteTask($name,0) }'
        : `
$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$d=$s.NewTask(0)
$d.RegistrationInfo.Description=$description
$d.Principal.UserId=$sid
$d.Principal.LogonType=3
$d.Principal.RunLevel=0
$t=$d.Triggers.Create(9)
$t.UserId=$sid
$t.Enabled=$true
$d.Settings.Enabled=$true
$d.Settings.ExecutionTimeLimit='PT0S'
$d.Settings.DisallowStartIfOnBatteries=$false
$d.Settings.StopIfGoingOnBatteries=$false
$d.Settings.StartWhenAvailable=$true
$d.Settings.MultipleInstances=2
$d.Settings.RestartCount=2
$d.Settings.RestartInterval='PT1M'
$a=$d.Actions.Create(0)
$a.Path=${exe}
$a.Arguments=${args}
$a.WorkingDirectory=${psQuote(path.dirname(this.supervisor))}
$null=$f.RegisterTaskDefinition($name,$d,6,$sid,$null,3)
`;
    // PowerShell otherwise retains a caught missing-task failure as its exit
    // status when removal had nothing to do. Success here is an explicit no-op.
    return (
      lookup +
      operation +
      "\n[Console]::Write('Inferint startup task updated');exit 0;"
    );
  }

  startMonitor() {
    const p = this.policy();
    if (p?.enabled && !p.paused) {
      if(this.platform==='linux'&&(p.startAtLogin||p.startAtBoot)){void this.linuxStartup.start(p).catch(error=>{this.error=error.message;});}
      else this.launch(this.supervisor, ['--config', this.file]);
    }
  }

  // 6. Heartbeat proves PID, creation time and data-profile identity. The native
  // monitor checks process identity too, so PID reuse does not authorize control.
  storageReady() {const state=this.protectedStorage();return state.available===true&&!state.attention;}
  heartbeat() {
    const p = this.policy();
    if (!p?.enabled) return;
    atomic(path.join(this.root, 'heartbeat.json'), {
      protectedStorageReady: this.storageReady(),
      pid: process.pid,
      boot: this.boot,
      dataRoot: path.resolve(this.store.root),
      at: this.now(),
      processStarted: Math.round((Date.now() - process.uptime() * 1000) / 1000),
    });
  }

  pause() {
    const p = this.policy();
    if (!p) return this.status();
    atomic(this.file, { ...p, paused: true });
    this.store.audit('lifecycle.paused');
    return this.status();
  }

  // Windows announces a clean session shutdown before tearing down the desktop.
  // Hold relaunches briefly and give the next sign-in a fresh crash allowance.
  // This neither unpauses a policy nor reauthorizes changed application bytes.
  sessionEnding() {
    const p = this.policy();
    if (p?.enabled)
      atomic(this.file, {
        ...p,
        sessionEndingAt: this.now(),
        sessionEndingToken: crypto.randomUUID(),
      });
  }

  resume() {
    const p = this.policy();
    if (!p?.enabled) throw Error('Configure automatic restart first');
    atomic(this.file, {
      ...p,
      paused: false,
      resumeToken: crypto.randomUUID(),
    });
    this.store.audit('lifecycle.resumed');
    this.heartbeat();
    this.startMonitor();
    return this.status();
  }

  // 7. Server startup permission is checked independently from app restart.
  approvedRunner() {
    const p = this.policy();
    if (!p?.enabled || p.paused || !p.runner) return null;
    const profile = this.store.state.profiles.find(
      (row) => row.id === p.runner.id,
    );
    if (!profile || fingerprint(runnerGrant(profile)) !== fingerprint(p.runner))
      throw Error(
        'Automatic runner launch paused: profile or executable changed. Review startup setup again.',
      );
    return profile;
  }
}

module.exports = { LifecycleService, runnerGrant, read, winQuote };
