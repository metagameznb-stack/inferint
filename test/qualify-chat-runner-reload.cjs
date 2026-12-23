"use strict";
// Run with an explicit local llama-server and matching GGUF. This test only
// controls its own CPU child and never joins an existing inference server.
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { createHost } = require("../src/sprite/host.cjs");
const { endpointOwned } = require("../src/managed-runner-process.cjs");
const path = require("node:path");
async function run() {
  const [command, weights] = process.argv.slice(2);
  assert(path.isAbsolute(command) && path.isAbsolute(weights));
  const listener = require("node:net").createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = String(listener.address().port), base = "http://127.0.0.1:" + port;
  listener.close();
  await once(listener, "close");
  const model = "isolated-chat";
  const profile = {id:"fixture", command, base, desiredRunning:true, runnerKind:"llama.cpp",
    args:["-m", weights, "--host","127.0.0.1","--port",port,"-ngl","0","-t","2","-c","2048","--alias",model]};
  const managed = new Map();
  async function startManaged(p) {
    assert.equal(p, profile);
    const child = spawn(command, p.args, {stdio:["ignore","ignore","pipe"]});
    let log = "";
    child.stderr.on("data", b => { log = (log + b).slice(-600); });
    managed.set(p.id, {child});
    for (let i=0;i<300;i++) {
      if (child.exitCode !== null || child.signalCode !== null) throw Error(log);
      if (await endpointOwned(managed.get(p.id),base) &&
          await fetch(base+"/health",{signal:AbortSignal.timeout(2000)}).then(r=>r.ok).catch(()=>false)) return;
      await delay(100);
    }
    throw Error("Disposable model failed readiness: " + log);
  }
  async function stopManaged() {
    const child = managed.get(profile.id)?.child;
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child,"close");
      child.kill("SIGTERM");
      await exited;
    }
    managed.clear();
  }
  async function inspect() {
    assert(await endpointOwned(managed.get(profile.id),base));
    const response = await fetch(base+"/v1/models");
    return {kind:"llama.cpp",models:(await response.json()).data};
  }
  const history = [{role:"user",content:"Remember the word orange."}];
  async function infer() {
    assert(await endpointOwned(managed.get(profile.id),base));
    const response = await fetch(base+"/v1/chat/completions",{method:"POST",
      headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(30000),
      body:JSON.stringify({model,messages:history,max_tokens:16,temperature:0})});
    const body = await response.json();
    assert.ok(body.choices?.[0]?.message, JSON.stringify(body).slice(0,300));
    return body.choices[0].message;
  }
  try {
    await startManaged(profile);
    const pid = managed.get(profile.id).child.pid;
    history.push(await infer());
    const state = {connections:[{id:"local",base}], profiles:[profile],
      chats:[{id:"chat",model,connectionId:"local",messages:history}]};
    const host = createHost({store:{state,save(){}}, managed:()=>managed, startManaged,stopManaged,
      sessions:{routes:new Map()}, controllers:new Map([["chat",{}]]),
      bridge:()=>({handoffCheckpoint:async()=>({epoch:"fixture",revision:1,callId:"test"})}),
      control:{inspect,locks:new Set(),drivers:{}}});
    const [target] = await host.targets("chat");
    const checkpoint = await host.capture(target,"chat");
    await host.release(checkpoint);
    assert.equal(managed.size,0);
    await host.restore(checkpoint);
    assert.notEqual(managed.get(profile.id).child.pid,pid);
    history.push({role:"user",content:"What word did I ask you to remember? Reply with just the word."});
    const answer = await infer();
    assert.match(answer.content,/orange/i);
    console.log("PASS: owned llama.cpp stopped, restarted with the same GGUF and answered from prior history.");
  } finally { await stopManaged(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
