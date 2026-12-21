"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  { parseHTML } = require("linkedom");
const View = require("../src/chat/view.cjs"),
  Projection = require("../src/remote/projection.cjs"),
  State = require("../src/renderer/chat-state.js"),
  List = require("../src/renderer/message-list.js");
const chat = (count = 1000) => ({
  id: "chat",
  model: "model",
  messages: Array.from({ length: count }, (_, i) => ({
    id: "m" + i,
    role: i % 2 ? "assistant" : "user",
    content: "Text " + i,
    status: "complete",
  })),
});

test('streaming reuses the active node and only scans the display tail',()=>{
 const {document}=parseHTML('<div id="messages"></div>'),container=document.getElementById('messages'),c=chat(10000);let reads=0,builds=0,decorations=0;
 c.messages.at(-1).status='writing';c.messages=new Proxy(c.messages,{get(target,key){if(/^\d+$/.test(String(key)))reads++;return Reflect.get(target,key);}});
 const list=List({container,welcome:document.createElement('p'),summary:()=>document.createElement('p'),build:m=>{builds++;const n=document.createElement('article');n.textContent=m.content;return n;},update:(n,m)=>{n.textContent=m.content;return true;},decorate:()=>decorations++});
 list.render(c);assert.ok(reads<200);assert.equal(builds,80);const last=container.lastElementChild;c.messages.at(-1).content+=' next';reads=0;list.render(c);assert.equal(container.lastElementChild,last);assert.equal(builds,80);assert.ok(reads<200);c.messages.at(-1).status='complete';list.render(c);assert.equal(builds,81);assert.equal(decorations,80);
});
test("bootstrap and history pages bound transfer without changing host history", () => {
  const a = chat(),
    b = { ...chat(), id: "other" },
    state = { chats: [a, b], busyChatIds: [] },
    before = JSON.stringify(a),
    boot = Projection.bootstrap(state, "chat");
  assert.equal(boot.chats[0].messages.length, 80);
  assert.equal(boot.chats[1].messages.length, 0);
  const page = View.page(a, { before: boot.chats[0].messageWindow.before });
  assert.equal(page.messages.at(-1).id, "m919");
  assert.equal(JSON.stringify(a), before);
  assert.throws(() => View.page(a, { before: "missing" }), /History changed/);
});
test("portal projection carries the typed recovery control-card source", () => {
  const a = chat(),
    state = {
      chats: [a],
      busyChatIds: [],
      recoveryReports: {chat: {chatId: "chat", canContinue: false, blockers: []}},
      recoveryCards: {
        chat: {
          kind: "recovery", cardId: "card-1", chatId: "chat", canContinue: false,
          pending: [{kind: "task", id: "t1", label: "Interrupted tool action", callId: "c1", pendingId: null}],
        },
      },
    };
  const boot = Projection.bootstrap(state, "chat");
  // Portal parity: the typed control-card source reaches the portal unchanged,
  // so desktop and portal render from one contract. Anti-drift: if the
  // projection ever filters recoveryCards out, this fails.
  assert.deepEqual(boot.recoveryCards, state.recoveryCards);
  assert.equal(boot.recoveryCards.chat.kind, "recovery");
  assert.equal(boot.recoveryCards.chat.pending[0].kind, "task");
});
test("sync sends only changed messages and metadata patches exclude transcript content", () => {
  const c = chat(),
    window = View.page(c),
    known = window.messages.map((m) => ({
      id: m.id,
      revision: m._viewRevision,
    }));
  assert.equal(View.sync(c, { known }).updates.length, 0);
  c.messages.at(-1).content += " changed";
  const patch = View.sync(c, { known });
  assert.equal(patch.updates.length, 1);
  const state = { chats: [window] };
  assert.equal(State.messages(state, patch), true);
  assert.match(state.chats[0].messages.at(-1).content, /changed/);
  const meta = Projection.metadata({ chats: [c] });
  assert.equal(meta.chats[0].messages, undefined);
  assert.ok(!JSON.stringify(meta).includes("Text 500"));
});
test("merging a changed history head drops stale loaded messages and missing revisions require resync", () => {
  const c = chat(120),
    state = { chats: [View.page(c)] },
    meta = Projection.metadata({
      chats: [{ ...c, messages: c.messages.slice(10) }],
    });
  const next = State.metadata(state, meta);
  assert.equal(next.chats[0].messages.length, 0);
  const patch = View.sync(c, {
    known: [
      { id: "m119", revision: View.page(c).messages.at(-1)._viewRevision },
    ],
  });
  assert.equal(
    State.messages({ chats: [{ ...View.metadata(c), messages: [] }] }, patch),
    false,
  );
});
test("incremental rendering preserves nodes, open details and limits default DOM size", async () => {
  const { document } = parseHTML('<div id="messages"></div>'),
    container = document.getElementById("messages");
  let builds = 0;
  const list = List({
      container,
      welcome: document.createElement("p"),
      summary: () => document.createElement("p"),
      loadPage: async () => {},
      build: (m) => {
        builds++;
        const n = document.createElement("article");
        n.dataset.messageId = m.id;
        n.innerHTML = "<details><summary>Reasoning</summary></details>";
        return n;
      },
    }),
    c = chat();
  list.render(c);
  assert.equal(builds, 80);
  const old = container.querySelector('[data-message-id="m920"]'),
    details = old.querySelector("details");
  details.setAttribute("open", "");
  c.messages.at(-1).content += " token";
  list.render(c);
  assert.equal(builds, 81);
  assert.equal(container.querySelector('[data-message-id="m920"]'), old);
  assert.equal(details.hasAttribute("open"), true);
  await container.querySelector(".history-older").onclick();
  assert.equal(list.visibleCount(), 160);
  assert.equal(c.messages.length, 1000);
});
