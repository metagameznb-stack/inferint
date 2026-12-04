"use strict";
// A separate, deliberately bounded project recipe. Notebook recipes stay intact.
const crypto = require("node:crypto"),
  path = require("node:path");
const { normal } = require("../code/service.cjs");
const RECIPE = "inferint.project-memory/1:current-text-1600";
const LIMITS = Object.freeze({
  files: 128,
  textBytes: 2 * 1024 ** 2,
  fileBytes: 65536,
  units: 768,
  cacheBytes: 16 * 1024 ** 2,
  totalCacheBytes: 64 * 1024 ** 2,
  collections: 4,
});
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
const hash = (value) => sha(JSON.stringify(value));
function taskProjection(task) {
  return task
    ? {
        id: task.id,
        status: task.status,
        reason: task.reason,
        blocker: task.blocker,
        projectStep: task.projectStep,
        criteria: task.criteria,
        diagnostics: task.diagnosticRecovery,
        progress: task.progress,
      }
    : null;
}
const recordStamp = (project, task) =>
  hash([project.revision, taskProjection(task)]);
function excludes(value = []) {
  if (!Array.isArray(value) || value.length > 24)
    throw Error("Use at most 24 relative excluded paths");
  return [...new Set(value.map((v) => normal(v.replace(/\/$/, ""))))].sort();
}
function binding(c) {
  return hash({
    projectId: c.projectId,
    root: path.resolve(c.workspace.root),
    repository: c.workspace.config.repository || null,
  });
}
function collect(s, project, grant, task) {
  const docs = [],
    omitted = [],
    coverage = {
      files: 0,
      records: 0,
      textBytes: 0,
      limited: false,
      sourceMap: s.coverage,
    };
  const add = (id, title, text, meta) => {
    const bytes = Buffer.byteLength(text);
    if (
      bytes > LIMITS.fileBytes ||
      bytes + coverage.textBytes > LIMITS.textBytes
    ) {
      coverage.limited = true;
      if (omitted.length < 12)
        omitted.push({ id, reason: "Project text budget" });
      return;
    }
    docs.push({ id, title, text, sha256: sha(text), ...meta });
    coverage.textBytes += bytes;
  };
  // Structured project records are evidence, including their accepted/proposed
  // status. Never copy an imported document's claim of authority into a grant.
  add(
    "record:spec",
    "Current specification",
    JSON.stringify(project.spec, null, 2),
    {
      kind: "record",
      record: "spec",
      revision: project.specRevision,
      recordStatus:
        project.acceptance?.specRevision === project.specRevision
          ? "accepted"
          : "draft",
    },
  );
  if (project.plan)
    add(
      "record:milestones",
      "Milestones and progress",
      JSON.stringify(project.plan, null, 2),
      {
        kind: "record",
        record: "milestones",
        revision: project.revision,
        recordStatus: project.plan.acceptance ? "accepted" : "proposed",
      },
    );
  if (project.run)
    add(
      "record:run",
      "Saved stopping policy and active milestone",
      JSON.stringify(project.run, null, 2),
      {
        kind: "record",
        record: "run",
        revision: project.revision,
        taskId: project.run.taskId,
        recordStatus: "recorded " + project.run.status,
      },
    );
  if (task)
    add(
      "record:task",
      "Current task, blockers and check evidence",
      JSON.stringify(taskProjection(task), null, 2),
      {
        kind: "record",
        record: "task",
        taskId: task.id,
        revision: project.revision,
        recordStatus: task.status,
      },
    );
  for (const [i, r] of (project.relatedReviews || []).slice(-20).entries())
    add(
      "record:review:" + i,
      "Related-change decision",
      JSON.stringify(r, null, 2),
      {
        kind: "record",
        record: "relatedReview",
        revision: r.specRevision,
        taskId: r.taskId,
        recordStatus:
          (r.source === "local-user" ? "user-recorded" : "model-recorded") +
          (r.specRevision !== project.specRevision
            ? " (earlier spec revision)"
            : ""),
      },
    );
  if (project.evidence)
    add(
      "record:checks",
      "Recorded project check plan and evidence references",
      JSON.stringify(project.evidence, null, 2),
      {
        kind: "record",
        record: "checks",
        revision: project.revision,
        recordStatus: "recorded; currentness requires check ledger",
      },
    );
  for (const d of (project.blockerDecisions || []).slice(-10))
    add(
      "record:blocker:" + d.id,
      "Confirmed blocker decision",
      JSON.stringify(d, null, 2),
      {
        kind: "record",
        record: "blockerDecision",
        revision: d.specRevision,
        taskId: d.taskId,
        recordStatus:
          d.specRevision === project.specRevision
            ? "user-recorded"
            : "user-recorded for an earlier spec",
      },
    );
  coverage.records = docs.length;
  for (const source of [...s.sources.values()].sort((a, b) =>
    a.path.localeCompare(b.path),
  )) {
    if (
      grant.excludes.some(
        (p) => source.path === p || source.path.startsWith(p + "/"),
      )
    )
      continue;
    if (coverage.files >= LIMITS.files) {
      coverage.limited = true;
      break;
    }
    const before = docs.length;
    add("file:" + source.path, source.path, source.content, {
      kind: "code",
      path: source.path,
      revision: source.sha256,
      recordStatus: "current source",
    });
    if (docs.length > before) coverage.files++;
  }
  const units = [];
  for (const doc of docs) {
    for (let start = 0; start < doc.text.length; ) {
      if (units.length >= LIMITS.units) {
        coverage.limited = true;
        break;
      }
      let end = Math.min(doc.text.length, start + 1600);
      if (end < doc.text.length && /[\uD800-\uDBFF]/.test(doc.text[end - 1]))
        end--;
      const text = doc.text.slice(start, end);
      if (text.trim())
        units.push({
          id: hash({
            recipe: RECIPE,
            source: doc.id,
            sha256: doc.sha256,
            start,
            end,
          }),
          doc,
          start,
          end,
          text,
          line: doc.text.slice(0, start).split("\n").length,
          endLine: doc.text.slice(0, end).split("\n").length,
        });
      start = end;
    }
    if (units.length >= LIMITS.units) break;
  }
  return {
    units,
    coverage: { ...coverage, omitted, units: units.length },
    generation: hash(units.map((u) => u.id)),
  };
}
function decode(result, text, profile) {
  if (
    result.profileHash !== profile.profileHash ||
    result.dimension !== profile.dimension ||
    !Array.isArray(result.parts) ||
    !result.parts.length ||
    result.parts.length > 12
  )
    throw Error("Project vector/profile identity mismatch");
  let cursor = 0;
  return result.parts.map((p) => {
    if (
      !Number.isInteger(p.start) ||
      !Number.isInteger(p.end) ||
      p.start !== cursor ||
      p.end <= p.start ||
      p.end > text.length ||
      sha(text.slice(p.start, p.end)) !== p.textHash
    )
      throw Error("Project vector span changed");
    cursor = p.end;
    const b = Buffer.from(p.data, "base64");
    if (b.length !== profile.dimension * 4)
      throw Error("Project vector dimension changed");
    const vector = new Float32Array(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
    );
    if (
      [...vector].some((n) => !Number.isFinite(n)) ||
      Math.abs(Math.hypot(...vector) - 1) > 0.0001
    )
      throw Error("Invalid project vector");
    if (p === result.parts.at(-1) && cursor !== text.length)
      throw Error("Incomplete project embedding span");
    return { ...p, vector };
  });
}
module.exports = {
  RECIPE,
  LIMITS,
  sha,
  hash,
  excludes,
  binding,
  collect,
  decode,
  recordStamp,
};
