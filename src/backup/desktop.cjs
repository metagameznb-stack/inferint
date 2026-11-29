"use strict";
const { BackupDestination } = require("./destination.cjs");
function register({ store, github, handle, dialog, window, emit }) {
  const service = new BackupDestination({ store, github });
  handle("backup-destination-status", () => service.status());
  handle("backup-destination-defer", () => {
    const status = service.defer();
    emit();
    return status;
  });
  handle("backup-destination-prepare", (options) => service.prepare(options));
  handle("backup-destination-apply", async ({ token }) => {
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
  return service;
}
module.exports = { register };
