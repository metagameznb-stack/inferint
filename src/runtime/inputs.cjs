"use strict";
// Input custody is separate from tool-output delivery. Text is sealed with the
// runtime key; adding it to an execution checkpoint and acknowledging it share
// the execution transaction. No input authorizes a new executable or policy.
const crypto = require("node:crypto");
const uuid = (v) => typeof v === "string" && /^[a-f0-9-]{36}$/.test(v);
class Inputs {
  constructor(runtime) {
    this.runtime = runtime;
    this.db = runtime.db;
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS execution_inputs (seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,chat_id TEXT NOT NULL,epoch TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,digest TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL);`,
    );
    this.db
      .prepare(
        "UPDATE execution_inputs SET state='review' WHERE state='dispatching'",
      )
      .run();
  }
  body(row) {
    return this.runtime.queue.open(row.body, "execution-input:" + row.id);
  }
  enqueue(p) {
    if (
      !p ||
      Object.keys(p).some(
        (k) =>
          ![
            "id",
            "chatId",
            "kind",
            "text",
            "author",
            "route",
            "scopeUnchanged",
          ].includes(k),
      ) ||
      !uuid(p.id) ||
      !uuid(p.chatId) ||
      !["adjust", "next"].includes(p.kind) ||
      typeof p.text !== "string" ||
      !p.text.trim() ||
      p.text.length > 20000 ||
      typeof p.author !== "string" ||
      p.author.length > 100 ||
      typeof p.route !== "string" ||
      !/^[a-f0-9]{64}$/.test(p.route)
    )
      throw Error("Invalid queued input");
    const prior = this.db
        .prepare("SELECT * FROM execution_inputs WHERE id=?")
        .get(p.id),
      payload = {
        text: p.text,
        author: p.author,
        route: p.route,
        scopeUnchanged: p.scopeUnchanged === true,
      },
      digest = crypto
        .createHash("sha256")
        .update(JSON.stringify(payload))
        .digest("hex");
    if (prior) {
      if (
        prior.chat_id !== p.chatId ||
        prior.kind !== p.kind ||
        prior.digest !== digest
      )
        throw Error("Input identity was reused with different content");
      return { id: prior.id, state: prior.state };
    }
    const row = this.runtime.executions.row(p.chatId);
    if (
      !row ||
      row.owner !== "runtime" ||
      !["starting", "running"].includes(row.status)
    )
      throw Error("The run ended; send a new message instead");
    const view = this.runtime.executions.read(p.chatId).value;
    if(view.config.automation)throw Error('Control scheduled runs in Automations; stop or review the schedule instead.');
    if (
      p.kind === "adjust" &&
      (view.config.action === "compact" ||
        view.config.observationOnly ||
        view.config.spokenAnswer ||
        view.config.input)
    )
      throw Error(
        "Use Do this next for attachment, spoken, screen or context-compression work",
      );
    if (
      p.kind === "adjust" &&
      view.config.mode !== "chat" &&
      !payload.scopeUnchanged
    )
      throw Error(
        "Confirm this correction keeps the accepted task scope and checks",
      );
    if (
      this.db
        .prepare(
          "SELECT count(*) n FROM execution_inputs WHERE chat_id=? AND state IN ('pending','dispatching','review')",
        )
        .get(p.chatId).n >= 32 ||
      this.db
        .prepare(
          "SELECT count(*) n FROM execution_inputs WHERE state IN ('pending','dispatching','review')",
        )
        .get().n >= 5000
    )
      throw Error("Review or clear queued inputs before adding more");
    this.db
      .prepare(
        "INSERT INTO execution_inputs(id,chat_id,epoch,kind,state,digest,body,created) VALUES (?,?,?,?,'pending',?,?,?)",
      )
      .run(
        p.id,
        p.chatId,
        row.epoch,
        p.kind,
        digest,
        this.runtime.queue.seal(payload, "execution-input:" + p.id),
        Date.now(),
      );
    return { id: p.id, state: "pending" };
  }
  list(chatId) {
    if (!uuid(chatId)) throw Error("Invalid conversation");
    return this.db
      .prepare(
        "SELECT * FROM execution_inputs WHERE chat_id=? AND state IN ('pending','dispatching','review') ORDER BY seq",
      )
      .all(chatId)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        state: r.state,
        epoch: r.epoch,
        created: r.created,
        ...this.body(r),
      }));
  }
  cancel({ chatId, id }) {
    const row = this.db
      .prepare("SELECT * FROM execution_inputs WHERE id=? AND chat_id=?")
      .get(id, chatId);
    if (!row || !["pending", "review"].includes(row.state))
      throw Error("This input was already delivered or dispatched");
    this.db
      .prepare(
        "UPDATE execution_inputs SET state='cancelled',body='' WHERE id=?",
      )
      .run(id);
    return { cancelled: true };
  }
  pause(chatId) {
    if (!uuid(chatId)) throw Error("Invalid conversation");
    this.db
      .prepare(
        "UPDATE execution_inputs SET state='review' WHERE chat_id=? AND state='pending'",
      )
      .run(chatId);
    return { paused: true };
  }
  boundary({ chat, epoch, save }) {
    const rows = this.db
      .prepare(
        "SELECT * FROM execution_inputs WHERE chat_id=? AND epoch=? AND kind='adjust' AND state='pending' ORDER BY seq LIMIT 8",
      )
      .all(chat.id, epoch);
    if (!rows.length) return 0;
    const before = chat.messages;
    chat.messages = [
      ...before,
      ...rows.map((r) => ({
        id: r.id,
        role: "user",
        content: this.body(r).text,
        status: "complete",
        queuedInput: { epoch, digest: r.digest, kind: "adjust" },
      })),
    ];
    try {
      save();
    } catch (e) {
      chat.messages = before;
      throw e;
    }
    return rows.length;
  }
  acknowledge(chatId, epoch, messages) {
    for (const m of messages.slice(-32)) {
      // Imported and older conversations can contain messages without IDs.
      // They cannot acknowledge an admitted input, and remain valid history.
      if (typeof m.id !== "string") continue;
      const followup = this.db
        .prepare(
          "SELECT * FROM execution_inputs WHERE id=? AND chat_id=? AND state='dispatching' AND kind='next'",
        )
        .get(m.id, chatId);
      if (followup) {
        if (m.role !== "user" || m.content !== this.body(followup).text)
          throw Error("Follow-up checkpoint proof differs");
        this.db
          .prepare(
            "UPDATE execution_inputs SET state='in-context',body='' WHERE id=?",
          )
          .run(followup.id);
      }
      if (!m.queuedInput || m.queuedInput.epoch !== epoch) continue;
      const row = this.db
        .prepare(
          "SELECT * FROM execution_inputs WHERE id=? AND chat_id=? AND epoch=? AND state='pending' AND kind='adjust'",
        )
        .get(m.id, chatId, epoch);
      if (!row) continue;
      if (
        m.queuedInput.digest !== row.digest ||
        m.content !== this.body(row).text ||
        m.role !== "user"
      )
        throw Error("Input checkpoint proof differs");
      this.db
        .prepare(
          "UPDATE execution_inputs SET state='in-context',body='' WHERE id=?",
        )
        .run(row.id);
    }
  }
  claimNext({ chatId, route, author }) {
    const row = this.db
      .prepare(
        "SELECT * FROM execution_inputs WHERE chat_id=? AND state='pending' AND kind='next' ORDER BY seq LIMIT 1",
      )
      .get(chatId);
    if (!row) return null;
    const p = this.body(row);
    if (p.route !== route || p.author !== author)
      throw Error(
        "Queued input model or owner changed; review it before continuing",
      );
    const execution = this.runtime.executions.row(chatId);
    if (execution?.owner === "runtime")
      throw Error("Recover or finish the current execution first");
    this.db
      .prepare(
        "UPDATE execution_inputs SET state='dispatching' WHERE id=? AND state='pending'",
      )
      .run(row.id);
    return { id: row.id, text: p.text };
  }
  settle({ chatId, id, started }) {
    const row = this.db
      .prepare("SELECT * FROM execution_inputs WHERE id=? AND chat_id=?")
      .get(id, chatId);
    if (!row || !["dispatching", "in-context"].includes(row.state))
      throw Error("Input dispatch changed");
    if (row.state === "in-context") return { state: row.state };
    this.db
      .prepare("UPDATE execution_inputs SET state=? WHERE id=?")
      .run("review", id);
    return { state: "review", started: !!started };
  }
}
module.exports = { Inputs };
