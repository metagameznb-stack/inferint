"use strict";
// Expanded-journey P3 slice 3 (delivery-to-target): a completed report fire
// whose definition carries a reviewed delivery channel is routed to that ONE
// channel — never fanned out to other channels bound to the conversation.
// Covers definition validation, the best-effort service leg, the origin-scoped
// negative (privacy), and email as a valid delivery channel end-to-end through
// the exact seam main.cjs wires. Owner ruling (Mike, 2026-12-26): proceed
// "as long as email can be a valid delivery channel" — discharged below.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  { EventEmitter } = require("node:events");
const D = require("../src/automations/definition.cjs"),
  { RuntimeStore } = require("../src/runtime/store.cjs"),
  { Automations } = require("../src/automations/service.cjs"),
  { ChannelService } = require("../src/channels/service.cjs"),
  { SecretVault } = require("../src/storage/secret-vault.cjs"),
  { LoopbackAdapter } = require("../src/channels/loopback.cjs"),
  { createEmailAdapter } = require("../src/channels/email.cjs");

const initial = Date.parse("2026-12-26T12:00:00Z");
const CRLF = "\r\n";

function mockStorage() {
  const store = new Map();
  let n = 0;
  return {
    encryptString(value) {
      const handle = Buffer.from("opaque-handle-" + ++n);
      store.set(handle.toString(), value);
      return handle;
    },
    decryptString(buf) {
      return store.get(Buffer.isBuffer(buf) ? buf.toString() : buf);
    },
  };
}

