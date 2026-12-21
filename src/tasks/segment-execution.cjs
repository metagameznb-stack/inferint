'use strict';
// UA-T05 stage 5b: segmented execution wrapper. Runs one bounded execution
// as a SegmentRunner segment on the canonical projection, carries the budget
// across runs through checkpoints (cumulative, never reset by a new run),
// and escalates a stalled verdict to a typed wait on the canonical task.
// The executor itself is untouched: the wrapper only observes durable
// progress (verified acceptance criteria) and never fights the T02 state
// machine — escalation is refused from states where blocked is illegal.
const {SegmentRunner} = require('./segment-runner.cjs');

// Durable progress snapshot from the task record: verified acceptance
// criteria are completed steps; the first unverified criterion is next.
function snapshotOf(task) {
  const criteria = Array.isArray(task && task.criteria) ? task.criteria : [];
  const completedSteps = criteria
    .filter((c) => c && c.verified === true)
    .map((c) => c.id)
    .sort();
  const next = criteria.find((c) => c && c.verified !== true);
  return {
    completedSteps,
    artifactHashes: [],
    nextStep: next && typeof next.id === 'string' ? next.id : null,
  };
}

// Cumulative budget carry: the previous checkpoint's budgetRemaining reduces
// this run's allowance (spec T05: budgets are cumulative, not reset by a new
// chat or run). A field absent from the carry stays unbounded for this run.
function carryFrom(latestValue, budget) {
  const used = {};
  const remaining = latestValue && latestValue.budgetRemaining;
  if (remaining && typeof remaining === 'object')
    for (const field of Object.keys(remaining))
      if (budget[field] !== undefined && budget[field] !== null)
        used[field] = Math.max(0, budget[field] - remaining[field]);
  return used;
}

// States whose canonical row may legally move to a typed wait when the
// segment stalls. Anything else (already waiting, paused, terminal, review)
// is left to its existing authority — never second-guessed.
const ESCALATABLE = new Set(['active', 'recovering', 'verifying']);

async function runSegmentedExecution({
  runner,
  repo,
  taskId,
  budget,
  task,
  body,
}) {
  const checkpoints = repo.checkpoints(taskId);
  const latest = checkpoints.length
    ? repo.readCheckpoint(checkpoints[checkpoints.length - 1].checkpoint_id)
    : null;
  const used = carryFrom(latest && latest.value, budget);
  const before = snapshotOf(task);
  const current = repo.readTask(taskId);
  const result = await runner.runSegment({
    taskId,
    expectedRevision: current.row.revision,
    budget,
    used,
    progress: before,
    body: async (ctx) => {
      await body(ctx);
      ctx.report(snapshotOf(task));
    },
  });
  let escalated = false;
  if (result.verdict === 'stalled') {
    const fresh = repo.readTask(taskId);
    if (ESCALATABLE.has(fresh.row.status)) {
      repo.commitTransition(fresh.row, {
        status: 'blocked',
        waitReason: 'resource',
      });
      escalated = true;
    }
  }
  return {...result, escalated};
}

module.exports = {runSegmentedExecution, snapshotOf, carryFrom, SegmentRunner};