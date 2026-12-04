"use strict";
// One authenticated browser transport over the existing chat action handlers.
// Context follows asynchronous coding work so confirmations reach its owner.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { AsyncLocalStorage } = require("node:async_hooks");
const { atomic } = require("../core.cjs"),
  Catalog = require("./actions.cjs"),
  { Files, name, regular } = require("./files.cjs");
const context = new AsyncLocalStorage(),
  hash = (x) =>
    crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
class FullClient {
  constructor({
    store,
    invoke,
    primary,
    bindPrimary,
    onRevoke = () => {},
    now = Date.now,
  }) {
    Object.assign(this, { store, invoke, primary, bindPrimary, onRevoke, now });
    this.files = new Files(store.root, { now });
    this.prompts = new Map();
    this.resources = new Map();
    this.chatOwners = new Map();
    this.streams = new Set();
    this.stateSequence = 0;
    this.assistance=new (require("./assistance.cjs").Assistance)({check:session=>this.check(session),now});
    this.downloadRows = new Map();
    this.file = path.join(store.root, "remote", "actions.json");
    this.records = [];
    if (fs.existsSync(this.file)) {
      const st = fs.lstatSync(this.file);
      if (
        !st.isFile() ||
        st.isSymbolicLink() ||
        st.nlink !== 1 ||
        st.size > 8 * 1024 ** 2
      )
        throw Error("Remote action receipts need inspection");
      this.records = JSON.parse(fs.readFileSync(this.file));
      if (!Array.isArray(this.records) || this.records.length > 2048)
        throw Error("Invalid remote action receipts");
      for (const r of this.records)
        if (r.state === "dispatched") r.state = "uncertain";
      this.save();
    }
  }
  attach(portal) {
    this.portal = portal;
  }
  full() {
    return (
      this.portal?.config?.schema === "inferint.portal/2" &&
      this.portal.config.access === "full-chat"
    );
  }
  check(session) {
    if (
      !this.full() ||
      !this.portal.config.enabled ||
      ![...this.portal.sessions.values()].includes(session) ||
      this.now() - session.used > 30 * 60000 ||
      this.now() > session.expires
    )
      throw Error("Remote access expired or was revoked");
  }
  save() {
    while (Buffer.byteLength(JSON.stringify(this.records)) > 7 * 1024 ** 2) {
      const row = this.records.find((r) => Object.hasOwn(r, "result"));
      if (!row) throw Error("Remote receipt storage needs inspection");
      delete row.result;
    }
    atomic(this.file, this.records);
  }
  async bootstrap(session, payload = {}) {
    this.check(session);
    const sequence=this.stateSequence;
    const state = await this.invoke("bootstrap");
    this.check(session);
    const projection = require("./projection.cjs");
    if(sequence===this.stateSequence)for(const row of this.streams)if(row.session===session)row.stateSignatures=projection.signatures(projection.metadata(state));
    return {
      ...projection.bootstrap(state,payload?.chatId),
      _remoteSequence:sequence,
      remoteClient: {
        fullChat: true,
        primary: this.primary(),
        features: Object.keys(Catalog.GROUPS),
      },
      primarySelection: this.primary(),
    };
  }
  forChat(id) {
    const s = this.chatOwners.get(id);
    if (!s) return null;
    return {
      full: this,
      session: s,
      action: "background-chat",
      check: () => this.check(s),
      exports: [],
    };
  }
  track(session, payload) {
    const id =
      typeof payload === "string" ? payload : payload?.chatId || payload?.id;
    for (const c of this.store.state.chats)
      if (
        c.id === id ||
        (payload?.projectId && c.projectId === payload.projectId)
      )
        this.chatOwners.set(c.id, session);
  }
  async rpc(session, packet) {
    this.check(session);
    if (
      !packet ||
      typeof packet.name !== "string" ||
      !Catalog.permits(packet.name)
    )
      throw Error("This is not a remote chat action");
    const action = packet.name;
    if (action === "bootstrap") return this.bootstrap(session,packet.payload);
    const mutates = !Catalog.read(action) && !Catalog.stream(action);
    let receipt;
    if (mutates) {
      if (
        typeof packet.id !== "string" ||
        !/^[-a-f0-9]{36}$/.test(packet.id) ||
        !Number.isSafeInteger(packet.at)
      )
        throw Error("A durable request ID and server timestamp are required");
      const digest = hash({ action, payload: packet.payload }),
        old = this.records.find((r) => r.id === packet.id);
      if (old) {
        if (old.digest !== digest)
          throw Error("Request ID already used with different content");
        if (old.state === "completed" && Object.hasOwn(old, "result"))
          return old.result;
        throw Error(
          "This action was already accepted (" +
            old.state +
            "). Review its result before taking another action",
        );
      }
      if (Math.abs(this.now() - packet.at) > 120000)
        throw Error(
          "This request is stale. Refresh and review the current state before retrying",
        );
      this.records = this.records.filter(
        (r) =>
          r.state === "uncertain" ||
          r.state === "dispatched" ||
          this.now() - r.at < 86400000,
      );
      if (this.records.length >= 2048)
        throw Error(
          "Remote action receipt budget reached; inspect outstanding actions before continuing",
        );
      receipt = {
        id: packet.id,
        action,
        digest,
        at: this.now(),
        state: "dispatched",
        chatId:
          typeof packet.payload === "object"
            ? packet.payload?.chatId || packet.payload?.id
            : undefined,
      };
      this.records.push(receipt);
      this.save();
    }
    const ctx = {
      full: this,
      session,
      action,
      check: () => this.check(session),
      exports: [],
    };
    try {
      return await context.run(ctx, async () => {
        if (
          [
            "send",
            "voice-start",
            "task-run",
            "project-run",
            "project-evidence-run",
            "prompt-continue",
            "task-answer",
          ].includes(action)
        )
          this.track(session, packet.payload);
        this.resourceAction(action, session);
        let payload = packet.payload;
        if (action === "new-chat") {
          const p = this.primary();
          if (!p)
            throw Error(
              "Choose the primary model on the Inferint computer first",
            );
          payload = p;
        }
        if (
          [
            "send",
            "voice-start",
            "task-run",
            "project-run",
            "prompt-continue",
            "speech-capture-start",
            "speech-speak",
            "vision-analyze",
            "cowork-ask",
          ].includes(action)
        )
          await this.bindPrimary?.(payload);
        const sequence=this.stateSequence;
        let result = await this.invoke(action, payload);
        if(["chat-sync","chat-page"].includes(action))result={...result,_remoteSequence:sequence};
        ctx.check();
        if (action === "new-chat") this.track(session, result);
        for (const file of ctx.exports)
          if (fs.existsSync(file)) this.offer(file, session);
        if (receipt) {
          receipt.state = "completed";
          if (Buffer.byteLength(JSON.stringify(result ?? null)) < 8192)
            receipt.result = result ?? null;
          this.save();
        }
        return result;
      });
    } catch (e) {
      if (receipt) {
        receipt.state = "uncertain";
        receipt.notice =
          "Inspect the conversation/task and receipts before repeating this action";
        this.save();
      }
      throw e;
    }
  }
  offer(file, session) {
    const row = this.files.grant(file, session.id);
    const rows = this.downloadRows.get(session.id) || [];
    rows.push(row);
    this.downloadRows.set(session.id, rows.slice(-40));
    this.publish({ type: "remote-download", data: row }, session);
    return row;
  }
  pending(session) {
    this.check(session);
    return {
      prompts: [...this.prompts.values()]
        .filter((r) => r.session === session)
        .map(({ id, kind, options }) => ({ id, kind, options })),
      downloads: this.downloadRows.get(session.id) || [],
      uncertain: this.records
        .filter((r) => r.state === "uncertain")
        .slice(-20)
        .map(({ id, action, at, chatId, notice }) => ({
          id,
          action,
          at,
          chatId,
          notice,
        })),
      now: this.now(),
    };
  }
  reconcile(session, { id, note, outcome }) {
    this.check(session);
    const row = this.records.find((r) => r.id === id);
    if (
      !row ||
      row.state !== "uncertain" ||
      !["completed", "not_executed"].includes(outcome) ||
      typeof note !== "string" ||
      note.trim().length < 20 ||
      note.length > 2000
    )
      throw Error(
        "Inspect the actual result and provide an outcome with evidence",
      );
    row.state = "reviewed";
    row.review = { outcome, note, at: this.now() };
    this.save();
    return { reviewed: true, replayed: false };
  }
  ask(ctx, kind, options) {
    ctx.check();
    if (this.prompts.size >= 32)
      throw Error("Too many remote questions are already waiting");
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.prompts.delete(id);
        reject(
          Error("Browser confirmation expired; action was not reapproved"),
        );
      }, 240000);
      timer.unref();
      this.prompts.set(id, {
        id,
        kind,
        options,
        session: ctx.session,
        finish: (e, v) => {
          clearTimeout(timer);
          this.prompts.delete(id);
          e ? reject(e) : resolve(v);
        },
      });
      this.publish(
        { type: "remote-prompt", data: { id, kind, options } },
        ctx.session,
      );
    });
  }
  answer(session, { id, value }) {
    this.check(session);
    const row = this.prompts.get(id);
    if (!row || row.session !== session)
      throw Error("This question expired or belongs to another browser");
    row.finish(null, value);
    return { answered: true };
  }
  async message(ctx, options) {
    const choice = await this.ask(ctx, "confirm", {
      title: options.title,
      message: options.message,
      detail: options.detail,
      buttons: options.buttons || ["OK"],
      cancelId: options.cancelId ?? 0,
      checkboxLabel: options.checkboxLabel,
      checkboxChecked: !!options.checkboxChecked,
    });
    ctx.check();
    if (
      !Number.isInteger(choice?.response) ||
      choice.response < 0 ||
      choice.response >= (options.buttons?.length || 1)
    )
      throw Error("Choose a listed response");
    return {
      response: choice.response,
      checkboxChecked: choice.checkboxChecked === true,
    };
  }
  async open(ctx, options) {
    const host =
      (options.properties || []).includes("openDirectory") ||
      ctx.action === "task-pick-command";
    const response = await this.ask(ctx, host ? "host-path" : "upload", {
      title: options.title,
      properties: options.properties,
      filters: options.filters,
      defaultPath: host ? options.defaultPath : undefined,
    });
    ctx.check();
    if (response?.cancelled) return { canceled: true, filePaths: [] };
    if (host) {
      const p = response?.path;
      if (typeof p !== "string" || !path.isAbsolute(p))
        throw Error("Enter an absolute path on the Inferint computer");
      if ((options.properties || []).includes("openDirectory")) {
        if (
          !fs.lstatSync(p).isDirectory() ||
          fs.realpathSync(p).toLowerCase() !== path.resolve(p).toLowerCase()
        )
          throw Error("Choose an independent existing host project folder");
      } else regular(p);
      return { canceled: false, filePaths: [p] };
    }
    if (
      !Array.isArray(response?.ids) ||
      !response.ids.length ||
      response.ids.length > 8
    )
      throw Error("Choose one to eight uploaded files");
    if (
      !(options.properties || []).includes("multiSelections") &&
      response.ids.length !== 1
    )
      throw Error("Choose one file");
    return {
      canceled: false,
      filePaths: response.ids.map((id) => {
        const r = this.files.take(id, ctx.session.id),
          extensions = (options.filters || []).flatMap(
            (f) => f.extensions || [],
          );
        if (
          extensions.length &&
          !extensions.includes("*") &&
          !extensions.includes(path.extname(r.name).slice(1).toLowerCase())
        )
          throw Error(
            "The selected file type is not accepted by this workflow",
          );
        return r.file;
      }),
    };
  }
  async output(ctx, options) {
    const value = await this.ask(ctx, "save", {
      title: options.title || "Download result",
      name: path.basename(options.defaultPath || "download.bin"),
    });
    ctx.check();
    if (value?.cancelled) return { canceled: true };
    const file = this.files.save(name(value?.name));
    ctx.exports.push(file);
    return { canceled: false, filePath: file };
  }
  publish(event, only = null) {
    if(event.type==='state')this.stateSequence++;
    // Every authorized stream sees the same redacted workspace. Compute its
    // metadata/hashes once, retaining each stream's own cursor and live check.
    let projected, signatures;
    for (const row of this.streams) {
      if (only && row.session !== only) continue;
      try {
        this.check(row.session);
        let e=event;
        if(event.type==='delta')e={type:'chat-refresh',data:{chatId:event.data.chatId}};
        else if(event.type==='state'){
          const projection=require('./projection.cjs');
          projected ||= projection.metadata(event.data);
          signatures ||= projection.signatures(projected);
          const next=projection.patch(projected,row.stateSignatures,signatures);
          row.stateSignatures=next.after;
          if(!Object.keys(next.value).length)continue;
          e={type:'state-patch',data:next.value,sequence:this.stateSequence};
        }
        const text = "data: " + JSON.stringify(e) + "\n\n";
        if (
          Buffer.byteLength(text) > 8 * 1024 ** 2 ||
          row.res.writableLength > 2 * 1024 ** 2
        ) {
          row.res.destroy();
          continue;
        }
        row.res.write(text);
      } catch {
        row.res.destroy();
      }
    }
  }
  events(session, res) {
    this.check(session);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const row = { session, res };
    this.streams.add(row);
    res.write('data: {"type":"remote-refresh"}\n\n');
    const timer = setInterval(() => {
      try {
        this.check(session);
        res.write(": alive\n\n");
      } catch {
        res.destroy();
      }
    }, 10000);
    timer.unref();
    res.on("close", () => {
      clearInterval(timer);
      this.streams.delete(row);
      const lost = setTimeout(() => {
        if (![...this.streams].some((r) => r.session === session))
          this.releaseResources(session);
      }, 5000);
      lost.unref();
    });
  }
  resourceAction(action, session) {
    const kind = /^voice-(start|capture-start|listen-start|listen-ping)$/.test(action)
      ? "voice"
      : /^speech-(capture-start|speak|preview|speak-cowork|voices)$/.test(action)
        ? "speech"
        : /^cowork-camera-(start|select)$/.test(action)
          ? "camera"
          : /^cowork-(pc-select|browser-open|live-start|apply-action)$/.test(
                action,
              )
            ? "cowork"
            : null;
    if (kind) {
      if (session) this.resources.set(kind, session);
      else this.resources.delete(kind);
    }
  }
  localAction(action, payload) {
    this.resourceAction(action, null);
    if (
      [
        "send",
        "task-run",
        "project-run",
        "project-evidence-run",
        "voice-start",
      ].includes(action)
    ) {
      const id =
        typeof payload === "string" ? payload : payload?.chatId || payload?.id;
      for (const c of this.store.state.chats)
        if (
          c.id === id ||
          (payload?.projectId && c.projectId === payload.projectId)
        )
          this.chatOwners.delete(c.id);
    }
  }
  releaseResources(session) {
    const kinds = [];
    for (const [kind, s] of this.resources)
      if (!session || s === session) {
        kinds.push(kind);
        this.resources.delete(kind);
      }
    if (kinds.length) Promise.resolve(this.onRevoke([], kinds)).catch(() => {});
  }
  revoke(session) {
    this.assistance.revoke(session);
    for (const p of [...this.prompts.values()])
      if (!session || p.session === session)
        p.finish(Error("Browser authority was revoked"));
    for (const row of [...this.streams])
      if (!session || row.session === session) row.res.destroy();
    const ids = [];
    for (const [id, s] of this.chatOwners)
      if (!session || s === session) {
        ids.push(id);
        this.chatOwners.delete(id);
      }
    const kinds = [];
    for (const [kind, s] of this.resources)
      if (!session || s === session) {
        kinds.push(kind);
        this.resources.delete(kind);
      }
    if (session) {
      this.files.revoke(session.id);
      this.downloadRows.delete(session.id);
    } else {
      this.files.downloads.clear();
      this.downloadRows.clear();
    }
    if (ids.length || kinds.length)
      Promise.resolve(this.onRevoke(ids, kinds)).catch(() => {});
  }
  close() {
    this.revoke();
  }
}
function installAdapters(dialog, shell) {
  if (dialog.__inferintRemoteInstalled) return;
  Object.defineProperty(dialog, "__inferintRemoteInstalled", { value: true });
  for (const [method, remote] of [
    ["showMessageBox", "message"],
    ["showOpenDialog", "open"],
    ["showSaveDialog", "output"],
  ]) {
    const native = dialog[method].bind(dialog);
    dialog[method] = (...args) => {
      const ctx = context.getStore();
      return ctx ? ctx.full[remote](ctx, args.at(-1)) : native(...args);
    };
  }
  const error = dialog.showErrorBox.bind(dialog);
  dialog.showErrorBox = (title, message) => {
    const ctx = context.getStore();
    if (ctx) {
      ctx.full.publish(
        { type: "remote-notice", data: { title, message } },
        ctx.session,
      );
      return;
    }
    return error(title, message);
  };
  for (const method of ["showItemInFolder", "openPath"]) {
    const native = shell[method].bind(shell);
    shell[method] = (file) => {
      const ctx = context.getStore();
      if (!ctx) return native(file);
      ctx.check();
      if (fs.statSync(file).isDirectory()) {
        ctx.full.publish(
          {
            type: "remote-notice",
            data: { title: "Folder on the Inferint computer", message: file },
          },
          ctx.session,
        );
        return method === "openPath" ? Promise.resolve("") : undefined;
      }
      ctx.full.offer(file, ctx.session);
      return method === "openPath" ? Promise.resolve("") : undefined;
    };
  }
  const external = shell.openExternal.bind(shell);
  shell.openExternal = (url, ...args) => {
    const ctx = context.getStore();
    if (!ctx) return external(url, ...args);
    ctx.check();
    if (!["https:", "http:"].includes(new URL(url).protocol))
      throw Error("Only web links can be presented remotely");
    ctx.full.publish({ type: "remote-link", data: { url } }, ctx.session);
    return Promise.resolve();
  };
}
module.exports = { FullClient, context, installAdapters };
