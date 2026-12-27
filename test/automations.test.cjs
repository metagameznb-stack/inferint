"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");
const S = require("../src/automations/schedule.cjs"),
  D = require("../src/automations/definition.cjs"),
  { RuntimeStore } = require("../src/runtime/store.cjs"),
  { Automations } = require("../src/automations/service.cjs");
const initial = Date.parse("2026-12-03T12:00:00Z");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-automations-"));
  let now = initial,
    r = new RuntimeStore({ root, assetKey: "d".repeat(64), now: () => now }),
    calls = 0,
    busy = false,
    identity = "route-1",
    execute = async () => {
      calls++;
      return { text: "A completed read-only report" };
    };
  const binding = () => {
      const value = { identity };
      return { value, hash: D.hash(value), review: {} };
    },
    methods = {
      automationStatus: () => r.automations.status(),
      automationJob: (p) => r.automations.job(p.id),
      automationSave: (p) => r.automations.save(p),
      automationChange: (p) => r.automations.change(p),
      automationDue: () => r.automations.due(),
      automationClaim: (p) => r.automations.claim(p),
      automationValid: (p) => r.automations.valid(p),
      automationStarted: (p) => r.automations.started(p),
      automationFinish: (p) => r.automations.finish(p),
    },
    service = new Automations({
      rpc: async (m, p) => methods[m](p),
      inspect: async () => binding(),
      execute: (...args) => execute(...args),
      busy: () => busy,
      now: () => now,
    });
  t.after(async () => {
    await service.close();
    r.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const definition = (kind = "reminder") =>
    D.validate({
      title: "Private fixture task",
      kind,
      prompt: "SECRET_AUTOMATION_TEXT",
      sourceChatId: kind === "reminder" ? null : crypto.randomUUID(),
      schedule: {
        type: "interval",
        timeZone: "America/Halifax",
        minutes: 5,
        anchor: initial + 300000,
      },
    });
  return {
    root,
    service,
    definition,
    binding,
    get records() {
      return r.automations;
    },
    get runtime() {
      return r;
    },
    set now(v) {
      now = v;
    },
    get now() {
      return now;
    },
    set identity(v) {
      identity = v;
    },
    set busy(v) {
      busy = v;
    },
    set execute(v) {
      execute = v;
    },
    get calls() {
      return calls;
    },
    restart() {
      r.close();
      r = new RuntimeStore({ root, assetKey: "d".repeat(64), now: () => now });
    },
  };
}
async function approve(f, definition = f.definition()) {
  const review = await f.service.preview({ definition });
  return f.service.commit(review.token, async () => true, "desktop");
}
test("named calendar schedules skip missing local times and never repeat a folded hour", () => {
  const schedule = {
      type: "daily",
      timeZone: "America/New_York",
      time: "02:30",
    },
    before = Date.parse("2027-03-14T05:00:00Z");
  assert.equal(
    new Date(S.next(schedule, before)).toISOString(),
    "2027-03-15T06:30:00.000Z",
  );
  assert.throws(
    () => S.fromLocal("2027-03-14T02:30", "America/New_York"),
    /skipped/,
  );
  const fold = { type: "daily", timeZone: "America/New_York", time: "01:30" },
    first = S.next(fold, Date.parse("2027-11-07T04:00:00Z"));
  assert.equal(new Date(first).toISOString(), "2027-11-07T05:30:00.000Z");
  assert.equal(
    new Date(S.next(fold, first)).toISOString(),
    "2027-11-08T06:30:00.000Z",
  );
});
test("weekly and fractional-offset time zones preserve local calendar intent", () => {
  const at = S.fromLocal("2026-12-04T09:00", "Asia/Kathmandu");
  assert.equal(new Date(at).toISOString(), "2026-12-04T03:15:00.000Z");
  const weekly = {
    type: "weekly",
    timeZone: "America/Halifax",
    time: "09:00",
    days: [1],
  };
  assert.equal(S.parts(S.next(weekly, initial), weekly.timeZone).hour, 9);
  assert.throws(() => S.validate({ ...weekly, days: [1, 1] }));
  assert.throws(() => S.fromLocal("2026-02-31T10:00", "UTC"));
  assert.throws(() => S.zone("Not/A_Zone"));
});
test("report definitions can carry a bounded research identity (P3 slice 7)", () => {
  const base = {
    title: "Bench research",
    kind: "report",
    prompt: "Research inference benchmarks",
    sourceChatId: crypto.randomUUID(),
    schedule: {
      type: "interval",
      timeZone: "America/Halifax",
      minutes: 5,
      anchor: initial + 300000,
    },
  };
  const withId = D.validate({
    ...base,
    identity: {
      model: "Qwen3-30B-A3B",
      engine: "llama.cpp",
      hardware: "AMD unified 96 GB",
    },
  });
  assert.deepEqual(withId.identity, {
    model: "Qwen3-30B-A3B",
    engine: "llama.cpp",
    hardware: "AMD unified 96 GB",
  });
  // Absent identity keeps the sealed definition byte-identical to the legacy shape.
  assert.equal("identity" in D.validate({ ...base }), false);
  // Report-only.
  assert.throws(
    () =>
      D.validate({ ...base, kind: "reminder", sourceChatId: null, identity: { model: "x" } }),
    /Only reports carry a research identity/,
  );
  // Unknown identity fields are rejected by the exact() gate.
  assert.throws(
    () => D.validate({ ...base, identity: { model: "x", evil: "y" } }),
    /Invalid automation fields/,
  );
  // Bounded, non-empty strings only.
  assert.throws(
    () => D.validate({ ...base, identity: { model: "x".repeat(129) } }),
    /short non-empty strings/,
  );
  assert.throws(
    () => D.validate({ ...base, identity: { model: "   " } }),
    /short non-empty strings/,
  );
  // An empty identity object is not a valid tag.
  assert.throws(() => D.validate({ ...base, identity: {} }), /at least one field/);
});
test("report definitions can carry a user-selected output format (P3 slice 7)", () => {
  const base = {
    title: "Bench research",
    kind: "report",
    prompt: "Research inference benchmarks",
    sourceChatId: crypto.randomUUID(),
    schedule: {
      type: "interval",
      timeZone: "America/Halifax",
      minutes: 5,
      anchor: initial + 300000,
    },
  };
  // Each accepted format round-trips onto the sealed definition.
  for (const format of ["pdf", "markdown", "text"]) {
    const d = D.validate({ ...base, outputFormat: format });
    assert.equal(d.outputFormat, format);
  }
  // Absent outputFormat keeps the sealed definition byte-identical to legacy.
  assert.equal("outputFormat" in D.validate({ ...base }), false);
  // Report-only.
  assert.throws(
    () =>
      D.validate({
        ...base,
        kind: "reminder",
        sourceChatId: null,
        outputFormat: "pdf",
      }),
    /Only reports choose an output format/,
  );
  // Unknown formats are rejected.
  assert.throws(
    () => D.validate({ ...base, outputFormat: "docx" }),
    /Choose PDF, Markdown or plain-text output/,
  );
});
test("preview and natural-language drafts never create authority; cancel and stale binding reject", async (t) => {
  const f = fixture(t),
    draft = D.quick("Remind me in 10 minutes to take a break", {
      now: f.now,
      timeZone: "UTC",
      chatId: null,
    });
  assert.equal(draft.definition.kind, "reminder");
  const p = await f.service.preview({ definition: draft.definition });
  assert.equal(f.records.status().jobs.length, 0);
  assert.equal(
    (await f.service.commit(p.token, async () => false, "desktop")).cancelled,
    true,
  );
  assert.equal(f.records.status().jobs.length, 0);
  const p2 = await f.service.preview({ definition: f.definition() });
  f.identity = "changed";
  await assert.rejects(
    f.service.commit(p2.token, async () => true, "desktop"),
    /changed/,
  );
  assert.equal(f.records.status().jobs.length, 0);
});
test("a due reminder claims once, publishes durably and retains encrypted text outside its normal result view", async (t) => {
  const f = fixture(t),
    job = await approve(f);
  f.now += 301000;
  await Promise.all([f.service.tick(), f.service.tick()]);
  assert.equal(f.calls, 0);
  assert.equal(f.records.history(job.id).length, 1);
  assert.equal(f.records.status().unread, 1);
  const item = f.records.inbox().items[0];
  assert.equal(f.records.output(item.id).text, "SECRET_AUTOMATION_TEXT");
  assert.equal(
    f.runtime.db
      .prepare("SELECT body FROM automation_jobs")
      .get()
      .body.includes("SECRET_AUTOMATION_TEXT"),
    false,
  );
  assert.equal(
    f.runtime.db
      .prepare("SELECT body FROM automation_outputs")
      .get()
      .body.includes("SECRET_AUTOMATION_TEXT"),
    false,
  );
  f.records.read({ id: item.id });
  assert.equal(f.records.status().unread, 0);
  await f.service.tick();
  assert.equal(f.records.history(job.id).length, 1);
});
test("sleep and forward/backward clock jumps coalesce missed intervals without replaying claimed slots", async (t) => {
  const f = fixture(t),
    j = await approve(f);
  f.now += 3 * S.DAY;
  await f.service.tick();
  const history = f.records.history(j.id);
  assert.equal(history.length, 1);
  assert.equal(f.records.job(j.id).next_due > f.now, true);
  f.now -= 2 * S.DAY;
  await f.service.tick();
  assert.equal(f.records.history(j.id).length, 1);
  f.now += 2 * S.DAY + 300001;
  await f.service.tick();
  assert.equal(f.records.history(j.id).length, 2);
});
test("restart after claim marks a reviewable interruption and cannot repeat the old fire", async (t) => {
  const f = fixture(t),
    j = await approve(f);
  f.now += 301000;
  const fire = f.records.claim({ id: j.id, revision: j.revision });
  assert.ok(fire);
  f.restart();
  assert.equal(f.records.job(j.id).state, "needs_review");
  assert.equal(f.records.output(fire.id).state, "interrupted");
  assert.deepEqual(f.records.due(), []);
  assert.throws(
    () =>
      f.records.finish({
        id: fire.id,
        lease: fire.lease,
        state: "completed",
        output: {
          title: "Late callback",
          text: "Must not replace interruption",
        },
      }),
    /already settled/,
  );
  assert.equal(f.records.output(fire.id).state, "interrupted");
});
test("report resource admission defers busy work and verifies current approval before execution", async (t) => {
  const f = fixture(t),
    j = await approve(f, f.definition("report"));
  f.now += 301000;
  f.busy = true;
  await f.service.tick();
  assert.equal(f.calls, 0);
  assert.equal(f.records.history(j.id).length, 0);
  f.busy = false;
  f.identity = "revoked";
  await f.service.tick();
  assert.equal(f.calls, 0);
  assert.equal(f.records.job(j.id).state, "needs_review");
  assert.equal(f.records.inbox().items[0].state, "needs_input");
});
test("interactive work cancels a running report without replay; a pause invalidates outstanding authority", async (t) => {
  const f = fixture(t);
  let started, release;
  const ready = new Promise((r) => (started = r));
  f.execute = async (_fire, { signal }) => {
    started();
    await new Promise((r) => {
      release = r;
      signal.addEventListener("abort", r, { once: true });
    });
    signal.throwIfAborted();
    return { text: "Should not complete" };
  };
  const j = await approve(f, f.definition("report"));
  f.now += 301000;
  const running = f.service.tick();
  await ready;
  await f.service.yield("interactive-chat");
  await running;
  assert.equal(f.records.inbox().items[0].state, "cancelled");
  assert.equal(f.records.history(j.id).length, 1);
  const next = f.records.job(j.id);
  await f.service.change({
    id: j.id,
    revision: next.revision,
    action: "pause",
  });
  assert.equal(f.records.job(j.id).state, "paused");
  f.now += 300000;
  await f.service.tick();
  assert.equal(f.records.history(j.id).length, 1);
  release();
});
test("result publication and fire settlement are atomic on a simulated disk-write failure", async (t) => {
  const f = fixture(t),
    j = await approve(f);
  f.now += 301000;
  const fire = f.records.claim({ id: j.id, revision: j.revision });
  f.runtime.db.exec(
    "CREATE TRIGGER fail_output BEFORE INSERT ON automation_outputs BEGIN SELECT RAISE(ABORT,'disk failure fixture'); END;",
  );
  assert.throws(
    () =>
      f.records.finish({
        id: fire.id,
        lease: fire.lease,
        state: "completed",
        output: { title: "Result", text: "Done" },
      }),
    /disk failure/,
  );
  assert.equal(f.records.fire(fire.id).state, "claimed");
  assert.equal(f.records.inbox().items.length, 0);
  f.runtime.db.exec("DROP TRIGGER fail_output");
  f.restart();
  assert.equal(f.records.output(fire.id).state, "interrupted");
});
test("run-now, pause, edit and remove require current revisions and preserve history", async (t) => {
  const f = fixture(t),
    j = await approve(f);
  await f.service.change({ id: j.id, revision: j.revision, action: "request" });
  await f.service.pending;
  assert.equal(f.records.history(j.id).length, 1);
  assert.equal(f.records.job(j.id).next_due, initial + 300000);
  await f.service.change({ id: j.id, revision: j.revision, action: "pause" });
  await assert.rejects(
    f.service.change({ id: j.id, revision: j.revision, action: "request" }),
    /changed/,
  );
  const paused = f.records.job(j.id),
    p = await f.service.preview({
      id: j.id,
      expectedRevision: paused.revision,
      definition: paused.definition,
    });
  await f.service.commit(p.token, async () => true, "desktop");
  const current = f.records.job(j.id);
  await f.service.change({
    id: j.id,
    revision: current.revision,
    action: "remove",
  });
  assert.equal(f.records.status().jobs.length, 0);
  assert.equal(f.records.history(j.id).length, 1);
});
test("schema 8 receives an integrity-checked automation migration backup before schema 9", (t) => {
  const f = fixture(t);
  f.runtime.db.exec("PRAGMA user_version=8");
  f.restart();
  assert.equal(
    f.runtime.db.prepare("PRAGMA user_version").get().user_version,
    9,
  );
  assert.ok(
    fs
      .readdirSync(f.runtime.root)
      .some((n) => n.startsWith("runtime.pre-automations-v8-")),
  );
});
test("malformed scheduling and executable proposal fields cannot become a job", () => {
  assert.throws(() =>
    D.proposal(
      {
        title: "bad",
        kind: "report",
        prompt: "x",
        schedule: { type: "daily", time: "09:00" },
        command: "run a program",
      },
      { now: initial, timeZone: "UTC", chatId: crypto.randomUUID() },
    ),
  );
  assert.deepEqual(D.proposal({ question: "Which day should I use?" }, {}), {
    question: "Which day should I use?",
  });
  assert.throws(() =>
    D.validate({
      title: "x",
      kind: "report",
      prompt: "x",
      schedule: {
        type: "interval",
        minutes: 0,
        timeZone: "UTC",
        anchor: initial,
      },
      sourceChatId: crypto.randomUUID(),
    }),
  );
});

test("model drafting repairs bounded syntax/schema failures without approving anything and does not retry transport failures", async () => {
  let calls = 0;
  const value = {
      title: "Report",
      kind: "report",
      prompt: "Read the approved source",
      schedule: { type: "weekly", time: "09:15", days: [1, 2, 3, 4, 5] },
      question: null,
    },
    env = { now: initial, timeZone: "UTC", chatId: crypto.randomUUID() };
  const result = await D.draft(
    "Every weekday at 09:15 prepare a report",
    env,
    async () => {
      calls++;
      return calls === 1
        ? "invalid JSON"
        : calls === 2
          ? JSON.stringify({ ...value, command: "not permitted" })
          : JSON.stringify(value);
    },
    new AbortController().signal,
  );
  assert.equal(result.recovery.attempts, 3);
  assert.equal(result.definition.kind, "report");
  assert.deepEqual(result.definition.tools, []);
  calls = 0;
  await assert.rejects(
    D.draft("Report", env, async () => {
      calls++;
      throw Error("Connection stopped");
    }),
    /Connection stopped/,
  );
  assert.equal(calls, 1);
});

test("common calendar reminders and informational questions draft without requiring a model", () => {
  const env = { now: initial, timeZone: "America/Halifax", chatId: null },
    d = D.quick("Remind me tomorrow at 2:30 pm to review the plan", env);
  assert.equal(d.definition.kind, "reminder");
  assert.equal(S.parts(d.definition.schedule.at, env.timeZone).hour, 14);
  assert.equal(S.parts(d.definition.schedule.at, env.timeZone).minute, 30);
  assert.ok(D.quick("How do recurring reminders work?", env).question);
  assert.ok(D.quick("Remind me today at 01:00 to review", env).question);
  assert.throws(() => D.quick("Remind me tomorrow at 28:30 to review", env));
});

test("model-free reminders publish during interactive resource use", async (t) => {
  const f = fixture(t);
  await approve(f);
  f.busy = true;
  f.now += 301000;
  await f.service.tick();
  assert.equal(f.records.inbox().items[0].state, "completed");
  assert.equal(f.calls, 0);
});
test("a report stops at its reserved model token budget and pauses for review", async (t) => {
  const f = fixture(t),
    definition = {
      ...f.definition("report"),
      limits: {
        minutes: 1,
        maxOutputTokens: 512,
        tokenBudget: 4096,
        maxRounds: 3,
      },
    };
  const j = await approve(f, definition);
  f.execute = async (_fire, { config, setChat }) => {
    const chatId = crypto.randomUUID();
    await setChat(chatId);
    await f.service.guard(config, chatId);
    f.service.charge(config, chatId, 4000);
    return { text: "Must not complete after budget failure" };
  };
  f.now += 301000;
  await f.service.tick();
  assert.equal(f.records.job(j.id).state, "needs_review");
  assert.match(f.records.inbox().items[0].excerpt, /token budget/);
});
test("permission changes during the final response cannot publish a completed report", async (t) => {
  const f = fixture(t),
    j = await approve(f, f.definition("report"));
  f.execute = async () => {
    f.identity = "revoked during response";
    return { text: "Old-scope answer" };
  };
  f.now += 301000;
  await f.service.tick();
  assert.equal(f.records.job(j.id).state, "needs_review");
  assert.equal(f.records.inbox().items[0].state, "needs_input");
});
test("uncertain cancelled checks remain needs-review rather than becoming a fresh automatic retry", async (t) => {
  const f = fixture(t),
    j = await approve(f, f.definition("report"));
  let started;
  const ready = new Promise((r) => (started = r));
  f.execute = async (_fire, { signal }) => {
    started();
    await new Promise((r) =>
      signal.addEventListener("abort", r, { once: true }),
    );
    return {
      state: "needs_input",
      text: "Termination uncertain; inspect native check ledger.",
    };
  };
  f.now += 301000;
  const pending = f.service.tick();
  await ready;
  f.service.cancel(f.service.active.fire.id);
  await pending;
  assert.equal(f.records.job(j.id).state, "needs_review");
  assert.equal(f.records.inbox().items[0].state, "needs_input");
});
test("contradictory daily/weekday schedules are rejected rather than silently running every day", () => {
  assert.throws(
    () =>
      S.validate({
        type: "daily",
        timeZone: "UTC",
        time: "09:15",
        days: [1, 2, 3, 4, 5],
      }),
    /weekly/,
  );
});

test("revocation during confirmation prevents persistent schedule creation", async (t) => {
  const f = fixture(t),
    review = await f.service.preview({ definition: f.definition() });
  let allowed = true;
  await assert.rejects(
    f.service.commit(
      review.token,
      async () => {
        allowed = false;
        return true;
      },
      "portal",
      () => {
        if (!allowed) throw Error("Browser access revoked");
      },
    ),
    /revoked/,
  );
  assert.equal(f.records.status().jobs.length, 0);
});
test("manual run-now leaves browser context behind before executing approved background work", async (t) => {
  const f = fixture(t),
    context = new (require("node:async_hooks").AsyncLocalStorage)();
  f.service.background = (fn) => context.run(undefined, fn);
  let seen = "not executed";
  f.execute = async () => {
    seen = context.getStore();
    return { text: "Background result" };
  };
  const j = await approve(f, f.definition("report"));
  await context.run("browser-session", () =>
    f.service.change({ id: j.id, revision: j.revision, action: "request" }),
  );
  await f.service.pending;
  assert.equal(seen, undefined);
  assert.equal(f.records.inbox().items[0].state, "completed");
});
