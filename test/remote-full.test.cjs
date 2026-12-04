"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  net = require("node:net"),
  http = require("node:http"),
  crypto = require("node:crypto");
const { Store } = require("../src/core.cjs"),
  { Portal } = require("../src/remote/portal.cjs"),
  { FullClient, context, installAdapters } = require("../src/remote/full.cjs"),
  Catalog = require("../src/remote/actions.cjs"),
  Primary = require("../src/remote/primary.cjs");
const origin = "https://full-chat.test.ts.net:8443",
  password = "full client test passphrase";
test('an overlapping bootstrap retains its original sequence and cannot acknowledge newer stream metadata',async t=>{
 const f=await fixture(t);await f.login();let release;const gate=new Promise(resolve=>release=resolve),before=new Map([['sentinel','original']]),row={session:f.session(),stateSignatures:before};f.full.streams.add(row);
 const snapshot={chats:[]};f.full.invoke=()=>gate;const pending=f.full.bootstrap(f.session());f.full.stateSequence++;release(snapshot);const result=await pending;assert.equal(result._remoteSequence,0);assert.equal(row.stateSignatures,before);f.full.streams.delete(row);
});
test('state projection is shared while stream cursors, authorization and transcript redaction stay independent',async t=>{
 const f=await fixture(t);await f.login();const projection=require('../src/remote/projection.cjs');
 const original=projection.signatures;let hashes=0;projection.signatures=(state)=>{hashes++;return original(state);};
 const rows=[],writes=[[],[]];let revoked=0;
 for(let i=0;i<2;i++){const row={session:f.session(),res:{writableLength:0,write:text=>writes[i].push(JSON.parse(text.slice(6))),destroy:()=>{},end:()=>{}}};rows.push(row);f.full.streams.add(row);}
 const invalid={session:{},res:{destroy:()=>{revoked++;}}};f.full.streams.add(invalid);
 t.after(()=>{projection.signatures=original;for(const row of [...rows,invalid])f.full.streams.delete(row);});
 const state={chats:[{id:'chat',messages:[{id:'message',role:'assistant',content:'PRIVATE_TRANSCRIPT',status:'complete'}]}],busyChatIds:[]};
 f.full.publish({type:'state',data:state});assert.equal(hashes,1);assert.equal(revoked,1);
 assert.equal(writes[0][0].sequence,writes[1][0].sequence);assert.ok(!JSON.stringify(writes).includes('PRIVATE_TRANSCRIPT'));
 rows[1].stateSignatures=new Map();f.full.publish({type:'state',data:state});
 assert.equal(hashes,2);assert.equal(writes[0].length,1);assert.equal(writes[1].length,2);assert.equal(revoked,2);
});

