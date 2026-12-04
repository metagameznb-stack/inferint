"use strict";
// Check plans select already-approved recipes. They cannot add commands or grant
// execution authority. Extra verifier pins are reviewed with this definition.
const S = require("../spec.cjs"),
  P = require("../plan.cjs"),
  crypto = require("node:crypto"),
  os = require("node:os");
const digest = (v) =>
  crypto
    .createHash("sha256")
    .update(typeof v === "string" ? v : JSON.stringify(v ?? null))
    .digest("hex");
const platform = () => ({
  os: process.platform,
  arch: process.arch,
  release: os.release(),
});
function normalize(input, p, config) {
  S.exact(input, ["checks"]);
  if (
    !Array.isArray(input.checks) ||
    !input.checks.length ||
    input.checks.length > 16
  )
    throw Error("Define 1–16 project checks");
  const items = p.plan ? P.items(p.plan.definition) : [],
    knownRequirements = p.spec.requirements.map((r) => r.id);
  const checks = input.checks.map((c, i) => {
    S.exact(c, [
      "id",
      "name",
      "kind",
      "method",
      "command",
      "requirementIds",
      "taskIds",
      "milestoneId",
      "reviewer",
      "demonstration",
      "http",
    ]);
    const id = "C" + String(i + 1).padStart(3, "0");
    if (c.id && c.id !== id) throw Error("Check IDs follow display order");
    if (
      !["focused", "regression", "smoke"].includes(c.kind) ||
      !["command", "http", "manual"].includes(c.method)
    )
      throw Error(
        "Choose focused, regression or smoke checks and a supported method",
      );
    if (c.kind === "smoke" && c.method === "command")
      throw Error(
        "Smoke checks need a real HTTP launch/use or a named manual workflow demonstration",
      );
    const requirementIds = c.requirementIds || [],
      taskIds = c.taskIds || [],
      milestoneId = c.milestoneId || null;
    if (
      !Array.isArray(requirementIds) ||
      !requirementIds.length ||
      new Set(requirementIds).size !== requirementIds.length ||
      requirementIds.some((id) => !knownRequirements.includes(id))
    )
      throw Error("Link every check to current requirements");
    if (
      !Array.isArray(taskIds) ||
      new Set(taskIds).size !== taskIds.length ||
      taskIds.some((id) => !items.some((t) => t.id === id))
    )
      throw Error("Check task scope is invalid");
    if (
      milestoneId &&
      !p.plan?.definition.milestones.some((m) => m.id === milestoneId)
    )
      throw Error("Check milestone scope is invalid");
    if (c.kind === "regression" && taskIds.length)
      throw Error("Regression checks gate milestones, not individual task IDs");
    const name = S.str(c.name, 160, "check name"),
      demonstration = S.str(
        c.demonstration || "",
        1000,
        "workflow demonstration",
      ),
      reviewer = S.str(c.reviewer || "", 160, "reviewer");
    if (!name) throw Error("Name each check");
    let command = null,
      http = null;
    if (c.method === "manual") {
      if (!reviewer || !demonstration)
        throw Error(
          "Manual checks need a named reviewer and observable demonstration",
        );
      for (const id of requirementIds) {
        const r = p.spec.requirements.find((r) => r.id === id);
        if (
          c.kind === "focused" &&
          r.method === "manual" &&
          reviewer !== r.reviewer
        )
          throw Error(
            "Use the requirement’s named reviewer for its manual focused check",
          );
      }
    } else {
      command = c.command;
      const recipe = config.commands.find((r) => r.name === command);
      if (!recipe) throw Error("Select an already-approved command recipe");
      if (c.method === "http") {
        if (
          config.execution?.isolation === "appcontainer" ||
          config.execution?.network === "deny"
        )
          throw Error(
            "Use a named manual smoke demonstration for network-denied/AppContainer recipes",
          );
        if (c.kind !== "smoke" || !demonstration || !c.http)
          throw Error("HTTP smoke checks must describe the workflow exercised");
        S.exact(c.http, ["port", "path", "status", "contains"]);
        const h = c.http;
        if (
          !Number.isInteger(h.port) ||
          h.port < 1024 ||
          h.port > 65535 ||
          typeof h.path !== "string" ||
          !/^\/[a-zA-Z0-9_./?=&%-]*$/.test(h.path) ||
          h.path.startsWith("//") ||
          h.path.length > 500 ||
          !Number.isInteger(h.status) ||
          h.status < 200 ||
          h.status > 299 ||
          typeof h.contains !== "string" ||
          !h.contains.trim() ||
          h.contains.length > 1000 ||
          recipe.timeoutMs > 60000
        )
          throw Error(
            "HTTP smoke needs a literal loopback port, path, expected successful status/body and a recipe bounded to 60 seconds",
          );
        http = {
          port: h.port,
          path: h.path,
          status: h.status,
          contains: h.contains,
        };
      }
    }
    return {
      id,
      name,
      kind: c.kind,
      method: c.method,
      command,
      requirementIds,
      taskIds,
      milestoneId,
      reviewer,
      demonstration,
      http,
    };
  });
  const serverRecipes = new Set(checks.filter((c) => c.method === "http").map((c) => c.command));
  if (checks.some((c) => c.method === "command" && serverRecipes.has(c.command)) ||
      (config.verifications || []).some((v) => serverRecipes.has(v.command)))
    throw Error("HTTP smoke launch recipes cannot also be ordinary verification commands. Bind acceptance criteria to focused check recipes instead.");
  for (const r of p.spec.requirements) {
    if (
      r.method === "manual" &&
      !checks.some(
        (c) =>
          c.kind === "focused" &&
          c.method === "manual" &&
          c.requirementIds.includes(r.id) &&
          c.reviewer === r.reviewer,
      )
    )
      throw Error(
        "Manual requirements need the named reviewer's focused demonstration",
      );
    if (
      !checks.some(
        (c) => c.kind === "focused" && c.requirementIds.includes(r.id),
      )
    )
      throw Error("Every requirement needs a focused check");
    if (
      r.method === "automated" &&
      !checks.some(
        (c) =>
          c.kind === "focused" &&
          c.method !== "manual" &&
          c.requirementIds.includes(r.id),
      )
    )
      throw Error("Automated requirements need an automated focused check");
  }
  for (const item of items)
    for (const id of item.requirementIds)
      if (
        !checks.some(
          (c) =>
            c.kind === "focused" &&
            c.requirementIds.includes(id) &&
            (!c.taskIds.length || c.taskIds.includes(item.id)),
        )
      )
        throw Error(
          "Each task's requirements need focused checks within its scope",
        );
  const milestones = p.plan?.definition.milestones || [{ id: null }];
  for (const m of milestones)
    if (
      !checks.some(
        (c) =>
          c.kind === "regression" && (!c.milestoneId || c.milestoneId === m.id),
      )
    )
      throw Error("Each milestone needs a regression gate");
  if (!checks.some((c) => c.kind === "smoke"))
    throw Error(
      "Declare a smoke check; genuinely inapplicable work needs an explicit reviewed waiver",
    );
  return { checks };
}
function taskChecks(p, chat, definition) {
  const item =
    p.plan &&
    P.items(p.plan.definition).find(
      (t) => t.id === chat.taskRecord?.projectStep?.itemId,
    );
  if (!item) return definition.checks;
  const milestone = p.plan.definition.milestones.find(
      (m) => m.id === item.milestoneId,
    ),
    last = milestone.tasks.every(
      (t) => t.id === item.id || p.plan.progress[t.id]?.status === "done",
    );
  return definition.checks.filter((c) =>
    c.kind === "focused"
      ? (!c.taskIds.length || c.taskIds.includes(item.id)) &&
        c.requirementIds.some((id) => item.requirementIds.includes(id))
      : last && (!c.milestoneId || c.milestoneId === item.milestoneId),
  );
}
module.exports = { normalize, taskChecks, digest, platform };
