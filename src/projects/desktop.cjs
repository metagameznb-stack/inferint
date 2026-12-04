"use strict";
// Planning has a separate, tool-free inference path. Applying a model proposal
// saves a draft; acceptance and workspace approval remain explicit user actions.
const { messages, parse } = require("./planner.cjs");
const { reference } = require("../chat/attachments.cjs");
function register({ service, tasks, handle, prepare, complete, changed }) {
  const same = (chatId, id) => {
    if (service.chat(chatId).projectId !== id)
      throw Error("Select this project in the conversation first");
  };
  handle("project-list", () => service.summary());
  handle("project-read", (id) => service.view(id));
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
    await service.brainstorm(p, async (project, signal) =>
      parse(await complete(p.chatId, messages(project), signal)),
    );
    return service.view(p.projectId);
  });
  handle("project-task", (p) => {
    const result = service.makeTask(p, tasks);
    changed();
    return result;
  });
  return { close: () => service.close() };
}
module.exports = { register };
