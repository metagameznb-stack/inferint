'use strict';
// UA-T05 stage 5a: segment runner. Long-horizon work runs in budgeted
// segments. Every segment ends at a T02 lifecycle checkpoint (CAS at the
// exact task revision) and durable progress is compared across the segment
// boundary. A segment that spends its budget without advancing the durable
// snapshot is a no-progress verdict — the host blocks/escalates instead of
// looping. Budgets carry across segments through the checkpoint's
// budgetRemaining; the runner never invents progress the body did not report.
const BUDGET_FIELDS = Object.freeze(['steps', 'tokens', 'rounds', 'minutes']);

const positiveInt = (value, label) => {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < 1) throw Error('Invalid ' + label);
  return value;
};

class SegmentRunner {
  constructor({repo, now = Date.now} = {}) {
    Object.assign(this, {repo, now});
  }
  normalize(snapshot = {}) {
    const {
      completedSteps = [],
      artifactHashes = [],
      nextStep = null,
    } = snapshot || {};
    if (!Array.isArray(completedSteps) || !Array.isArray(artifactHashes))
      throw Error('Invalid progress snapshot');
    for (const item of [...completedSteps, ...artifactHashes])
      if (typeof item !== 'string' || !item.trim())
        throw Error('Invalid progress snapshot entry');
    if (nextStep !== null && (typeof nextStep !== 'string' || !nextStep.trim()))
      throw Error('Invalid next eligible step');
    return {
      completedSteps: [...completedSteps].sort(),
      artifactHashes: [...artifactHashes].sort(),
      nextStep,
    };
  }
  static same(a, b) {
    return (
      a.nextStep === b.nextStep &&
      a.completedSteps.length === b.completedSteps.length &&
      a.completedSteps.every((s, i) => s === b.completedSteps[i]) &&
      a.artifactHashes.length === b.artifactHashes.length &&
      a.artifactHashes.every((h, i) => h === b.artifactHashes[i])
    );
  }
  // budget: total allowance {steps,tokens,rounds,minutes} (null = unbounded).
  // used: allowance already spent by earlier segments (from the previous
  // checkpoint's budgetRemaining inverse) — carried, never reset silently.
  // body({report, consume, signal, deadline}): the segment's work. report
  // records the durable snapshot at the boundary; consume accumulates usage
  // and throws when a budget is exhausted. Any other error propagates.
  async runSegment({taskId, expectedRevision, budget = {}, used = {}, progress = {}, body}) {
    const limits = {};
    for (const field of BUDGET_FIELDS) limits[field] = positiveInt(budget[field], field + ' budget');
    const spent = {};
    for (const field of BUDGET_FIELDS) {
      const value = positiveInt(used[field], 'spent ' + field);
      spent[field] = value === null ? 0 : value;
    }
    const before = this.normalize(progress);
    const startedAt = this.now();
    const deadline = limits.minutes === null ? null : startedAt + limits.minutes * 60000;
    const controller = new AbortController();
    let snapshot = before;
    let budgetExhausted = null;
    const report = next => {
      snapshot = this.normalize(next);
    };
    const consume = delta => {
      if (!delta || typeof delta !== 'object') throw Error('Invalid budget consumption');
      for (const field of ['steps', 'tokens', 'rounds']) {
        const amount = delta[field];
        if (amount !== undefined) {
          if (!Number.isSafeInteger(amount) || amount < 0)
            throw Error('Invalid ' + field + ' consumption');
          spent[field] += amount;
        }
      }
      if (deadline !== null && this.now() >= deadline)
        throw (budgetExhausted = Error('Segment minute budget exhausted'));
      for (const field of ['steps', 'tokens', 'rounds']) {
        if (limits[field] !== null && spent[field] >= limits[field])
          throw (budgetExhausted = Error('Segment ' + field + ' budget exhausted'));
      }
    };
    try {
      await body({report, consume, signal: controller.signal, deadline});
    } catch (error) {
      if (error !== budgetExhausted) throw error;
      // Budget exhaustion ends the segment at this boundary; the verdict
      // below still requires durable progress to count as healthy.
    }
    const budgetRemaining = {};
    for (const field of BUDGET_FIELDS)
      if (limits[field] !== null) budgetRemaining[field] = Math.max(0, limits[field] - spent[field]);
    const checkpoint = this.repo.commitCheckpoint(taskId, {
      expectedRevision,
      completedSteps: snapshot.completedSteps,
      artifactHashes: snapshot.artifactHashes,
      nextStep: snapshot.nextStep,
      budgetRemaining: Object.keys(budgetRemaining).length ? budgetRemaining : null,
    });
    const progressed = !SegmentRunner.same(before, snapshot);
    return {
      verdict: progressed ? 'progress' : 'stalled',
      budgetExhausted: budgetExhausted !== null,
      checkpointId: checkpoint.checkpoint_id,
      taskRevision: expectedRevision,
      budgetRemaining: Object.keys(budgetRemaining).length ? budgetRemaining : null,
      snapshot,
    };
  }
}

module.exports = {SegmentRunner, BUDGET_FIELDS};