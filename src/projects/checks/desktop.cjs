"use strict";
// Only the owner-facing controls can approve plans, attest, waive or reconcile.
// None of these mutations is a model tool. Remote full chat uses the same dialog.
const S = require("../spec.cjs");
function register({ checks, handle, dialog, window, shell }) {
  const exact = (p, keys = []) => S.exact(p, ["chatId", ...keys]);
  const confirm = async (message, detail, button) =>
    (
      await dialog.showMessageBox(window(), {
        type: "question",
        title: "Project check evidence",
        buttons: ["Cancel", button],
        cancelId: 0,
        defaultId: 0,
        message,
        detail,
      })
    ).response === 1;
  handle("project-evidence-view", (p) => {
    exact(p);
    return checks.view(p.chatId);
  });
  handle("project-evidence-artifact", async (p) => {
    exact(p, ["runId", "checkId", "kind"]);
    const { chatId, ...input } = p;
    const file = checks.artifact(chatId, input);
    await shell.openPath(file);
    return { opened: true };
  });
  handle("project-evidence-configure", async (p) => {
    exact(p, ["definition"]);
    const review = await checks.review(p.chatId, p.definition);
    if (
      !(await confirm(
        "Approve this project's baseline and completion checks?",
        JSON.stringify(
          {
            root: review.root,
            definition: review.definition,
            recipes: review.recipes,
            verifierFiles: review.pins.files,
          },
          null,
          2,
        ) +
          "\nThese existing command recipes can execute project code under the approved workspace policy. Automatic baseline runs before coding. Failed baseline results require review; they never count as a final pass. Smoke checks must launch/use the actual workflow. Manual checks need the named reviewer. No command runs during this approval.",
        "Approve checks",
      ))
    )
      return { cancelled: true };
    return checks.configure(p.chatId, review);
  });
  handle("project-evidence-run", (p) => {
    exact(p, ["phase"]);
    return checks.start(p.chatId, p.phase);
  });
  handle("project-evidence-stop", (p) => {
    exact(p);
    return checks.stop(p.chatId);
  });
  handle("project-evidence-attest", async (p) => {
    exact(p, [
      "revision",
      "checkId",
      "phase",
      "outcome",
      "reviewer",
      "note",
      "waiver",
    ]);
    const { chatId, ...input } = p;
    const source = await checks.context(chatId);
    if (
      !(await confirm(
        input.waiver
          ? "Explicitly waive this check for the reviewed source?"
          : "Record your observed manual demonstration?",
        JSON.stringify(
          { ...input, sourceHash: source.hash, identity: source.identity },
          null,
          2,
        ) +
          "\nA waiver remains visible and is never labelled as a tested pass. This is an owner attestation with a declared reviewer, not independent identity verification.",
        input.waiver ? "Record waiver" : "Record observation",
      ))
    )
      return { cancelled: true };
    return checks.attest(chatId, input, source);
  });
  handle("project-evidence-baseline-review", async (p) => {
    exact(p, ["revision", "runId", "note"]);
    if (
      !(await confirm(
        "Keep the observed failures as the pre-existing baseline?",
        p.note +
          "\nThis permits implementation to start. It does not pass or waive final checks.",
        "Acknowledge baseline failures",
      ))
    )
      return { cancelled: true };
    const { chatId, ...input } = p;
    return checks.acknowledgeBaseline(chatId, input);
  });
  handle("project-evidence-reconcile", async (p) => {
    exact(p, ["revision", "outcome", "note"]);
    if (
      !(await confirm(
        "Record the inspected outcome of the interrupted check?",
        JSON.stringify(p, null, 2) +
          "\nThis records your inspection only: no command is replayed and no check becomes passed.",
        "Record inspected outcome",
      ))
    )
      return { cancelled: true };
    const { chatId, ...input } = p;
    return checks.reconcile(chatId, input);
  });
  handle("project-evidence-publish", (p) => {
    exact(p);
    return checks.publish(p.chatId);
  });
  handle("project-blocker-answer", async (p) => {
    exact(p, ["projectRevision", "blockerId", "taskId", "answer", "amendSpec"]);
    if (
      !(await confirm(
        p.amendSpec
          ? "Save this answer as a draft spec amendment?"
          : "Save this project blocker decision?",
        p.answer +
          "\nNo task starts and no permissions, commands or budgets change. A spec amendment retains earlier history and requires acceptance again.",
        "Save decision",
      ))
    )
      return { cancelled: true };
    const { chatId, ...input } = p;
    return checks.answer(chatId, input);
  });
}
module.exports = { register };
