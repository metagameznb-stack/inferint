"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  http = require("node:http");
const C = require("../src/sprite/generators/comfyui.cjs"),
  M = require("../src/sprite/manifest.cjs"),
  kit = require("./fixtures/sprite-kit.cjs");
async function server(t, { pending = false, outputNode = "9" } = {}) {
  const calls = [],
    posted = [];
  const app = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const b = Buffer.concat(chunks);
    calls.push(req.url);
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/system_stats")
      return res.end(
        JSON.stringify({ devices: [{ type: "cpu", vram_free: 0 }] }),
      );
    if (req.url === "/upload/image") {
      const name = /filename="([^"]+)"/.exec(b.toString())[1];
      return res.end(
        JSON.stringify({ name, subfolder: "inferint-sprites", type: "input" }),
      );
    }
    if (req.url === "/prompt") {
      posted.push(JSON.parse(b));
      return res.end('{"prompt_id":"owned-job"}');
    }
    if (req.url === "/history/owned-job")
      return res.end(
        JSON.stringify(
          pending
            ? {}
            : {
                "owned-job": {
                  status: { completed: true, status_str: "success" },
                  outputs: {
                    [outputNode]: {
                      images: [
                        {
                          filename: "sheet.png",
                          subfolder: "inferint-sprites",
                          type: "output",
                        },
                      ],
                    },
                  },
                },
              },
        ),
      );
    if (req.url.startsWith("/view?")) {
      res.setHeader("Content-Type", "image/png");
      return res.end(kit.png());
    }
    if (req.url === "/queue" && req.method === "GET")
      return res.end(JSON.stringify({queue_running:[],queue_pending:[]}));
    if (req.url === "/queue") {
      posted.push(JSON.parse(b));
      return res.end("{}");
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  t.after(() => {
    app.closeAllConnections();
    app.close();
  });
  return { base: "http://127.0.0.1:" + app.address().port, calls, posted };
}
test("local adapter rejects cloud targets, unknown executable/API nodes, disconnected references and oversized batches", () => {
  const p = kit.profile();
  assert.equal(C.validate(p).adapter, "comfyui");
  assert.throws(
    () => C.validate({ ...p, endpoint: "https://example.com" }),
    /loopback/,
  );
  const bad = structuredClone(p);
  bad.workflow["1"].class_type = "HTTPRequest";
  assert.throws(() => C.validate(bad), /Unsupported/);
  const detached = structuredClone(p);
  detached.referenceNodes = ["7"];
  assert.throws(() => C.validate(detached), /LoadImage/);
  const batch = structuredClone(p);
  batch.workflow["3"].inputs.batch_size = 4;
  assert.throws(() => C.validate(batch), /batch size/);
});
test("local protocol uploads explicit references and returns one sheet through the bound workflow without model involvement at display time", async (t) => {
  const s = await server(t),
    adapter = C.create({ freeMemory: () => 8 * 1024 ** 3 }),
    controller = new AbortController();
  const image = await adapter.generate(kit.profile(s.base), {
    references: [{ bytes: kit.png(128, 128) }],
    style: "blue scarf",
    prompt: M.GENERATION_PROMPT,
    signal: controller.signal,
  });
  assert.deepEqual(image, kit.png());
  assert.match(s.posted[0].prompt["2"].inputs.text, /blue scarf/);
  assert.match(s.posted[0].prompt["1"].inputs.image, /^inferint-sprites\//);
  assert.equal(s.posted[0].prompt["3"].inputs.width, 1024);
  assert.equal(s.posted[0].prompt["3"].inputs.height, 512);
  assert.ok(!s.calls.includes("/interrupt"));
});
test("insufficient RAM fails before uploading/submitting, and cancellation deletes only the owned queued job", async (t) => {
  const s = await server(t, { pending: true }),
    p = kit.profile(s.base),
    controller = new AbortController();
  await assert.rejects(
    C.create({ freeMemory: () => 0 }).generate(p, {
      references: [{ bytes: kit.png(128, 128) }],
      prompt: "test",
      signal: controller.signal,
    }),
    /RAM/,
  );
  assert.ok(!s.calls.includes("/prompt"));
  await assert.rejects(
    C.create({ freeMemory: () => 8 * 1024 ** 3, pollMs: 1 }).generate(p, {
      references: [{ bytes: kit.png(128, 128) }],
      prompt: "test",
      signal: controller.signal,
      progress: (phase) => {
        if (phase === "creating sprite sheet")
          controller.abort(Error("Cancel fixture"));
      },
    }),
    /Cancel fixture/,
  );
  assert.deepEqual(s.posted.at(-1), { delete: ["owned-job"] });
  assert.ok(!s.calls.includes("/interrupt"));
});

test("large attached workflows use declared headroom and verify external queue cleanup", async () => {
  const profile = kit.profile();
  profile.budget = {compute:"gpu",ramMiB:98304,vramMiB:81920};
  let running = true;
  const adapter = C.create({fetchImpl:async url => Response.json(url.endsWith("/queue")
    ? {queue_pending:[],queue_running:running?[["job"]]:[]}
    : {devices:[{type:"cuda",vram_free:8*1024**3,vram_total:96*1024**3}]})});
  assert.deepEqual(adapter.budget(profile),{ramBytes:99328*1024**2,vramBytes:82432*1024**2,device:"comfy-primary"});
  assert.equal((await adapter.resources(profile)).devices[0].freeBytes,8*1024**3);
  assert.equal(await adapter.cleanupConfirmed(false,{profile}),false);
  await assert.rejects(adapter.prepare(profile,{references:[{}],handoff:true}),/queue/);
  running=false;
  assert.equal(await adapter.cleanupConfirmed(true,{profile}),true);
});

test("an imported workflow requires a matching desktop grant before lending chat memory", async t => {
  const fs = require("node:fs"), path = require("node:path");
  const root = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"inferint-workflow-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const s=await server(t), profile=kit.profile(s.base), file=path.join(root,"workflow.json");
  fs.writeFileSync(file, JSON.stringify(profile));
  const handlers={}, events=[];
  let response=1, loaded=true;
  const adapter=C.create({freeMemory:()=>(loaded?1:4)*1024**3, pollMs:1});
  const desktop=require("../src/sprite/desktop.cjs").registerSpriteDesktop({
    root,handle:(name,fn)=>{handlers[name]=fn;},window:()=>null,push:()=>{},
    builtinRoot:path.join(root,"empty"),generators:{comfyui:adapter},
    nativeImage:{createFromBuffer:bytes=>({isEmpty:()=>false,getSize:()=>({width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)})})},
    dialog:{showOpenDialog:async()=>({filePaths:[file]}),showMessageBox:async()=>({response})},
    host:{quiesce:async()=>{},targets:async()=>[{id:"chat",name:"Chat"}],
      capture:async target=>({...target}),release:async()=>{loaded=false;events.push("release");},
      restore:async(e,check)=>{await check();loaded=true;events.push("restore");}},
  });
  desktop.service.setReference(kit.png(128,128));
  await handlers["sprite-generator-import"]();
  await assert.rejects(desktop.generateFromChat("ink","chat"),/allow handoff/);
  assert.deepEqual(s.calls,[]);
  response=2;
  await handlers["sprite-generator-import"]();
  assert.equal((await handlers["sprite-generation-plan"]({backend:"custom"})).needsRelease,true);
  await assert.rejects(desktop.generateFromChat("ink","chat","gpu"), /workflow uses CPU/);
  assert.equal(desktop.status().customCompute, "cpu");
  const result=await desktop.generateFromChat("ink","chat","cpu");
  assert.equal(result.backend,"CPU");
  assert.ok(result.avatarId);
  assert.deepEqual(events,["release","restore"]);
  assert.equal(s.posted.length,1);
  assert.equal(desktop.handoff.supports({...profile,endpoint:"http://127.0.0.1:12345"}),false);
  await desktop.close();
});
