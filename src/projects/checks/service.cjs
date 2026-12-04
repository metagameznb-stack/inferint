"use strict";
// 1. This is an authoritative evidence ledger, separate from rebuildable maps /
// vectors. Command execution continues through the approved CodingWorkspace.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { atomic } = require("../../core.cjs"),
  S = require("../spec.cjs"),
  P = require("../plan.cjs"),
  D = require("./definition.cjs"),
  B = require("./blocker.cjs");
const {
    pinVerification,
    assertVerification,
  } = require("../../execution/verification-integrity.cjs"),
  { RunJournal } = require("../../execution/run-journal.cjs");
const LIMITS = { runs: 64, plans: 8, bytes: 8 * 1024 ** 2, output: 1000 };
class ProjectChecks {
  constructor({
    root,
    projects,
    tasks,
    resolve,
    processAt,
    onUpdate = () => {},
    replies = null,
  }) {
    Object.assign(this, {
      projects,
      tasks,
      resolve,
      processAt,
      onUpdate,
      replies,
    });
    this.root = path.join(root, "project-evidence");
    fs.mkdirSync(this.root, { recursive: true });
    this.jobs = new Map();
    this.queued = new Map();
    this.cache = new Map();
    this.journal = new RunJournal(root);
    this.closed = false;
    for (const row of projects.summary())
      try {
        const state = this.load(row.id);
        if (state.pending || state.runs.some((r) => r.state === "running")) {
          for (const r of state.runs)
            if (r.state === "running") {
              r.state = "interrupted";
              r.reason =
                "Restart interrupted this check; no command was replayed";
            }
          this.write(state);
        }
      } catch (e) {
        this.cache.set(row.id, { error: String(e.message) });
      }
  }
  file(id) {
    if (!/^[a-f0-9-]{36}$/.test(id) || fs.lstatSync(this.root).isSymbolicLink())
      throw Error("Invalid project evidence storage");
    const f = path.join(this.root, id + ".json");
    if (fs.existsSync(f)) {
      const s = fs.lstatSync(f);
      if (
        !s.isFile() ||
        s.isSymbolicLink() ||
        s.nlink !== 1 ||
        s.size > LIMITS.bytes
      )
        throw Error("Project evidence needs recovery");
    }
    return f;
  }
  load(id) {
    const f = this.file(id);
    if (!fs.existsSync(f))
      return {
        schema: "inferint.project-evidence/1",
        projectId: id,
        revision: 0,
        plan: null,
        history: [],
        runs: [],
        waivers: [],
        baselineReviews: [],
      };
    const s = JSON.parse(fs.readFileSync(f));
    if (
      s.schema !== "inferint.project-evidence/1" ||
      s.projectId !== id ||
      !Array.isArray(s.runs) ||
      s.runs.length > LIMITS.runs ||
      !Array.isArray(s.history) ||
      !Array.isArray(s.waivers)
    )
      throw Error("Invalid project evidence ledger");
    return s;
  }
  write(s) {
    s.revision++;
    if (Buffer.byteLength(JSON.stringify(s, null, 2)) > LIMITS.bytes)
      throw Error(
        "Evidence history budget reached; retain this project and start a new bounded project",
      );
    atomic(this.file(s.projectId), s);
    this.cache.set(s.projectId, {
      revision: s.revision,
      pending: s.pending || null,
      run: s.runs.at(-1)
        ? {
            id: s.runs.at(-1).id,
            state: s.runs.at(-1).state,
            phase: s.runs.at(-1).phase,
          }
        : null,
    });
    this.onUpdate();
  }
  projectSummary(s) {
    const p = this.projects.get(s.projectId),
      last = s.runs.at(-1);
    p.evidence = {
      required: true,
      planHash: s.plan?.hash,
      revision: s.revision,
      latestRun: last
        ? {
            id: last.id,
            phase: last.phase,
            state: last.state,
            sourceHash: last.sourceHash,
            specRevision: last.specRevision,
            platform: last.platform,
            checks: last.results.map((r) => ({
              id: r.checkId,
              state: r.state,
              processId: r.processId,
            })),
          }
        : null,
      note: "Recorded evidence references; recheck currentness in the project checks ledger",
      waiverCount: s.waivers.length,
    };
    p.revision++;
    this.projects.write(p);
  }
  project(chatId) {
    const chat = this.projects.chat(chatId);
    if (!chat.projectId) throw Error("Select a project first");
    return { chat, p: this.projects.get(chat.projectId) };
  }
  required(p) {
    return p.evidenceRequired === true || !!p.evidence;
  }
  owns(chatId) {
    return this.jobs.has(chatId) || this.queued.has(chatId);
  }
  locked(chatId) {
    if (this.owns(chatId)) return true;
    try {
      const { p } = this.project(chatId);
      return !!this.load(p.id).pending;
    } catch {
      return false;
    }
  }
  summaries() {
    return Object.fromEntries(
      [...this.cache].map(([id, s]) => [
        id,
        {
          ...s,
          busy: [...this.jobs.values(), ...this.queued.values()].some(
            (j) => j.projectId === id,
          ),
        },
      ]),
    );
  }
  invalidate(chatId) {
    const { p } = this.project(chatId),
      s = this.cache.get(p.id);
    if (s) s.stale = true;
  }
  async context(chatId) {
    const { chat, p } = this.project(chatId);
    this.projects.assertExecution(chatId);
    if (!S.accepted(p)) throw Error("Accept the current specification first");
    const c = await this.resolve(chatId);
    if (
      !c.workspace ||
      !c.config ||
      typeof c.hash !== "string" ||
      typeof c.identity !== "string"
    )
      throw Error("Approved check workspace is unavailable");
    return { ...c, chat, p };
  }
  checkPlan(s, c) {
    if (!s.plan) throw Error("Review a project checks plan before coding");
    const plan = s.plan;
    if (
      plan.specRevision !== c.p.specRevision ||
      plan.specHash !== S.hash(c.p.spec) ||
      plan.milestoneHash !== (c.p.plan ? S.hash(c.p.plan.definition) : null) ||
      plan.identity !== c.identity ||
      D.digest(plan.platform) !== D.digest(D.platform())
    )
      throw Error(
        "Check plan is stale after spec, plan, workspace, platform or execution changes; review it again",
      );
    assertVerification({ ...c.config, verificationPins: plan.pins });
    return plan;
  }
  async review(chatId, definition) {
    const c = await this.context(chatId);
    this.projects.ensureIdle(c.p);
    const s = this.load(c.p.id);
    if (s.pending)
      throw Error("Reconcile the uncertain check before changing its plan");
    const normalized = D.normalize(definition, c.p, c.config);
    const extra = {
      ...c.config,
      verifications: normalized.checks
        .filter((v) => v.command)
        .map((v) => ({ criterionId: v.id, command: v.command })),
    };
    const pins = pinVerification(extra),
      recipes = Object.fromEntries(
        normalized.checks
          .filter((v) => v.command)
          .map((v) => [
            v.command,
            c.config.commands.find((r) => r.name === v.command),
          ]),
      );
    return {
      definition: normalized,
      pins,
      recipes,
      identity: c.identity,
      root: c.workspace.root,
      projectId: c.p.id,
      projectRevision: c.p.revision,
      evidenceRevision: s.revision,
      specRevision: c.p.specRevision,
      specHash: S.hash(c.p.spec),
      milestoneHash: c.p.plan ? S.hash(c.p.plan.definition) : null,
      platform: D.platform(),
    };
  }
  async configure(chatId, review) {
    const fresh = await this.review(chatId, review.definition);
    if (D.digest(fresh) !== D.digest(review))
      throw Error("The reviewed checks changed; review again");
    const s = this.load(fresh.projectId);
    if (s.history.length >= LIMITS.plans)
      throw Error("Check-plan history budget reached");
    if (s.plan) s.history.push(s.plan);
    s.plan = {
      ...fresh,
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      reviewer: "local-user",
    };
    s.plan.hash = D.digest(s.plan);
    delete s.baselineStarted;
    this.write(s);
    const p = this.projects.get(fresh.projectId);
    p.evidenceRequired = true;
    p.evidence = {
      planHash: s.plan.hash,
      revision: s.revision,
      required: true,
    };
    p.revision++;
    this.projects.write(p);
    return this.view(chatId);
  }
  publicPlan(plan) {
    if (!plan) return null;
    const { pins, ...publicPlan } = plan;
    return {
      ...publicPlan,
      pins: undefined,
      pinCount: pins.files.length,
      pinHash: D.digest(pins),
    };
  }
  currentRows(s, c, checks) {
    return checks.map((check) => {
      const runs = s.runs.filter(
          (r) => r.planHash === s.plan.hash && r.phase !== "baseline",
        ),
        latest = [...runs]
          .reverse()
          .flatMap((r) =>
            [...r.results].reverse().map((result) => ({ run: r, result })),
          )
          .find((v) => v.result.checkId === check.id);
      const waiver = [...s.waivers]
        .reverse()
        .find(
          (w) =>
            w.phase !== "baseline" &&
            w.planHash === s.plan.hash &&
            w.checkId === check.id &&
            w.sourceHash === c.hash &&
            w.identity === c.identity &&
            D.digest(w.platform) === D.digest(D.platform()),
        );
      let state = "not_run",
        reason = "No recorded result";
      if (latest) {
        const v = latest.result;
        state = v.state;
        reason = v.reason;
        if (
          latest.run.sourceHash !== c.hash ||
          latest.run.identity !== c.identity ||
          v.sourceAfter !== c.hash ||
          latest.run.specRevision !== c.p.specRevision ||
          D.digest(latest.run.platform) !== D.digest(D.platform())
        )
          state = "stale";
      }
      if (waiver) {
        state = "waived";
        reason = waiver.note;
      }
      const baseline = [...s.runs]
        .reverse()
        .filter((r) => r.phase === "baseline" && r.planHash === s.plan.hash)
        .flatMap((r) => r.results)
        .find((v) => v.checkId === check.id);
      return {
        ...check,
        state,
        reason,
        receipt: latest ? { runId: latest.run.id, ...latest.result } : null,
        waiver,
        preExistingFailure: baseline?.state === "failed" && state === "failed",
      };
    });
  }
  async view(chatId) {
    const { chat, p } = this.project(chatId),
      s = this.load(p.id);
    let c,
      error = null;
    try {
      c = await this.context(chatId);
      this.checkPlan(s, c);
    } catch (e) {
      error = e.message;
    }
    const rows =
      s.plan && c ? this.currentRows(s, c, s.plan.definition.checks) : [];
    if (error)
      for (const r of rows) {
        r.state = "blocked";
        r.reason = error;
      }
    const requirements = p.spec.requirements.map((r) => {
      const linked = rows.filter((c) => c.requirementIds.includes(r.id));
      const state = !linked.length
        ? "not_run"
        : linked.some((c) => c.state === "blocked")
          ? "blocked"
          : linked.some((c) => c.state === "failed")
            ? "failed"
            : linked.some((c) => c.state === "stale")
              ? "stale"
              : linked.some(
                    (c) => c.state === "not_run" || c.state === "running",
                  )
                ? "not_run"
                : linked.some((c) => c.state === "waived")
                  ? "waived"
                  : "passed";
      return {
        id: r.id,
        criterion: r.when + " → " + r.expected,
        state,
        checkIds: linked.map((c) => c.id),
      };
    });
    return {
      projectId: p.id,
      projectRevision: p.revision,
      revision: s.revision,
      required: this.required(p),
      plan: this.publicPlan(s.plan),
      checks: rows,
      requirements,
      pending: s.pending || null,
      error,
      busy: this.owns(chatId),
      source: c
        ? { hash: c.hash, identity: c.identity, platform: D.platform() }
        : null,
      baselines: s.runs
        .filter((r) => r.phase === "baseline")
        .map((r) => ({
          id: r.id,
          state: r.state,
          sourceHash: r.sourceHash,
          platform: r.platform,
          results: r.results,
          review: s.baselineReviews.find((v) => v.runId === r.id),
        })),
      history: s.runs.slice(-12).map((r) => ({
        id: r.id,
        phase: r.phase,
        state: r.state,
        started: r.started,
        ended: r.ended,
        sourceHash: r.sourceHash,
        reason: r.reason,
      })),
      blocker: B.describe(chat, p),
      decisions: (p.blockerDecisions || []).slice(-10),
      decisionCount: (p.blockerDecisions || []).length,
      notice:
        "Only current observed evidence or an explicit waiver satisfies a check. Baseline failures never count as a passed final check.",
    };
  }
  // 2. Persist a claim before each effect. Interrupted/uncertain claims are never
  // retried automatically; the existing native worker supervises the process.
  async run(
    chatId,
    phase,
    { internal = false, signal = null, selected = null } = {},
  ) {
    if (this.closed || this.jobs.has(chatId))
      throw Error("A project check is already running");
    const c = await this.context(chatId);
    if (!internal) this.projects.ensureIdle(c.p);
    const s = this.load(c.p.id),
      plan = this.checkPlan(s, c);
    if (s.pending)
      throw Error("Reconcile the uncertain check before continuing");
    if (s.runs.length >= LIMITS.runs)
      throw Error("Evidence run history budget reached");
    if (phase === "baseline" && s.baselineStarted)
      throw Error(
        "The pre-edit baseline is frozen; review a new check plan rather than rewriting its history",
      );
    const checks = selected || plan.definition.checks,
      controller = new AbortController(),
      combined = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(
          Math.min(600000, (c.config.maxMinutes || 30) * 60000),
        ),
        ...(signal ? [signal] : []),
      ]);
    const run = {
      id: crypto.randomUUID(),
      planHash: plan.hash,
      phase,
      state: "running",
      projectId: c.p.id,
      chatId,
      taskId: c.chat.taskRecord.id,
      stepId: c.chat.taskRecord.projectStep?.itemId || null,
      specRevision: c.p.specRevision,
      sourceHash: c.hash,
      identity: c.identity,
      platform: D.platform(),
      started: new Date().toISOString(),
      results: [],
    };
    const runId = this.journal.begin({
      chatId,
      taskId: run.taskId,
      policy: c.workspace.policy,
    });
    run.journalId = runId;
    s.runs.push(run);
    this.queued.delete(chatId);
    this.jobs.set(chatId, { projectId: c.p.id, controller });
    this.write(s);
    try {
      for (const check of checks) {
        combined.throwIfAborted();
        const fresh = await this.context(chatId);
        this.checkPlan(this.load(c.p.id), fresh);
        if (fresh.hash !== c.hash)
          throw Error(
            "Source changed during the check suite; review and rerun current checks",
          );
        if (check.method === "manual") continue;
        const callId = crypto.randomUUID(),
          operationId = crypto.randomUUID();
        s.pending = {
          runId: run.id,
          checkId: check.id,
          command: check.command,
          callId,
          operationId,
          journalId: runId,
          started: new Date().toISOString(),
        };
        this.write(s);
        this.journal.pending(runId, {
          id: operationId,
          callId,
          name: "project_check",
          command: check.command,
        });
        let report, smoke;
        if (check.method === "http") {
          smoke = await require("./smoke.cjs").run({
            workspace: c.workspace,
            check,
            signal: combined,
            callId,
            processAt: this.processAt,
            onStart: (row) => {
              s.pending.process = {
                id: row.id,
                pid: row.pid,
                receipt: row.receipt,
              };
              this.write(s);
            },
          });
          report = smoke.report;
        } else
          report = await c.workspace.command(check.command, {
            signal: combined,
            callId,
          });
        const uncertain =
          report.status === "termination_unconfirmed" ||
          combined.aborted ||
          (!smoke && ["timeout", "cancelled"].includes(report.status));
        const after = await this.context(chatId);
        this.checkPlan(this.load(c.p.id), after);
        const result = {
          checkId: check.id,
          command: check.command,
          recipeHash: D.digest(plan.recipes[check.command]),
          method: check.method,
          sourceAfter: after.hash,
          processId: report.id,
          processStatus: report.status,
          exitCode: report.exitCode,
          stdout: String(report.stdout || "").slice(-LIMITS.output),
          stderr: String(report.stderr || "").slice(-LIMITS.output),
          truncated:
            report.truncated ||
            String(report.stdout || "").length > LIMITS.output ||
            String(report.stderr || "").length > LIMITS.output,
          artifacts: {
            processId: report.id,
            log: report.log,
            nativeReceipt: report.receipt,
          },
          smoke: smoke
            ? {
                probe: smoke.probe,
                terminationConfirmed: smoke.terminationConfirmed,
              }
            : null,
          state: uncertain
            ? "blocked"
            : after.hash !== c.hash
              ? "stale"
              : (
                    smoke
                      ? smoke.passed
                      : report.status === "finished" && report.exitCode === 0
                  )
                ? "passed"
                : "failed",
          reason: uncertain
            ? "Interrupted/uncertain process outcome needs reconciliation"
            : after.hash !== c.hash
              ? "Workspace changed while checking"
              : smoke
                ? smoke.reason
                : "Approved command " +
                  (report.exitCode === 0 ? "passed" : "failed"),
        };
        run.results.push(result);
        if (uncertain) {
          run.reason = result.reason;
          this.write(s);
          break;
        }
        this.journal.settled(runId, operationId, {
          state: result.state,
          processId: report.id,
        });
        s.pending = null;
        this.write(s);
      }
      run.state = s.pending
        ? "interrupted"
        : run.results.length > 0 &&
            run.results.every((r) => r.state === "passed")
          ? "passed"
          : run.results.some((r) => r.state === "failed")
            ? "failed"
            : "needs_review";
    } catch (e) {
      if (s.pending)
        run.results.push({
          checkId: s.pending.checkId,
          state: "blocked",
          sourceAfter: c.hash,
          reason: String(e.message).slice(0, 1000),
        });
      if (e.code === "CHECK_NOT_STARTED" && s.pending) {
        this.journal.settled(runId, s.pending.operationId, {
          source: "host",
          notStarted: true,
        });
        s.pending = null;
      }
      run.state = s.pending ? "interrupted" : "blocked";
      run.reason = String(e.message).slice(0, 1000);
    } finally {
      run.ended = new Date().toISOString();
      this.journal.finish(
        runId,
        run.state === "passed"
          ? "complete"
          : run.state === "failed"
            ? "failed"
            : run.state === "interrupted"
              ? "interrupted"
              : "needs_review",
        run.reason || run.state,
      );
      this.jobs.delete(chatId);
      this.write(s);
      this.projectSummary(s);
    }
    return run;
  }
  baselineReady(s, c, plan) {
    const runs = s.runs.filter(
        (r) => r.phase === "baseline" && r.planHash === plan.hash,
      ),
      anchor = [...runs].reverse().find((r) => r.journalId) || runs.at(-1);
    if (!anchor)
      return {
        ready: false,
        reason: "Capture an approved baseline before completion",
      };
    if (s.pending)
      return {
        ready: false,
        reason: "Reconcile the interrupted baseline before coding",
      };
    for (const check of plan.definition.checks) {
      const observed = [...runs]
        .reverse()
        .filter(
          (r) =>
            r.sourceHash === anchor.sourceHash && r.identity === c.identity,
        )
        .map((run) => ({
          run,
          result: run.results.find((v) => v.checkId === check.id),
        }))
        .find((v) => v.result);
      const waiver = [...s.waivers]
        .reverse()
        .find(
          (w) =>
            w.phase === "baseline" &&
            w.planHash === plan.hash &&
            w.checkId === check.id &&
            w.identity === c.identity &&
            w.sourceHash === anchor.sourceHash,
        );
      if (waiver) continue;
      if (!observed || !["passed", "failed"].includes(observed.result.state))
        return {
          ready: false,
          reason:
            "Record the named baseline demonstrations and resolve blocked checks before coding",
        };
      if (
        observed.result.state === "failed" &&
        !s.baselineReviews.some((v) => v.runId === observed.run.id)
      )
        return {
          ready: false,
          reason:
            "Review baseline failures before coding; they are not final passes",
        };
    }
    return { ready: true, hash: anchor.sourceHash, baselineId: anchor.id };
  }
  async beforeRun(chatId, signal) {
    const { p } = this.project(chatId);
    if (!this.required(p)) return { legacy: true };
    let c = await this.context(chatId),
      s = this.load(p.id),
      plan = this.checkPlan(s, c);
    if (s.pending)
      throw Error("An uncertain project check must be reconciled first");
    if (
      !s.runs.some((r) => r.phase === "baseline" && r.planHash === plan.hash)
    ) {
      await this.run(chatId, "baseline", { internal: true, signal });
      s = this.load(p.id);
    }
    const baseline = this.baselineReady(s, c, plan);
    if (!baseline.ready) throw Error(baseline.reason);
    if (!s.baselineStarted && baseline.hash !== c.hash)
      throw Error(
        "Source changed after baseline; explicitly capture a fresh baseline before the first edit",
      );
    s.baselineStarted = true;
    this.write(s);
    return { baselineId: baseline.baselineId };
  }
  async verifyTask(chatId, signal) {
    const { p, chat } = this.project(chatId);
    if (!this.required(p)) return { passed: true, legacy: true };
    const s = this.load(p.id),
      c = await this.context(chatId),
      plan = this.checkPlan(s, c),
      checks = D.taskChecks(p, chat, plan.definition);
    await this.run(chatId, "task", {
      internal: true,
      signal,
      selected: checks.filter((v) => v.method !== "manual"),
    });
    const latest = this.load(p.id),
      fresh = await this.context(chatId),
      rows = this.currentRows(latest, fresh, checks);
    return {
      passed:
        !latest.pending &&
        rows.every((r) => ["passed", "waived"].includes(r.state)),
      pending: !!latest.pending,
      manualRequired: rows.some(
        (r) => r.method === "manual" && !["passed", "waived"].includes(r.state),
      ),
      checks: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        state: r.state,
        name: r.name,
        command: r.command,
        receipt: r.receipt
          ? {
              status: r.receipt.processStatus,
              exitCode: r.receipt.exitCode,
              stdout: r.receipt.stdout,
              stderr: r.receipt.stderr,
            }
          : null,
      })),
    };
  }
  async assertCurrent(chatId, all = false) {
    const c = await this.context(chatId);
    if (!this.required(c.p)) return;
    const s = this.load(c.p.id),
      plan = this.checkPlan(s, c);
    if (s.pending)
      throw Error("Reconcile uncertain check effects before completion");
    const baseline = this.baselineReady(s, c, plan);
    if (!baseline.ready) throw Error(baseline.reason);
    const checks = all
      ? plan.definition.checks
      : D.taskChecks(c.p, c.chat, plan.definition);
    const rows = this.currentRows(s, c, checks);
    if (rows.some((r) => !["passed", "waived"].includes(r.state)))
      throw Error(
        "Required project checks are failed, not run, blocked or stale; review current evidence before completion",
      );
    return { c, s, rows };
  }
  async assertCriterion(chatId, criterionId) {
    const c = await this.context(chatId);
    if (!this.required(c.p)) return;
    const criterion = c.chat.taskRecord.criteria.find(
        (v) => v.id === criterionId,
      ),
      r = c.p.spec.requirements.find((r) =>
        criterion?.label.startsWith(r.id + ":"),
      );
    if (!r) throw Error("Unknown project criterion");
    const s = this.load(c.p.id),
      plan = this.checkPlan(s, c),
      rows = this.currentRows(
        s,
        c,
        plan.definition.checks.filter(
          (v) => v.kind === "focused" && v.requirementIds.includes(r.id),
        ),
      );
    if (
      s.pending ||
      !rows.length ||
      rows.some((v) => !["passed", "waived"].includes(v.state))
    )
      throw Error(
        "Record current focused evidence or an explicit waiver for this requirement first",
      );
  }
  modelAct(chatId, action, signal) {
    if (action === "status") return this.modelStatus(chatId);
    if (action === "command-policy") return this.commandPolicy(chatId);
    if (action === "verify") return this.verifyTask(chatId, signal);
    throw Error("Unknown project check operation");
  }
  commandPolicy(chatId) {
    const { p } = this.project(chatId), s = this.load(p.id);
    // Keep reservations even when evidence is stale. Only a reviewed plan change
    // releases a recipe; stale checks must never turn a server into a CLI test.
    return {
      hostManagedCommands: [...new Set((s.plan?.definition.checks || [])
        .filter((c) => c.method === "http").map((c) => c.command))],
      instruction: "HTTP smoke launch recipes are host-managed. Use get_project_checks to inspect results and finish_task to request scoped verification; the host launches, probes and stops these servers.",
    };
  }
  async modelStatus(chatId) {
    const v = await this.view(chatId);
    return {
      ...this.commandPolicy(chatId),
      required: v.required,
      error: v.error,
      pending: !!v.pending,
      source: v.source,
      checks: v.checks.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        method: c.method,
        state: c.state,
        requirementIds: c.requirementIds,
        demonstration: c.demonstration,
        reason: c.reason,
      })),
      requirements: v.requirements,
      blocker: v.blocker,
      notice: v.notice,
    };
  }
  start(chatId, phase) {
    if (!["baseline", "full"].includes(phase))
      throw Error("Choose baseline or full checks");
    const { p } = this.project(chatId);
    this.projects.ensureIdle(p);
    if (this.owns(chatId)) throw Error("Checks are already running");
    const controller = new AbortController(),
      requestId = crypto.randomUUID();
    this.queued.set(chatId, { projectId: p.id, controller, requestId });
    const done = this.run(chatId, phase, {
      internal: true,
      signal: controller.signal,
    })
      .catch((e) => {
        this.cache.set(p.id, { error: String(e.message) });
      })
      .finally(() => {
        this.queued.delete(chatId);
        this.onUpdate();
      });
    this.queued.get(chatId).done = done;
    this.onUpdate();
    return { started: true, requestId };
  }
  async answer(
    chatId,
    { projectRevision, blockerId, taskId, answer, amendSpec = false },
  ) {
    const { chat, p } = this.project(chatId);
    this.projects.ensureIdle(p);
    const blocker = B.describe(chat, p);
    if (
      p.revision !== projectRevision ||
      !blocker ||
      blocker.id !== blockerId ||
      chat.taskRecord.id !== taskId ||
      chat.taskRecord.pending
    )
      throw Error(
        "Refresh the blocker and reconcile uncertain effects before answering",
      );
    if (typeof amendSpec !== "boolean")
      throw Error("Choose whether this changes the specification");
    if ((p.blockerDecisions || []).length >= 50)
      throw Error(
        "Confirmed decision history is full; retain this project and start a new bounded project",
      );
    answer = S.str(answer, 10000, "blocker answer");
    if (!answer) throw Error("Provide the missing decision");
    if ((p.blockerDecisions || []).some((d) => d.blockerId === blockerId))
      throw Error("This blocker was already answered");
    let current = p;
    if (amendSpec)
      current = this.projects.save({
        projectId: p.id,
        expectedRevision: p.revision,
        spec: {
          ...p.spec,
          questions: [
            ...p.spec.questions,
            {
              text: blocker.question.slice(0, 2000),
              answer,
              blocking: false,
              suggested: "",
            },
          ],
        },
      });
    current = this.projects.get(p.id);
    current.blockerDecisions = [
      ...(current.blockerDecisions || []),
      {
        id: crypto.randomUUID(),
        blockerId,
        taskId,
        requirementIds: blocker.requirementIds,
        question: blocker.question,
        answer,
        amendSpec,
        specRevision: current.specRevision,
        reviewer: "local-user",
        at: new Date().toISOString(),
      },
    ];
    current.revision++;
    this.projects.write(current);
    let ready = false,
      reason = null;
    if (!amendSpec)
      try {
        this.replies.review({ chatId, approach: answer });
        ready = true;
      } catch (e) {
        reason = e.message;
      }
    return {
      saved: true,
      ready,
      started: false,
      requiresSpecAcceptance: amendSpec,
      reason,
      affectedRequirements: blocker.requirementIds,
    };
  }
  // 3. Human observations and waivers are separate from automated results and
  // carry an exact source, requirement scope and declared reviewer.
  async attest(chatId, input, reviewedSource = null) {
    S.exact(input, [
      "revision",
      "checkId",
      "phase",
      "outcome",
      "reviewer",
      "note",
      "waiver",
    ]);
    const c = await this.context(chatId);
    if (
      reviewedSource &&
      (c.hash !== reviewedSource.hash || c.identity !== reviewedSource.identity)
    )
      throw Error(
        "Source changed during evidence review; inspect the current workflow again",
      );
    this.projects.ensureIdle(c.p);
    const s = this.load(c.p.id),
      plan = this.checkPlan(s, c);
    if (s.revision !== input.revision || s.pending)
      throw Error("Evidence changed; refresh before attesting");
    if (input.phase === "baseline" && s.baselineStarted)
      throw Error("The pre-edit baseline is frozen for this plan");
    const check = plan.definition.checks.find((v) => v.id === input.checkId);
    if (!check) throw Error("Unknown check");
    const note = S.str(input.note, 4000, "observed evidence");
    input = {
      ...input,
      reviewer: S.str(input.reviewer, 160, "declared reviewer"),
    };
    if (input.waiver !== undefined && typeof input.waiver !== "boolean")
      throw Error(
        "Choose whether this is an observation or an explicit waiver",
      );
    if (note.length < 20 || !input.reviewer || input.reviewer.length > 160)
      throw Error(
        "Name the reviewer and describe at least 20 characters of observed evidence",
      );
    if (input.waiver) {
      if (!["baseline", "manual"].includes(input.phase))
        throw Error("Choose baseline or current-result waiver");
      s.waivers.push({
        id: crypto.randomUUID(),
        phase: input.phase,
        planHash: plan.hash,
        checkId: check.id,
        sourceHash: c.hash,
        identity: c.identity,
        platform: D.platform(),
        requirementIds: check.requirementIds,
        reviewer: input.reviewer,
        note,
        at: new Date().toISOString(),
      });
    } else {
      if (
        check.method !== "manual" ||
        input.reviewer !== check.reviewer ||
        !["passed", "failed"].includes(input.outcome) ||
        !["baseline", "manual"].includes(input.phase)
      )
        throw Error("Use the named reviewer and an observed manual outcome");
      if (s.runs.length >= LIMITS.runs)
        throw Error("Evidence history budget reached");
      s.runs.push({
        id: crypto.randomUUID(),
        phase: input.phase,
        planHash: plan.hash,
        specRevision: c.p.specRevision,
        sourceHash: c.hash,
        identity: c.identity,
        platform: D.platform(),
        state: input.outcome,
        started: new Date().toISOString(),
        results: [
          {
            checkId: check.id,
            state: input.outcome,
            sourceAfter: c.hash,
            reason: note,
            reviewer: input.reviewer,
            note,
            requirementIds: check.requirementIds,
          },
        ],
      });
    }
    this.write(s);
    return this.view(chatId);
  }
  async acknowledgeBaseline(chatId, { revision, runId, note }) {
    const c = await this.context(chatId);
    this.projects.ensureIdle(c.p);
    const s = this.load(c.p.id);
    this.checkPlan(s, c);
    const run = s.runs.find(
      (r) =>
        r.id === runId && r.phase === "baseline" && r.planHash === s.plan.hash,
    );
    if (
      s.revision !== revision ||
      !run ||
      run.state !== "failed" ||
      s.pending ||
      run.results.some((r) => !["passed", "failed"].includes(r.state)) ||
      run.sourceHash !== c.hash
    )
      throw Error(
        "Only an observed current baseline failure can be acknowledged",
      );
    note = S.str(note, 4000, "baseline review");
    if (note.length < 20) throw Error("Explain the baseline failure review");
    s.baselineReviews.push({
      runId,
      note,
      reviewer: "local-user",
      at: new Date().toISOString(),
    });
    this.write(s);
    return this.view(chatId);
  }
  async reconcile(chatId, { revision, note, outcome }) {
    const { p } = this.project(chatId);
    if (this.owns(chatId)) throw Error("Wait for the check to stop");
    const s = this.load(p.id);
    if (
      s.revision !== revision ||
      !s.pending ||
      !["completed", "not_executed"].includes(outcome) ||
      typeof note !== "string" ||
      note.trim().length < 20 ||
      note.length > 4000
    )
      throw Error(
        "Inspect the actual process/effects and record an explicit outcome",
      );
    const pending = s.pending;
    const journal = this.journal.read(pending.journalId);
    if (journal.pending)
      this.journal.settled(pending.journalId, pending.operationId, {
        source: "user",
        outcome,
        approach: note,
      });
    else {
      const started = journal.events.find(
        (e) =>
          e.type === "operation_started" && e.detail.id === pending.operationId,
      );
      const settled = journal.events.find(
        (e) =>
          e.type === "operation_settled" &&
          e.detail.operationId === pending.operationId,
      );
      if (settled) {
        if (
          settled.detail.source !== "user" ||
          settled.detail.outcome !== outcome
        )
          throw Error(
            "Journal reconciliation differs; inspect its saved outcome",
          );
      } else if (!started)
        this.journal.observe(pending.journalId, "pre_start_reconciled", {
          source: "user",
          operationId: pending.operationId,
          outcome,
          note,
        });
      else
        throw Error(
          "Missing journal outcome; inspect the operation before continuing",
        );
    }
    s.reconciliations = [
      ...(s.reconciliations || []),
      {
        ...pending,
        outcome,
        note,
        at: new Date().toISOString(),
        reviewer: "local-user",
      },
    ];
    s.pending = null;
    this.write(s);
    return { reviewed: true, replayed: false, evidencePassed: false };
  }
  async publish(chatId) {
    const checked = await this.assertCurrent(chatId, true);
    if (!checked) return;
    this.projects.ensureIdle(checked.c.p);
    const { c, s, rows } = checked;
    this.tasks.change(chatId, (t) => {
      for (const r of c.p.spec.requirements) {
        const criterion = t.criteria.find((v) =>
          v.label.startsWith(r.id + ":"),
        );
        if (!criterion) throw Error("Task requirement binding changed");
        const linked = rows.filter((v) => v.requirementIds.includes(r.id));
        if (!linked.length) throw Error("Missing linked evidence");
        criterion.verified = true;
        criterion.evidence = {
          source: linked.some((v) => v.state === "waived")
            ? "user-waiver"
            : "project-check",
          note: linked.map((v) => v.id + " " + v.state).join(", "),
          workspaceHash: c.hash,
          specRevision: c.p.specRevision,
          planHash: s.plan.hash,
          receiptIds: linked.map((v) => v.waiver?.id || v.receipt?.runId),
          declaredReviewers: linked
            .map((v) => v.waiver?.reviewer || v.receipt?.reviewer)
            .filter(Boolean),
          at: new Date().toISOString(),
          platform: D.platform(),
        };
      }
    });
    const p = this.projects.get(c.p.id);
    if (p.plan)
      for (const item of P.items(p.plan.definition)) {
        const progress = p.plan.progress[item.id];
        if (progress?.status === "done") {
          progress.evidenceState = "current";
          progress.sourceHash = c.hash;
          progress.revalidatedBy = {
            planHash: s.plan.hash,
            receiptIds: rows
              .filter((v) =>
                v.requirementIds.some((id) => item.requirementIds.includes(id)),
              )
              .map((v) => v.waiver?.id || v.receipt?.runId),
          };
        }
      }
    p.revision++;
    this.projects.write(p);
    return { published: true, sourceHash: c.hash };
  }
  stop(chatId) {
    const job = this.jobs.get(chatId) || this.queued.get(chatId);
    job?.controller.abort(Error("Project checks stopped by user"));
    return { stopping: !!job };
  }
  artifact(chatId, { runId, checkId, kind }) {
    if (!["log", "nativeReceipt"].includes(kind))
      throw Error("Choose a recorded process artifact");
    const { p } = this.project(chatId),
      s = this.load(p.id),
      run = s.runs.find((r) => r.id === runId && r.projectId === p.id),
      result = run?.results.find((r) => r.checkId === checkId);
    const file = result?.artifacts?.[kind],
      root = path.resolve(
        this.root,
        "../task-processes",
        run?.taskId || "invalid",
      );
    const expected =
      result?.processId + (kind === "nativeReceipt" ? ".native.json" : ".json");
    if (
      typeof file !== "string" ||
      path.dirname(path.resolve(file)) !== root ||
      path.basename(file) !== expected
    )
      throw Error("This artifact is not bound to the recorded check");
    const st = fs.lstatSync(file);
    if (
      !st.isFile() ||
      st.isSymbolicLink() ||
      st.nlink !== 1 ||
      st.size > 3 * 1024 ** 2 ||
      fs.realpathSync(file).toLowerCase() !== path.resolve(file).toLowerCase()
    )
      throw Error("Check artifact is unavailable or linked");
    return file;
  }
  close() {
    this.closed = true;
    for (const j of [...this.jobs.values(), ...this.queued.values()])
      j.controller.abort(Error("Inferint is closing"));
    this.onUpdate = () => {};
  }
}
module.exports = { ProjectChecks, LIMITS };
