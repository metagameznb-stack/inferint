"use strict";

// This module configures a destination only. No local data or credentials are
// uploaded, and a selected repository must never be presented as a saved backup.
const crypto = require("node:crypto");
const {
  repoName,
  loginOK,
  repositoryOK,
} = require("../repositories/github.cjs");
class BackupDestination {
  constructor({ store, github, now = Date.now }) {
    Object.assign(this, { store, github, now });
    this.previews = new Map();
    this.active = false;
    this.lastError = null;
  }
  status() {
    const saved = this.store.state.backupDestination;
    let destination = null;
    try {
      if (
        saved?.schema === "inferint.backup-destination/1" &&
        saved.repository?.private === true &&
        Number.isSafeInteger(saved.repository.id) &&
        saved.repository.id > 0 &&
        loginOK(saved.account)
      ) {
        const fullName = repoName(saved.repository.fullName);
        destination = {
          id: saved.repository.id,
          fullName,
          url: "https://github.com/" + fullName,
          private: true,
          account: saved.account,
          verifiedAt: saved.verifiedAt,
        };
      }
    } catch {
      /* Corrupt metadata is not proof of a usable backup destination. */
    }
    return {
      available: this.github.status().available,
      account: this.github.status().account,
      destination,
      shouldPrompt: !saved?.promptDecision,
      busy: this.active || !!this.externalBusy?.(),
      accountMatches:
        !!destination &&
        destination.account === this.github.status().account?.login,
      backupStatus:
        destination &&
        this.store.state.backupSnapshots?.lastBackup?.repositoryId ===
          destination.id &&
        this.store.state.backupSnapshots.lastBackup.account ===
          destination.account
          ? "verified"
          : "not-created",
      lastBackup:
        destination &&
        this.store.state.backupSnapshots?.lastBackup?.repositoryId ===
          destination.id &&
        this.store.state.backupSnapshots.lastBackup.account ===
          destination.account
          ? this.store.state.backupSnapshots.lastBackup
          : null,
      error: this.lastError,
    };
  }
  write(value) {
    const previous = this.store.state.backupDestination;
    this.store.state.backupDestination = value;
    try {
      this.store.save();
    } catch (error) {
      this.store.state.backupDestination = previous;
      throw error;
    }
  }
  defer() {
    if (this.active || this.externalBusy?.())
      throw Error("Wait for the backup operation to finish");
    this.previews.clear();
    this.write({
      ...this.store.state.backupDestination,
      promptDecision: "later",
    });
    return this.status();
  }
  prepare({ mode, name, fullName } = {}) {
    if (this.store.state.backupSnapshots?.pendingUpload)
      throw Error(
        "Verify or clear the unverified upload before changing repositories",
      );
    if (this.active || this.externalBusy?.())
      throw Error("A backup operation is already running");
    const account = this.github.status().account?.login;
    if (!loginOK(account))
      throw Error("Sign in to GitHub and select your account first");
    if (!["create", "existing"].includes(mode))
      throw Error("Choose create or existing repository");
    if (mode === "create" && !repositoryOK(name))
      throw Error("Choose a valid repository name");
    const repository =
      mode === "create" ? repoName(account + "/" + name) : repoName(fullName);
    const token = crypto.randomUUID();
    this.previews.clear();
    const preview = {
      token,
      mode,
      repository,
      account,
      epoch: this.github.epoch,
      before: JSON.stringify(this.store.state.backupDestination),
      expires: this.now() + 300000,
    };
    this.previews.set(token, preview);
    return {
      token,
      mode,
      repository,
      account,
      effects: [
        mode === "create"
          ? "Create a new private GitHub repository in your selected account."
          : "Verify the existing repository is private and writable.",
        "Save only its destination details on this PC. No Inferint files or personal data will be uploaded.",
      ],
      backupStatus: "not-created",
    };
  }
  review(token) {
    const preview = this.previews.get(token);
    if (
      !preview ||
      this.now() > preview.expires ||
      preview.epoch !== this.github.epoch ||
      preview.account !== this.github.status().account?.login ||
      preview.before !== JSON.stringify(this.store.state.backupDestination)
    )
      throw Error("Repository setup changed or expired. Review again.");
    return preview;
  }
  async apply(token) {
    if (this.store.state.backupSnapshots?.pendingUpload)
      throw Error(
        "Verify or clear the unverified upload before changing repositories",
      );
    if (this.active || this.externalBusy?.())
      throw Error("A backup operation is already running");
    const preview = this.review(token);
    this.previews.delete(token);
    this.active = true;
    try {
      const repository =
        preview.mode === "create"
          ? await this.github.createPrivateRepository(
              preview.repository.split("/")[1],
            )
          : await this.github.privateRepository(preview.repository);
      if (
        preview.epoch !== this.github.epoch ||
        preview.account !== this.github.status().account?.login ||
        preview.before !== JSON.stringify(this.store.state.backupDestination)
      )
        throw Error("Repository setup changed. Check GitHub before retrying.");
      this.write({
        schema: "inferint.backup-destination/1",
        promptDecision: "configured",
        account: preview.account,
        repository,
        verifiedAt: new Date(this.now()).toISOString(),
      });
      this.lastError = null;
    } catch (error) {
      this.lastError = error.message;
      throw error;
    } finally {
      this.active = false;
    }
    return this.status();
  }
}
module.exports = { BackupDestination };
