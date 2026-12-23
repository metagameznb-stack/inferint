"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {planImage} = require("../src/sprite/image-compute.cjs");
const {registerSpriteDesktop} = require("../src/sprite/desktop.cjs");
const kit = require("./fixtures/sprite-kit.cjs");
const fs = require("node:fs"), path = require("node:path");
const gpu = process.platform === "linux" ? "ROCm0" : "Vulkan0";
const cpu = {id:"CPU",available:true,ramBytes:8,vramBytes:0};
const device = {id:gpu,available:true,ramBytes:8,vramBytes:5,freeBytes:2};
const choices = {options:[cpu,device], hardware:{ramAvailableBytes:12}};
test("image compute honors explicit placement and offers CPU for GPU pressure",()=>{
  assert.equal(planImage(choices).offerCpu,true);
  assert.equal(planImage(choices,gpu,"cpu").backend,"CPU");
  assert.equal(planImage(choices,"CPU","gpu").backend,gpu);
  assert.equal(planImage(choices,"CPU").backend,"CPU");
  assert.equal(planImage({...choices,hardware:{ramAvailableBytes:4}}).offerCpu,false);
  assert.equal(planImage({...choices,options:[cpu]}).offerCpu,true);
  assert.throws(()=>planImage({options:[device]},gpu,"cpu"),/CPU image/);
  assert.throws(()=>planImage({options:[cpu]},null,"gpu"),/GPU image/);
  const roomy=planImage({...choices,options:[cpu,{...device,freeBytes:10}]});
  assert.equal(roomy.backend,gpu);
  assert.equal(roomy.offerCpu,false);
});
test("desktop CPU choice is per image and cancellation launches nothing",async t=>{
  const root=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"inferint-compute-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  let response=2;
  const runs=[], handlers={};
  const desktop=registerSpriteDesktop({
    root, handle:(name,fn)=>{handlers[name]=fn;}, window:()=>null,push:()=>{},builtinRoot:path.join(root,"empty"),
    dialog:{showMessageBox:async(_,opts)=>{
      assert.match(opts.buttons[0],/CPU for image/);
      return {response};
    }},
    nativeImage:{createFromBuffer:bytes=>({isEmpty:()=>false,getSize:()=>({width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)})})},
  });
  desktop.local.options=async()=>choices;
  desktop.local.prepare=async()=>{};
  desktop.local.generate=async profile=>{runs.push(profile.backend);return kit.png();};
  desktop.service.setReference(kit.png(128,128));
  desktop.service.configure({schema:"inferint.sprite-generator/1",adapter:"klein-local",backend:gpu});
  await assert.rejects(desktop.generateFromChat("ink","chat"),/cancelled/);
  assert.deepEqual(runs,[]);
  response=0;
  assert.equal((await desktop.generateFromChat("ink","chat")).backend,"CPU");
  assert.equal(desktop.service.generationProfile.backend,gpu);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,"sprite-display/generator.json"))).backend,gpu);
  response=1;
  assert.equal((await desktop.generateFromChat("ink","chat")).backend,gpu);
  assert.deepEqual(runs,["CPU",gpu]);
  const id=desktop.service.config.activeId;
  assert.match(handlers["sprite-sheet-preview"](id).imageData,/^data:image\/png;base64,/);
  assert.throws(()=>handlers["sprite-sheet-preview"]("../sheet.png"),/Unknown avatar/);
  const pending=Promise.withResolvers();
  desktop.local.generate=async(_, {signal})=>{
    pending.resolve();
    return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(signal.reason),{once:true}));
  };
  const generating=desktop.generateFromChat("ink","chat","cpu");
  await pending.promise;
  const job=desktop.status().job;
  assert.equal(job.chatId,"chat");
  assert.equal(job.backend,"CPU");
  assert.throws(()=>handlers["sprite-cancel"]({jobId:"old"}),/no longer active/);
  assert.equal(desktop.status().job.cancelling,false);
  handlers["sprite-cancel"]({jobId:job.id});
  await assert.rejects(generating,/cancelled/);
  assert.equal(desktop.status().job,null);
  assert.equal(desktop.service.config.activeId,id);
  await desktop.close();
});
