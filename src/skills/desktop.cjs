"use strict";
// One workflow UI/API over the existing registry. Imports never execute files;
// AI output remains an inactive, independently scanned version.
function register({
  store,
  skills,
  recall,
  handle,
  dialog,
  window,
  emit,
  generate,
  busy,
  canFetch,
  route,
}) {
  let job = null,
    progress = null;
  const work = async (fn, { network = false, model = false } = {}) => {
    if (job) throw Error("Finish or cancel the current workflow operation");
    if (network && !canFetch())
      throw Error("Remote source access is disabled by environment policy");
    if (model && busy())
      throw Error(
        "Active inference has priority; wait before building a workflow",
      );
    const controller = new AbortController();
    const identity = route();
    job = controller;
    progress = { stage: "starting" };
    emit();
    try {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(model ? 600000 : 90000),
      ]);
      const assertCurrent = () => {
        signal.throwIfAborted();
        if (identity !== route())
          throw Error("Primary model changed during skill creation");
        if (network && !canFetch())
          throw Error("Remote source access was revoked");
        if (model && busy())
          throw Error(
            "Interactive work has priority; retry skill drafting when idle",
          );
      };
      return await fn(signal, assertCurrent);
    } finally {
      job = null;
      progress = null;
      emit();
    }
  };
  const onProgress = (value) => {
    progress = value;
    emit();
  };
  handle("skills-list", () => skills.list());
  handle("skills-template", () => {
    const value = skills.createTemplate();
    emit();
    return value;
  });
  handle("skills-draft-url", (p) =>
    work(
      (signal, assertCurrent) =>
        skills.draftURL(p, generate, { signal, assertCurrent, onProgress }),
      { network: true, model: true },
    ),
  );
  handle("skills-inspect", (p) =>
    work(
      (signal, assertCurrent) =>
        skills.inspectSource(p, { signal, assertCurrent, onProgress }),
      { network: true },
    ),
  );
  handle("skills-import-url", (p) =>
    work(
      (signal, assertCurrent) =>
        skills.importURL(p, { signal, assertCurrent, onProgress }),
      { network: true },
    ),
  );
  handle("skills-import-text", (p) => {
    const result = skills.importText(p.text);
    emit();
    return result;
  });
  handle("skills-import-folder", async () => {
    const chosen = await dialog.showOpenDialog(window(), {
      title: "Inspect a skill folder without running it",
      properties: ["openDirectory"],
    });
    if (chosen.canceled) return { cancelled: true };
    const value = skills.importDirectory(chosen.filePaths[0]);
    emit();
    return value;
  });
  handle("skills-select", (p) => {
    if (busy()) throw Error("Wait for active work before selecting a workflow");
    const result = skills.select(p);
    emit();
    return result;
  });
  handle("skills-detail", (p) => skills.detail(p.id));
  handle("skills-save", (p) => {
    const value = skills.save(p);
    emit();
    return value;
  });
  handle("skills-build", (p) =>
    work(
      (signal, assertCurrent) =>
        skills.build(p, generate, { signal, assertCurrent }),
      { model: true },
    ),
  );
  handle("skills-from-task", (p) => {
    const value = skills.taskSource(p.chatId);
    emit();
    return value;
  });
  handle("skills-cancel", () => {
    job?.abort(Error("Workflow operation cancelled"));
    return { cancelled: true };
  });
  handle("skills-export", async (p) => {
    const destination = await dialog.showSaveDialog(window(), {
      title: "Export instruction-only workflow",
      defaultPath: "workflow.zip",
      filters: [{ name: "Workflow archive", extensions: ["zip"] }],
    });
    if (destination.canceled) return { cancelled: true };
    return skills.export(p.id, p.version, destination.filePath);
  });
  handle("recall-profiles", async () => {
    try {
      return await recall.provider.profiles();
    } catch (e) {
      // Keyword recall does not require enabling the separate embedding feature.
      if (e.message === "disabled_by_user") return [];
      throw e;
    }
  });
  handle("recall-configure", async (p) => {
    const value = await recall.configure(p);
    emit();
    return value;
  });
  handle("recall-search", (p) => recall.search(p.chatId, { query: p.query }));
  handle("recall-build", (p) =>
    work((signal) => recall.build(p.chatId, signal)),
  );
  handle("recall-clear", (p) => recall.clear(p.chatId));
  handle("workflow-learning", (p) => {
    const chat = recall.chat(p.chatId);
    if (typeof p.enabled !== "boolean" || busy())
      throw Error("Choose learning while inference is idle");
    const old = chat.workflowLearning;
    chat.workflowLearning = p.enabled
      ? { enabled: true, route: route(), at: new Date().toISOString() }
      : null;
    try {
      store.save();
    } catch (e) {
      chat.workflowLearning = old;
      throw e;
    }
    emit();
    return { enabled: p.enabled };
  });
  return {
    status: () => ({ busy: !!job, progress }),
    async completed(chatId) {
      const chat = store.state.chats.find((c) => c.id === chatId),
        task = chat?.taskRecord;
      if (
        !chat?.workflowLearning?.enabled ||
        chat.workflowLearning.route !== route() ||
        busy() ||
        job ||
        task?.status !== "complete"
      )
        return;
      store.state.workflowSuggestions ||= {};
      if (store.state.workflowSuggestions[task.id]) return;
      store.state.workflowSuggestions[task.id] = { state: "preparing", chatId };
      store.save();
      try {
        const source = skills.taskSource(chatId),
          value = await work(
            (signal, assertCurrent) =>
              skills.build(
                {
                  id: source.id,
                  purpose:
                    "Create a reusable workflow for this verified task, with its actual checks and limitations.",
                },
                generate,
                { signal, assertCurrent },
              ),
            { model: true },
          );
        store.state.workflowSuggestions[task.id] = {
          state: "draft",
          chatId,
          skillId: value.id,
          version: value.version,
        };
      } catch (e) {
        store.state.workflowSuggestions[task.id] = {
          state: "review",
          chatId,
          message: String(e.message).slice(0, 500),
        };
      } finally {
        store.save();
        emit();
      }
    },
    close: () => job?.abort(Error("Inferint is closing")),
  };
}
module.exports = { register };
