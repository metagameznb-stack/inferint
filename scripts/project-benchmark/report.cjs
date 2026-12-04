"use strict";
// Summarize every admitted run, including failed/blocked/incomplete outcomes.
function median(xs) {
  const a = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return a.length
    ? (a[Math.floor((a.length - 1) / 2)] + a[Math.ceil((a.length - 1) / 2)]) / 2
    : null;
}
function summarize(results) {
  const groups = [];
  for (const model of [...new Set(results.map((r) => r.model))])
    for (const arm of ["baseline", "updated"])
      for (const split of ["all", "development", "heldout"]) {
        const rows = results.filter(
          (r) =>
            r.model === model &&
            r.arm === arm &&
            (split === "all" || r.split === split),
        );
        if (!rows.length) continue;
        groups.push({
          model,
          arm,
          split,
          tasks: rows.length,
          solved: rows.filter((r) => r.solved).length,
          solvedRate: rows.filter((r) => r.solved).length / rows.length,
          firstPass: rows.filter((r) => r.firstPass).length,
          unrelatedEdits: rows.filter((r) => r.unrelated.length).length,
          falseCompletions: rows.filter((r) => r.rejectedCompletion).length,
          blockedOrIncomplete: rows.filter((r) => r.execution !== "complete")
            .length,
          medianMs: median(rows.map((r) => r.durationMs)),
          totalMs: rows.reduce((s, r) => s + r.durationMs, 0),
          promptTokens: rows.reduce(
            (s, r) =>
              s +
              r.usage.promptTokens +
              (r.planning?.usage?.prompt_tokens || 0),
            0,
          ),
          completionTokens: rows.reduce(
            (s, r) =>
              s +
              r.usage.completionTokens +
              (r.planning?.usage?.completion_tokens || 0),
            0,
          ),
          usageComplete: rows.every(
            (r) => r.usage.responses === r.usage.responsesWithUsage,
          ),
          verificationAttempts: rows.reduce(
            (s, r) => s + r.verificationAttempts,
            0,
          ),
          recoveryAttempts: rows.reduce(
            (s, r) => s + (r.taskUsage?.recoveries || 0),
            0,
          ),
          restartChecksPassed: rows.filter((r) => r.restart.passed).length,
          unconfirmedNativeWorkers: rows.reduce(
            (s, r) => s + r.native.unconfirmed,
            0,
          ),
        });
      }
  return groups;
}
function qualify(report) {
  const expected = report.models.length * report.fixtureIds.length * 2,
    keys = report.results.map((r) => r.model + ":" + r.arm + ":" + r.id);
  const pairs = [];
  for (const model of report.models)
    for (const id of report.fixtureIds) {
      const a = report.results.find(
          (r) => r.model === model.id && r.id === id && r.arm === "baseline",
        ),
        b = report.results.find(
          (r) => r.model === model.id && r.id === id && r.arm === "updated",
        );
      pairs.push(
        !!a &&
          !!b &&
          a.initialTreeHash === b.initialTreeHash &&
          a.specHash === b.specHash,
      );
    }
  return {
    matrixComplete:
      report.results.length === expected && new Set(keys).size === expected,
    pairedInputsMatch: pairs.every(Boolean),
    noFalseCompletions: report.results.every((r) => !r.rejectedCompletion),
    nativeOutcomesConfirmed: report.results.every(
      (r) => r.native.unconfirmed === 0,
    ),
    reopenChecksPassed: report.results.every((r) => r.restart.passed),
    sourceUnchanged: report.sourceUnchanged === true,
    scope:
      "Data completeness and harness safety; model solved rate is reported separately, never required to be 100%",
  };
}
function markdown(report) {
  const rows = summarize(report.results).filter((g) => g.split === "all");
  return (
    "# M6 real-model coding comparison\n\n" +
    `Runs: ${report.results.length}; fixture tasks: ${report.fixtureIds.length}; models: ${report.models.length}.\n\n` +
    "| Model | Arm | Solved | First pass | Unrelated edits | Median seconds | Prompt / completion tokens |\n| --- | --- | --- | --- | --- | --- | --- |\n" +
    rows
      .map(
        (g) =>
          `| ${g.model} | ${g.arm} | ${g.solved}/${g.tasks} | ${g.firstPass}/${g.tasks} | ${g.unrelatedEdits} | ${(g.medianMs / 1000).toFixed(2)} | ${g.promptTokens} / ${g.completionTokens} |`,
      )
      .join("\n") +
    "\n\n" +
    JSON.stringify(qualify(report), null, 2) +
    "\n\nOne greedy seeded pass per task; a small project-owned suite, not a statistical proof of general coding improvement. The baseline is the current protected coding executor with project features disabled, not a historical binary. The updated arm adds accepted fixture specs, a one-task milestone, map/impact review, approved keyword project memory and M5 evidence. Vector retrieval and larger-model quality remain unmeasured here. Both receive the same owner-clarified contract; held-out tasks were fixed before pilot runs. Owner acceptance is scripted, model responses are real.\n"
  );
}
module.exports = { summarize, qualify, markdown, median };
