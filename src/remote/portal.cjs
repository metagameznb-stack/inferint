"use strict";
// A loopback-only listener with separate restricted-text and explicitly granted
// full-chat modes. Full chat uses an action catalog, never arbitrary IPC.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  crypto = require("node:crypto");
const { promisify } = require("node:util"),
  scrypt = promisify(crypto.scrypt),
  { atomic } = require("../core.cjs"),
  Catalog = require("./actions.cjs");
const digest = (x) => crypto.createHash("sha256").update(x).digest("hex"),
  uuid = (x) => typeof x === "string" && /^[a-f0-9-]{36}$/i.test(x);
const fail = (message, status = 400) =>
  Object.assign(Error(message), { status });
class Portal {
  constructor({
    store,
    models,
    send,
    stop = () => {},
    isBusy = () => false,
    now = Date.now,
    onChange = () => {},
    full = null,
  }) {
    Object.assign(this, { store, models, send, stop, isBusy, now, onChange });
    this.full = full;
    full?.attach(this);
    this.file = path.join(store.root, "remote", "portal.json");
    this.sessions = new Map();
    this.pending = new Map();
    this.attempts = [];
    this.logins = 0;
    this.requests = [];
    if (fs.existsSync(this.file)) {
      const st = fs.lstatSync(this.file);
      if (
        !st.isFile() ||
        st.isSymbolicLink() ||
        st.nlink !== 1 ||
        st.size > 32768
      )
        throw Error("Remote portal configuration needs inspection");
      this.config = JSON.parse(fs.readFileSync(this.file, "utf8"));
      this.validate(this.config);
    }
    let recovered = false;
    for (const c of store.state.chats)
      if (c.remotePortal?.requests)
        for (const r of c.remotePortal.requests)
          if (r.state === "accepted") {
            recovered = true;
            r.state = "interrupted";
            r.notice =
              "Inferint restarted. The request was not replayed; review the saved reply before sending another message";
          }
    if (recovered) store.save();
  }
  validate(c) {
    if (
      !["inferint.portal/1", "inferint.portal/2"].includes(c.schema) ||
      (c.schema === "inferint.portal/2" && c.access !== "full-chat") ||
      typeof c.enabled !== "boolean" ||
      !uuid(c.id) ||
      !Number.isSafeInteger(c.port) ||
      c.port < 1024 ||
      c.port > 65535 ||
      !/^https:\/\/[a-z0-9.-]+\.ts\.net:8443$/i.test(c.origin) ||
      !/^[a-f0-9]{32}$/.test(c.salt) ||
      !/^[a-f0-9]{64}$/.test(c.passwordHash) ||
      !Array.isArray(c.targets) ||
      !c.targets.length ||
      c.targets.length > 16 ||
      c.targets.some(
        (t) =>
          !uuid(t.connectionId) ||
          typeof t.model !== "string" ||
          !t.model ||
          t.model.length > 512,
      )
    )
      throw Error("Remote portal configuration needs inspection");
  }
  status() {
    return {
      access: this.full?.full() ? "full-chat" : "text",
      configured: !!this.config,
      enabled: !!this.config?.enabled,
      listening: !!this.server,
      origin: this.config?.origin || null,
      port: this.config?.port || 38941,
      targets: this.config?.targets || [],
      sessions: this.sessions.size,
      pending: this.pending.size,
      error: this.error || null,
    };
  }
  async prepare({ password, targets, origin, port = 38941, access = "text" }) {
    if (
      typeof password !== "string" ||
      password.length < 14 ||
      password.length > 256 ||
      !password.trim()
    )
      throw Error(
        "Use a unique portal password or passphrase of 14–256 characters",
      );
    if (!["text", "full-chat"].includes(access))
      throw Error("Choose text or full chat access");
    if (access === "full-chat") {
      if (!this.full) throw Error("The full chat transport is unavailable");
      const primary = this.full.primary();
      if (!primary) throw Error("Select the primary model in Inferint first");
      targets = [primary];
      if (this.config?.schema === "inferint.portal/1") {
        const previous = await scrypt(password, this.config.salt, 32);
        if (
          crypto.timingSafeEqual(
            previous,
            Buffer.from(this.config.passwordHash, "hex"),
          )
        )
          throw Error(
            "Choose a new password when upgrading a text-only portal to full chat",
          );
      }
    }
    const listed = this.models();
    if (
      !Array.isArray(targets) ||
      targets.some(
        (t) =>
          !listed.some(
            (m) => m.connectionId === t.connectionId && m.model === t.model,
          ),
      )
    )
      throw Error("Select currently connected models");
    const salt = crypto.randomBytes(16).toString("hex"),
      passwordHash = (await scrypt(password, salt, 32)).toString("hex");
    const plan = {
      schema:
        access === "full-chat" ? "inferint.portal/2" : "inferint.portal/1",
      ...(access === "full-chat" ? { access } : {}),
      id: this.config?.id || crypto.randomUUID(),
      enabled: true,
      origin,
      port,
      salt,
      passwordHash,
      targets: targets.map((t) => ({
        connectionId: t.connectionId,
        model: t.model,
      })),
    };
    this.validate(plan);
    return plan;
  }
  async enable(plan) {
    this.validate(plan);
    await this.close();
    this.config = plan;
    atomic(this.file, plan);
    try {
      await this.start();
    } catch (e) {
      this.config.enabled = false;
      atomic(this.file, this.config);
      throw e;
    }
    this.onChange();
  }
  async disable() {
    if (this.config) {
      this.config.enabled = false;
      atomic(this.file, this.config);
    }
    await this.close();
    this.onChange();
  }
  revoke() {
    this.full?.revoke();
    this.sessions.clear();
    for (const [id, r] of this.pending) {
      r.state = "interrupted";
      r.notice =
        "Remote access was revoked; inspect the saved response before continuing";
      this.stop(id);
    }
  }
  async start() {
    if (!this.config?.enabled || this.server) return;
    this.error = null;
    const server = http.createServer({ maxHeaderSize: 16384 }, (req, res) =>
      this.route(req, res).catch((e) => {
        if (!res.headersSent)
          this.json(res, e.status || 400, {
            error: e.status
              ? e.message
              : "Request could not be completed; review Inferint locally",
          });
        else res.destroy();
      }),
    );
    server.requestTimeout = 0;
    server.headersTimeout = 10000;
    server.keepAliveTimeout = 3000;
    server.maxConnections = 64;
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.config.port, "127.0.0.1", resolve);
    });
    server.on("error", (e) => {
      this.error = "Remote listener stopped: " + e.code;
      this.onChange();
    });
    this.server = server;
    this.onChange();
  }
  async close() {
    this.revoke();
    const server = this.server;
    this.server = null;
    if (server) {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  }
  headers(res) {
    const full = this.full?.full();
    for (const [k, v] of Object.entries({
      "Cache-Control": "no-store",
      "Content-Security-Policy": full
        ? "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        : "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": full
        ? "camera=(self), microphone=(self), display-capture=(self), geolocation=()"
        : "camera=(), microphone=(), geolocation=()",
      "Strict-Transport-Security": "max-age=31536000",
    }))
      res.setHeader(k, v);
  }
  serveUI(url, res) {
    let relative = url.slice(4) || "index.html";
    if (
      !/^[a-zA-Z0-9_.-]+$/.test(relative) ||
      ![".html", ".js", ".css"].includes(path.extname(relative))
    )
      throw fail("Unknown interface asset", 404);
    const file = ["remote-bridge.js", "remote-client.css"].includes(relative)
      ? path.join(__dirname, "web", relative)
      : path.join(__dirname, "../renderer", relative);
    if (!fs.existsSync(file)) throw fail("Unknown interface asset", 404);
    let bytes = fs.readFileSync(file);
    if (relative === "index.html")
      bytes = Buffer.from(
        bytes
          .toString("utf8")
          .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "")
          .replace(
            /<script src="(?:deployment-panel|backup-panel|backup-snapshots)\.js"><\/script>/g,
            "",
          )
          .replace(
            "</head>",
            '<script src="remote-bridge.js"></script><link rel="stylesheet" href="remote-client.css"></head>',
          ),
      );
    res.writeHead(200, {
      "Content-Type": relative.endsWith(".js")
        ? "text/javascript; charset=utf-8"
        : relative.endsWith(".css")
          ? "text/css; charset=utf-8"
          : "text/html; charset=utf-8",
    });
    res.end(bytes);
  }
  json(res, status, value) {
    this.headers(res);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify(value));
  }
  async body(req, maximum = 65536) {
    if (req.headers["content-type"] !== "application/json")
      throw fail("Use JSON", 415);
    let n = 0,
      chunks = [];
    for await (const part of req) {
      n += part.length;
      if (n > maximum) throw fail("Message is too large", 413);
      chunks.push(part);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw fail("Invalid request");
    }
  }
  session(req, touch = true) {
    const raw = /(?:^|;\s*)__Host-inferintPortal=([a-f0-9]{64})(?:;|$)/.exec(
      req.headers.cookie || "",
    )?.[1];
    const s = raw && this.sessions.get(digest(raw));
    if (!s || this.now() - s.used > 30 * 60000 || this.now() > s.expires) {
      if (s) this.full?.revoke(s);
      if (raw) this.sessions.delete(digest(raw));
      throw fail("Enter your portal password", 401);
    }
    if (touch) s.used = this.now();
    return s;
  }
  chat(id) {
    const c = this.store.state.chats.find((c) => c.id === id);
    if (
      !c ||
      c.remotePortal?.id !== this.config.id ||
      c.projectId ||
      c.taskRecord
    )
      throw fail("Portal conversation not found", 404);
    return c;
  }
  snapshot(s, selected) {
    if (this.full?.full())
      return {
        access: "full-chat",
        now: this.now(),
        csrf: s.csrf,
        primary: this.full.primary(),
      };
    const targets = this.models().filter((t) =>
      this.config.targets.some(
        (v) => v.connectionId === t.connectionId && v.model === t.model,
      ),
    );
    const chats = this.store.state.chats
      .filter(
        (c) =>
          c.remotePortal?.id === this.config.id &&
          !c.projectId &&
          !c.taskRecord,
      )
      .slice(0, 100);
    const active = chats.find((c) => c.id === selected) || chats[0];
    return {
      csrf: s.csrf,
      models: targets.map(({ connectionId, model, label }) => ({
        connectionId,
        model,
        label,
      })),
      chats: chats.map((c) => {
        const row = {
          id: c.id,
          title: c.title,
          model: c.model,
          busy: this.pending.has(c.id),
          requests: (c.remotePortal.requests || [])
            .slice(-1)
            .map((r) => ({ id: r.id, state: r.state, notice: r.notice })),
          messages: [],
        };
        if (c !== active) return row;
        let remaining = 180000;
        const source = c.messages.filter((m) =>
          ["user", "assistant"].includes(m.role),
        );
        for (const m of source.slice(-100).reverse()) {
          if (remaining <= 0) break;
          const text =
            typeof m.content === "string"
              ? m.content
              : "[Unsupported content; review locally]";
          const content = text.slice(0, Math.min(remaining, 100000));
          remaining -= content.length;
          row.messages.unshift({
            id: m.id,
            role: m.role,
            content,
            status: m.status,
            error: m.error
              ? "Generation stopped; review Inferint locally"
              : undefined,
          });
          if (content.length !== text.length) row.messagesLimited = true;
        }
        row.messagesLimited =
          !!row.messagesLimited || row.messages.length !== source.length;
        return row;
      }),
    };
  }

  // 2. TLS terminates in Tailscale. Host and exact-origin checks do not trust
  // forwarded headers. Sessions use secure cookies and per-session CSRF tokens.
  async route(req, res) {
    this.headers(res);
    if (
      !this.config?.enabled ||
      req.headers.host !== new URL(this.config.origin).host
    )
      throw fail("Unknown portal host", 403);
    const at = this.now();
    this.requests = this.requests.filter((t) => at - t < 1000);
    if (this.requests.length >= (this.full?.full() ? 180 : 40))
      throw fail("Too many requests; wait and retry", 429);
    this.requests.push(at);
    req.setTimeout(30000, () => req.destroy());
    const url = new URL(req.url, this.config.origin);
    if (
      url.origin !== this.config.origin ||
      (url.search &&
        !(
          req.method === "GET" &&
          url.pathname === "/api/state" &&
          [...url.searchParams.keys()].length === 1 &&
          uuid(url.searchParams.get("chatId"))
        ))
    )
      throw fail("Unknown route", 404);
    if (
      req.method === "GET" &&
      ["/", "/portal.js", "/portal.css"].includes(url.pathname)
    ) {
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      res.writeHead(200, {
        "Content-Type": file.endsWith(".js")
          ? "text/javascript; charset=utf-8"
          : file.endsWith(".css")
            ? "text/css; charset=utf-8"
            : "text/html; charset=utf-8",
      });
      return res.end(fs.readFileSync(path.join(__dirname, "web", file)));
    }
    if (req.method === "POST" && req.headers.origin !== this.config.origin)
      throw fail("Open the portal URL directly", 403);
    if (req.method === "POST" && url.pathname === "/api/login") {
      this.attempts = this.attempts.filter((t) => at - t < 60000);
      if (this.attempts.length >= 8 || this.logins >= 2)
        throw fail("Too many login attempts; wait one minute", 429);
      this.attempts.push(at);
      const body = await this.body(req);
      if (typeof body.password !== "string" || body.password.length > 256)
        throw fail("Incorrect password", 401);
      const config = this.config;
      this.logins++;
      let key;
      try {
        key = await scrypt(body.password, config.salt, 32);
      } finally {
        this.logins--;
      }
      if (
        this.config !== config ||
        !config.enabled ||
        !crypto.timingSafeEqual(key, Buffer.from(config.passwordHash, "hex"))
      )
        throw fail("Incorrect password", 401);
      for (const [id, s] of this.sessions)
        if (this.now() - s.used > 30 * 60000 || this.now() > s.expires)
          this.sessions.delete(id);
      if (this.sessions.size >= 32)
        this.sessions.delete(this.sessions.keys().next().value);
      if (this.full?.full()) this.revoke();
      const token = crypto.randomBytes(32).toString("hex"),
        s = {
          id: crypto.randomUUID(),
          csrf: crypto.randomBytes(24).toString("hex"),
          used: this.now(),
          expires: this.now() + 12 * 3600000,
        };
      this.sessions.set(digest(token), s);
      res.setHeader(
        "Set-Cookie",
        "__Host-inferintPortal=" +
          token +
          "; Secure; HttpOnly; SameSite=Strict; Path=/",
      );
      return this.json(res, 200, this.snapshot(s));
    }
    let s;
    try {
      s = this.session(req, !this.full?.full());
    } catch (e) {
      if (req.method === "GET" && url.pathname.startsWith("/ui/")) {
        res.writeHead(302, { Location: "/" });
        return res.end();
      }
      throw e;
    }
    if (this.full?.full()) {
      if (req.method === "GET" && url.pathname.startsWith("/ui/"))
        return this.serveUI(url.pathname, res);
      if (req.method === "GET" && url.pathname === "/api/events")
        return this.full.events(s, res);
      if (req.method === "GET" && url.pathname === "/api/pending")
        return this.json(res, 200, this.full.pending(s));
      if (
        req.method === "GET" &&
        /^\/api\/download\/[-a-f0-9]{36}$/.test(url.pathname)
      )
        return this.full.files.download(
          url.pathname.split("/").at(-1),
          s.id,
          res,
          () => this.full.check(s),
        );
      if (req.method === "POST" && url.pathname === "/api/upload") {
        if (req.headers["x-inferint-csrf"] !== s.csrf)
          throw fail("Refresh the page before continuing", 403);
        const value = await this.full.files.upload(req, s.id, () => {
          this.full.check(s);
          s.used = this.now();
        });
        return this.json(res, 200, value);
      }
      if (
        req.method === "POST" &&
        ["/api/rpc", "/api/answer", "/api/reconcile"].includes(url.pathname)
      ) {
        if (req.headers["x-inferint-csrf"] !== s.csrf)
          throw fail("Refresh the page before continuing", 403);
        const packet = await this.body(req, 5 * 1024 ** 2);
        if (this.session(req, false) !== s) throw fail("Sign in again", 401);
        this.full.check(s);
        if (url.pathname !== "/api/rpc" || !Catalog.read(packet.name))
          s.used = this.now();
        try {
          const result =
            url.pathname === "/api/rpc"
              ? await this.full.rpc(s, packet)
              : url.pathname === "/api/answer"
                ? this.full.answer(s, packet)
                : this.full.reconcile(s, packet);
          return this.json(res, 200, result ?? null);
        } catch (e) {
          // Only authenticated chat actions expose their normal validation error.
          // Pre-authentication failures retain the restricted outer error policy.
          throw fail(
            String(e.message || "The action failed").slice(0, 1800),
            e.status || 400,
          );
        }
      }
    }

    if (req.method === "GET" && url.pathname === "/api/state")
      return this.json(
        res,
        200,
        this.snapshot(s, url.searchParams.get("chatId")),
      );
    if (req.method !== "POST") throw fail("Unknown route", 404);
    if (req.headers["x-inferint-csrf"] !== s.csrf)
      throw fail("Refresh the page before continuing", 403);
    const body = await this.body(req);
    // Reading a request can yield while the owner disables/rotates/revokes the
    // portal. The session must still be current when an action is dispatched.
    if (!this.config.enabled || this.session(req) !== s)
      throw fail("Enter your portal password", 401);
    if (url.pathname === "/api/logout") {
      this.full?.revoke(s);
      for (const [id, row] of this.sessions)
        if (row === s) this.sessions.delete(id);
      res.setHeader(
        "Set-Cookie",
        "__Host-inferintPortal=; Max-Age=0; Secure; HttpOnly; SameSite=Strict; Path=/",
      );
      return this.json(res, 200, { signedOut: true });
    }
    if (this.full?.full()) throw fail("Use the shared chat interface", 404);
    if (url.pathname === "/api/new") {
      if (
        !this.config.targets.some(
          (t) => t.connectionId === body.connectionId && t.model === body.model,
        ) ||
        !this.models().some(
          (t) => t.connectionId === body.connectionId && t.model === body.model,
        )
      )
        throw fail("Select an allowed connected model");
      if (
        this.store.state.chats.filter(
          (c) => c.remotePortal?.id === this.config.id,
        ).length >= 100
      )
        throw fail("Portal conversation limit reached; review locally");
      const c = this.store.newChat(body.connectionId, body.model);
      c.remotePortal = { id: this.config.id, requests: [] };
      this.store.save();
      this.onChange();
      return this.json(res, 200, { id: c.id });
    }
    if (url.pathname === "/api/stop") {
      const c = this.chat(body.chatId);
      this.stop(c.id);
      return this.json(res, 200, { stopping: true });
    }
    if (url.pathname === "/api/send") {
      const c = this.chat(body.chatId);
      if (
        !uuid(body.requestId) ||
        typeof body.text !== "string" ||
        !body.text.trim() ||
        body.text.length > 32000
      )
        throw fail("Enter a message up to 32000 characters");
      if (
        !this.config.targets.some(
          (t) => t.connectionId === c.connectionId && t.model === c.model,
        )
      )
        throw fail("This model is no longer enabled for remote chat", 403);
      const fingerprint = digest(body.text),
        prior = c.remotePortal.requests.find((r) => r.id === body.requestId);
      if (prior) {
        if (prior.digest !== fingerprint)
          throw fail("Request ID already used with different content", 409);
        return this.json(res, 200, { duplicate: true, state: prior.state });
      }
      if (this.pending.size || this.isBusy())
        throw fail("A model is busy; wait before sending", 409);
      if (c.remotePortal.requests.length >= 100)
        throw fail(
          "Start a new conversation; this one reached its request limit",
        );
      const record = {
        id: body.requestId,
        digest: fingerprint,
        state: "accepted",
        at: this.now(),
      };
      c.remotePortal.requests.push(record);
      this.store.save();
      this.pending.set(c.id, record);
      this.onChange();
      // Durable acceptance precedes dispatch. A crash leaves an interrupted entry,
      // never an automatic replay. Disconnecting the browser keeps saved output.
      Promise.resolve()
        .then(() => {
          if (record.state !== "accepted" || !this.config.enabled)
            throw Error("Remote access revoked");
          return this.send(c.id, body.text);
        })
        .then(
          () => {
            if (record.state === "accepted") record.state = "settled";
          },
          () => {
            if (record.state === "accepted") {
              record.state = "failed";
              record.notice =
                "Generation could not complete. Review saved output before sending again";
            }
          },
        )
        .finally(() => {
          this.pending.delete(c.id);
          this.store.save();
          this.onChange();
        })
        .catch(() => {
          this.error =
            "Remote request status could not be saved; review locally";
          this.onChange();
        });
      return this.json(res, 202, { accepted: true, requestId: record.id });
    }
    throw fail("Unknown route", 404);
  }
}
module.exports = { Portal };
