"use strict";
// The project coordinator owns stopping policy and graph progress. The existing
// runtime still owns each coding run, tools, verification and uncertain actions.
const crypto = require("node:crypto"),
  S = require("./spec.cjs"),
  P = require("./plan.cjs");
class ProjectCoordinator {
  constructor({
    projects,
    tasks,
    inspect,
    start,
    stop = () => {},
    blocked = () => false,
    settled = () => {},
  }) {
    Object.assign(this, { projects, tasks, inspect, start, stop, blocked, settled });
    this.jobs = new Map();
    // A saved 'running' flag never authorizes execution after process restart.
    for (const row of projects.summary())
      if (row.status !== "unavailable") {
        const p = projects.get(row.id);
        if (p.run?.status === "running") {
          p.run.status = "interrupted";
          p.run.reason =
            "App restarted. Review execution recovery and source before continuing.";
          p.revision++;
          projects.write(p);
        }
      }
  }
  hasPlan(chatId) {
    const c = this.projects.chat(chatId);
    return !!c.projectId && !!this.projects.get(c.projectId).plan;
  }
  owns(chatId) {
    return this.jobs.has(chatId);
  }
  view(projectId) {
    const p = this.projects.view(projectId);
    return {
      ...p,
      planReady: P.accepted(p),
      planHash: p.plan ? S.hash(p.plan.definition) : null,
      executionRunning: !!p.run && this.jobs.has(p.run.chatId),
      activeCriteria: p.run?.active
        ? this.projects
            .chat(p.run.chatId)
            .taskRecord?.criteria.filter((c) =>
              this.projects
                .chat(p.run.chatId)
                .taskRecord.projectStep?.criterionIds.includes(c.id),
            ) || []
        : [],
      workItems: p.plan
        ? P.items(p.plan.definition).map((t) => ({
            ...t,
            ...p.plan.progress[t.id],
          }))
        : [],
    };
  }
  save({ projectId, expectedRevision, definition }) {
    return this.projects.edit(projectId, expectedRevision, (p) => {
      if (!S.accepted(p))
        throw Error("Accept the specification before planning milestones");
      if (p.plan && Object.keys(p.plan.progress).length)
        throw Error(
          "Retain the execution plan; revise the spec to start a new plan",
        );
      p.plan = {
        definition: P.normalize(definition, p.spec),
        specRevision: p.specRevision,
        specHash: S.hash(p.spec),
        acceptance: null,
        progress: {},
      };
      delete p.run;
    });
  }
  accept({ projectId, expectedRevision, expectedHash }) {
    return this.projects.edit(projectId, expectedRevision, (p) => {
      if (
        !S.accepted(p) ||
        !p.plan ||
        p.plan.specRevision !== p.specRevision ||
        p.plan.specHash !== S.hash(p.spec)
      )
        throw Error("Plan belongs to a different specification");
      P.normalize(p.plan.definition, p.spec);
      if (S.hash(p.plan.definition) !== expectedHash)
        throw Error("Reviewed plan changed");
      p.plan.acceptance = {
        hash: expectedHash,
        at: new Date().toISOString(),
        reviewer: "local-user",
      };
    });
  }
  persist(p) {
    p.revision++;
    return this.projects.write(p);
  }
  assertExecution(chatId) {
    if (!this.hasPlan(chatId)) return;
    const c = this.projects.chat(chatId),
      p = this.projects.get(c.projectId),
      step = c.taskRecord?.projectStep;
    if (
      !P.accepted(p) ||
      p.run?.status !== "running" ||
      !this.jobs.has(chatId) ||
      p.run.chatId !== chatId ||
      p.run.taskId !== c.taskRecord.id ||
      !step ||
      p.run.active !== step.itemId ||
      step.planHash !== p.plan.acceptance.hash ||
      step.specRevision !== p.specRevision
    )
      throw Error(
        "Start or resume the accepted project plan before coding this task",
      );
    const item = P.items(p.plan.definition).find((t) => t.id === step.itemId),
      ids = this.criteria(c, item);
    if (S.hash(ids) !== S.hash(step.criterionIds))
      throw Error("Project task requirements changed");
  }
  criteria(chat, item) {
    if (!item) throw Error("Unknown project task");
    return item.requirementIds.map((id) => {
      const c = chat.taskRecord.criteria.find((c) =>
        c.label.startsWith(id + ":"),
      );
      if (!c) throw Error("Task is missing a plan requirement");
      return c.id;
    });
  }
  pause({ projectId }) {
    const p = this.projects.get(projectId);
    if (!p.run) throw Error("No project run to pause");
    p.run.pauseRequested = true;
    p.run.reason =
      "Pause requested; finish the current task, then start no further task.";
    return this.persist(p);
  }
  stopNow({ projectId }) {
    const p = this.projects.get(projectId);
    if (!p.run) throw Error("No project run to stop");
    p.run.pauseRequested = true;
    p.run.reason =
      "Stop requested. In-flight actions still require confirmed outcomes.";
    this.persist(p);
    this.stop(p.run.chatId);
    return this.view(projectId);
  }
  sourceReview({ projectId, expectedRevision, expectedSourceHash, note }) {
    const p = this.projects.get(projectId);
    this.projects.ensureIdle(p);
    if (p.revision !== expectedRevision || !p.run?.sourceReview)
      throw Error("Refresh the source change review");
    note = S.str(note, 2000, "source review note");
    if (!note) throw Error("Record what you reviewed");
    return this.inspect(p.run.chatId).then((current) => {
      const next = this.projects.get(projectId);
      if (
        next.revision !== expectedRevision ||
        current.hash !== expectedSourceHash ||
        next.run.sourceReview.hash !== expectedSourceHash
      )
        throw Error("Source changed again; refresh its review");
      next.run.checkpoint = current;
      delete next.run.sourceReview;
      next.run.status = "paused";
      next.run.reason =
        "Source changes reviewed. Earlier checks remain stale; they were not replayed.";
      next.run.review = { note, at: new Date().toISOString() };
      return this.persist(next);
    });
  }
  run({ chatId, expectedRevision, policy = "milestone", milestoneId = null }) {
    const c = this.projects.chat(chatId),
      p = this.projects.get(c.projectId);
    this.projects.ensureIdle(p);
    this.projects.assertExecution(chatId);
    if (this.jobs.has(chatId) || this.blocked(chatId))
      throw Error("Recover the current execution before continuing");
    if (expectedRevision != null && p.revision !== expectedRevision)
      throw Error("Project changed; refresh before running");
    if (!P.accepted(p) || !["task", "milestone", "all"].includes(policy))
      throw Error("Accept a valid project plan and stopping policy");
    if (p.run?.chatId && p.run.chatId !== chatId)
      throw Error("Continue this execution from its original conversation");
    if (p.run?.sourceReview)
      throw Error("Review changed source before resuming");
    if (
      p.run?.active &&
      p.plan.progress[p.run.active]?.status === "awaiting_review"
    )
      throw Error(
        "Review the active task's verification before continuing; its implementation will not be replayed",
      );
    const items = P.items(p.plan.definition),
      next = items.find((t) => p.plan.progress[t.id]?.status !== "done");
    if (!next)
      throw Error(
        "All planned implementation tasks are done; review final verification separately",
      );
    const target =
      policy === "milestone" ? milestoneId || next.milestoneId : null;
    if (target && !p.plan.definition.milestones.some((m) => m.id === target))
      throw Error("Choose an existing milestone");
    const targetIndex = target
      ? p.plan.definition.milestones.findIndex((m) => m.id === target)
      : Infinity;
    if (
      targetIndex <
      p.plan.definition.milestones.findIndex((m) => m.id === next.milestoneId)
    )
      throw Error("That milestone is already complete");
    p.run = {
      ...p.run,
      id: crypto.randomUUID(),
      chatId,
      taskId: c.taskRecord.id,
      policy,
      target,
      active: p.run?.active || null,
      status: "running",
      pauseRequested: false,
      reason: "Running the reviewed project plan",
    };
    this.persist(p);
    // Install a local owner before the asynchronous loop can start inference.
    const job = { done: null };
    this.jobs.set(chatId, job);
    job.done = this.loop(c.projectId, chatId, targetIndex)
      .catch((e) => {
        const p = this.projects.get(c.projectId);
        p.run.status = p.run.sourceReview ? "needs_review" : "interrupted";
        p.run.reason = String(e.message).slice(0, 2000);
        this.persist(p);
        throw e;
      })
      .finally(() => {
        this.jobs.delete(chatId);
        this.projects.changed();
        this.settled(chatId);
      });
    job.done.catch(() => {});
    return job.done;
  }
  async loop(projectId, chatId, targetIndex) {
    let completed = 0;
    while (true) {
      let p = this.projects.get(projectId),
        c = this.projects.chat(chatId),
        items = P.items(p.plan.definition);
      if (!P.accepted(p))
        throw Error("Accepted project specification or plan changed");
      if (
        c.taskRecord.pending ||
        ["interrupted", "blocked", "recovering"].includes(
          c.taskRecord.status,
        ) ||
        this.blocked(chatId)
      )
        throw Error(
          "Review the current task and uncertain actions before resuming",
        );
      let item =
        items.find((t) => t.id === p.run.active) ||
        items.find((t) => p.plan.progress[t.id]?.status !== "done");
      const milestoneIndex = item
        ? p.plan.definition.milestones.findIndex(
            (m) => m.id === item.milestoneId,
          )
        : Infinity;
      if (
        !item ||
        p.run.pauseRequested ||
        (completed && p.run.policy === "task") ||
        milestoneIndex > targetIndex
      ) {
        p.run.status = !item ? "awaiting_review" : "paused";
        p.run.reason = !item
          ? "All implementation tasks completed. Review current and stale acceptance evidence before declaring the project done."
          : "Selected stopping boundary reached; no further task started.";
        return this.persist(p);
      }
      if (item.dependsOn.some((id) => p.plan.progress[id]?.status !== "done"))
        throw Error("Project dependencies are not complete");
      const current = await this.inspect(chatId);
      p = this.projects.get(projectId);
      if (p.run.pauseRequested) {
        p.run.status = "paused";
        p.run.reason = "Paused before starting the next task.";
        return this.persist(p);
      }
      if (
        p.run.checkpoint &&
        (p.run.checkpoint.hash !== current.hash ||
          p.run.checkpoint.identity !== current.identity)
      ) {
        for (const receipt of Object.values(p.plan.progress))
          receipt.evidenceState = "stale";
        this.tasks.change(chatId, (t) => {
          for (const criterion of t.criteria) {
            criterion.verified = false;
            criterion.evidence = null;
          }
        });
        p.run.sourceReview = current;
        p.run.reason =
          "Source or execution identity changed since the checkpoint. Review it; previous evidence is stale.";
        this.persist(p);
        throw Error(p.run.reason);
      }
      p.run.checkpoint = current;
      p.run.active = item.id;
      p.plan.progress[item.id] = {
        ...(p.plan.progress[item.id] || {}),
        status: "running",
      };
      this.persist(p);
      const criterionIds = this.criteria(c, item);
      this.tasks.change(chatId, (t) => {
        // An approved new work item may legitimately reread the prior item's
        // evidence. Scope stagnation detection to this item; cumulative usage,
        // source generations, evidence and file-version history stay intact.
        if (t.projectStep && t.projectStep.itemId !== item.id) {
          Object.assign(t.progress, {
            noProgress: 0,
            repeat: 0,
            failureRepeat: 0,
            lastFailure: null,
            seen: [],
            trail: [],
          });
          this.tasks.event(t, "project_step_loop_scope", {
            from: t.projectStep.itemId,
            to: item.id,
          });
        }
        t.projectStep = {
          itemId: item.id,
          title: item.title,
          planHash: p.plan.acceptance.hash,
          specRevision: p.specRevision,
          criterionIds,
        };
        delete t.projectResult;
        t.status = "planned";
        t.plan = item.steps.map((label) => ({
          id: crypto.randomUUID(),
          label,
        }));
        for (const criterion of t.criteria.filter((v) =>
          criterionIds.includes(v.id),
        )) {
          criterion.verified = false;
          criterion.evidence = null;
        }
      });
      await this.start(chatId); // The existing runtime journals and owns every effect.
      c = this.projects.chat(chatId);
      p = this.projects.get(projectId);
      const result = c.taskRecord.projectResult;
      if (
        c.taskRecord.pending ||
        this.blocked(chatId) ||
        !result ||
        result.itemId !== item.id ||
        result.planHash !== p.plan.acceptance.hash ||
        !Array.isArray(result.criterionIds) ||
        S.hash(result.criterionIds) !== S.hash(criterionIds) ||
        criterionIds.some(
          (id) => !c.taskRecord.criteria.find((v) => v.id === id)?.verified,
        )
      ) {
        p.plan.progress[item.id].status = ["interrupted", "blocked"].includes(
          c.taskRecord.status,
        )
          ? c.taskRecord.status
          : "awaiting_review";
        p.run.status = p.plan.progress[item.id].status;
        p.run.reason = c.taskRecord.reason;
        return this.persist(p);
      }
      const after = await this.inspect(chatId);
      await this.checks?.assertCurrent(chatId);
      p = this.projects.get(projectId);
      if (
        after.hash !== result.workspaceHash ||
        after.identity !== current.identity
      )
        throw Error(
          "Source or configuration changed after verification; recheck the active task",
        );
      for (const receipt of Object.values(p.plan.progress))
        if (receipt.sourceHash && receipt.sourceHash !== after.hash)
          receipt.evidenceState = "stale";
      p.plan.progress[item.id] = {
        status: "done",
        evidenceState: "current",
        sourceHash: after.hash,
        evidence: result.evidence,
        at: result.at,
      };
      p.run.active = null;
      p.run.checkpoint = after;
      completed++;
      this.persist(p);
    }
  }
  async completeManual({ projectId, expectedRevision, note }) {
    const p = this.projects.get(projectId);
    this.projects.ensureIdle(p);
    if (p.revision !== expectedRevision || !p.run?.active || !P.accepted(p))
      throw Error("Refresh the active project task");
    const c = this.projects.chat(p.run.chatId),
      t = c.taskRecord,
      item = P.items(p.plan.definition).find((v) => v.id === p.run.active),
      ids = this.criteria(c, item);
    if (
      t.pending ||
      !["needs_review", "planned"].includes(t.status) ||
      ids.some((id) => !t.criteria.find((v) => v.id === id)?.verified)
    )
      throw Error(
        "Reconcile pending actions and verify every active-task criterion first",
      );
    note = S.str(note, 2000, "manual review note");
    if (!note) throw Error("Describe the reviewed result");
    await this.checks?.assertCurrent(c.id);
    const current = await this.inspect(c.id),
      next = this.projects.get(projectId);
    if (next.revision !== expectedRevision)
      throw Error("Project changed during review");
    for (const receipt of Object.values(next.plan.progress))
      if (receipt.sourceHash && receipt.sourceHash !== current.hash)
        receipt.evidenceState = "stale";
    next.plan.progress[item.id] = {
      status: "done",
      evidenceState: "current",
      sourceHash: current.hash,
      evidence: t.criteria
        .filter((v) => ids.includes(v.id))
        .map((v) => ({ criterionId: v.id, ...v.evidence })),
      at: new Date().toISOString(),
      reviewer: "local-user",
      note,
    };
    next.run.checkpoint = current;
    next.run.active = null;
    next.run.status = "paused";
    next.run.reason = "Task result reviewed. Continue when ready.";
    return this.persist(next);
  }
  close() {
    for (const [chatId] of this.jobs)
      this.stopNow({ projectId: this.projects.chat(chatId).projectId });
  }
  async recordVerification(input) {
    const c = this.projects.chat(input.chatId),
      p = this.projects.get(c.projectId);
    this.projects.ensureIdle(p);
    if (p.run && p.run.chatId !== c.id)
      throw Error(
        "Review verification in the project's execution conversation",
      );
    const current = await this.inspect(c.id);
    this.projects.ensureIdle(this.projects.get(p.id));
    this.tasks.verify(input);
    return this.tasks.change(c.id, (t) => {
      t.criteria.find(
        (v) => v.id === input.criterionId,
      ).evidence.workspaceHash = current.hash;
    });
  }
  async completeProject(chatId) {
    await this.checks?.assertCurrent(chatId, true);
    const c = this.projects.chat(chatId),
      p = this.projects.get(c.projectId);
    this.projects.ensureIdle(p);
    if (
      !P.accepted(p) ||
      p.run?.chatId !== chatId ||
      P.items(p.plan.definition).some(
        (t) => p.plan.progress[t.id]?.status !== "done",
      )
    )
      throw Error("Complete and review each project task first");
    const current = await this.inspect(chatId),
      latest = this.projects.get(p.id);
    this.projects.ensureIdle(latest);
    if (
      latest.revision !== p.revision ||
      c.taskRecord.criteria.some(
        (v) => !v.verified || v.evidence?.workspaceHash !== current.hash,
      )
    )
      throw Error(
        "Final acceptance evidence is missing or stale for the current source; rerun or manually review the required checks",
      );
    this.tasks.complete(chatId);
    latest.run.status = "complete";
    latest.run.reason =
      "All tasks and current-source acceptance evidence reviewed.";
    return this.persist(latest);
  }
}
module.exports = { ProjectCoordinator };
