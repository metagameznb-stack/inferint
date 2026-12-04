"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http"),
  net = require("node:net"),
  crypto = require("node:crypto");
const { Store } = require("../src/core.cjs"),
  { Portal } = require("../src/remote/portal.cjs"),
  { Tailscale } = require("../src/remote/tailscale.cjs");
const origin = "https://inferint.test.ts.net:8443",
  password = "a unique testing passphrase",
  connectionId = crypto.randomUUID();
async function freePort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}
async function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-portal-")),
    store = new Store(root),
    models = () => [
      { connectionId, model: "local", label: "Local test model" },
    ];
  let calls = 0,
    now = 100000;
  store.newChat(connectionId, "private-workstation-chat");
  const portal = new Portal({
    store,
    models,
    now: () => now,
    send:
      options.send ||
      (async (id, text) => {
        calls++;
        const c = store.state.chats.find((c) => c.id === id);
        c.messages.push(
          {
            id: crypto.randomUUID(),
            role: "user",
            content: text,
            status: "complete",
          },
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: "Saved response",
            status: "complete",
          },
        );
        store.save();
      }),
  });
  const plan = await portal.prepare({
    password,
    origin,
    port: await freePort(),
    targets: models(),
  });
  await portal.enable(plan);
  t.after(async () => {
    await portal.disable();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let cookie, csrf;
  async function request(route, body, extra = {}) {
    return new Promise((resolve, reject) => {
      const r = http.request(
        {
          agent: false,
          host: "127.0.0.1",
          port: plan.port,
          path: route,
          method: body === undefined ? "GET" : "POST",
          headers: {
            Host: new URL(origin).host,
            ...(body !== undefined
              ? { Origin: origin, "Content-Type": "application/json" }
              : {}),
            ...(cookie ? { Cookie: cookie } : {}),
            ...(csrf ? { "X-Inferint-CSRF": csrf } : {}),
            ...extra,
          },
        },
        (res) => {
          let text = "";
          res.on("data", (d) => (text += d));
          res.on("end", () => {
            let value;
            try {
              value = JSON.parse(text);
            } catch {
              value = text;
            }
            resolve({
              status: res.statusCode,
              value,
              headers: res.headers,
              text,
            });
          });
        },
      );
      r.on("error", reject);
      r.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  async function login() {
    const r = await request("/api/login", { password });
    assert.equal(r.status, 200);
    cookie = r.headers["set-cookie"][0].split(";")[0];
    csrf = r.value.csrf;
    return r;
  }
  return {
    portal,
    store,
    plan,
    request,
    login,
    get calls() {
      return calls;
    },
    advance: (n) => (now += n),
    create: async () => {
      const r = await request("/api/new", { connectionId, model: "local" });
      assert.equal(r.status, 200);
      return r.value.id;
    },
  };
}
test("portal requires password and exact origin/host; cookie is secure and administration is absent", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.request("/api/state")).status, 401);
  assert.equal(
    (await f.request("/", undefined, { Host: "attacker.invalid" })).status,
    403,
  );
  assert.equal(
    (
      await f.request(
        "/api/login",
        { password },
        { Origin: "https://attacker.invalid" },
      )
    ).status,
    403,
  );
  assert.equal(
    (await f.request("/api/login", { password: "bad" })).status,
    401,
  );
  const login = await f.login();
  assert.match(
    login.headers["set-cookie"][0],
    /Secure; HttpOnly; SameSite=Strict; Path=\//,
  );
  assert.equal(login.value.chats.length, 0);
  assert.equal(login.text.includes("private-workstation-chat"), false);
  assert.equal(login.text.includes("passwordHash"), false);
  assert.equal(
    (
      await f.request(
        "/api/new",
        { connectionId, model: "local" },
        { "X-Inferint-CSRF": "wrong" },
      )
    ).status,
    403,
  );
  assert.equal((await f.request("/api/lifecycle-apply", {})).status, 404);
  assert.equal(
    (await f.request("/api/new", { connectionId, model: "other" })).status,
    400,
  );
});
test("durable request IDs deduplicate sends and keep conversation history after reconnect", async (t) => {
  const f = await fixture(t);
  await f.login();
  const id = await f.create(),
    requestId = crypto.randomUUID();
  assert.equal(
    (await f.request("/api/send", { chatId: id, requestId, text: "Hello" }))
      .status,
    202,
  );
  const again = await f.request("/api/send", {
    chatId: id,
    requestId,
    text: "Hello",
  });
  assert.equal(again.value.duplicate, true);
  assert.equal(
    (await f.request("/api/send", { chatId: id, requestId, text: "Different" }))
      .status,
    409,
  );
  assert.equal(f.calls, 1);
  await f.login();
  const state = await f.request("/api/state?chatId=" + id);
  assert.equal(state.value.chats[0].messages.at(-1).content, "Saved response");
  const disk = JSON.parse(fs.readFileSync(f.portal.file));
  assert.equal(JSON.stringify(disk).includes(password), false);
  assert.equal(disk.passwordHash.length, 64);
});
test("sessions expire and password rotation revokes prior browsers", async (t) => {
  const f = await fixture(t);
  await f.login();
  f.advance(31 * 60000);
  assert.equal((await f.request("/api/state")).status, 401);
  await f.login();
  const changed = await f.portal.prepare({
    ...f.plan,
    password: "a different longer password",
  });
  await f.portal.enable(changed);
  assert.equal((await f.request("/api/state")).status, 401);
  assert.equal((await f.request("/api/login", { password })).status, 401);
});
test("login attempts are bounded globally even with forged forwarded IP headers", async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 8; i++)
    assert.equal(
      (
        await f.request(
          "/api/login",
          { password: "wrong" },
          { "X-Forwarded-For": "10.0.0." + i },
        )
      ).status,
      401,
    );
  assert.equal((await f.request("/api/login", { password })).status, 429);
  f.advance(61000);
  await f.login();
});
test("restart preserves interrupted requests without replay and hides private/linked tasks", async (t) => {
  const f = await fixture(t);
  await f.login();
  const id = await f.create(),
    c = f.store.state.chats.find((c) => c.id === id);
  c.remotePortal.requests.push({
    id: crypto.randomUUID(),
    digest: "x",
    state: "accepted",
  });
  f.store.save();
  await f.portal.close();
  let replayed = 0;
  const reopened = new Portal({
    store: f.store,
    models: () => [],
    send: async () => replayed++,
  });
  assert.equal(c.remotePortal.requests[0].state, "interrupted");
  assert.equal(replayed, 0);
  c.projectId = "attached-project";
  assert.throws(() => reopened.chat(id), /not found/);
  await reopened.close();
});
test("only the selected conversation is returned and history has a bounded size", async (t) => {
  const f = await fixture(t);
  await f.login();
  const id = await f.create(),
    second = await f.create();
  f.store.state.chats.find((c) => c.id === id).messages = Array.from(
    { length: 150 },
    (_, i) => ({
      role: "assistant",
      id: String(i),
      content: "x".repeat(5000),
      status: "complete",
    }),
  );
  const state = await f.request("/api/state?chatId=" + id);
  assert.equal(state.status, 200);
  assert.ok(Buffer.byteLength(state.text) < 800000);
  assert.equal(
    state.value.chats.find((c) => c.id === id).messagesLimited,
    true,
  );
  assert.equal(
    state.value.chats.find((c) => c.id === second).messages.length,
    0,
  );
});
test("revocation stops active remote generation and prevents new authenticated access", async (t) => {
  let release,
    stopped = 0;
  const done = new Promise((r) => (release = r)),
    f = await fixture(t, { send: () => done });
  f.portal.stop = () => {
    stopped++;
    release();
  };
  await f.login();
  const id = await f.create();
  await f.request("/api/send", {
    chatId: id,
    requestId: crypto.randomUUID(),
    text: "Start",
  });
  f.portal.revoke();
  assert.equal(stopped, 1);
  assert.equal((await f.request("/api/state")).status, 401);
  assert.equal(
    f.store.state.chats.find((c) => c.id === id).remotePortal.requests[0].state,
    "interrupted",
  );
});
test("revoking a session during a slow request prevents its later action", async (t) => {
  const f = await fixture(t),
    login = await f.login();
  const originalBody = f.portal.body.bind(f.portal);
  let entered;
  const reading = new Promise((r) => (entered = r));
  f.portal.body = (req) => {
    entered();
    return originalBody(req);
  };
  const text = JSON.stringify({ connectionId, model: "local" });
  let request;
  const response = new Promise((resolve, reject) => {
    request = http.request(
      {
        agent: false,
        host: "127.0.0.1",
        port: f.plan.port,
        path: "/api/new",
        method: "POST",
        headers: {
          Host: new URL(origin).host,
          Origin: origin,
          "Content-Type": "application/json",
          Cookie: login.headers["set-cookie"][0].split(";")[0],
          "X-Inferint-CSRF": login.value.csrf,
        },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    request.on("error", reject);
    request.write(text.slice(0, 10));
  });
  await reading;
  f.portal.revoke();
  request.end(text.slice(10));
  assert.equal(await response, 401);
  assert.equal(f.store.state.chats.filter((c) => c.remotePortal).length, 0);
});
test("Tailscale changes only its verified port and never resets another Serve service", async () => {
  let config = {},
    calls = [];
  const hp = new URL(origin).host,
    ts = new Tailscale({
      run: async (args) => {
        calls.push(args);
        if (args[0] === "status")
          return JSON.stringify({
            BackendState: "Running",
            Self: { DNSName: "inferint.test.ts.net." },
          });
        if (args[0] === "serve") return JSON.stringify(config);
        if (args.includes("off")) config = {};
        else
          config = {
            TCP: { 8443: { HTTPS: true } },
            Web: {
              [hp]: { Handlers: { "/": { Proxy: "http://127.0.0.1:38941" } } },
            },
            AllowFunnel: { [hp]: true },
          };
        return "";
      },
    });
  await ts.enable({ origin, port: 38941 });
  assert.ok(calls.some((a) => a.includes("--bg") && a.includes("--yes")));
  await ts.disable({ origin, port: 38941 });
  assert.deepEqual(config, {});
  assert.equal(
    calls.some((a) => a.includes("reset")),
    false,
  );
  config = {
    TCP: { 8443: { HTTPS: true } },
    Web: { [hp]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9000" } } } },
  };
  const writes = calls.filter((a) => a[0] === "funnel").length;
  await assert.rejects(ts.enable({ origin, port: 38941 }), /another/);
  await assert.rejects(ts.disable({ origin, port: 38941 }), /left unchanged/);
  assert.equal(calls.filter((a) => a[0] === "funnel").length, writes);
});
test("Tailscale refuses foreground or multi-path ownership and validates public readback", async () => {
  const hp = new URL(origin).host,
    ts = new Tailscale();
  const config = {
    TCP: { 8443: { HTTPS: true } },
    Web: {
      [hp]: {
        Handlers: {
          "/": { Proxy: "http://127.0.0.1:38941" },
          "/other": { Text: "foreign" },
        },
      },
    },
  };
  assert.equal(ts.owned(config, origin, 38941), false);
  assert.equal(
    ts.occupied({
      Foreground: { session: { TCP: { 8443: { HTTPS: true } } } },
    }),
    true,
  );
});
