"use strict";
const C = require("./contracts.cjs");
class LearningOutcomes {
  constructor({ learning, evidence }) {
    if (
      !learning ||
      typeof evidence?.resolve !== "function" ||
      ["putOutcome", "outcomes"].some(
        (method) => typeof learning.repository[method] !== "function",
      )
    )
      throw Error("Learning outcomes require host verification evidence");
    Object.assign(this, { learning, evidence });
  }
  record(input, context) {
    C.exact(input, ["entryId", "entryRevision", "runId", "receiptId"]);
    const bound = this.learning.access("record-outcome", context);
    C.reference(input.runId);
    C.reference(input.receiptId);
    C.revision(input.entryRevision);
    return this.learning.repository.transaction(() => {
      this.learning.access("record-outcome", bound);
      const entry = this.learning.entry(input.entryId, bound);
      if (entry.status === "forgotten")
        throw Error("Forgotten lessons cannot gain new outcomes");
      const used = this.learning.repository
        .history(entry)
        .find(
          (old) =>
            old.revision === input.entryRevision && old.status === "accepted",
        );
      if (!used)
        throw Error("Outcome must refer to a reviewed lesson revision");
      const receipt = C.sync(
        this.evidence.resolve(input.receiptId, C.copy(bound)),
      );
      if (
        !receipt ||
        receipt.verified !== true ||
        receipt.id !== input.receiptId ||
        !C.sameScope(C.scope(receipt.scope), bound) ||
        receipt.runId !== input.runId ||
        !["passed", "failed", "corrected"].includes(receipt.outcome) ||
        !Array.isArray(receipt.lessons) ||
        !receipt.lessons.some(
          (item) =>
            item.id === entry.id && item.revision === input.entryRevision,
        )
      )
        throw Error(
          "Learning outcome needs an actual host receipt bound to this run and lesson",
        );
      const outcome = {
        schema: "inferint.learning-outcome/1",
        id: C.hash([bound, input.runId, entry.id, input.entryRevision]),
        ownerId: bound.ownerId,
        scope: bound,
        entryId: entry.id,
        entryRevision: input.entryRevision,
        runId: input.runId,
        receiptId: input.receiptId,
        outcome: receipt.outcome,
      };
      if (
        this.learning.repository.outcomes(bound.ownerId).length >= 5000 &&
        !this.learning.repository
          .outcomes(bound.ownerId)
          .some((old) => old.id === outcome.id)
      )
        throw Error("Learning outcome budget reached");
      return { ...this.learning.repository.putOutcome(outcome), outcome };
    });
  }
  list(context) {
    const bound = this.learning.access("inspect", context);
    return this.learning.repository
      .outcomes(bound.ownerId)
      .filter((outcome) => C.visible({ scope: outcome.scope }, bound));
  }
}
module.exports = { LearningOutcomes };
