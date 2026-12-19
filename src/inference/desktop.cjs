"use strict";
const crypto = require("node:crypto"),
  { CompatibilityService } = require("./compatibility.cjs");
function createDesktop({
  store,
  core,
  keyFor,
  control,
  resources,
  context,
  getWeb,
  handle,
  busy,
  onUpdate,
  reviewAdapter,
  getLaunch = () => null,
}) {
  let service;
  const resolve = async ({ connectionId, model, target, signal }) => {
    signal.throwIfAborted();
    const c = connectionId
      ? store.state.connections.find((c) => c.id === connectionId)
      : store.state.connections.find(
          (c) =>
            ["localhost", "127.0.0.1", "[::1]"].includes(
              new URL(c.base).hostname,
            ) && c.models.some((m) => m.loaded === true),
        );
    if (
      !c ||
      !["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.base).hostname)
    )
      throw Error("Choose an already-loaded local reviewer model");
    model ??= c.models.find((m) => m.loaded === true)?.id;
    control.assertCanSend(c.base, model);
    const fresh = await core.inspect(c.base, keyFor(c)),
      m = fresh.models.find((m) => m.id === model);
    if (m?.loaded !== true)
      throw Error(
        "Reviewer must already be loaded; compatibility fitting never loads a reviewer",
      );
    if (
      c.base === target.base &&
      !target.compatibilityProfiles?.[model] &&
      target.kind === "openai-compatible"
    )
      throw Error(
        "Use a working local reviewer independent of the unverified target",
      );
    await preflight({ ...fresh, model }, { phase: "reviewer" });
    return { connection: { ...fresh, model }, key: keyFor(c) };
  };
  const preflight = async (c) => {
    if (busy())
      throw Error(
        "Wait for active inference, optimization or server settings work before checking compatibility",
      );
    control.assertCanSend(c.base, c.model);
    const r = await resources.evaluate({
      base: c.base,
      model: c.model,
      patch: {},
      fresh: true,
      manual: false,
    });
    if (r.constraints?.feasibility === "infeasible")
      throw Error("Resource policy blocks compatibility inference");
  };
  service = new CompatibilityService({
    store,
    inspect: core.inspect,
    reviewAdapter,
    getConnection: (id) => {
      const c = store.state.connections.find((c) => c.id === id);
      if (!c) throw Error("Connection not found");
      return c;
    },
    getKey: (c) =>
      keyFor(
        store.state.connections.find(
          (v) => v.id === c.id || v.base === c.base,
        ) || c,
      ),
    preflight,
    getEvidence: (c, model) => {
      const view = control.view(c.base, model),
        generation = control.generation(c.base, model) || {};
      return {
        control:
          view.observation?.online === false || view.observation?.stale
            ? { authorized: false, settings: [] }
            : view,
        generation: { ...generation, ...generation.nativeSettings?.values },
        launch: getLaunch(c),
      };
    },
    resolveReviewer: resolve,
    research: async ({ query, jobId, signal }) => {
      const web = getWeb();
      if (!web?.available())
        throw Error("Enable built-in web research before online fitting");
      if (jobId) {
        const details = await web.controls.client.call("webDetails", { jobId });
        if (details.chatId)
          throw Error(
            "Compatibility research must not read another conversation",
          );
        const sources = [];
        for (const source of details.sources
          .filter((s) => !s.unavailable && s.sourceType !== "search_preview")
          .slice(0, 4))
          sources.push(
            await web.call(
              "cap_web_read",
              { jobId, sourceId: source.id, maxCharacters: 3000 },
              { signal, context: { callId: crypto.randomUUID() } },
            ),
          );
        if (sources.length) return { status: "ok", jobId, sources };
      }
      return web.call(
        "cap_web_research",
        { query, pages: 2, mode: "quick", ...(jobId ? { jobId } : {}) },
        { signal, context: { callId: crypto.randomUUID() } },
      );
    },
    completeReviewer: async (reviewer, messages, { signal }) => {
      const c = reviewer.connection,
        measured = await context.measure(c, messages, [], {
          allowRemote: false,
        });
      if (!c.context || measured.tokens + 1536 > c.context)
        throw Error(
          "Loaded reviewer context is too small for the research packet",
        );
      return core.complete(c, reviewer.key, messages, {
        maxTokens: 1536,
        signal,
        generation: { temperature: 0 },
      });
    },
    onUpdate: () => {
      for (const c of store.state.connections)
        Object.assign(c, service.attach(c));
      onUpdate();
    },
  });
  core.configureCompatibility({
    options: (base) => {
      const c = store.state.connections.find((c) => c.base === base);
      return c
        ? { protocol: c.protocolHint || c.protocol, modelHint: c.modelListHint }
        : {};
    },
    decorate: (c) => service.attach(c),
  });
  for (const c of store.state.connections) Object.assign(c, service.attach(c));
  handle("runner-compatibility-status", (p) =>
    service.status(p.connectionId, p.model),
  );
  handle("runner-compatibility-run", (p) => service.run(p));
  handle("runner-compatibility-cancel", (p) => service.cancel(p.connectionId));
  handle("runner-compatibility-reset", (p) =>
    service.reset(p.connectionId, p.model),
  );
  handle("runner-settings-discover", (p) => service.refreshSettings(p));
  handle("runner-settings-catalog", (p) =>
    service.catalog(p.connectionId, p.model),
  );
  return service;
}
module.exports = { createDesktop };