async function port() {
  const n = net.createServer();
  await new Promise((r) => n.listen(0, "127.0.0.1", r));
  const p = n.address().port;
  await new Promise((r) => n.close(r));
  return p;
}
async function fixture(t, { invoke } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-full-client-")),
    store = new Store(root),
    id = crypto.randomUUID();
  store.state.connections = [
    { id, models: [{ id: "primary" }, { id: "secondary" }] },
  ];
  Primary.select(store, { connectionId: id, model: "primary" });
  let effects = 0;
  const full = new FullClient({
    store,
    primary: () => Primary.current(store),
    invoke:
      invoke ||
      ((name, p) => {
        if (name === "bootstrap")
          return {
            connections: store.state.connections,
            chats: store.state.chats,
          };
        effects++;
        if (name === "new-chat")
          return store.newChat(p.connectionId, p.model).id;
        return { called: name, payload: p };
      }),
  });
  const portal = new Portal({
    store,
    models: () => [
      { connectionId: id, model: "primary" },
      { connectionId: id, model: "secondary" },
    ],
    send: async () => {},
    full,
  });
  const plan = await portal.prepare({
    password,
    access: "full-chat",
    origin,
    port: await port(),
  });
  await portal.enable(plan);
  let cookie, csrf;
  const request = async (route, body, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: plan.port,
          path: route,
          agent: false,
          method: body === undefined ? "GET" : "POST",
          headers: {
            Host: new URL(origin).host,
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body !== undefined
              ? {
                  Origin: origin,
                  "Content-Type": "application/json",
                  "X-Inferint-CSRF": csrf || "",
                }
              : {}),
            ...headers,
          },
        },
        (res) => {
          const chunks = [];
          res.on("data", (d) => chunks.push(d));
          res.on("end", () => {
            const bytes = Buffer.concat(chunks);
            let value;
            try {
              value = JSON.parse(bytes);
            } catch {
              value = bytes.toString();
            }
            resolve({
              status: res.statusCode,
              headers: res.headers,
              value,
              bytes,
            });
          });
        },
      );
      req.on("error", reject);
      req.end(
        body === undefined
          ? undefined
          : Buffer.isBuffer(body)
            ? body
            : JSON.stringify(body),
      );
    });
  async function login() {
    const r = await request("/api/login", { password });
    assert.equal(r.status, 200);
    cookie = r.headers["set-cookie"][0].split(";")[0];
    csrf = r.value.csrf;
    return r;
  }
  const rpc = (name, payload, packet = {}) =>
    request("/api/rpc", {
      name,
      payload,
      id: crypto.randomUUID(),
      at: Date.now(),
      ...packet,
    });
  t.after(async () => {
    full.close();
    await portal.disable();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    store,
    root,
    full,
    portal,
    plan,
    request,
    login,
    rpc,
    get effects() {
      return effects;
    },
    session: () => [...portal.sessions.values()][0],
    events: () =>
      new Promise((resolve, reject) => {
        const req = http.get(
          {
            host: "127.0.0.1",
            port: plan.port,
            path: "/api/events",
            headers: { Host: new URL(origin).host, Cookie: cookie },
          },
          (res) => {
            const rows = [];
            let buffered = "";
            res.on("data", (chunk) => {
              buffered += chunk.toString();
              let end;
              while ((end = buffered.indexOf("\n\n")) !== -1) {
                const frame = buffered.slice(0, end);
                buffered = buffered.slice(end + 2);
                if (frame.startsWith("data: "))
                  rows.push(JSON.parse(frame.slice(6)));
              }
              if (rows.length) resolve(rows);
            });
            t.after(() => {
              res.destroy();
              req.destroy();
            });
          },
        );
        req.on("error", reject);
      }),
    id,
  };
}
test("full chat is a distinct reviewed grant and follows the primary model", async (t) => {
  const f = await fixture(t),
    login = await f.login();
  assert.equal(login.value.access, "full-chat");
  assert.equal(f.portal.config.schema, "inferint.portal/2");
  const first = await f.rpc("new-chat", {
    connectionId: f.id,
    model: "secondary",
  });
  assert.equal(first.status, 200);
  assert.equal(f.store.state.chats[0].model, "primary");
  Primary.select(f.store, { connectionId: f.id, model: "secondary" });
  await f.rpc("new-chat", { connectionId: f.id, model: "primary" });
  assert.equal(f.store.state.chats[0].model, "secondary");
  const boot = await f.rpc("bootstrap");
  assert.equal(boot.value.remoteClient.fullChat, true);
  assert.equal(boot.value.primarySelection.model, "secondary");
});
test("legacy grants cannot silently become full chat or reuse their old password when upgraded", async (t) => {
  const f = await fixture(t);
  await f.portal.disable();
  const legacy = await f.portal.prepare({
    password,
    targets: [{ connectionId: f.id, model: "primary" }],
    origin,
    port: f.plan.port,
  });
  await f.portal.enable(legacy);
  await f.login();
  assert.equal((await f.rpc("send", {})).status, 404);
  await assert.rejects(
    f.portal.prepare({
      password,
      access: "full-chat",
      origin,
      port: f.plan.port,
    }),
    /new password/,
  );
  assert.equal(f.full.full(), false);
});
test("the shared interface is authenticated and does not expose other source paths", async (t) => {
  assert.equal(Catalog.permits("lifecycle-apply"), false);
  assert.equal(Catalog.permits("remote-enable"), false);
  assert.equal(Catalog.permits("deployment-build"), false);
  const f = await fixture(t);
  assert.equal((await f.request("/ui/")).status, 302);
  await f.login();
  const ui = await f.request("/ui/");
  assert.equal(ui.status, 200);
  assert.match(ui.value, /remote-bridge.js/);
  assert.match(ui.value, /composer.js/);
  assert.match(ui.headers["permissions-policy"], /microphone=\(self\)/);
  assert.equal((await f.request("/ui/main.cjs")).status, 404);
  assert.equal((await f.rpc("lifecycle-apply", {})).status, 400);
});
test("all requested workflow families reach the same host handlers", async (t) => {
  const f = await fixture(t);
  await f.login();
  for (const name of [
    "speech-status",
    "speech-capture-start",
    "speech-frame",
    "speech-capture-finish",
    "speech-speak",
    "voice-start",
    "voice-capture-start",
    "voice-capture-finish",
    "vision-import",
    "vision-analyze",
    "web-run",
    "web-continue",
    "cowork-browser-open",
    "cowork-pc-select",
    "cowork-apply-action",
    "project-start",
    "project-brainstorm",
    "task-configure",
    "task-run",
    "chat-attachment-add",
    "chat-attachment-show",
  ]) {
    assert.equal(Catalog.permits(name), true, name);
    const r = await f.rpc(name, { fixture: true });
    assert.equal(r.status, 200, name);
    assert.equal(r.value.called, name);
  }
});
test("semantic mutations are durable and duplicate request IDs do not repeat effects", async (t) => {
  const f = await fixture(t);
  await f.login();
  const p = { id: crypto.randomUUID(), at: Date.now() },
    first = await f.rpc("task-run", "fixture", p);
  assert.equal(first.status, 200);
  const effects = f.effects;
  const repeat = await f.rpc("task-run", "fixture", p);
  assert.deepEqual(repeat.value, first.value);
  assert.equal(f.effects, effects);
  assert.equal((await f.rpc("task-run", "changed", p)).status, 400);
  assert.equal(
    (await f.rpc("task-run", "fixture", { at: Date.now() - 300000 })).status,
    400,
  );
  const record = JSON.parse(fs.readFileSync(f.full.file));
  assert.equal(record[0].state, "completed");
  assert.equal(Object.hasOwn(record[0], "payload"), false);
});
test("interrupted action receipts survive restart without replaying commands", async (t) => {
  const f = await fixture(t);
  await f.login();
  const p = {
    name: "task-run",
    payload: "a",
    id: crypto.randomUUID(),
    at: Date.now(),
  };
  f.full.records.push({
    id: p.id,
    action: p.name,
    at: p.at,
    digest: "x",
    state: "dispatched",
  });
  f.full.save();
  let calls = 0;
  const reopened = new FullClient({
    store: f.store,
    invoke: () => calls++,
    primary: () => Primary.current(f.store),
  });
  assert.equal(reopened.records[0].state, "uncertain");
  assert.equal(calls, 0);
  reopened.close();
});
test("confirmations are browser/session bound and do not change local dialogs", async (t) => {
  const f = await fixture(t);
  await f.login();
  let local = 0;
  const dialog = {
      showMessageBox: async () => {
        local++;
        return { response: 0 };
      },
      showOpenDialog: async () => {},
      showSaveDialog: async () => {},
      showErrorBox: () => {},
    },
    shell = {
      showItemInFolder: () => {},
      openPath: async () => {},
      openExternal: async () => {},
    };
  installAdapters(dialog, shell);
  await dialog.showMessageBox({ title: "Local" });
  assert.equal(local, 1);
  const s = f.session(),
    ctx = {
      full: f.full,
      session: s,
      action: "task-configure",
      check: () => f.full.check(s),
      exports: [],
    };
  const pending = context.run(ctx, () =>
    dialog.showMessageBox(null, {
      title: "Review command",
      buttons: ["Cancel", "Approve"],
    }),
  );
  const row = f.full.pending(s).prompts[0];
  assert.equal(row.options.title, "Review command");
  f.full.answer(s, { id: row.id, value: { response: 1 } });
  assert.equal((await pending).response, 1);
  assert.equal(local, 1);
  const revoked = context.run(ctx, () =>
    dialog.showMessageBox(null, {
      title: "Do not approve",
      buttons: ["Cancel", "Approve"],
    }),
  );
  const rejected = assert.rejects(revoked, /revoked/);
  f.portal.revoke();
  await rejected;
});
test("uploaded files stream into validated staging and downloads use session-bound grants", async (t) => {
  const f = await fixture(t);
  await f.login();
  const bytes = Buffer.from("hello from browser"),
    r = await f.request("/api/upload", bytes, {
      "Content-Type": "application/octet-stream",
      "Content-Length": bytes.length,
      "X-Inferint-Filename": encodeURIComponent("notes.txt"),
    });
  assert.equal(r.status, 200);
  const staged = f.full.files.take(r.value.id, f.session().id);
  assert.equal(path.basename(staged.file), "notes.txt");
  assert.deepEqual(fs.readFileSync(staged.file), bytes);
  const row = f.full.offer(staged.file, f.session()),
    got = await f.request("/api/download/" + row.id);
  assert.equal(got.status, 200);
  assert.deepEqual(got.bytes, bytes);
  assert.match(got.headers["content-disposition"], /attachment/);
  assert.equal(
    (
      await f.request("/api/upload", bytes, {
        "Content-Type": "application/octet-stream",
        "Content-Length": bytes.length,
        "X-Inferint-Filename": "..%2Fevil.txt",
      })
    ).status,
    400,
  );
  await f.login();
  assert.equal((await f.request("/api/download/" + row.id)).status, 400);
});
test("upload prompts consume only this browser uploads; save prompts create scoped downloads", async (t) => {
  const f = await fixture(t);
  await f.login();
  const ctx = {
    full: f.full,
    session: f.session(),
    action: "chat-attachment-add",
    check: () => f.full.check(f.session()),
    exports: [],
  };
  const open = f.full.open(ctx, {
    title: "Upload text",
    properties: ["openFile"],
    filters: [{ extensions: ["txt"] }],
  });
  const row = f.full.pending(f.session()).prompts[0];
  f.full.answer(f.session(), {
    id: row.id,
    value: { ids: [crypto.randomUUID()] },
  });
  await assert.rejects(open, /Upload expired/);
  const save = f.full.output(ctx, { defaultPath: "result.txt" }),
    prompt = f.full.pending(f.session()).prompts[0];
  f.full.answer(f.session(), { id: prompt.id, value: { name: "result.txt" } });
  const result = await save;
  assert.equal(result.canceled, false);
  assert.ok(result.filePath.startsWith(f.full.files.root + path.sep));
  assert.equal(ctx.exports[0], result.filePath);
});
test("read-only polling does not own desktop devices and local takeover survives remote revocation", async (t) => {
  const f = await fixture(t);
  await f.login();
  let stopped = [];
  f.full.onRevoke = async (ids, kinds) => stopped.push({ ids, kinds });
  await f.rpc("speech-status", {});
  f.full.revoke(f.session());
  assert.equal(stopped.length, 0);
  await f.rpc("voice-start", {});
  f.full.localAction("voice-start", {});
  f.full.revoke(f.session());
  assert.equal(stopped.length, 0);
  await f.rpc("speech-capture-start", {});
  f.full.revoke(f.session());
  assert.deepEqual(stopped[0].kinds, ["speech"]);
});
test("primary model selection is persisted, validated and independent of embedding/speech defaults", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-primary-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root);
  store.state.connections = [
    { id: "a", models: [{ id: "one" }, { id: "two" }] },
  ];
  store.state.speech = { selected: "existing-speech" };
  Primary.select(store, { connectionId: "a", model: "two" });
  assert.equal(Primary.current(new Store(root)).model, "two");
  assert.equal(store.state.speech.selected, "existing-speech");
  assert.throws(
    () => Primary.select(store, { connectionId: "a", model: "missing" }),
    /available/,
  );
});
test("authenticated validation errors reach the browser without opening admin actions", async (t) => {
  const f = await fixture(t, {
    invoke: () => {
      throw Error("Choose an approved coding folder first");
    },
  });
  await f.login();
  const response = await f.rpc("task-run", {});
  assert.equal(response.status, 400);
  assert.match(response.value.error, /approved coding folder/);
});
test("full browser polling cannot renew an idle session", async (t) => {
  const f = await fixture(t);
  await f.login();
  const s = f.session(),
    before = s.used;
  f.portal.now = () => before + 29 * 60000;
  assert.equal((await f.request("/api/pending")).status, 200);
  assert.equal(s.used, before);
  f.portal.now = () => before + 31 * 60000;
  assert.equal((await f.request("/api/pending")).status, 401);
});
test("local project takeover clears remote ownership of every project chat", async (t) => {
  const f = await fixture(t);
  await f.login();
  const c = f.store.newChat(f.id, "primary");
  c.projectId = "project";
  f.full.track(f.session(), { projectId: "project" });
  assert.equal(f.full.chatOwners.has(c.id), true);
  f.full.localAction("project-run", { projectId: "project" });
  assert.equal(f.full.chatOwners.has(c.id), false);
});
test("authenticated event stream preserves speech audio and camera frame requests and coalesces chat deltas", async (t) => {
  const f = await fixture(t);
  await f.login();
  const rows = await f.events();
  const audio = {
    type: "speech",
    data: {
      type: "audio",
      sequence: 0,
      sampleRate: 24000,
      data: Buffer.from([0, 0, 12, 0]).toString("base64"),
    },
  };
  const camera = {
    type: "cowork-camera",
    data: { type: "frame", id: "camera", requestId: "request" },
  };
  f.full.publish(audio);
  f.full.publish(camera);
  f.full.publish({ type: "delta", data: { chatId:"stream-chat",text: "partial" } });
  const end = Date.now() + 2000;
  while (rows.length < 4 && Date.now() < end)
    await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(rows[1], audio);
  assert.deepEqual(rows[2], camera);
  assert.deepEqual(rows[3], { type: "chat-refresh",data:{chatId:"stream-chat"} });
  const frame = await f.rpc("cowork-camera-frame", {
    id: "camera",
    requestId: "request",
    data: "fixture",
  });
  assert.equal(frame.status, 200);
  assert.equal(frame.value.called, "cowork-camera-frame");
});

