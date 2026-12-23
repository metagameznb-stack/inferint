"use strict";
// Optional Linux CPU smoke test. Use the verified qualification assets as
// read-only inputs. Only the private temporary job directory receives output.
const {app,nativeImage}=require("electron");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {LocalAssets}=require("../src/sprite/local-assets.cjs");
const {create}=require("../src/sprite/generators/klein.cjs");
const root=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"inferint-cpu-image-"));
app.setPath("userData",root);
app.disableHardwareAcceleration();
async function test(){
  const assets=new LocalAssets({root:process.env.INFERINT_TEST_IMAGE_ROOT});
  const generator=create({assets,nativeImage,root,styleFile:path.resolve("resources/sprite/starters/style.png")});
  const profile=generator.validate({schema:"inferint.sprite-generator/1",adapter:"klein-local",backend:"CPU"});
  const controller=new AbortController();
  const references=[{bytes:fs.readFileSync("resources/parity/linux-klein-m3-2026-12-16/0.png")}];
  const options={references,style:"ink",signal:controller.signal,progress:phase=>{
    console.log(phase);
    if(phase.startsWith("Generating 2/")) controller.abort();
  }};
  await generator.prepare(profile,options);
  assert.equal(generator.budget(profile).vramBytes,0);
  await assert.rejects(generator.generate(profile,options),/cancel|abort/i);
  assert(controller.signal.aborted);
  assert(await generator.cleanupConfirmed());
  const {directory}=JSON.parse(fs.readFileSync(path.join(root,"sprite-generator/jobs/latest.json")));
  const job=JSON.parse(fs.readFileSync(path.join(directory,"job.json")));
  assert.equal(job.args[job.args.indexOf("--backend")+1],"CPU");
  assert.deepEqual(nativeImage.createFromPath(path.join(directory,"0.png")).getSize(),{width:512,height:512});
  const log=fs.readFileSync(path.join(directory,"native.log"),"utf8");
  console.log(log.split("\n").filter(line=>/backend.*CPU|CPU.*backend|using CPU/i.test(line)).slice(0,5));
  console.log("CPU frame decoded and worker cleanup verified");
}
app.whenReady().then(test).then(()=>{
  fs.rmSync(root,{recursive:true,force:true,maxRetries:5});
  app.exit(0);
}).catch(error=>{console.error(error,root);app.exit(1);});
