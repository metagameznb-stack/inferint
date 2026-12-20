"use strict";
const { randomUUID } = require("node:crypto"),
  C = require("./contracts.cjs"),
  Retrieval = require("./retrieval.cjs");

class LearningService {
  constructor({
    repository,
    authorize,
    sources,
    scan,
    now = Date.now,
    id = randomUUID,
  }) {
    if (
      !repository ||
      ["transaction", "get", "list", "insert", "replace", "history"].some(
        (method) => typeof repository[method] !== "function",
      ) ||
      [authorize, sources?.resolve, scan, now, id].some(
        (fn) => typeof fn !== "function",
      )
    )
      throw Error(
        "Learning requires explicit host authorization, provenance and scanning ports",
      );
    Object.assign(this, { repository, authorize, sources, scan, now, id });
  }
  access(action, context, binding = {}) {
    const bound = C.scope(context);
    if (C.sync(this.authorize(action, C.copy(bound), C.copy(binding))) !== true)
      throw Error("Learning access denied");
    return bound;
  }
  source(ref, context, kind) {
    ref = C.sourceRef(ref);
    const value = C.sync(this.sources.resolve(C.copy(ref), C.copy(context)));
    if (
      !value ||
      value.eligible !== true ||
      value.id !== ref.id ||
      value.revision !== ref.revision ||
      value.hash !== ref.hash ||
      value.ownerId !== context.ownerId ||
      (value.projectId ?? null) !== context.projectId
    )
      throw Error(
        "Learning source is excluded, changed or outside the approved scope",
      );
    if (
      !(
        (value.kind === "user-message" && value.role === "user") ||
        (value.kind === "verified-task" && value.verified === true)
      ) ||
      (kind === "preference" && value.kind !== "user-message")
    )
      throw Error(
        "Learning requires a user statement or host-verified task evidence",
      );
    return C.copy(value);
  }
  eligible(entry, context) {
    if (!C.visible(entry, context) || entry.status !== "accepted") return false;
    // Source checks use the entry's scope, never broadened to another project.
    try {
      this.source(entry.source, entry.scope, entry.kind);
      return true;
    } catch {
      return false;
    }
  }
  entry(id, context) {
    const entry = this.repository.get(C.reference(id));
    if (!entry || !C.visible(entry, context))
      throw Error("Learning entry not found in this scope");
    return entry;
  }
  propose(input, context) {
    return this.proposeMany([input], context)[0];
  }
  proposeMany(inputs, context) {
    const bound = C.scope(context);
    if (!Array.isArray(inputs) || inputs.length > C.LIMITS.proposals)
      throw Error("Learning proposal batch exceeds limits");
    const candidates = inputs.map(C.lesson);
    const binding = {
      candidates: candidates.map((candidate) => C.hash(candidate)),
    };
    this.access("propose", bound, binding);
    for (const candidate of candidates) {
      if (!C.sameScope(candidate.scope, bound))
        throw Error("Learning cannot expand its source scope");
      this.source(candidate.source, bound, candidate.kind);
      if (C.sync(this.scan(C.copy(candidate), C.copy(bound))) !== true)
        throw Error("Learning candidate requires review or is blocked");
    }
    return this.repository.transaction(() => {
      for (const candidate of candidates)
        this.source(candidate.source, bound, candidate.kind);
      this.access("propose", bound, binding);
      return candidates.map((candidate) =>
        this.insertProposal(candidate, bound),
      );
    });
  }
  insertProposal(candidate, bound) {
    const entries = this.repository.list(bound.ownerId),
      related = entries.filter((entry) => C.family(entry, candidate));
    const duplicate = related.find(
      (entry) =>
        ["proposed", "accepted"].includes(entry.status) &&
        entry.text === candidate.text &&
        C.hash(entry.source) === C.hash(candidate.source),
    );
    if (duplicate) return { duplicate: true, entry: duplicate };
    if (entries.length >= C.LIMITS.entries)
      throw Error("Learning entry budget reached");
    const current = related.find((entry) => entry.status === "accepted"),
      timestamp = this.now();
    const entry = {
      schema: "inferint.lesson/1",
      id: C.reference(this.id()),
      ...candidate,
      status: "proposed",
      revision: 1,
      replaces: current ? { id: current.id, revision: current.revision } : null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.repository.insert(entry);
    return { duplicate: false, entry: C.copy(entry) };
  }
  accept(input, context) {
    C.exact(input, ["id", "expectedRevision", "revive"]);
    if (input.revive !== undefined && typeof input.revive !== "boolean")
      throw Error("Invalid learning revival decision");
    const bound = this.access("review", context, input);
    return this.repository.transaction(() => {
      this.access("review", bound, input);
      const entry = this.entry(input.id, bound);
      C.versioned(entry, input.expectedRevision);
      if (!C.sameScope(entry.scope, bound) || entry.status !== "proposed")
        throw Error("Review a proposed entry in its exact scope");
      this.source(entry.source, entry.scope, entry.kind);
      if (C.sync(this.scan(C.copy(entry), C.copy(bound))) !== true)
        throw Error("Learning candidate is blocked");
      const related = this.repository
        .list(bound.ownerId)
        .filter((other) => C.family(other, entry));
      const current = related.find((other) => other.status === "accepted");
      if (!current && related.some((other) => other.status === "forgotten")) {
        if (input.revive !== true)
          throw Error("Forgotten lesson needs an explicit revival decision");
        this.access("revive", bound);
      }
      if (entry.replaces) {
        if (
          !current ||
          current.id !== entry.replaces.id ||
          current.revision !== entry.replaces.revision
        )
          throw Error(
            "Learning correction is stale; propose it against the current lesson",
          );
      } else if (current)
        throw Error(
          "Learning conflict; propose a correction against the current lesson",
        );
      this.access("review", bound, input);
      if (current)
        this.repository.replace(
          {
            ...current,
            status: "superseded",
            revision: current.revision + 1,
            updatedAt: this.now(),
          },
          current.revision,
        );
      const next = {
        ...entry,
        status: "accepted",
        revision: entry.revision + 1,
        updatedAt: this.now(),
      };
      this.repository.replace(next, entry.revision);
      return C.copy(next);
    });
  }
  reject(input, context) {
    C.exact(input, ["id", "expectedRevision"]);
    const bound = this.access("review", context, input);
    return this.repository.transaction(() => {
      this.access("review", bound, input);
      const entry = this.entry(input.id, bound);
      C.versioned(entry, input.expectedRevision);
      if (!C.sameScope(entry.scope, bound) || entry.status !== "proposed")
        throw Error("Only a pending proposal can be rejected");
      const next = {
        ...entry,
        status: "rejected",
        revision: entry.revision + 1,
        updatedAt: this.now(),
      };
      this.repository.replace(next, entry.revision);
      return next;
    });
  }
  forget(input, context) {
    C.exact(input, ["id", "expectedRevision"]);
    const bound = this.access("forget", context, input);
    return this.repository.transaction(() => {
      this.access("forget", bound, input);
      const entry = this.entry(input.id, bound);
      C.versioned(entry, input.expectedRevision);
      if (!C.sameScope(entry.scope, bound))
        throw Error("Forget lessons in their exact scope");
      const related = this.repository
        .list(bound.ownerId)
        .filter((other) => C.family(other, entry));
      for (const other of related)
        if (other.status !== "forgotten")
          this.repository.replace(
            {
              ...other,
              text: null,
              status: "forgotten",
              revision: other.revision + 1,
              updatedAt: this.now(),
            },
            other.revision,
          );
      return { forgotten: true, id: entry.id };
    });
  }
  list(context) {
    const bound = this.access("inspect", context);
    return this.repository
      .list(bound.ownerId)
      .filter((entry) => C.visible(entry, bound));
  }
  history(id, context) {
    const bound = this.access("inspect", context),
      entry = this.entry(id, bound);
    // Forgotten content is never re-exposed through this public history API.
    return entry.status === "forgotten" ? [] : this.repository.history(entry);
  }
  snapshot(context, { query = "", maxChars = C.LIMITS.snapshot } = {}) {
    const bound = this.access("read", context);
    return Retrieval.buildSnapshot(
      this.repository.list(bound.ownerId),
      bound,
      { query, maxChars },
      (entry) => this.eligible(entry, bound),
    );
  }
  validateSnapshot(snapshot, context) {
    const bound = this.access("read", context);
    C.exact(snapshot, [
      "schema",
      "scope",
      "authority",
      "generation",
      "entries",
      "fingerprint",
    ]);
    const { fingerprint, ...body } = snapshot;
    if (
      body.schema !== "inferint.learning-snapshot/1" ||
      body.authority !== "reference-only" ||
      !C.sameScope(C.scope(body.scope), bound) ||
      !Array.isArray(body.entries) ||
      body.entries.length > C.LIMITS.entries ||
      C.hash(body) !== fingerprint
    )
      throw Error("Invalid learning snapshot");
    if (
      new Set(body.entries.map((item) => item?.id)).size !==
        body.entries.length ||
      body.entries.reduce(
        (total, item) => total + JSON.stringify(item).length,
        0,
      ) > C.LIMITS.snapshot
    )
      throw Error("Invalid learning snapshot entry budget");
    const current = Retrieval.admitted(
      this.repository.list(bound.ownerId),
      bound,
      (entry) => this.eligible(entry, bound),
    );
    if (body.generation !== Retrieval.generation(current))
      throw Error("Learning context changed; refresh at a safe boundary");
    for (const item of body.entries) {
      const entry = this.entry(item.id, bound);
      if (
        !this.eligible(entry, bound) ||
        C.hash(item) !== C.hash(Retrieval.contextEntry(entry))
      )
        throw Error("Learning context changed; refresh at a safe boundary");
    }
    return { valid: true };
  }
  skillDraft(input, context) {
    C.exact(input, ["id", "expectedRevision", "includeProposed"]);
    if (
      input.includeProposed !== undefined &&
      typeof input.includeProposed !== "boolean"
    )
      throw Error("Invalid learning proposal export choice");
    const bound = this.access("export-skill", context, input),
      entry = this.entry(input.id, bound);
    C.versioned(entry, input.expectedRevision);
    const pending =
      input.includeProposed === true && entry.status === "proposed";
    if (entry.kind !== "procedure" || !(pending || this.eligible(entry, bound)))
      throw Error("Export a current accepted procedure");
    if (pending) this.source(entry.source, entry.scope, entry.kind);
    if (C.sync(this.scan(C.copy(entry), C.copy(bound))) !== true)
      throw Error("Learning procedure is blocked");
    return require("./skill-bridge.cjs").toSkillDraft(entry);
  }
}
module.exports = { LearningService };