test('model switching remains desktop-only even for a full authenticated portal',async t=>{const f=await fixture(t);await f.login();assert.equal(Catalog.permits('primary-select'),false);const before=Primary.current(f.store);const response=await f.rpc('primary-select',{connectionId:f.id,model:'secondary'});assert.equal(response.status,400);assert.deepEqual(Primary.current(f.store),before);});

test('remote action names refer to shipped bridge methods or implemented download endpoints',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../src/preload.cjs'),'utf8'),part=source.slice(source.indexOf('const allowed = new Set(['),source.indexOf(']);',source.indexOf('const allowed = new Set(['))),bridge=new Set([...part.matchAll(/'([^']+)'/g)].map(m=>m[1]));
 for(const name of Catalog.ALLOWED)assert.ok(bridge.has(name)||['remote-workspace-download','remote-output-download'].includes(name),name);
 for(const name of ['compose-draft','chat-open','session-list','session-load-native','session-delete','session-status','chat-history','chat-visual-status','capabilities'])assert.equal(Catalog.permits(name),false,name);
});
test('typing drafts preserves real host revision checks without consuming action receipts',async t=>{
 let f;const {PromptRouter}=require('../src/tasks/prompt-router.cjs');f=await fixture(t,{invoke:(name,p)=>{if(name==='prompt-draft')return PromptRouter.prototype.saveDraft.call({store:f.store,tasks:{chat:id=>f.store.state.chats.find(c=>c.id===id)}},p);return {};}});await f.login();const chat=f.store.newChat(f.id,'primary');
 f.full.records=Array.from({length:2048},()=>({id:crypto.randomUUID(),action:'send',digest:'fixture',at:Date.now(),state:'completed'}));
 const p={chatId:chat.id,text:'Keep typing',mode:'chat',revision:2};const saved=await f.rpc('prompt-draft',p);assert.equal(saved.status,200);assert.equal(saved.value.saved,true);const stale=await f.rpc('prompt-draft',{...p,text:'Stale draft',revision:1});assert.equal(stale.value.saved,false);assert.equal(chat.composeDraft.text,'Keep typing');assert.equal(f.full.records.length,2048);assert.equal((await f.rpc('send',{id:chat.id,text:'Submit'})).status,400);
});
