"use strict";
const D = require("./definition.cjs"),
  { Automations } = require("./service.cjs");
function register({
  store,
  controls,
  handle,
  dialog,
  window,
  emit,
  host,
  complete,
  busy,
  remote,
  authorize = () => {},
  background,
  deliverReport = null,
}) {
  const service = new Automations({
      rpc: (m, p) => controls.client.call(m, p),
      inspect: host.inspect,
      execute: host.execute,
      busy,
      onChange: emit,
      background,
      deliverReport,
    }),
    creator = () => (remote() ? "portal" : "desktop");
  handle("automations-status", () => service.refresh());
  handle("automations-options", (p) => host.options(p.chatId));
  handle("automations-propose", async (p) => {
    D.exact(p, ["text", "chatId", "timeZone"]);
    if (
      typeof p.text !== "string" ||
      p.text.length > 8000 ||
      !p.text.trim() ||
      (p.chatId !== null && !D.uuid(p.chatId))
    )
      throw Error("Describe a task and select a conversation");
    const timeZone = require("./schedule.cjs").zone(p.timeZone),
      env = { now: Date.now(), timeZone, chatId: p.chatId },
      quick = D.quick(p.text, env);
    if (quick) return quick;
    if (service.planning || busy())
      throw Error("Wait for active work before drafting a schedule");
    service.planning = true;
    emit();
    try {
      return await D.draft(p.text, env, complete, AbortSignal.timeout(120000));
    } finally {
      service.planning = false;
      emit();
    }
  });
  handle("automations-preview", (p) => service.preview(p));
  handle("automations-create", (p) =>
    service.commit(
      p.token,
      async (review) =>
        (
          await dialog.showMessageBox(window(), {
            type: "question",
            title: "Approve this automation?",
            message: review.definition.title,
            detail: JSON.stringify(
              {
                task: review.definition,
                sources: review.binding.review,
                next: review.occurrences,
                notices: review.notices,
              },
              null,
              2,
            ),
            buttons: ["Cancel", "Approve schedule"],
            defaultId: 0,
            cancelId: 0,
          })
        ).response === 1,
      creator(),
      authorize,
    ),
  );
  // P3 slice 7 (benchmark research feed): compose the pre-made recurring research
  // template from live platform facts + the connection for this base/model, then
  // preview it through the SAME custody path as any automation (validate -> binding
  // -> token -> approve dialog). Advisory research only; the template prompt states
  // it must not drive autonomous staging or restarts.
  handle("automations-benchmark-research-preview", async (p) => {
    const BR = require("../optimization/benchmark-research.cjs");
    const facts = await new (require("../platform.cjs").PlatformAdapter)().inventory();
    const connection =
      store.state.connections.find((c) => c.base === p?.base) || {};
    const definition = BR.composeBenchmarkResearch({
      platformFacts: facts,
      connection: { ...connection, model: p?.model },
      sourceChatId: p?.chatId,
    });
    return service.preview({ definition });
  });
  for (const [action, operation] of [
    ["automations-pause", "pause"],
    ["automations-remove", "remove"],
    ["automations-run", "request"],
  ])
    handle(action, (p) => service.change({ ...p, action: operation }));
  handle("automations-cancel", (p) => service.cancel(p.runId));
  handle("automations-detail", async (p) => ({
    job: await controls.client.call("automationJob", { id: p.id }),
    history: await controls.client.call("automationHistory", { id: p.id }),
  }));
  handle("automations-inbox", (p) =>
    controls.client.call("automationInbox", p),
  );
  handle("automations-output", (p) =>
    controls.client.call("automationOutput", p),
  );
  handle("automations-read", async (p) => {
    const result = await controls.client.call("automationRead", p);
    await service.refresh();
    return result;
  });
  return service;
}
module.exports = { register };
