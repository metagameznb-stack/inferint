"use strict";
// One host coordinator; the runtime owns approval/fire/output records. Browser
// sessions authorize creation, not a retained background browser/device session.
const crypto = require("node:crypto"),
  D = require("./definition.cjs"),
  S = require("./schedule.cjs");
class Automations {
  constructor({
    rpc,
    inspect,
    execute,
    busy = () => false,
    now = Date.now,
    onChange = () => {},
    background = (fn) => fn(),
    deliverReport = null,
  }) {
    Object.assign(this, {
      rpc,
      inspect,
      execute,
      busy,
      now,
      onChange,
      background,
      deliverReport,
    });
    this.tickets = new Map();
    this.active = null;
    this.planning = false;
    this.closed = false;
    this.cache = { jobs: [], active: [], unread: 0 };
  }
  status() {
    return {
      ...this.cache,
      busy: !!this.active,
      planning: this.planning,
      error: this.error || null,
      deferral: this.deferral || null,
    };
  }
  async refresh() {
    this.cache = await this.rpc("automationStatus");
    this.onChange();
    return this.status();
  }
  async preview({ id = null, expectedRevision = null, definition }) {
    if (this.closed) throw Error("Automations are closing");
    if (
      definition?.schedule?.type === "once" &&
      definition.schedule.local !== undefined
    ) {
      D.exact(definition.schedule, ["type", "timeZone", "local"]);
      definition = {
        ...definition,
        schedule: {
          type: "once",
          timeZone: definition.schedule.timeZone,
          at: S.fromLocal(
            definition.schedule.local,
            definition.schedule.timeZone,
          ),
        },
      };
    }
    const d = D.validate(definition),
      binding = await this.inspect(d),
      now = this.now(),
      occurrences = S.examples(d.schedule, now);
    if (!occurrences.length || occurrences[0].at - now > 366 * S.DAY)
      throw Error("Choose a first occurrence within one year");
    if (id) {
      const j = await this.rpc("automationJob", { id });
      if (j.revision !== expectedRevision || j.state === "removed")
        throw Error("Automation changed; refresh its review");
    }
    if (this.tickets.size > 32) this.tickets.clear();
    const token = crypto.randomUUID(),
      review = {
        token,
        id,
        expectedRevision,
        definition: d,
        binding,
        occurrences,
        notices: [
          "Runs while Inferint and the required services are available. It does not wake this PC.",
          "Missed intervals produce at most one catch-up; uncertain runs are never replayed.",
          "Interactive chat has priority. Results go to the shared local Automations inbox.",
          "Approval persists when the browser closes. No device, new command, tool, schedule or model permissions are granted.",
          "At most 32 enabled/paused jobs. Acknowledged older runs are bounded; unread/uncertain results are retained within a finite history budget.",
        ],
      };
    this.tickets.set(token, { ...review, expires: now + 300000 });
    return review;
  }
  async commit(token, confirm, creator, guard = () => {}) {
    guard();
    const t = this.tickets.get(token);
    if (!t || t.expires < this.now())
      throw Error("Schedule review expired; preview it again");
    this.tickets.delete(token);
    if (!(await confirm(t))) return { cancelled: true };
    if (this.closed || t.expires < this.now())
      throw Error("Schedule review expired");
    const current = await this.inspect(t.definition);
    if (current.hash !== t.binding.hash)
      throw Error(
        "Model, source, tools or check permissions changed; review again",
      );
    guard();
    const job = await this.rpc("automationSave", {
      id: t.id,
      expectedRevision: t.expectedRevision,
      definition: t.definition,
      binding: t.binding,
      creator,
    });
    if (this.active?.jobId === job.id)
      this.active.controller.abort(Error("Automation approval changed"));
    await this.refresh();
    return { id: job.id, revision: job.revision, created: true };
  }
  async change(p) {
    await this.rpc("automationChange", p);
    if (["pause", "remove"].includes(p.action) && this.active?.jobId === p.id)
      this.active.controller.abort(
        Error(
          p.action === "pause" ? "Automation paused" : "Automation removed",
        ),
      );
    await this.refresh();
    if (p.action === "request") this.tick().catch(() => {});
    return this.status();
  }
  cancel(id) {
    if (this.active?.fire?.id !== id)
      throw Error("This run is no longer active");
    this.active.controller.abort(Error("Scheduled run stopped by user"));
    return { stopping: true };
  }
  async yield(chatId) {
    const a = this.active;
    if (!a || a.chatId === chatId) return;
    if (a.controller.signal.aborted) return a.done;
    a.controller.abort(Error("Interactive work has priority"));
    await a.done;
  }
  async guard(config, chatId) {
    const a = this.active;
    if (!a?.fire || a.chatId !== chatId || D.hash(config) !== D.hash(a.config))
      throw Error("Scheduled run requires its original active approval");
    a.signal.throwIfAborted();
    await this.rpc("automationValid", { id: a.fire.id, lease: a.fire.lease });
    const fresh = await this.inspect(a.fire.definition);
    if (fresh.hash !== a.fire.binding.hash)
      throw Error(
        "Scheduled scope or permission changed; review this automation",
      );
    return { definition: a.fire.definition, binding: fresh };
  }
  charge(config, chatId, tokens) {
    const a = this.active;
    if (!a || a.chatId !== chatId)
      throw Error("Scheduled model budget is unavailable");
    a.spent += tokens + a.fire.definition.limits.maxOutputTokens;
    if (a.spent > a.fire.definition.limits.tokenBudget)
      throw Error(
        "Scheduled run reached its reserved token budget; inspect the partial result",
      );
  }
  tick() {
    if (this.pending || this.closed) return this.pending || Promise.resolve();
    this.pending = this.background(() => this.run())
      .catch((e) => {
        this.error = e.message;
        this.onChange();
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }
  async run() {
    if (this.planning) return;
    const due = await this.rpc("automationDue");
    this.deferral = null;
    if (!due.length) return this.refresh();
    const row = due.find((j) => !this.busy() || j.kind === "reminder");
    if (!row) {
      this.deferral = "Waiting for interactive work or other resource use";
      this.onChange();
      return;
    }
    let resolve;
    const controller = new AbortController(),
      a = {
        jobId: row.id,
        controller,
        chatId: null,
        spent: 0,
        done: new Promise((r) => (resolve = r)),
      };
    this.active = a;
    this.onChange();
    let fire;
    try {
      fire = await this.rpc("automationClaim", {
        id: row.id,
        revision: row.revision,
      });
      if (!fire) return;
      a.fire = fire;
      a.signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(fire.definition.limits.minutes * 60000),
      ]);
      a.config = {
        runId: fire.id,
        jobId: fire.jobId,
        revision: fire.revision,
        hash: fire.binding.hash,
        ...fire.definition.limits,
      };
      const check = async () => {
        a.signal.throwIfAborted();
        await this.rpc("automationValid", { id: fire.id, lease: fire.lease });
        const fresh = await this.inspect(fire.definition);
        if (fresh.hash !== fire.binding.hash)
          throw Error("Scheduled permissions or source scope changed");
      };
      await check();
      let outcome;
      if (fire.definition.kind === "reminder")
        outcome = { state: "completed", text: fire.definition.prompt };
      else
        outcome = await this.execute(fire, {
          signal: a.signal,
          check,
          config: a.config,
          setChat: async (id) => {
            a.chatId = id;
            await this.rpc("automationStarted", {
              id: fire.id,
              lease: fire.lease,
              chatId: id,
            });
          },
        });
      if (outcome.state !== "needs_input") await check();
      await this.rpc("automationFinish", {
        id: fire.id,
        lease: fire.lease,
        state: outcome.state || "completed",
        output: {
          title: fire.definition.title,
          text: String(outcome.text || "Completed.").slice(0, 8000),
          ...(outcome.truncated ? { truncated: true } : {}),
        },
      });
      // Expanded-journey P3 (delivery-to-target): a completed report whose
      // definition carries a reviewed delivery channel is routed there — that
      // single reviewed channel only, never fanned out to other channels bound
      // to the conversation. Best-effort: an outage or credential rotation is
      // data, never fatal to the already-settled fire.
      if (
        (outcome.state || "completed") === "completed" &&
        fire.definition.kind === "report" &&
        fire.definition.delivery &&
        this.deliverReport
      ) {
        try {
          await this.deliverReport({
            jobId: fire.jobId,
            fireId: fire.id,
            channelId: fire.definition.delivery.channelId,
            title: fire.definition.title,
            text: String(outcome.text || "Completed.").slice(0, 8000),
            outputFormat: fire.definition.outputFormat,
          });
        } catch {}
      }
      this.error = null;
    } catch (e) {
      if (fire) {
        try {
          await this.rpc("automationFinish", {
            id: fire.id,
            lease: fire.lease,
            state: controller.signal.aborted ? "cancelled" : "needs_input",
            output: {
              title: fire.definition.title,
              text:
                "Run stopped: " +
                String(e.message).slice(0, 1000) +
                ". Inspect saved conversation/check evidence before continuing. No uncertain action is automatically retried.",
            },
          });
        } catch (saveError) {
          this.error =
            "Result could not be saved: " +
            saveError.message +
            ". Restart/recover before more scheduled work.";
          this.closed = true;
        }
      } else this.error = e.message;
    } finally {
      this.active = null;
      resolve();
      await this.refresh().catch((e) => {
        this.error = e.message;
      });
    }
  }
  async start() {
    await this.refresh();
    this.timer = setInterval(() => this.tick(), 5000);
    this.timer.unref();
    this.tick();
  }
  async close() {
    this.closed = true;
    clearInterval(this.timer);
    this.active?.controller.abort(Error("Inferint is closing"));
    await this.pending;
  }
}
module.exports = { Automations };
