'use strict';
// Item 17 step 4: the scoped user — OS-level limitation, not app-level
// politeness. On Linux first run a dedicated account is created with access
// only to a declared subset of folders; escalation always requires an
// owner-approved privileged path, never silent privilege.
//
// Fail closed (master doc item 17 step 6): if the mechanism is unavailable
// the affected operation is refused, the limitation is documented, and the
// owner decision is obtained. Nothing here creates anything with privileges
// on its own — the runner is injected, and a refused creation stays refused
// until the owner supplies the approved path.
//
// Secrets never appear in a spec, plan, command line or log: the spec is
// plain identity + folder paths only (username, home, folder subset).

const USERNAME = /^[a-z_][a-z0-9_-]{0,31}$/;

function scopedUserSpec({ username, home, folders }) {
  if (typeof username !== 'string' || !USERNAME.test(username))
    throw Error('Invalid scoped username');
  if (typeof home !== 'string' || !home.startsWith('/') || home.includes('\0'))
    throw Error('Invalid scoped home');
  if (!Array.isArray(folders) || !folders.length || folders.length > 50)
    throw Error('Declare 1-50 scoped folders');
  for (const folder of folders) {
    if (
      typeof folder !== 'string' ||
      !folder.startsWith('/') ||
      folder.includes('\0') ||
      folder.includes('..')
    )
      throw Error('Invalid scoped folder');
  }
  return Object.freeze({
    username,
    home,
    folders: Object.freeze([...folders]),
  });
}

class ScopedUserService {
  // runner: { run(cmd, args) -> { status, stdout, stderr } }. Injected so the
  // suite never touches the OS and production can route through the
  // owner-approved privileged path. platform: process.platform by default.
  constructor({ spec, runner, platform = process.platform }) {
    if (!(spec instanceof Object) || !spec.username)
      throw Error('ScopedUserService requires a spec');
    if (!runner || typeof runner.run !== 'function')
      throw Error('ScopedUserService requires a command runner');
    Object.assign(this, { spec, runner, platform });
  }

  // Honest first-run answer: does the scoped account exist on this machine?
  // Non-Linux platforms are documented as not qualified yet — never faked.
  status() {
    if (this.platform !== 'linux')
      return {
        supported: false,
        exists: false,
        username: this.spec.username,
        reason:
          'Scoped users are Linux-first; this platform is not qualified yet.',
      };
    const result = this.runner.run('getent', ['passwd', this.spec.username]);
    return {
      supported: true,
      exists: result.status === 0,
      username: this.spec.username,
    };
  }

  // The exact OS-level enforcement a creation performs: a dedicated account
  // with a nologin shell and its own home, plus access granted ONLY to the
  // declared folder subset. Every entry names the privilege it needs; the
  // plan is shown to the owner, never executed silently.
  creationPlan() {
    return Object.freeze([
      Object.freeze({
        cmd: 'useradd',
        args: Object.freeze([
          '--create-home',
          '--home-dir',
          this.spec.home,
          '--shell',
          '/usr/sbin/nologin',
          this.spec.username,
        ]),
        requires: 'owner-approved privilege',
      }),
      ...this.spec.folders.map((folder) =>
        Object.freeze({
          cmd: 'setfacl',
          args: Object.freeze(['-m', 'u:' + this.spec.username + ':rx', folder]),
          requires: 'owner-approved privilege',
        }),
      ),
    ]);
  }

  // Creates the scoped user through the injected runner. Fails closed: a
  // refused creation (missing privilege, platform tool absent) throws with
  // the documented limitation and the plan for owner review — never a silent
  // retry, never a partial success claimed as complete.
  create() {
    const status = this.status();
    if (!status.supported)
      throw Error(
        'Scoped user creation is not qualified on this platform: ' + status.reason,
      );
    if (status.exists)
      return { created: false, reason: 'Scoped user already exists', plan: this.creationPlan() };
    const performed = [];
    for (const step of this.creationPlan()) {
      const result = this.runner.run(step.cmd, [...step.args]);
      if (result.status !== 0) {
        const limitation =
          step.cmd +
          ' was refused (exit ' +
          result.status +
          '): ' +
          String(result.stderr || '').slice(0, 300);
        throw Error(
          'Scoped user creation failed closed — ' +
            limitation +
            '. The limitation is documented; an owner-approved privilege path is required. Plan: ' +
            JSON.stringify(this.creationPlan()),
        );
      }
      performed.push(step.cmd);
    }
    return { created: true, performed, plan: this.creationPlan() };
  }

  // OS-level evidence, not app-level politeness: the scoped account can read
  // a declared folder and CANNOT read a path outside the subset. Enforcement
  // is only claimed when both probes behave; either anomaly is reported as
  // not verified (fail closed) with the observed truth.
  verifyEnforcement({ outsideFolder }) {
    if (
      typeof outsideFolder !== 'string' ||
      !outsideFolder.startsWith('/') ||
      outsideFolder.includes('\0')
    )
      throw Error('Invalid probe folder');
    if (this.spec.folders.includes(outsideFolder))
      throw Error('The probe folder must be outside the declared subset');
    const probes = [];
    for (const folder of this.spec.folders) {
      const result = this.runner.run('runuser', [
        '-u', this.spec.username, '--', 'test', '-r', folder,
      ]);
      probes.push({ folder, readable: result.status === 0 });
    }
    const outside = this.runner.run('runuser', [
      '-u', this.spec.username, '--', 'test', '-r', outsideFolder,
    ]);
    const outsideReadable = outside.status === 0;
    const verified =
      probes.every((probe) => probe.readable) && !outsideReadable;
    return {
      verified,
      probes,
      outsideFolder,
      outsideReadable,
      reason: verified
        ? ''
        : !probes.every((probe) => probe.readable)
          ? 'A declared folder is not readable by the scoped user; enforcement is incomplete.'
          : 'A folder outside the subset is readable by the scoped user; enforcement is broken.',
    };
  }
}

module.exports = { scopedUserSpec, ScopedUserService };
