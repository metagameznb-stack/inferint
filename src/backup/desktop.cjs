"use strict";
const { BackupDestination } = require("./destination.cjs");
const { Snapshots } = require("./snapshots.cjs");
function register({
  store,
  github,
  handle,
  dialog,
  window,
  emit,
  capabilities,
  busy,
  shell,
  onRestored = () => {},
}) {
  const service = new BackupDestination({ store, github });
  const snapshots = new Snapshots({
    store,
    github,
    destination: service,
    capabilities,
    busy,
  });
  service.externalBusy = () => snapshots.active;
  service.snapshots = snapshots;
  handle("backup-destination-status", () => service.status());
  handle("backup-destination-defer", () => {
    const status = service.defer();
    emit();
    return status;
  });
  handle("backup-destination-prepare", (options) => service.prepare(options));
  handle("backup-destination-apply", async ({ token }) => {
    if (snapshots.active)
      throw Error("Wait for the backup operation to finish");
    const preview = service.review(token);
    const answer = await dialog.showMessageBox(window(), {
      type: "question",
      title: "Private backup repository",
      buttons: [
        "Cancel",
        preview.mode === "create"
          ? "Create private repository"
          : "Use private repository",
      ],
      defaultId: 0,
      cancelId: 0,
      message:
        preview.mode === "create"
          ? "Create " + preview.repository + " as a private repository?"
          : "Use " + preview.repository + " for backups?",
      detail:
        "The repository must be private and writable. Only destination details are saved on this PC. No Inferint files, conversations, models or credentials will be uploaded by this step.",
    });
    if (answer.response !== 1) return { cancelled: true };
    try {
      return await service.apply(token);
    } finally {
      emit();
    }
  });
  handle("backup-sources", () => snapshots.sources());
  handle("backup-preview", (options) => snapshots.prepareBackup(options));
  handle("backup-list", () => snapshots.list());
  handle("backup-restore-preview", (entry) => snapshots.prepareRestore(entry));
  const confirm = async (message, detail, label) =>
    (
      await dialog.showMessageBox(window(), {
        type: "question",
        title: "Private setup backup",
        buttons: ["Cancel", label],
        defaultId: 0,
        cancelId: 0,
        message,
        detail,
      })
    ).response === 1;
  handle("backup-upload", async ({ token }) => {
    const p = snapshots.review(token, "upload");
    if (
      !(await confirm(
        "Upload the reviewed setup to " + p.pin.destination.fullName + "?",
        "This uploads resource settings, the active master prompt, optional connection references and selected skill instructions as readable JSON in your private repository. It excludes credentials, conversations, files and model weights. GitHub access to this repository gives access to the selected text.",
        "Upload reviewed backup",
      ))
    )
      return { cancelled: true };
    try {
      return await snapshots.upload(token);
    } finally {
      emit();
    }
  });
  handle("backup-verify-pending", async () => {
    try {
      return await snapshots.verifyPending();
    } finally {
      emit();
    }
  });
  handle("backup-clear-pending", async () => {
    const pin = snapshots.pin();
    const pending = JSON.stringify(store.state.backupSnapshots?.pendingUpload);
    if (!snapshots.status().pendingUpload)
      throw Error("There is no pending upload for this repository");
    if (
      !(await confirm(
        "Clear the local unverified-upload warning?",
        "The snapshot might exist on GitHub. This removes only the local pending record; no remote file is deleted. Inspect GitHub before creating another backup.",
        "Clear local warning",
      ))
    )
      return { cancelled: true };
    snapshots.check(pin);
    if (pending !== JSON.stringify(store.state.backupSnapshots?.pendingUpload))
      throw Error("The pending upload changed. Review again.");
    const result = snapshots.clearPending();
    emit();
    return result;
  });
  handle("backup-restore", async ({ token }) => {
    const p = snapshots.review(token, "restore");
    if (
      !(await confirm(
        "Restore the reviewed setup: " + p.snapshot.name + "?",
        "Inferint must be idle. The reviewed resource safety policy and, when present, master prompt will be applied. A restored master prompt becomes a new version with local history retained. Connection references, generation presets and skills will be saved in a new folder for review. Servers are not launched, skills are not activated and credentials or permissions are not restored.",
        "Restore reviewed setup",
      ))
    )
      return { cancelled: true };
    try {
      const result = await snapshots.restore(token);
      onRestored();
      return result;
    } finally {
      emit();
    }
  });
  handle("backup-open-restored", async () => {
    if (!shell) throw Error("Opening recovered files is unavailable");
    const error = await shell.openPath(await snapshots.restoredFolder());
    if (error) throw Error("The recovered folder could not be opened");
    return { opened: true };
  });
  return service;
}
module.exports = { register };
