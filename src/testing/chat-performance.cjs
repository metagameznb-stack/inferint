"use strict";
// Actual renderer/history checks; no model is called and the profile is disposable.
const assert = require("node:assert/strict"),
  crypto = require("node:crypto");
async function run({
  browser,
  win,
  store,
  call,
  wait,
  result,
  connectionId,
  publish,
}) {
  const web = (s) => browser.webContents.executeJavaScript(s, true),
    desktop = (s) => win.webContents.executeJavaScript(s, true);
  const original = await web("window.InferintSpeechChat()"),
    localOriginal = await desktop("window.InferintSpeechChat()");
  const fixture = store.newChat(connectionId, "portal-fixture");
  fixture.title = "Paged history fixture";
  fixture.messages = Array.from({ length: 1000 }, (_, i) => ({
    id: crypto.randomUUID(),
    role: i % 2 ? "assistant" : "user",
    status: "complete",
    content: "HISTORY_" + i + " " + ".".repeat(200),
  }));
  store.save();
  const choose = `state=await window.inferint.call('bootstrap',{chatId:${JSON.stringify(fixture.id)}});chatId=${JSON.stringify(fixture.id)};render();setView('chat')`;
  await web("(async()=>{" + choose + "})()");
  await desktop("(async()=>{" + choose + "})()");
  assert.equal(
    await web('document.querySelectorAll("#messages .message").length'),
    80,
  );
  assert.equal(
    await desktop('document.querySelectorAll("#messages .message").length'),
    80,
  );
  assert.equal(await web("chat().messages.length"), 80);
  assert.equal(await desktop("chat().messages.length"), 1000);
  await web('document.querySelector(".history-older").click()');
  await wait(
    () => web('document.querySelectorAll("#messages .message").length===160'),
    "paged browser history",
  );
  assert.equal(await web("chat().messages.length"), 160);
  await desktop('document.querySelector(".history-older").click()');
  assert.equal(
    await desktop('document.querySelectorAll("#messages .message").length'),
    160,
  );
  await web(
    'window.preservedHistoryNode=document.querySelector("#messages .message")',
  );
  await desktop(
    'window.preservedHistoryNode=document.querySelector("#messages .message")',
  );
  fixture.messages.at(-1).content += " STREAM_UPDATE";
  store.save();
  publish({
    type: "delta",
    data: {
      chatId: fixture.id,
      id: fixture.messages.at(-1).id,
      text: " STREAM_UPDATE",
    },
  });
  await wait(
    () =>
      web(
        'document.querySelector("#messages .message:last-child .content").textContent.includes("STREAM_UPDATE")',
      ),
    "targeted browser stream update",
  );
  assert.equal(
    await web(
      'window.preservedHistoryNode===document.querySelector("#messages .message")',
    ),
    true,
  );
  await desktop(
    '(async()=>{state=await window.inferint.call("bootstrap");render()})()',
  );
  assert.equal(
    await desktop(
      'window.preservedHistoryNode===document.querySelector("#messages .message")',
    ),
    true,
  );
  // A history replacement can race its metadata event. A missing revision must
  // trigger a full recent-window retry, not an endless request with stale known IDs.
  fixture.messages=fixture.messages.slice(10);store.save();
  publish({type:'delta',data:{chatId:fixture.id,id:fixture.messages.at(-1).id,text:''}});
  await wait(()=>web(`chat().messageWindow.headId===${JSON.stringify(fixture.messages[0].id)}&&chat().messages.length===80`),'history-head reset resynchronization');
  result.changedHistoryResyncs=true;
  // Reconnect gets a bounded window, with earlier history still available on demand.
  await browser.reload();
  await wait(
    () =>
      web(
        "!!window.inferint?.remote&&typeof render==='function'&&document.body.dataset.onboarding==='false'",
      ),
    "browser reconnect",
  );
  await web("(async()=>{" + choose + "})()");
  assert.equal(await web("chat().messages.length"), 80);
  assert.equal(fixture.messages.length, 990);
  store.state.chats = store.state.chats.filter((c) => c !== fixture);
  store.save();
  for (const [execute, id] of [
    [web, original],
    [desktop, localOriginal],
  ])
    await execute(
      `(async()=>{state=await window.inferint.call('bootstrap',{chatId:${JSON.stringify(id)}});chatId=${JSON.stringify(id)};render()})()`,
    );
  result.longHistoryBounded = true;
  result.olderHistoryLoads = true;
  result.streamPreservesUnchangedNodes = true;
  result.reconnectHistoryBounded = true;
}
module.exports = { run };
