"use strict";
// An accepted graph is data, never an execution permission. Dependencies point
// backward in the reviewed display order, making both eligibility and stops clear.
const S = require("./spec.cjs");
function normalize(input, spec) {
  S.exact(input, ["milestones"]);
  if (
    !Array.isArray(input.milestones) ||
    !input.milestones.length ||
    input.milestones.length > 8
  )
    throw Error("Use 1–8 milestones");
  const known = new Set(),
    covered = new Set();
  let taskNumber = 0;
  const milestones = input.milestones.map((m, i) => {
    S.exact(m, ["id", "title", "outcome", "tasks"]);
    const id = "M" + String(i + 1).padStart(3, "0");
    if (m.id && m.id !== id)
      throw Error("Milestone IDs must follow display order");
    if (!Array.isArray(m.tasks) || !m.tasks.length)
      throw Error("Every milestone needs tasks");
    const tasks = m.tasks.map((t) => {
      S.exact(t, ["id", "title", "requirementIds", "dependsOn", "steps"]);
      const id = "T" + String(++taskNumber).padStart(3, "0");
      if (taskNumber > 24 || (t.id && t.id !== id))
        throw Error("Use at most 24 ordered tasks");
      if (
        !Array.isArray(t.requirementIds) ||
        !t.requirementIds.length ||
        new Set(t.requirementIds).size !== t.requirementIds.length ||
        t.requirementIds.some((r) => !spec.requirements.some((v) => v.id === r))
      )
        throw Error("Link every task to existing requirements");
      if (
        !Array.isArray(t.dependsOn) ||
        new Set(t.dependsOn).size !== t.dependsOn.length ||
        t.dependsOn.some((d) => !known.has(d))
      )
        throw Error(
          "Dependencies must refer to earlier tasks; cycles and forward dependencies are invalid",
        );
      if (!Array.isArray(t.steps) || !t.steps.length || t.steps.length > 8)
        throw Error("Give each task 1–8 concrete steps");
      known.add(id);
      t.requirementIds.forEach((r) => covered.add(r));
      return {
        id,
        title: S.str(t.title, 200, "task title"),
        requirementIds: t.requirementIds,
        dependsOn: t.dependsOn,
        steps: t.steps.map((s) => S.str(s, 500, "task step")),
      };
    });
    return {
      id,
      title: S.str(m.title, 200, "milestone title"),
      outcome: S.str(m.outcome, 1000, "milestone outcome"),
      tasks,
    };
  });
  if (
    milestones.some(
      (m) =>
        !m.title ||
        !m.outcome ||
        m.tasks.some((t) => !t.title || t.steps.some((s) => !s)),
    )
  )
    throw Error("Milestones and tasks need clear outcomes and steps");
  if (spec.requirements.some((r) => !covered.has(r.id)))
    throw Error("Every requirement must be covered by the plan");
  return { milestones };
}
const items = (plan) =>
  plan.milestones.flatMap((m) =>
    m.tasks.map((t) => ({ ...t, milestoneId: m.id })),
  );
function accepted(p) {
  return (
    !!p.plan &&
    S.accepted(p) &&
    p.plan.specRevision === p.specRevision &&
    p.plan.specHash === S.hash(p.spec) &&
    p.plan.acceptance?.hash === S.hash(p.plan.definition)
  );
}
function messages(p, text) {
  return [
    {
      role: "system",
      content: `Break the accepted specification into small resumable tasks and reviewable milestones. You have no tools or authority. Return JSON {milestones:[{id:"M001",title,outcome,tasks:[{id:"T001",title,requirementIds:["R001"],dependsOn:[],steps:["Inspect ...","Implement ...","Verify ..."]}]}]}. Use 1–8 milestones, at most 24 tasks total, IDs sequential across the entire plan. Dependencies can name only earlier tasks. Cover every requirement. Each task has 1–8 concrete steps, a clear stopping point and links to the specified acceptance checks. Do not invent scope or approvals. No code or commands.`,
    },
    {
      role: "user",
      content: JSON.stringify({
        acceptedSpec: p.spec,
        request:
          text ||
          "Propose a compact milestone plan with a review after each milestone.",
      }),
    },
  ];
}
module.exports = { normalize, items, accepted, messages };