// ---- Automations service fixture (mirrors test/automations.test.cjs) ----
function fixture(t, { deliverReport = null, execute } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-delivery-"));
  let now = initial,
    r = new RuntimeStore({ root, assetKey: "d".repeat(64), now: () => now }),
    calls = 0;
  const runExecute =
    execute ||
    (async () => {
      calls++;
      return { text: "A completed read-only report" };
    });
  const binding = () => {
    const value = { identity: "route-1" };
    return { value, hash: D.hash(value), review: {} };
  };
  const methods = {
    automationStatus: () => r.automations.status(),
    automationJob: (p) => r.automations.job(p.id),
    automationSave: (p) => r.automations.save(p),
    automationChange: (p) => r.automations.change(p),
    automationDue: () => r.automations.due(),
    automationClaim: (p) => r.automations.claim(p),
    automationValid: (p) => r.automations.valid(p),
    automationStarted: (p) => r.automations.started(p),
    automationFinish: (p) => r.automations.finish(p),
  };
  const service = new Automations({
    rpc: async (m, p) => methods[m](p),
    inspect: async () => binding(),
    execute: (...args) => runExecute(...args),
    busy: () => false,
    now: () => now,
    deliverReport,
  });
  t.after(async () => {
    await service.close();
    r.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    service,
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
    get calls() {
      return calls;
    },
  };
}
async function approve(f, definition) {
  const review = await f.service.preview({ definition });
  return f.service.commit(review.token, async () => true, "desktop");
}
function reportDefinition(extra = {}) {
  return D.validate({
    title: "Deep research report",
    kind: "report",
    prompt: "Research the topic and cite sources",
    sourceChatId: crypto.randomUUID(),
    schedule: {
      type: "interval",
      timeZone: "America/Halifax",
      minutes: 5,
      anchor: initial + 300000,
    },
    ...extra,
  });
}

// ---- Definition validation ----
test("definition: delivery is accepted for a report with a uuid channel", () => {
  const channelId = crypto.randomUUID();
  const d = reportDefinition({ delivery: { channelId } });
  assert.deepEqual(d.delivery, { channelId });
});

test("definition: absent delivery leaves the legacy shape byte-identical", () => {
  const d = reportDefinition();
  assert.equal("delivery" in d, false, "no delivery key when not provided");
});

test("definition: delivery rejects a non-uuid channel", () => {
  assert.throws(
    () => reportDefinition({ delivery: { channelId: "not-a-uuid" } }),
    /configured delivery channel/,
  );
});

test("definition: delivery rejects extra keys", () => {
  assert.throws(
    () =>
      reportDefinition({
        delivery: { channelId: crypto.randomUUID(), extra: 1 },
      }),
    /Invalid automation fields/,
  );
});

test("definition: only reports deliver to a channel target", () => {
  assert.throws(
    () =>
      D.validate({
        title: "Remind me",
        kind: "reminder",
        prompt: "take a break",
        sourceChatId: null,
        schedule: {
          type: "interval",
          timeZone: "UTC",
          minutes: 5,
          anchor: initial + 300000,
        },
        delivery: { channelId: crypto.randomUUID() },
      }),
    /Only reports deliver/,
  );
});

// ---- Service delivery leg ----
test("service: a completed report with a delivery target routes the report text to that channel", async (t) => {
  const delivered = [];
  const f = fixture(t, {
    deliverReport: async (info) => {
      delivered.push(info);
    },
  });
  const channelId = crypto.randomUUID();
  const job = await approve(f, reportDefinition({ delivery: { channelId } }));
  f.now += 301000;
  await f.service.tick();
  assert.equal(delivered.length, 1, "the seam fired exactly once");
  assert.equal(delivered[0].channelId, channelId);
  assert.equal(delivered[0].title, "Deep research report");
  assert.equal(delivered[0].text, "A completed read-only report");
  assert.ok(delivered[0].jobId && delivered[0].fireId, "custody identifiers passed");
  assert.equal(f.records.history(job.id).length, 1, "the fire settled normally");
});

test("service: a completed report without a delivery target does not invoke the seam", async (t) => {
  const delivered = [];
  const f = fixture(t, {
    deliverReport: async (info) => {
      delivered.push(info);
    },
  });
  const job = await approve(f, reportDefinition());
  f.now += 301000;
  await f.service.tick();
  assert.equal(delivered.length, 0);
  assert.equal(f.records.history(job.id).length, 1);
});

test("service: a needs_input fire does not deliver", async (t) => {
  const delivered = [];
  const f = fixture(t, {
    deliverReport: async (info) => {
      delivered.push(info);
    },
    execute: async () => ({ state: "needs_input", text: "Need approval" }),
  });
  await approve(f, reportDefinition({ delivery: { channelId: crypto.randomUUID() } }));
  f.now += 301000;
  await f.service.tick();
  assert.equal(delivered.length, 0, "only completed fires deliver");
});

test("service: a throwing delivery seam never breaks fire settlement", async (t) => {
  const f = fixture(t, {
    deliverReport: async () => {
      throw Error("Channel is not connected");
    },
  });
  const job = await approve(f, reportDefinition({ delivery: { channelId: crypto.randomUUID() } }));
  f.now += 301000;
  await f.service.tick();
  assert.equal(f.records.history(job.id).length, 1, "the fire still settled");
  assert.equal(f.service.error, null, "delivery failure is data, never fatal");
  const item = f.records.inbox().items[0];
  assert.ok(item, "the result is still published to the inbox");
});

// ---- ChannelService: origin-scoped negative (privacy) + email validity ----
function channelHarness(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-delivery-ch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = new SecretVault({
    storage: mockStorage(),
    file: path.join(root, "vault.json"),
  });
  const store = { root, state: { chats: [{ id: crypto.randomUUID(), messages: [] }] } };
  const service = new ChannelService({
    store,
    invoke: async () => {},
    vault,
    adapters: {},
  });
  return { root, vault, store, service, chatId: store.state.chats[0].id };
}

test("delivery: report delivery is scoped to the chosen channel, never fanned out (privacy)", async (t) => {
  const h = channelHarness(t);
  const idA = crypto.randomUUID(),
    idB = crypto.randomUUID();
  h.vault.put(SecretVault.alias("channel", idA), "tok-a");
  h.vault.put(SecretVault.alias("channel", idB), "tok-b");
  h.service.configure({ id: idA, platform: "telegram", chatId: h.chatId, credentialAlias: SecretVault.alias("channel", idA) });
  h.service.configure({ id: idB, platform: "telegram", chatId: h.chatId, credentialAlias: SecretVault.alias("channel", idB) });
  h.service.adapters[idA] = new LoopbackAdapter({ platform: "telegram" });
  h.service.adapters[idB] = new LoopbackAdapter({ platform: "telegram" });
  await h.service.connect(idA);
  await h.service.connect(idB); // both doors live on the same conversation
  // The production seam (main.cjs) delivers to the single chosen channel only.
  await h.service.deliver(idA, { kind: "text", payload: { text: "The report", subject: "Report" } });
  assert.equal(h.service.adapters[idA].sent.length, 1, "the chosen channel received the report");
  assert.equal(h.service.adapters[idB].sent.length, 0, "the other bound channel received nothing");
});

test("delivery: delivering to a disconnected channel is an honest error, not a crash", async (t) => {
  const h = channelHarness(t);
  const id = crypto.randomUUID();
  h.vault.put(SecretVault.alias("channel", id), "tok");
  h.service.configure({ id, platform: "telegram", chatId: h.chatId, credentialAlias: SecretVault.alias("channel", id) });
  h.service.adapters[id] = new LoopbackAdapter({ platform: "telegram" });
  await assert.rejects(
    h.service.deliver(id, { kind: "text", payload: { text: "x" } }),
    /not connected/,
  );
});

// ---- Email as a valid delivery channel (owner condition), end-to-end ----
class MockSocket extends EventEmitter {
  constructor({ greeting = null, script = [] } = {}) {
    super();
    this.writes = [];
    this.script = script.map((s) => ({ ...s, used: false }));
    this.destroyed = false;
    if (greeting) process.nextTick(() => this.emit("data", Buffer.from(greeting)));
  }
  write(data) {
    const s = String(data);
    this.writes.push(s);
    const tag = s.trim().split(" ")[0] || "a0";
    const entry = this.script.find((e) => !e.used && s.includes(e.match));
    if (entry) {
      if (!entry.repeat) entry.used = true;
      this.emit("data", Buffer.from(entry.respond.replaceAll("{TAG}", tag)));
    }
    return true;
  }
  end() {
    this.destroy();
  }
  destroy() {
    this.destroyed = true;
    this.emit("close");
  }
}
const EMAIL_USER = "inferint@example.com",
  EMAIL_PASS = "app-password";
function imapMock() {
  return new MockSocket({
    greeting: "* OK [CAPABILITY IMAP4rev1] ready" + CRLF,
    script: [
      { match: "LOGIN", respond: "{TAG} OK LOGIN completed" + CRLF },
      { match: "SELECT", respond: "* 3 EXISTS" + CRLF + "{TAG} OK [READ-WRITE] selected" + CRLF },
      { match: "LOGOUT", respond: "* BYE" + CRLF + "{TAG} OK logout" + CRLF },
    ],
  });
}
function smtpMock() {
  return new MockSocket({
    greeting: "220 mock ESMTP ready" + CRLF,
    script: [
      { match: "EHLO", respond: "250-mock greets" + CRLF + "250 AUTH LOGIN" + CRLF },
      { match: "AUTH LOGIN", respond: "334 VXNlcm5hbWU6" + CRLF },
      { match: Buffer.from(EMAIL_USER).toString("base64"), respond: "334 UGFzc3dvcmQ6" + CRLF },
      { match: Buffer.from(EMAIL_PASS).toString("base64"), respond: "235 auth ok" + CRLF },
      { match: "MAIL FROM", respond: "250 ok" + CRLF },
      { match: "RCPT TO", respond: "250 ok" + CRLF },
      { match: "DATA", respond: "354 send it" + CRLF },
      { match: "Subject:", respond: "250 queued" + CRLF },
      { match: "QUIT", respond: "221 bye" + CRLF },
    ],
  });
}

test("delivery: email is a valid delivery channel end-to-end through the production seam", async (t) => {
  const h = channelHarness(t);
  const id = crypto.randomUUID();
  h.vault.put(
    SecretVault.alias("channel", id),
    JSON.stringify({ host: "imap.example.com", user: EMAIL_USER, pass: EMAIL_PASS }),
  );
  const smtpHolder = { socket: null };
  h.service.configure({
    id,
    platform: "email",
    chatId: h.chatId,
    credentialAlias: SecretVault.alias("channel", id),
    target: "research@example.com",
  });
  h.service.adapters[id] = createEmailAdapter({
    target: "research@example.com",
    connectSocket: ({ port }) => {
      if (port === 993) return imapMock();
      // Created lazily so the greeting's nextTick fires after SmtpSession
      // attaches its listener (mirrors test/email.test.cjs).
      smtpHolder.socket = smtpMock();
      return smtpHolder.socket;
    },
    pollMs: 3600000,
  });
  await h.service.connect(id);
  // The exact seam main.cjs wires for report delivery: object-form payload.
  await h.service.deliver(id, {
    kind: "text",
    payload: { text: "The cited shortlist report body.", subject: "Deep research report" },
  });
  await h.service.disconnect(id);
  const all = smtpHolder.socket.writes.join("");
  assert.match(all, /RCPT TO:<research@example\.com>/, "delivered to the configured recipient");
  assert.match(all, /Subject: Deep research report/, "the report title became the subject");
  assert.match(all, /The cited shortlist report body\./, "the report text is the message body");
});