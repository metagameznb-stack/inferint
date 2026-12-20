"use strict";
// Explicitly installed by a future runtime migration. No database is opened here.
// The caller supplies its existing transaction and protected-record codec.
const C = require("./contracts.cjs");
class SqliteLearningRepository {
  static install(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS learning_entries (
        id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS learning_owner ON learning_entries(owner_id);
      CREATE TABLE IF NOT EXISTS learning_history (
        entry_id TEXT NOT NULL REFERENCES learning_entries(id), revision INTEGER NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(entry_id,revision));
      CREATE TABLE IF NOT EXISTS learning_outcomes (
        id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, body TEXT NOT NULL);
    `);
  }
  constructor({ db, transaction, seal, open }) {
    if (!db || [transaction, seal, open].some((fn) => typeof fn !== "function"))
      throw Error(
        "Learning requires host storage, transactions and protected-record codecs",
      );
    Object.assign(this, { db, transaction, seal, open });
  }
  decode(row) {
    if (!row) return null;
    const entry = C.sync(
      this.open(row.body, "entry:" + row.id + ":" + row.revision),
    );
    if (
      entry.schema !== "inferint.lesson/1" ||
      entry.id !== row.id ||
      entry.revision !== row.revision ||
      entry.scope?.ownerId !== row.owner_id ||
      !C.STATES.includes(entry.status)
    )
      throw Error("Learning record identity mismatch");
    return C.copy(entry);
  }
  get(id) {
    return this.decode(
      this.db
        .prepare("SELECT * FROM learning_entries WHERE id=?")
        .get(C.reference(id)),
    );
  }
  list(ownerId) {
    return this.db
      .prepare("SELECT * FROM learning_entries WHERE owner_id=? ORDER BY rowid")
      .all(C.reference(ownerId))
      .map((row) => this.decode(row));
  }
  insert(entry) {
    const body = C.sync(
      this.seal(entry, "entry:" + entry.id + ":" + entry.revision),
    );
    this.db
      .prepare("INSERT INTO learning_entries VALUES(?,?,?,?)")
      .run(entry.id, entry.scope.ownerId, entry.revision, body);
    this.db
      .prepare("INSERT INTO learning_history VALUES(?,?,?)")
      .run(entry.id, entry.revision, body);
  }
  replace(entry, expectedRevision) {
    if (entry.revision !== expectedRevision + 1)
      throw Error("Learning revision must advance once");
    const body = C.sync(
      this.seal(entry, "entry:" + entry.id + ":" + entry.revision),
    );
    const result = this.db
      .prepare(
        "UPDATE learning_entries SET revision=?,body=? WHERE id=? AND owner_id=? AND revision=?",
      )
      .run(
        entry.revision,
        body,
        entry.id,
        entry.scope.ownerId,
        expectedRevision,
      );
    if (result.changes !== 1)
      throw Error("Learning entry changed; refresh before continuing");
    this.db
      .prepare("INSERT INTO learning_history VALUES(?,?,?)")
      .run(entry.id, entry.revision, body);
  }
  history(entry) {
    return this.db
      .prepare(
        "SELECT revision,body FROM learning_history WHERE entry_id=? ORDER BY revision",
      )
      .all(entry.id)
      .map((row) =>
        this.decode({ ...row, id: entry.id, owner_id: entry.scope.ownerId }),
      );
  }
  putOutcome(outcome) {
    const old = this.db
      .prepare("SELECT body FROM learning_outcomes WHERE id=?")
      .get(outcome.id);
    if (old) {
      const actual = C.sync(this.open(old.body, "outcome:" + outcome.id));
      if (C.hash(actual) !== C.hash(outcome))
        throw Error("Learning outcome already has different evidence");
      return { duplicate: true };
    }
    this.db
      .prepare("INSERT INTO learning_outcomes VALUES(?,?,?)")
      .run(
        outcome.id,
        outcome.ownerId,
        C.sync(this.seal(outcome, "outcome:" + outcome.id)),
      );
    return { duplicate: false };
  }
  outcomes(ownerId) {
    return this.db
      .prepare(
        "SELECT id,body FROM learning_outcomes WHERE owner_id=? ORDER BY rowid",
      )
      .all(C.reference(ownerId))
      .map((row) => {
        const value = C.sync(this.open(row.body, "outcome:" + row.id));
        if (
          value.schema !== "inferint.learning-outcome/1" ||
          value.ownerId !== ownerId ||
          value.id !== row.id
        )
          throw Error("Learning outcome identity mismatch");
        return C.copy(value);
      });
  }
}
module.exports = { SqliteLearningRepository };
