"use strict";
const S = require("../spec.cjs");
function register({
  memory,
  provider,
  handle,
  controls,
  qwen,
  dialog,
  window,
}) {
  const input = (p, keys = []) => S.exact(p, ["chatId", ...keys]);
  handle("project-memory-status", (p) => {
    input(p);
    return memory.status(p.chatId);
  });
  handle("project-memory-profiles", () => provider.profiles());
  handle("project-memory-configure", async (p) => {
    input(p, ["excludes", "profileId", "enabled"]);
    await controls.authorize("memory", "memory.local");
    const review = await memory.review(p.chatId, p);
    const answer = await dialog.showMessageBox(window(), {
      type: "question",
      buttons: ["Cancel", "Approve project memory"],
      defaultId: 0,
      cancelId: 0,
      message: review.enabled
        ? "Index this approved project and its current records?"
        : "Disable memory for this project worktree?",
      detail:
        "Project: " +
        review.projectId +
        "\nHost worktree: " +
        review.root +
        "\nExcluded paths: " +
        (review.excludes.join(", ") ||
          "Default protected/dependency/generated paths") +
        "\nEmbedding: " +
        (review.profile?.model || "Fresh keyword search only") +
        "\nUp to 128 files / 2 MiB of text / 768 chunks; encrypted, rebuildable vector cache. This approves incremental indexing within this scope. It does not execute project code or change notebook settings. Retrieved excerpts go to the selected inference server with the coding request.",
    });
    if (answer.response !== 1) return { cancelled: true };
    return memory.configure(p.chatId, review);
  });
  handle("project-memory-build", (p) => {
    input(p);
    return memory.build(p.chatId);
  });
  handle("project-memory-pause", (p) => {
    input(p);
    return memory.pause(p.chatId);
  });
  handle("project-memory-clear", (p) => {
    input(p);
    return memory.clear(p.chatId);
  });
  handle("project-memory-search", (p) => {
    input(p, ["query", "mode"]);
    return memory.search(p.chatId, { query: p.query, mode: p.mode });
  });
  handle("project-memory-runtime", async (p) => {
    input(p, ["compute"]);
    if (!["cpu", "gpu"].includes(p.compute))
      throw Error("Choose CPU or GPU explicitly");
    await memory.code.scope(p.chatId);
    await controls.authorize("memory", "memory.local");
    const previous = await qwen.status();
    if (previous.running && previous.compute !== p.compute)
      throw Error(
        "Stop the current embedding runtime before changing compute mode",
      );
    try {
      await controls.client.call("modelResourcesNeed", { owner: "memory" });
      await qwen.start(p.compute);
      const profile = await qwen.registerProfile(
        await provider.profiles(),
        (value) => controls.client.call("memoryEmbeddingProbe", value),
      );
      return { profile, runtime: await qwen.status() };
    } catch (e) {
      if (!previous.running) await qwen.stop();
      throw e;
    }
  });
}
module.exports = { register };
