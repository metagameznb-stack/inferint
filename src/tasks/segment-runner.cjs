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
    // Alpha contract §4 (slice 1): budgets are cumulative — a segment's time
    // window is the REMAINING minutes allowance (limit minus carried spend),
    // never a fresh full window. An allowance already exhausted by earlier
    // segments surfaces as exhaustion instead of silently running more work.
    const windowMinutes = limits.minutes === null ? null : Math.max(0, limits.minutes - spent.minutes);
    const deadline = windowMinutes === null ? null : startedAt + windowMinutes * 60000;
    const exhaustedBefore = BUDGET_FIELDS.some(field => limits[field] !== null && spent[field] >= limits[field]);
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
        throw (budgetExhausted = Object.assign(Error('Segment minute budget exhausted'), {budgetExhausted: true}));
      for (const field of ['steps', 'tokens', 'rounds']) {
        if (limits[field] !== null && spent[field] >= limits[field])
          throw (budgetExhausted = Object.assign(Error('Segment ' + field + ' budget exhausted'), {budgetExhausted: true}));
      }
    };
    try {
      if (!exhaustedBefore) await body({report, consume, signal: controller.signal, deadline});
    } catch (error) {
      if (error !== budgetExhausted) throw error;
      // Budget exhaustion ends the segment at this boundary; the verdict
      // below still requires durable progress to count as healthy.
    }
    // Minutes actually elapsed in this segment count against the cumulative
    // allowance (floored to whole minutes so the carry stays integer-valid).
    const elapsedMinutes = limits.minutes === null ? 0 : Math.max(0, Math.floor((this.now() - startedAt) / 60000));
    const budgetRemaining = {};
    for (const field of BUDGET_FIELDS) {
      if (limits[field] === null) continue;
      budgetRemaining[field] =
        field === 'minutes'
          ? Math.max(0, limits[field] - spent[field] - elapsedMinutes)
          : Math.max(0, limits[field] - spent[field]);
    }
    const checkpoint = this.repo.commitCheckpoint(taskId, {
      expectedRevision,
      completedSteps: snapshot.completedSteps,
      artifactHashes: snapshot.artifactHashes,
      nextStep: snapshot.nextStep,
      budgetRemaining: Object.keys(budgetRemaining).length ? budgetRemaining : null,
    });
    // A segment that overran its cumulative minute window is exhausted even
    // when its body never called consume (the deadline is enforced here too).
    if (deadline !== null && this.now() >= deadline && budgetExhausted === null)
      budgetExhausted = Error('Segment minute budget exhausted');
    const progressed = !SegmentRunner.same(before, snapshot);
    const exhausted = budgetExhausted !== null || exhaustedBefore;
    return {
      verdict: progressed ? 'progress' : 'stalled',
      // Alpha contract §4 (slice 1): the stall taxonomy is explicit —
      // legitimate progress, exhausted budget, or no progress. Callers map
      // these to honest typed waits; 'resource' is never a default label.
      reason: progressed ? 'progress' : exhausted ? 'budget_exhausted' : 'no_progress',
      budgetExhausted: exhausted,
      checkpointId: checkpoint.checkpoint_id,
      taskRevision: expectedRevision,
      budgetRemaining: Object.keys(budgetRemaining).length ? budgetRemaining : null,
      snapshot,
    };
  }
}

module.exports = {SegmentRunner, BUDGET_FIELDS};