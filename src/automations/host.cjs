"use strict";
// Reports get a dedicated conversation and an exact native-read/skill subset.
// Checks reuse the already approved host-managed check ledger and worker.
const crypto = require("node:crypto"),
  D = require("./definition.cjs");
function create({
  store,
  controls,
  primary,
  availableTools,
  skills,
  checks,
  send,
  toolRevision,
}) {
  const rpc = (method, p) => controls.client.call(method, p),
    source = (id) => {
      const c = store.state.chats.find((c) => c.id === id);
      if (!c) throw Error("Source conversation is unavailable");
      return c;
    };
  function readTools() {
    return [
      ...new Map(
        [
          ...availableTools(),
          ...(!controls.snapshot.managed.disabled.includes("memory")
            ? [require("../memory/recall.cjs").TOOL]
            : []),
        ]
          .filter(
            (t) =>
              /^cap_(?:memory|recall|web)_/.test(t.function.name) ||
              skills.has(t.function.name),
          )
          .map((t) => [t.function.name, t]),
      ).values(),
    ];
  }
  async function inspect(definition) {
    const d = D.validate(definition);
    if (!controls.snapshot.available)
      throw Error("Protected runtime is unavailable");
    if (d.kind === "reminder") {
      const value = { kind: "reminder" };
      return {
        value,
        hash: D.hash(value),
        review: { tools: [], destination: "Automations inbox" },
      };
    }
    const c = source(d.sourceChatId),
      value = {
        kind: d.kind,
        sourceChatId: c.id,
        environment: controls.snapshot.managed,
      };
    let review;
    // UA-A01: durable tasks use the same inspected model/tool/recall scope as
    // reports; the binding value keeps kind 'task' so the runtime routes the
    // fire through the canonical task path.
    if (d.kind === "report" || d.kind === "task") {
      const model = primary();
      if (!model?.selection)
        throw Error("Select the primary model on desktop first");
      const selected = d.tools.map((n) => {
        const t = readTools().find((t) => t.function.name === n);
        if (!t) throw Error("An approved read tool is unavailable: " + n);
        return {
          name: n,
          hash: D.hash([t, skills.has(n) ? toolRevision(n) : null]),
        };
      });
      const spaces = (await rpc("memorySelected", { chatId: c.id })).spaceIds,
        recallIds = [...new Set([c.id, ...(c.recall?.chatIds || [])])];
      if (recallIds.length > 20)
        throw Error(
          "Select at most 19 earlier conversations before scheduling source-chat recall",
        );
      if (c.workflowSelection) skills.instructions(c.id);
      Object.assign(value, {
        model,
        tools: selected,
        memorySpaces: spaces,
        recall: { chatIds: recallIds, profile: c.recall?.profile || null },
        workflow: c.workflowSelection || null,
        features: Object.fromEntries(
          ["memory", "web"]
            .filter((f) => d.tools.some((n) => n.startsWith("cap_" + f + "_")))
            .map((f) => [f, controls.feature(f)?.revision || null]),
        ),
      });
      review = {
        source: c.title,
        model: model.selection,
        tools: selected.map((t) => t.name),
        memorySpaces: spaces.length,
        recallConversations: recallIds.length,
        workflow: c.workflowSelection || null,
        destination: "Dedicated result conversation and Automations inbox",
      };
    } else {
      const context = await checks.context(c.id),
        plan = checks.checkPlan(checks.load(context.p.id), context),
        selected = plan.definition.checks.filter(
          (x) =>
            x.method !== "manual" &&
            (!d.checkIds.length || d.checkIds.includes(x.id)),
        );
      if (
        !selected.length ||
        d.checkIds.some((id) => !selected.some((x) => x.id === id))
      )
        throw Error(
          "Choose existing automated project checks; manual attestations cannot be scheduled",
        );
      const ledger = checks.load(context.p.id);
      if (ledger.pending)
        throw Error("Reconcile the uncertain project check first");
      Object.assign(value, {
        projectId: context.p.id,
        taskId: c.taskRecord.id,
        identity: context.identity,
        planHash: plan.hash,
        checkIds: selected.map((x) => x.id),
        recipes: plan.recipes,
      });
      review = {
        source: c.title,
        projectId: context.p.id,
        workspace: context.root,
        checks: selected,
        recipes: plan.recipes,
        notice:
          "These approved recipes execute the current workspace code. No model chooses or edits commands. Manual checks remain pending.",
        destination: "Project check ledger and Automations inbox",
      };
    }
    return { value, hash: D.hash(value), review };
  }
  async function options(chatId) {
    const c = source(chatId);
    let project = { available: false };
    try {
      const context = await checks.context(c.id),
        p = checks.checkPlan(checks.load(context.p.id), context);
      project = {
        available: true,
        checks: p.definition.checks
          .filter((c) => c.method !== "manual")
          .map((c) => ({
            id: c.id,
            name: c.name,
            method: c.method,
            command: c.command,
          })),
      };
    } catch (e) {
      project.reason = e.message;
    }
    return {
      tools: readTools().map((t) => ({
        name: t.function.name,
        description: t.function.description,
      })),
      project,
    };
  }
  async function execute(fire, { signal, check, config, setChat }) {
    await check();
    const d = fire.definition;
    if (d.kind === "check") {
      const context = await checks.context(d.sourceChatId),
        plan = checks.checkPlan(checks.load(context.p.id), context),
        selected = plan.definition.checks.filter((c) =>
          fire.binding.value.checkIds.includes(c.id),
        );
      await check();
      const run = await checks.run(d.sourceChatId, "scheduled", {
        signal,
        selected,
      });
      const uncertain = !!checks.load(context.p.id).pending;
      return {
        state: uncertain
          ? "needs_input"
          : run.state === "passed"
            ? "completed"
            : run.state === "failed"
              ? "failed"
              : "needs_input",
        text: JSON.stringify(
          {
            projectId: context.p.id,
            runId: run.id,
            state: run.state,
            reason: run.reason,
            checks: run.results.map((r) => ({
              id: r.checkId,
              state: r.state,
              reason: r.reason,
              exitCode: r.exitCode,
            })),
            manualChecks: "Not executed or attested by automation",
          },
          null,
          2,
        ),
      };
    }
    const v = fire.binding.value,
      c = store.newChat(
        v.model.selection.connectionId,
        v.model.selection.model,
      );
    c.title = "Scheduled: " + d.title;
    c.automationRun = { id: fire.id, jobId: fire.jobId };
    c.workflowSelection = v.workflow || undefined;
    c.recall = { schema: "inferint.recall/1", ...v.recall, revision: 1 };
    c.toolDiscovery = false;
    store.save();
    await setChat(c.id);
    if (v.memorySpaces.length)
      await rpc("memorySelect", { chatId: c.id, spaceIds: v.memorySpaces });
    await check();
    await send(c.id, d.prompt, {
      signal,
      automation: config,
      trackTask: false,
      propagateErrors: true,
      requestToken: crypto.randomUUID(),
    });
    if (c.webWait)
      return {
        state: "needs_input",
        text: "Research needs browser assistance. Open the result conversation and Web research to inspect the blocked page and saved sources. Review the automation before starting another scheduled run; this run cannot silently acquire ordinary chat permissions.",
      };
    const answer = [...c.messages]
      .reverse()
      .find(
        (m) =>
          m.role === "assistant" &&
          m.status === "complete" &&
          !m.groundingDraft,
      );
    if (!answer) throw Error("Scheduled report has no complete response");
    return {
      state: "completed",
      text: answer.content,
      truncated: answer.content.length > 8000,
    };
  }
  async function guardScopes(chatId, binding) {
    const c = source(chatId),
      v = binding.value;
    if (
      c.connectionId !== v.model.selection.connectionId ||
      c.model !== v.model.selection.model ||
      D.hash(c.workflowSelection || null) !== D.hash(v.workflow) ||
      D.hash({
        chatIds: c.recall?.chatIds,
        profile: c.recall?.profile || null,
      }) !== D.hash(v.recall)
    )
      throw Error("Scheduled result conversation scope changed");
    const selected = (await rpc("memorySelected", { chatId })).spaceIds;
    if (D.hash(selected) !== D.hash(v.memorySpaces))
      throw Error("Scheduled memory scope changed");
  }
  return { inspect, execute, options, readTools, guardScopes };
}
module.exports = { create };
