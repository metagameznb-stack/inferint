"use strict";
// Planning has a separate, tool-free inference path. Applying a model proposal
// saves a draft; acceptance and workspace approval remain explicit user actions.
const { messages, parse } = require("./planner.cjs");
const { recover, json, repairMessages } = require("./proposal-recovery.cjs");
const { reference } = require("../chat/attachments.cjs");
function register({
  service,
  tasks,
  handle,
  prepare,
  complete,
  changed,
  coordinator,
  admitTask = null,
  save = null,
}) {
  const same = (chatId, id) => {
    if (service.chat(chatId).projectId !== id)
      throw Error("Select this project in the conversation first");
  };
  handle("project-list", () => service.summary());
  handle("project-read", (id) =>
    coordinator ? coordinator.view(id) : service.view(id),
  );
  handle("project-readiness", (id) => service.readiness(id));
  handle("project-use", (p) => service.use(p));
  handle("project-start", async ({ chatId, name, idea, requestId = null }) => {
    const c = service.chat(chatId),
      request = structuredClone(c.pendingCodingRequest);
    if (requestId && request?.id !== requestId)
      throw Error("The saved coding request changed");
    const checkSources = () => {
      if (!requestId) return;
      const chat = service.chat(chatId);
      const current = {
        text: request.text,
        attachments: (chat.composeAttachments || []).map((id) =>
          reference(chat.attachments?.find((a) => a.id === id) || {}),
        ),
      };
      if (
        JSON.stringify(current) !==
        JSON.stringify(request.input || { text: request.text, attachments: [] })
      )
        throw Error("Planning sources changed; review and send again");
    };
    checkSources();
    const text = requestId ? request.text : idea;
    let prepared;
    if (requestId && request.input) prepared = await prepare(chatId, request);
    checkSources();
    if (
      requestId &&
      request.input &&
      JSON.stringify(prepared?.input) !== JSON.stringify(request.input)
    )
      throw Error("Prepare the original planning sources before continuing");
    if (
      requestId &&
      service.chat(chatId).pendingCodingRequest?.id !== requestId
    )
      throw Error("The saved coding request changed during source preparation");
    return service.create({ chatId, name, idea: text, prepared, requestId });
  });
  handle("project-save", (p) => service.save(p));
  handle("project-accept", (p) => service.accept(p));
  handle("project-apply-proposal", (p) => service.apply(p));
  handle("project-restore", (p) => service.restore(p));
  handle("project-cancel", (id) => service.cancel(id));
  handle("project-brainstorm", async (p) => {
    same(p.chatId, p.projectId);
    await service.brainstorm(p, async (project, signal, feedback) =>
      parse(await complete(p.chatId, repairMessages(messages(project), feedback), signal)),
    );
    return service.view(p.projectId);
  });
  handle("project-task", async (p) => {
    const chat = tasks.chat(p.chatId),
      before = chat.taskRecord,
      history = chat.taskHistory;
    const project = chat.projectId ? service.get(chat.projectId) : null,
      bindings = project ? project.bindings.length : 0,
      revision = project ? project.revision : 0;
    const result = service.makeTask(p, tasks);
    if (admitTask) {
      try {
        await admitTask(chat, chat.taskRecord, "project");
      } catch (e) {
        // Acknowledgement must not precede durable admission: undo the local commit.
        if (project) {
          project.bindings.length = bindings;
          project.revision = revision;
          service.write(project);
        }
        chat.taskRecord = before;
        if (history) chat.taskHistory = history;
        else delete chat.taskHistory;
        if (save) save();
        throw e;
      }
    }
    changed();
    return result;
  });
  if (coordinator) {
    handle("project-plan-propose", async (p) => {
      same(p.chatId, p.projectId);
      const project = service.get(p.projectId);
      service.ensureIdle(project);
      if (
        project.revision !== p.expectedRevision ||
        !require("./spec.cjs").accepted(project)
      )
        throw Error(
          "Accept and refresh the current spec before planning milestones",
        );
      const text = require("./spec.cjs").str(
          p.text || "Propose small resumable tasks with reviewable milestones.",
          8000,
          "planning request",
        ),
        controller = new AbortController();
      service.jobs.set(project.id, controller);
      changed();
      try {
        const plan = require("./plan.cjs");
        const repaired = await recover({
          signal: controller.signal,
          guard: () => {
            if (service.get(project.id).revision !== p.expectedRevision)
              throw Error("Project changed during milestone planning; response was not applied");
          },
          request: async (feedback) => json(await complete(p.chatId, repairMessages(plan.messages(project, text), feedback), controller.signal)),
          validate: (definition) => plan.normalize(definition, project.spec),
        });
        service.jobs.delete(project.id);
        coordinator.save({
          projectId: project.id,
          expectedRevision: p.expectedRevision,
          definition: repaired.value,
        });
        return coordinator.view(project.id);
      } finally {
        service.jobs.delete(project.id);
        changed();
      }
    });
    handle("project-plan-accept", (p) => coordinator.accept(p));
    handle("project-run", (p) => {
      coordinator.run(p).catch(() => {});
      return { started: true };
    });
    handle("project-pause", (p) => coordinator.pause(p));
    handle("project-stop", (p) => coordinator.stopNow(p));
    handle("project-source-review", (p) => coordinator.sourceReview(p));
    handle("project-step-complete", (p) => coordinator.completeManual(p));
  }
  return {
    close: () => {
      service.close();
      coordinator?.close();
    },
  };
}
module.exports = { register };
