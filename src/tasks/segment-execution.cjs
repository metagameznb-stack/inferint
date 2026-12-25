'use strict';
// UA-T05 stage 5b: segmented execution wrapper. Runs one bounded execution
// as a SegmentRunner segment on the canonical projection, carries the budget
// across runs through checkpoints (cumulative, never reset by a new run),
// and escalates a stalled verdict to a typed wait on the canonical task.
// The executor itself is untouched: the wrapper only observes durable
// progress (verified acceptance criteria) and never fights the T02 state
// machine — escalation is refused from states where blocked is illegal.
//
// Alpha contract §4 (slice 1): the snapshot carries verified artifact/file
// evidence (not an empty list), the segment is charged with the run's ACTUAL
// consumption (model rounds, tool actions, delivered tokens, elapsed time),
// and a stall is never labelled a resource failure by default — budget
// exhaustion and no-progress stalls are distinct, user-decision waits.
const {SegmentRunner} = require('./segment-runner.cjs');
const HASH = /^[a-f0-9]{64}$/;

// Durable progress snapshot from the task record: verified acceptance
// criteria are completed steps; verified command evidence carries the
// workspace fingerprint (sha256) it was verified against, which is the
// artifact/file evidence a checkpoint may claim. Unverified activity —
// file churn, drafts, partial replies — is never progress.
function snapshotOf(task) {
  const criteria = Array.isArray(task && task.criteria) ? task.criteria : [];
  const completedSteps = criteria
    .filter((c) => c && c.verified === true)
    .map((c) => c.id)
    .sort();
  const next = criteria.find((c) => c && c.verified !== true);
  const hashes = new Set();
  for (const c of criteria) {
    const evidence = c && c.verified === true ? c.evidence : null;
    if (evidence && typeof evidence === 'object' && HASH.test(evidence.workspaceHash || ''))
      hashes.add(evidence.workspaceHash);
  }
  return {
    completedSteps,
    artifactHashes: [...hashes].sort(),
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
  usage = null,
  body,
  yolo = null,
}) {
  const checkpoints = repo.checkpoints(taskId);
  const latest = checkpoints.length
    ? repo.readCheckpoint(checkpoints[checkpoints.length - 1].checkpoint_id)
    : null;
  const used = carryFrom(latest && latest.value, budget);
  const before = snapshotOf(task);
  const current = repo.readTask(taskId);
  const usageBefore = usage ? usage() : null;
  // Item 18 step 5 (best-effort, YOLO runs only): a failed step is recorded
  // and the run moves on — the segment closes at its boundary with the last
  // durable snapshot instead of killing the whole run. An escalation-marked
  // failure (yoloEscalation) is NEVER swallowed: the hard floor always
  // surfaces. Budget exhaustion keeps its existing typed-wait semantics.
  const bestEffort = [];
  const result = await runner.runSegment({
    taskId,
    expectedRevision: current.row.revision,
    budget,
    used,
    progress: before,
    body: async (ctx) => {
      try {
        await body(ctx);
      } catch (error) {
        if (
          !yolo ||
          !yolo.enabled ||
          (error && (error.yoloEscalation || error.budgetExhausted))
        )
          throw error;
        bestEffort.push(String((error && error.message) || error));
      }
      // Durable progress is recorded at the boundary FIRST, then the run's
      // actual consumption is charged, so a segment that both advanced and
      // spent records both facts. The counters come from the existing
      // authorities (task usage + delivered message usage), never invented.
      // consume() also enforces the cumulative minute deadline even when no
      // usage source is wired, so an overran window can never pass silently.
      ctx.report(snapshotOf(task));
      const now = usage ? usage() : null;
      ctx.consume(
        now
          ? {
              rounds: Math.max(0, (now.rounds || 0) - (usageBefore.rounds || 0)),
              steps: Math.max(0, (now.actions || 0) - (usageBefore.actions || 0)),
              tokens: Math.max(0, (now.tokens || 0) - (usageBefore.tokens || 0)),
            }
          : {},
      );
    },
  });
  let escalated = false;
  if (result.verdict === 'stalled') {
    const fresh = repo.readTask(taskId);
    if (ESCALATABLE.has(fresh.row.status)) {
      // Alpha contract §4: never label every stall a resource failure. An
      // exhausted budget and a no-progress stall both need a user decision
      // (review scope/budget, or accept the stall); 'resource' stays reserved
      // for waits whose actual cause is a resource the system observed.
      repo.commitTransition(fresh.row, {
        status: 'blocked',
        waitReason: 'user_approval',
      });
      escalated = true;
    }
  }
  return {...result, escalated, bestEffort: bestEffort.length ? bestEffort : null};
}

module.exports = {runSegmentedExecution, snapshotOf, carryFrom, SegmentRunner};