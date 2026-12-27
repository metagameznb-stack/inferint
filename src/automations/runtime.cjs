"use strict";
// Durable authority and fire/output custody share the existing protected runtime
// transaction/key. A claim advances the schedule before work can start.
const crypto = require("node:crypto"),
  D = require("./definition.cjs"),
  S = require("./schedule.cjs"),
  { EventRegistry } = require("./events.cjs");
const bound = (v, n = 48000) => {
  if (Buffer.byteLength(JSON.stringify(v)) > n)
    throw Error("Automation record exceeds its storage budget");
  return v;
};
// Local wall-time stamp of a UTC instant in a named zone (audit metadata for
// the occurrence identity; policy and scheduling stay on the UTC instant).
function localStamp(at, timeZone) {
  const p = S.parts(at, timeZone),
    pad = (n) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
class AutomationRecords {
  constructor(runtime, events = {}) {
    this.r = runtime;
    this.db = runtime.db;
    // UA-A02: durable bounded event registry alongside the job/fire/output
    // custody. Host registers producers; event payloads are data, never
    // authorization. Stage 2: accepted events request fires for subscribed
    // jobs through the existing manual-request custody.
    this.events = new EventRegistry(runtime, {
      ...events,
      onAccepted: (envelope) => this.triggerFromEvent(envelope),
    });
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS automation_jobs(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,state TEXT NOT NULL,next_due INTEGER,requested_at INTEGER,body TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS automation_fires(id TEXT PRIMARY KEY,job_id TEXT NOT NULL,revision INTEGER NOT NULL,slot TEXT NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,lease TEXT NOT NULL,chat_id TEXT,body TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,UNIQUE(job_id,slot));
 CREATE TABLE IF NOT EXISTS automation_outputs(seq INTEGER PRIMARY KEY AUTOINCREMENT,fire_id TEXT UNIQUE NOT NULL,job_id TEXT NOT NULL,state TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL,read_at INTEGER);
 CREATE INDEX IF NOT EXISTS automation_fires_history ON automation_fires(job_id,created DESC);
 CREATE INDEX IF NOT EXISTS automation_fires_active ON automation_fires(state);`);
  }
  // UA-A02 stage 3: host bootstrap registers event producers once, at boot.
  // The registry validates every entry; a malformed or duplicate producer
  // list fails the boot (fail-closed) so a bad list can never silently
  // disable triggers or half-register.
  registerEventProducers(list) {
    if (!Array.isArray(list) || list.length > 8)
      throw Error("Invalid event producer list");
    for (const producer of list) {
      if (!producer || typeof producer !== "object" || Array.isArray(producer))
        throw Error("Invalid event producer");
      this.events.registerProducer(producer.id, producer.types);
    }
    return this.events.producers.size;
  }
  // UA-A02 stage 2: accepted event -> request a fire for every enabled job
  // subscribed to it. NON-transactional: composed into the caller's (record)
  // transaction so event and trigger are atomic. Coalescing: one pending
  // request per job (requested_at is a single slot — N events between ticks
  // = one fire). Self-trigger: the event's origin job is never triggered by
  // its own event. Revocation: paused/removed jobs are not scanned.
  triggerFromEvent(envelope) {
    let requested = 0;
    const now = this.r.now();
    for (const row of this.db
      .prepare('SELECT id,body FROM automation_jobs WHERE state=\'enabled\'')
      .all()) {
      const j = this.open(row.body, 'automation-job:' + row.id),
        subs = j.definition.events || [];
      if (
        !subs.some(
          (s) =>
            s.type === envelope.type &&
            (!s.subject || s.subject === envelope.subject),
        )
      )
        continue;
      if (
        envelope.origin !== null &&
        envelope.origin !== undefined &&
        envelope.origin === row.id
      )
        continue;
      const current = this.db
        .prepare('SELECT requested_at FROM automation_jobs WHERE id=?')
        .get(row.id);
      if (current.requested_at !== null) continue;
      this.db
        .prepare('UPDATE automation_jobs SET requested_at=?,updated=? WHERE id=?')
        .run(now, now, row.id);
      requested += 1;
    }
    return requested;
  }
  seal(value, aad) {
    return this.r.queue.seal(bound(value), aad);
  }
  open(value, aad) {
    return this.r.queue.open(value, aad);
  }
  job(id) {
    if (!D.uuid(id)) throw Error("Invalid automation");
    const row = this.db
      .prepare("SELECT * FROM automation_jobs WHERE id=?")
      .get(id);
    if (!row) throw Error("Automation not found");
    return {
      ...row,
      ...this.open(row.body, "automation-job:" + id),
      body: undefined,
    };
  }
  status() {
    const jobs = this.db
      .prepare(
        "SELECT id FROM automation_jobs WHERE state!='removed' ORDER BY created DESC LIMIT 32",
      )
      .all()
      .map(({ id }) => {
        const j = this.job(id);
        return {
          id,
          revision: j.revision,
          state: j.state,
          title: j.definition.title,
          kind: j.definition.kind,
          schedule: S.describe(j.definition.schedule),
          // Alpha contract §4 (slice 1): the job surface exposes the full
          // reviewed definition facts — objective, time zone, allowed tools
          // and budget — not just the schedule line.
          objective: j.definition.prompt,
          timeZone: j.definition.schedule.timeZone,
          allowedTools: j.definition.tools,
          checkIds: j.definition.checkIds,
          limits: j.definition.limits,
          nextDueAt: j.next_due,
          requestedAt: j.requested_at,
          updated: j.updated,
        };
      });
    return {
      schema: "inferint.automations/1",
      jobs,
      active: this.db
        .prepare(
          "SELECT id,job_id,chat_id,state FROM automation_fires WHERE state IN ('claimed','running')",
        )
        .all(),
      unread: this.db
        .prepare(
          "SELECT count(*) n FROM automation_outputs WHERE read_at IS NULL",
        )
        .get().n,
      availableWhile:
        "Inferint and required services are running; no sleep wake-up or pre-sign-in execution",
      missedPolicy:
        "One catch-up per automation; older missed intervals are coalesced",
      clockPolicy:
        "Skipped local times are skipped; repeated local times run once at the first occurrence",
    };
  }
  save({ id = null, expectedRevision = null, definition, binding, creator }) {
    definition = D.validate(definition);
    bound(binding, 24000);
    if (
      !binding ||
      typeof binding.hash !== "string" ||
      binding.hash !== D.hash(binding.value) ||
      !["desktop", "portal"].includes(creator)
    )
      throw Error("Invalid reviewed automation binding");
    const now = this.r.now(),
      next = S.next(definition.schedule, now);
    if (next === null || next - now > 366 * S.DAY)
      throw Error("Choose a first occurrence within one year");
    return this.r.transaction(() => {
      let revision = 1;
      if (id) {
        const old = this.job(id);
        if (old.state === "removed" || old.revision !== expectedRevision)
          throw Error("Automation changed; review again");
        revision = old.revision + 1;
      } else {
        id = crypto.randomUUID();
        if (
          this.db
            .prepare(
              "SELECT count(*) n FROM automation_jobs WHERE state!='removed'",
            )
            .get().n >= 32
        )
          throw Error(
            "Pause/remove an automation before creating more than 32",
          );
      }
      const body = this.seal(
        { definition, binding, creator },
        "automation-job:" + id,
      );
      this.db
        .prepare(
          "INSERT INTO automation_jobs VALUES (?,?,?, ?,NULL,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,state=excluded.state,next_due=excluded.next_due,requested_at=NULL,body=excluded.body,updated=excluded.updated",
        )
        .run(id, revision, "enabled", next, body, now, now);
      return this.job(id);
    });
  }
  change({ id, revision, action }) {
    if (!["pause", "remove", "request"].includes(action))
      throw Error("Unknown automation action");
    return this.r.transaction(() => {
      const j = this.job(id);
      if (j.revision !== revision || j.state === "removed")
        throw Error("Automation changed; refresh first");
      if (action === "request") {
        if (j.state !== "enabled")
          throw Error("Review and resume this automation first");
        if (
          this.db
            .prepare(
              "SELECT 1 FROM automation_fires WHERE job_id=? AND state IN ('claimed','running')",
            )
            .get(id)
        )
          throw Error("This automation is already running");
        this.db
          .prepare(
            "UPDATE automation_jobs SET requested_at=COALESCE(requested_at,?),updated=? WHERE id=?",
          )
          .run(this.r.now(), this.r.now(), id);
      } else
        this.db
          .prepare(
            "UPDATE automation_jobs SET state=?,revision=revision+1,requested_at=NULL,updated=? WHERE id=?",
          )
          .run(action === "pause" ? "paused" : "removed", this.r.now(), id);
      return this.status();
    });
  }
  due() {
    const rows = this.db
      .prepare(
        "SELECT id,revision,next_due,requested_at FROM automation_jobs WHERE state='enabled' AND (next_due<=? OR requested_at<=?) ORDER BY COALESCE(requested_at,next_due),created LIMIT 32",
      )
      .all(this.r.now(), this.r.now())
      .map((j) => ({ ...j, kind: this.job(j.id).definition.kind }));
    // UA-A02 stage 4: the scheduler reports each real due occurrence to the
    // event registry (automation-scheduler producer) so subscriptions can react.
    // due() is a plain read (no open transaction), so record() runs inline. The
    // registry dedupes per (producer,type,subject,revision), so repeated polls of
    // the same occurrence degrade to a duplicate instead of re-firing. Inert when
    // no producers are attached; a failing observation never breaks the read.
    if (this.r.eventProducers?.reportDue) {
      const now = this.r.now();
      for (const j of rows) {
        try {
          this.r.eventProducers.reportDue.observe(
            { id: j.id, nextDue: j.next_due, slot: null },
            { time: now, revision: j.revision },
          );
        } catch {}
      }
    }
    return rows;
  }
  prune() {
    // Retain unresolved/unread evidence. Only acknowledged old terminal records expire.
    const old = this.db
      .prepare(
        `SELECT f.id FROM automation_fires f JOIN automation_outputs o ON o.fire_id=f.id WHERE o.read_at IS NOT NULL AND f.state NOT IN ('claimed','running') AND f.id NOT IN (SELECT x.id FROM automation_fires x WHERE x.job_id=f.job_id ORDER BY x.created DESC LIMIT 100) LIMIT 200`,
      )
      .all();
    for (const f of old) {
      this.db
        .prepare("DELETE FROM automation_outputs WHERE fire_id=?")
        .run(f.id);
      this.db.prepare("DELETE FROM automation_fires WHERE id=?").run(f.id);
    }
  }
  claim({ id, revision }) {
    return this.r.transaction(() => {
      const j = this.job(id),
        now = this.r.now();
      if (j.state !== "enabled" || j.revision !== revision) return null;
      const manual = j.requested_at !== null && j.requested_at <= now,
        scheduled = j.next_due !== null && j.next_due <= now;
      if (!manual && !scheduled) return null;
      if (
        this.db
          .prepare(
            "SELECT 1 FROM automation_fires WHERE state IN ('claimed','running')",
          )
          .get()
      )
        return null;
      this.prune();
      if (
        this.db.prepare("SELECT count(*) n FROM automation_fires").get().n >=
        10000
      )
        throw Error(
          "Automation history is full; acknowledge old inbox items before continuing",
        );
      const fireId = crypto.randomUUID(),
        lease = crypto.randomBytes(24).toString("hex"),
        due = scheduled ? j.next_due : j.requested_at,
        slot = revision + ":" + (scheduled ? "scheduled:" : "manual:") + due,
        next = scheduled
          ? S.next(j.definition.schedule, Math.max(now, due))
          : j.next_due;
      this.db
        .prepare(
          "UPDATE automation_jobs SET next_due=?,requested_at=NULL,updated=? WHERE id=?",
        )
        .run(next, now, id);
      this.db
        .prepare("INSERT INTO automation_fires VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .run(
          fireId,
          id,
          revision,
          slot,
          due,
          "claimed",
          D.hash(lease),
          null,
          this.seal(
            {
              definition: j.definition,
              binding: j.binding,
              creator: j.creator,
              // UA-A02: occurrence identity — UTC due plus the local schedule
              // metadata of the fire (zone + local wall time at due).
              occurrence: {
                utc: due,
                timeZone: j.definition.schedule.timeZone,
                local: localStamp(due, j.definition.schedule.timeZone),
              },
            },
            "automation-fire:" + fireId,
          ),
          now,
          now,
        );
      // UA-A01: a durable task fire atomically associates its canonical task
      // in the SAME transaction — before any work starts. The origin key is
      // the fire id, so a retried claim (active-fire guard above) resolves the
      // same origin; T06 acquisition claims ownership and records it durably.
      let taskId = null;
      if (j.definition.kind === "task") {
        const { DEFAULTS } = require("../tasks/service.cjs");
        taskId = crypto.randomUUID();
        this.r.executions.admitTaskCore({
          taskId,
          originKind: "automation",
          originKey: "automation:" + fireId,
          task: {
            schema: "harbor.task/1",
            id: taskId,
            objective: require("../core.cjs").sanitizeInput(
              j.definition.prompt,
            ),
            criteria: [
              {
                id: "R001",
                label:
                  j.definition.title +
                  " — scheduled result recorded in the Automations inbox",
                verified: false,
                evidence: null,
              },
            ],
            plan: [
              {
                id: "P001",
                label:
                  "Run the scheduled prompt in a dedicated result conversation and record the outcome",
              },
            ],
            constraints: [],
            limits: { ...DEFAULTS, maxRounds: j.definition.limits.maxRounds },
            usage: { rounds: 0, actions: 0, recoveries: 0 },
            progress: {
              generation: 0,
              noProgress: 0,
              repeat: 0,
              failureRepeat: 0,
              lastFailure: null,
              seen: [],
              trail: [],
              evidence: [],
            },
            events: [],
            status: "planned",
            created: new Date(now).toISOString(),
            updated: new Date(now).toISOString(),
          },
        });
        this.r.executions.acquireRunCore(taskId, {
          expectedRevision: 1,
          actor: "automation:" + id + ":" + slot,
          now,
        });
      }
      return {
        id: fireId,
        jobId: id,
        revision,
        lease,
        due,
        taskId,
        definition: j.definition,
        binding: j.binding,
      };
    });
  }
  fire(id) {
    if (!D.uuid(id)) throw Error("Invalid automation run");
    const row = this.db
      .prepare("SELECT * FROM automation_fires WHERE id=?")
      .get(id);
    if (!row) throw Error("Automation run not found");
    return {
      ...row,
      ...this.open(row.body, "automation-fire:" + id),
      body: undefined,
    };
  }
  valid({ id, lease }) {
    const f = this.fire(id),
      j = this.job(f.job_id);
    if (D.hash(lease) !== f.lease || !["claimed", "running"].includes(f.state))
      throw Error("Automation run custody changed");
    if (j.state !== "enabled" || j.revision !== f.revision)
      throw Error("Automation approval changed");
    return f;
  }
  started({ id, lease, chatId = null }) {
    if (chatId !== null && !D.uuid(chatId))
      throw Error("Invalid result conversation");
    this.valid({ id, lease });
    this.db
      .prepare(
        "UPDATE automation_fires SET state='running',chat_id=?,updated=? WHERE id=?",
      )
      .run(chatId, this.r.now(), id);
    return { started: true };
  }
  finish({ id, lease, state, output }) {
    if (
      ![
        "completed",
        "failed",
        "cancelled",
        "needs_input",
        "interrupted",
      ].includes(state) ||
      !output ||
      typeof output.title !== "string" ||
      output.title.length > 100 ||
      typeof output.text !== "string" ||
      output.text.length > 8000
    )
      throw Error("Invalid automation result");
    let report = null;
    const result = this.r.transaction(() => {
      const f = this.fire(id);
      if (
        D.hash(lease) !== f.lease ||
        !["claimed", "running"].includes(f.state)
      )
        throw Error("Automation run already settled; inspect its inbox result");
      const now = this.r.now();
      this.db
        .prepare(
          "INSERT INTO automation_outputs(fire_id,job_id,state,body,created) VALUES (?,?,?,?,?)",
        )
        .run(
          id,
          f.job_id,
          state,
          this.seal(
            { ...output, chatId: f.chat_id, scheduledAt: f.due },
            "automation-output:" + id,
          ),
          now,
        );
      this.db
        .prepare("UPDATE automation_fires SET state=?,updated=? WHERE id=?")
        .run(state, now, id);
      if (["needs_input", "interrupted"].includes(state))
        this.db
          .prepare(
            "UPDATE automation_jobs SET state='needs_review',updated=? WHERE id=? AND revision=? AND state='enabled'",
          )
          .run(now, f.job_id, f.revision);
      else
        this.db
          .prepare(
            "UPDATE automation_jobs SET state='finished',updated=? WHERE id=? AND next_due IS NULL AND revision=? AND state='enabled'",
          )
          .run(now, f.job_id, f.revision);
      // UA-A01: settle the canonical task associated with a durable task fire
      // in the same transaction as its output receipt.
      if (f.definition.kind === "task") this.settleTask(f, state, now);
      if (f.definition.kind === "report")
        report = {
          title: output.title,
          text: output.text,
          automationId: f.job_id,
          chatId: f.chat_id,
          // P3 slice 7: benchmark-research automations carry a stable
          // {model, engine, hardware} identity so the archived artifact can be
          // matched back as advisory context. Inert (null) for ordinary reports.
          identity: f.definition.identity ?? null,
          at: now,
        };
      return { settled: true, inboxPublished: true };
    });
    // Expanded-journey P3 (deep research pipeline): best-effort dated artifact
    // for completed reports — the Hermes "archive a dated note" layer. Additive:
    // an archive failure never affects fire settlement or the inbox authority.
    if (state === "completed" && report && this.r.root) {
      try {
        this._reportArchive ??= require("./report-artifact.cjs").createReportArchiver({
          root: this.r.root,
        });
        this._reportArchive.archive(report);
      } catch {}
    }
    return result;
  }
  // UA-A01: task settlement for automation fires. completed -> complete with
  // the fire as acceptance evidence; needs_input -> blocked waiting for user
  // approval; failed/interrupted/cancelled -> interrupted. Terminal or already
  // reconciled tasks are skipped (idempotent); restart settlement of claimed
  // but unstarted runs stays with T06 reconcileClaims — never duplicated here.
  settleTask(f, state, now) {
    const repo = this.r.executions;
    const row = repo.taskByOrigin("automation:" + f.id);
    if (!row) return;
    if (
      ["complete", "cancelled", "interrupted"].includes(row.status) ||
      !["active", "recovering"].includes(row.status)
    )
      return;
    if (state === "completed") {
      const { value } = repo.readTask(row.task_id);
      repo.commitTransition(row, {
        status: "complete",
        task: {
          ...value.task,
          criteria: value.task.criteria.map((c) =>
            c.verified
              ? c
              : {
                  ...c,
                  verified: true,
                  evidence: {
                    note:
                      "Automation fire " +
                      f.id +
                      " recorded its result in the Automations inbox",
                  },
                },
          ),
        },
        now,
      });
    } else if (state === "needs_input")
      repo.commitTransition(row, {
        status: "blocked",
        waitReason: "user_approval",
        now,
      });
    else
      repo.commitTransition(row, { status: "interrupted", now });
  }
  recover() {
    for (const row of this.db
      .prepare(
        "SELECT id FROM automation_fires WHERE state IN ('claimed','running')",
      )
      .all()) {
      this.r.transaction(() => {
        const f = this.fire(row.id),
          now = this.r.now();
        this.db
          .prepare(
            "UPDATE automation_fires SET state='interrupted',updated=? WHERE id=?",
          )
          .run(now, f.id);
        this.db
          .prepare(
            "UPDATE automation_jobs SET state='needs_review',updated=? WHERE id=? AND state!='removed'",
          )
          .run(now, f.job_id);
        this.db
          .prepare(
            "INSERT OR IGNORE INTO automation_outputs(fire_id,job_id,state,body,created) VALUES (?,?,?,?,?)",
          )
          .run(
            f.id,
            f.job_id,
            "interrupted",
            this.seal(
              {
                title: f.definition.title,
                text: "Inferint stopped during this run. Inspect its conversation, check ledger and possible effects before scheduling again. No action was replayed.",
                chatId: f.chat_id,
                scheduledAt: f.due,
              },
              "automation-output:" + f.id,
            ),
            now,
          );
      });
    }
  }
  history(id) {
    this.job(id);
    return this.db
      .prepare(
        "SELECT id,revision,due,state,chat_id,created,updated FROM automation_fires WHERE job_id=? ORDER BY created DESC LIMIT 20",
      )
      .all(id);
  }
  inbox({ before = null } = {}) {
    if (before !== null && (!Number.isSafeInteger(before) || before < 1))
      throw Error("Invalid inbox cursor");
    const rows = this.db
      .prepare(
        "SELECT * FROM automation_outputs WHERE seq<? ORDER BY seq DESC LIMIT 40",
      )
      .all(before || Number.MAX_SAFE_INTEGER);
    return {
      items: rows.map((r) => {
        const o = this.open(r.body, "automation-output:" + r.fire_id);
        return {
          seq: r.seq,
          id: r.fire_id,
          jobId: r.job_id,
          state: r.state,
          title: o.title,
          excerpt: o.text.slice(0, 240),
          chatId: o.chatId,
          created: r.created,
          read: !!r.read_at,
        };
      }),
      before: rows.at(-1)?.seq || null,
    };
  }
  output(id) {
    this.fire(id);
    const row = this.db
      .prepare("SELECT * FROM automation_outputs WHERE fire_id=?")
      .get(id);
    if (!row) throw Error("Result is not published yet");
    return {
      id,
      state: row.state,
      ...this.open(row.body, "automation-output:" + id),
      created: row.created,
    };
  }
  read({ id = null }) {
    if (id !== null && !D.uuid(id)) throw Error("Invalid inbox item");
    this.db
      .prepare(
        "UPDATE automation_outputs SET read_at=? WHERE read_at IS NULL" +
          (id ? " AND fire_id=?" : ""),
      )
      .run(...(id ? [this.r.now(), id] : [this.r.now()]));
    return { read: true };
  }
}
module.exports = { AutomationRecords };
