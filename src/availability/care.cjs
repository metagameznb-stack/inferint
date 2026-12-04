"use strict";
// 1. Fixed maintenance recipes, persisted before execution. Schedules never grant
// shell access, update application code, settle uncertain effects or replay tasks.
const fs = require("node:fs"),
  path = require("node:path"),
  { atomic } = require("../core.cjs");
const KINDS = ["maintenance", "repair"];
class Care {
  constructor({
    root,
    work,
    isBusy = () => false,
    now = Date.now,
    onChange = () => {},
  }) {
    Object.assign(this, { work, isBusy, now, onChange });
    this.file = path.join(root, "care", "schedule.json");
    this.state = {
      schema: "inferint.care/1",
      revision: 1,
      jobs: Object.fromEntries(
        KINDS.map((k) => [
          k,
          {
            enabled: false,
            intervalMinutes: 1440,
            nextDueAt: now(),
            history: [],
          },
        ]),
      ),
    };
    if (fs.existsSync(this.file)) {
      const stat = fs.lstatSync(this.file);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.nlink !== 1 ||
        stat.size > 256 * 1024
      )
        throw Error("Maintenance schedule needs inspection");
      const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (
        saved.schema !== this.state.schema ||
        !Number.isSafeInteger(saved.revision) ||
        !saved.jobs
      )
        throw Error("Maintenance schedule needs inspection");
      for (const k of KINDS) {
        const j = saved.jobs[k];
        if (
          !j ||
          typeof j.enabled !== "boolean" ||
          !Number.isSafeInteger(j.intervalMinutes) ||
          j.intervalMinutes < 5 ||
          j.intervalMinutes > 43200 ||
          !Number.isSafeInteger(j.nextDueAt) ||
          !Array.isArray(j.history) ||
          j.history.length > 20
        )
          throw Error("Invalid maintenance job");
      }
      this.state = saved;
      for (const k of KINDS)
        if (this.state.jobs[k].active) {
          this.record(k, "interrupted", {
            notice: "Previous run stopped; no uncertain action was replayed",
          });
          delete this.state.jobs[k].active;
        }
      this.save();
    }
  }
  save() {
    atomic(this.file, this.state);
    this.onChange();
  }
  status() {
    return JSON.parse(
      JSON.stringify({
        ...this.state,
        runsWhile: "application-running",
        idleOnly: true,
        busy: !!this.pending,
      }),
    );
  }
  configure({ kind, enabled, intervalMinutes, expectedRevision }) {
    if (
      !KINDS.includes(kind) ||
      typeof enabled !== "boolean" ||
      !Number.isSafeInteger(intervalMinutes) ||
      intervalMinutes < 5 ||
      intervalMinutes > 43200
    )
      throw Error(
        "Choose maintenance or repair and an interval from 5 to 43200 minutes",
      );
    if (expectedRevision !== this.state.revision)
      throw Error("Maintenance schedule changed; refresh before saving");
    const j = this.state.jobs[kind];
    Object.assign(j, {
      enabled,
      intervalMinutes,
      nextDueAt: this.now() + intervalMinutes * 60000,
    });
    delete j.retryAt;
    this.state.revision++;
    this.controller?.abort(Error("Schedule changed"));
    this.save();
    return this.status();
  }
  request(kind) {
    if (!KINDS.includes(kind) || !this.state.jobs[kind].enabled)
      throw Error("Enable this schedule first");
    this.state.jobs[kind].nextDueAt = this.now();
    delete this.state.jobs[kind].retryAt;
    this.save();
    this.tick().catch(() => {});
    return this.status();
  }
  record(kind, state, result) {
    const j = this.state.jobs[kind];
    j.lastRun = { at: this.now(), state, result };
    j.history = [...j.history, j.lastRun].slice(-20);
  }
  start() {
    this.closed = false;
    this.timer = setInterval(() => this.tick().catch(() => {}), 5000);
    this.timer.unref();
    this.tick().catch(() => {});
  }
  tick() {
    if (this.pending) return this.pending;
    if (this.closed) return Promise.resolve();
    this.pending = this.run().finally(() => {
      this.pending = null;
      this.onChange();
    });
    return this.pending;
  }
  async run() {
    for (const kind of KINDS) {
      const j = this.state.jobs[kind];
      if (!j.enabled || j.nextDueAt > this.now() || j.retryAt > this.now())
        continue;
      if (this.isBusy()) {
        j.retryAt = this.now() + 60000;
        this.save();
        continue;
      }
      const revision = this.state.revision,
        controller = new AbortController();
      this.controller = controller;
      j.active = { at: this.now() };
      this.save();
      const check = () => {
        controller.signal.throwIfAborted();
        if (this.closed || this.state.revision !== revision || !j.enabled)
          throw Error("Maintenance authority changed");
      };
      const timer = setTimeout(
        () => controller.abort(Error("Maintenance time budget reached")),
        60000,
      );
      timer.unref();
      try {
        check();
        const result = await this.work(kind, {
          signal: controller.signal,
          check,
        });
        check();
        this.record(kind, "completed", result);
      } catch (e) {
        this.record(
          kind,
          controller.signal.aborted ? "cancelled" : "needs_review",
          { notice: String(e.message).slice(0, 300) },
        );
      } finally {
        clearTimeout(timer);
        delete j.active;
        this.controller = null;
        if (this.state.revision === revision)
          j.nextDueAt = this.now() + j.intervalMinutes * 60000;
        delete j.retryAt;
        this.save();
      }
    }
  }
  async close() {
    this.closed = true;
    clearInterval(this.timer);
    this.controller?.abort(Error("Inferint closing"));
    await this.pending;
  }
}
module.exports = { Care, KINDS };
