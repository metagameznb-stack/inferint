"use strict";
// Combine model questions with actual host diagnostics. Proposed advice remains
// visibly proposed; an answer cannot grant a command, permission or new scope.
const { attention } = require("../../tasks/attention.cjs"),
  { digest } = require("./definition.cjs");
function describe(chat, p) {
  const item = attention(chat),
    t = chat.taskRecord;
  if (!item || item.retry) return null;
  const b = t.blocker || {},
    episodes = t.diagnosticRecovery?.episodes || [],
    kind =
      b.kind ||
      b.category ||
      (/budget/i.test(t.reason)
        ? "budget"
        : /memory|resource/i.test(t.reason)
          ? "resource"
          : "unknown");
  const ids = t.projectStep?.criterionIds || t.criteria.map((c) => c.id),
    requirementIds = p.spec.requirements
      .filter((r) =>
        t.criteria.some(
          (c) => ids.includes(c.id) && c.label.startsWith(r.id + ":"),
        ),
      )
      .map((r) => r.id);
  const defaults = {
    requirement: [
      "Clarify the acceptance behaviour",
      "A changed requirement creates a draft revision for review; a clarification preserves the accepted scope.",
    ],
    permission: [
      "Review the missing permission or choose an approved alternative",
      "This reply grants no operating-system or tool permission.",
    ],
    dependency: [
      "Provide the dependency through approved setup",
      "Nothing is installed or downloaded by this answer.",
    ],
    resource: [
      "Wait for resources or review a smaller approved workload",
      "Resource limits are not raised and models are not unloaded by this answer.",
    ],
    budget: [
      "Review remaining scope and create a new bounded task if needed",
      "Used execution budgets are retained.",
    ],
  }[kind] || [
    "Review the recorded diagnostics and choose a different approach",
    "Known repair opportunities stay with the existing bounded diagnostic recovery.",
  ];
  return {
    id: digest([item.id, p.id, t.id]),
    attentionId: item.id,
    projectId: p.id,
    taskId: t.id,
    stepId: t.projectStep?.itemId || null,
    requirementIds,
    kind,
    question: b.question || item.question || item.reason,
    reason: item.reason,
    pending: !!t.pending,
    evidence: episodes.slice(-3).map((e) => ({
      command: e.command,
      category: e.category,
      excerpt: e.excerpt,
      attempts: e.attempts,
      maxAttempts: require("../../tasks/diagnostic-recovery.cjs").MAX_ATTEMPTS,
    })),
    attemptedRecovery: {
      used: t.usage.recoveries,
      limit: t.limits.maxRecoveries,
      rounds: t.usage.rounds,
      actions: t.usage.actions,
    },
    recommendedOption: b.recommendedOption || defaults[0],
    effect: b.effect || defaults[1],
    adviceSource: b.recommendedOption ? "model proposal" : "host guidance",
  };
}
module.exports = { describe };
