"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const Profile = require("./profile.cjs");
const { GitHubTransport } = require("./github-transport.cjs");
const IO = require("../deployment/io.cjs");
const { policy } = require("../optimization/constraints.cjs");
const Master = require("../master-prompt.cjs");
const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
class Snapshots {
  constructor({
    store,
    github,
    destination,
    capabilities = () => null,
    busy = () => false,
    now = Date.now,
    transport = new GitHubTransport(github),
  }) {
    Object.assign(this, {
      store,
      github,
      destination,
      capabilities,
      busy,
      now,
      transport,
    });
    this.previews = new Map();
    this.active = false;
  }
  status() {
    const saved = this.store.state.backupSnapshots || {},
      destination = this.destination.status().destination;
    const matches = (value) =>
      value?.repositoryId === destination?.id &&
      value?.account === destination?.account;
    return {
      busy: this.active,
      lastBackup: matches(saved.lastBackup) ? saved.lastBackup : null,
      pendingUpload: matches(saved.pendingUpload) ? saved.pendingUpload : null,
      lastRestore: saved.lastRestore || null,
    };
  }
  sources() {
    const { available, unavailable } = Profile.skillsAvailable(
      this.capabilities(),
    );
    return {
      ...this.status(),
      skills: available.map(({ id, name }) => ({ id, name })),
      unavailableSkills: unavailable,
      maxBytes: Profile.MAX_BYTES,
    };
  }
  write(patch) {
    const previous = this.store.state.backupSnapshots;
    this.store.state.backupSnapshots = { ...previous, ...patch };
    try {
      this.store.save();
    } catch (error) {
      this.store.state.backupSnapshots = previous;
      throw error;
    }
  }
  pin() {
    const destination = this.destination.status();
    if (!destination.destination || !destination.accountMatches)
      throw Error(
        "Select a private backup repository and its GitHub account first",
      );
    return {
      destination: destination.destination,
      epoch: this.github.epoch,
      before: JSON.stringify(this.store.state.backupDestination),
    };
  }
  check(pin) {
    if (
      pin.epoch !== this.github.epoch ||
      pin.before !== JSON.stringify(this.store.state.backupDestination) ||
      pin.destination.account !== this.github.status().account?.login
    )
      throw Error(
        "Backup destination or GitHub account changed. Review again.",
      );
  }
  idle() {
    if (this.busy())
      throw Error(
        "Wait for active tasks and optimization to finish before restoring settings",
      );
  }
  ticket(kind, value) {
    const token = crypto.randomUUID();
    this.previews.clear();
    this.previews.set(token, {
      ...value,
      kind,
      token,
      expires: this.now() + 300000,
    });
    return token;
  }
  review(token, kind) {
    const p = this.previews.get(token);
    if (!p || p.kind !== kind || p.expires < this.now())
      throw Error("Backup review expired. Review again.");
    this.check(p.pin);
    return p;
  }
  async operation(fn) {
    if (this.active || this.destination.active)
      throw Error("Another backup operation is running");
    this.active = true;
    try {
      return await fn();
    } finally {
      this.active = false;
    }
  }
  prepareBackup({
    name = "My setup",
    includeReferences = true,
    skillIds = [],
  } = {}) {
    if (this.active || this.destination.active)
      throw Error("Another backup operation is running");
    if (this.status().pendingUpload)
      throw Error(
        "Verify or clear the unverified upload before creating another backup",
      );
    const pin = this.pin(),
      options = { includeReferences, skillIds: [...skillIds] };
    const data = Profile.capture(this.store, this.capabilities(), options);
    const snapshot = Profile.create(data, { name, now: this.now() });
    const token = this.ticket("upload", { pin, options, snapshot });
    return {
      token,
      snapshot,
      bytes: Profile.encode(snapshot).length,
      repository: pin.destination.fullName,
    };
  }
  verified(pin, result, expected) {
    this.check(pin);
    if (
      Profile.hash(result.bytes) !== expected.bytesHash ||
      result.snapshot.id !== expected.id
    )
      throw Error(
        "Remote snapshot differs from the reviewed upload; it is not verified",
      );
    const record = {
      account: pin.destination.account,
      repositoryId: pin.destination.id,
      id: result.snapshot.id,
      name: result.snapshot.name,
      bytes: result.bytes.length,
      bytesHash: expected.bytesHash,
      sha256: result.snapshot.sha256,
      blobSha: result.blobSha,
      verifiedAt: new Date(this.now()).toISOString(),
    };
    this.write({ pendingUpload: null, lastBackup: record });
    return record;
  }
  async upload(token) {
    return this.operation(async () => {
      const p = this.review(token, "upload");
      if (this.status().pendingUpload)
        throw Error("Verify or clear the unverified upload first");
      if (
        Profile.hash(
          Profile.capture(this.store, this.capabilities(), p.options),
        ) !== Profile.hash(p.snapshot.payload)
      )
        throw Error("Setup or selected skills changed. Review again.");
      this.previews.delete(token);
      const bytes = Profile.encode(p.snapshot);
      const expected = {
        account: p.pin.destination.account,
        repositoryId: p.pin.destination.id,
        id: p.snapshot.id,
        bytesHash: Profile.hash(bytes),
        bytes: bytes.length,
        startedAt: new Date(this.now()).toISOString(),
      };
      // Persist intent before dispatch. A process crash or network timeout cannot
      // silently turn an uncertain write into a second upload on restart.
      this.write({ pendingUpload: expected });
      let result;
      try {
        result = await this.transport.upload(p.pin.destination, bytes);
      } catch (error) {
        this.check(p.pin);
        try {
          result = await this.transport.find(p.pin.destination, expected.id);
        } catch {
          throw Error(
            "Upload remains unverified. " +
              error.message +
              " Use Verify pending upload; Inferint will not upload it again automatically.",
          );
        }
      }
      this.verified(p.pin, result, expected);
      return this.status();
    });
  }
  async verifyPending() {
    return this.operation(async () => {
      const pin = this.pin(),
        pending = this.status().pendingUpload;
      if (!pending)
        throw Error("There is no pending upload for this repository");
      this.verified(
        pin,
        await this.transport.find(pin.destination, pending.id),
        pending,
      );
      return this.status();
    });
  }
  clearPending() {
    if (this.active || this.destination.active)
      throw Error("Another backup operation is running");
    this.pin();
    if (!this.status().pendingUpload)
      throw Error("There is no pending upload for this repository");
    this.write({ pendingUpload: null });
    return this.status();
  }
  async list() {
    return this.operation(async () => {
      const pin = this.pin(),
        entries = await this.transport.list(pin.destination);
      this.check(pin);
      return { entries: entries.slice(0, 50), total: entries.length };
    });
  }
  async prepareRestore(entry) {
    return this.operation(async () => {
      this.idle();
      const pin = this.pin(),
        result = await this.transport.read(pin.destination, entry);
      this.check(pin);
      const beforePolicy = policy(this.store.state.resourcePolicy || {});
      const beforePrompt = JSON.stringify(this.store.state.masterPrompt);
      const nextPrompt = result.snapshot.payload.masterPrompt
        ? Master.append(
            this.store.state.masterPrompt,
            {
              text: result.snapshot.payload.masterPrompt.text,
              note: "Restored from GitHub setup backup",
            },
            this.now(),
          )
        : null;
      const token = this.ticket("restore", {
        pin,
        ...result,
        beforePolicy,
        beforePrompt,
        nextPrompt,
      });
      return {
        token,
        snapshot: result.snapshot,
        beforePolicy,
        beforeMasterPrompt: Master.portable(this.store.state.masterPrompt),
        repository: pin.destination.fullName,
        effects: [
          "Apply the resource safety policy shown below while Inferint is idle.",
          "Save connection references, generation presets and instruction-only skills in a new recovery folder for review. They are not connected or activated.",
          ...(nextPrompt
            ? [
                "Restore the reviewed standing instructions as a new master prompt version; retain local history.",
              ]
            : [
                "This older snapshot has no master prompt; current standing instructions remain active.",
              ]),
        ],
      };
    });
  }
  async restore(token) {
    return this.operation(async () => {
      const p = this.review(token, "restore");
      this.idle();
      if (
        p.nextPrompt &&
        p.beforePrompt !== JSON.stringify(this.store.state.masterPrompt)
      )
        throw Error("Standing instructions changed. Review restore again.");
      if (
        Profile.hash(policy(this.store.state.resourcePolicy || {})) !==
        Profile.hash(p.beforePolicy)
      )
        throw Error("Resource settings changed. Review again.");
      await this.transport.context(p.pin.destination);
      this.check(p.pin);
      this.idle();
      this.previews.delete(token);
      const id = crypto.randomUUID(),
        parent = path.join(this.store.root, "backup-restores");
      await IO.ancestors(parent);
      fs.mkdirSync(parent, { recursive: true });
      await IO.plain(parent, { directory: true });
      const stage = IO.inside(parent, id + ".pending"),
        target = IO.inside(parent, id);
      fs.mkdirSync(stage, { recursive: false });
      const files = {};
      const write = (name, value) => {
        const file = IO.inside(stage, name),
          bytes = Buffer.isBuffer(value)
            ? value
            : Buffer.from(
                typeof value === "string"
                  ? value
                  : JSON.stringify(value, null, 2) + "\n",
              );
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const fd = fs.openSync(file, "wx", 0o600);
        try {
          fs.writeFileSync(fd, bytes);
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        if (Profile.hash(fs.readFileSync(file)) !== Profile.hash(bytes))
          throw Error("Recovered file verification failed");
        files[name] = { sha256: Profile.hash(bytes), bytes: bytes.length };
      };
      // All names are generated locally. Snapshot text cannot choose file paths,
      // overwrite existing data, activate a skill or grant a tool permission.
      const snapshot = Profile.validate(p.snapshot),
        data = snapshot.payload;
      write("snapshot.json", p.bytes);
      write("before-resource-policy.json", p.beforePolicy);
      if (p.nextPrompt)
        write(
          "before-master-prompt.json",
          this.store.state.masterPrompt || null,
        );
      write("connection-references.json", data.connections);
      write("generation-presets.json", data.presets);
      for (const skill of data.skills) {
        const folder = "skills/" + Profile.hash(skill);
        write(folder + "/manifest.json", skill);
        write(
          folder + "/SKILL.md",
          "# " +
            skill.name +
            "\n\n" +
            skill.description +
            "\n\n" +
            skill.instructions +
            "\n",
        );
      }
      write(
        "README.txt",
        "Recovered Inferint setup\n\nThe resource safety policy and, when present, the reviewed master prompt are applied to Inferint. Skills, generation presets and connection references are review files. No server is started, no credential or permission is restored, and no skill is activated. Review these files before importing or using them.\n\nThe before-resource-policy.json and optional before-master-prompt.json files record the previous settings. A folder alone does not prove settings were applied: check Backup and restore > last restore.\n",
      );
      const report = {
        id,
        snapshotId: snapshot.id,
        restoredAt: new Date(this.now()).toISOString(),
        resourcePolicy: data.resourcePolicy,
        masterPromptApplied: !!p.nextPrompt,
        masterPromptVersion: p.nextPrompt?.activeVersion || null,
        connectionsForReview: data.connections.length,
        presetsForReview: data.presets.length,
        inactiveSkillsForReview: data.skills.length,
      };
      write("restore-report.json", report);
      this.check(p.pin);
      this.idle();
      if (
        p.nextPrompt &&
        p.beforePrompt !== JSON.stringify(this.store.state.masterPrompt)
      )
        throw Error(
          "Standing instructions changed during restore. Review again.",
        );
      if (
        Profile.hash(policy(this.store.state.resourcePolicy || {})) !==
        Profile.hash(p.beforePolicy)
      )
        throw Error("Resource settings changed during restore. Review again.");
      fs.renameSync(stage, target);
      const previousPolicy = this.store.state.resourcePolicy;
      const previousPrompt = this.store.state.masterPrompt;
      this.store.state.resourcePolicy = data.resourcePolicy;
      if (p.nextPrompt) this.store.state.masterPrompt = p.nextPrompt;
      try {
        this.write({ lastRestore: { ...report, files } });
      } catch (error) {
        this.store.state.resourcePolicy = previousPolicy;
        this.store.state.masterPrompt = previousPrompt;
        throw Error(
          "Recovered files were retained, but settings were not applied: " +
            error.message,
        );
      }
      return this.status();
    });
  }
  async restoredFolder() {
    const id = this.store.state.backupSnapshots?.lastRestore?.id;
    if (!UUID.test(id)) throw Error("No completed restore is recorded");
    const folder = IO.inside(this.store.root, "backup-restores/" + id);
    await IO.ancestors(folder);
    await IO.plain(folder, { directory: true });
    return folder;
  }
}
module.exports = { Snapshots };
