"use strict";
// Run with Electron after building: this imports runtime modules only from the
// exact candidate archive. Model/server answers and the executable boundary are
// fixtures; file capture, package verification/install, PNG decoding and ZIP64
// session restoration are real. No production profile or native command is used.
const {app,nativeImage}=require("electron"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict"),http=require("node:http");
const root=path.resolve(__dirname,".."),version=require("../package.json").version;
const archive=path.join(root,"dist-"+version,"win-unpacked/resources/app.asar");
const hash=()=>crypto.createHash("sha256").update(require("original-fs").readFileSync(archive)).digest("hex"),pin=hash();
const testRoot=path.join(root,".cache","portable-archive-"+crypto.randomUUID());fs.mkdirSync(testRoot,{recursive:true});
fs.writeFileSync(path.join(testRoot,".isolated-test"),"Portable archive qualification");app.setPath("userData",testRoot);
const lib=name=>require(archive+"/src/"+name+".cjs");
app.whenReady().then(async()=>{
 const IO=lib("deployment/io"),{Store}=lib("core"),{ProjectSpecs}=lib("projects/service"),{SpriteService}=lib("sprite/service"),{SessionService}=lib("sessions/service"),{BundleService}=lib("sessions/bundle");
 // Keep the seed's artificial data identical to the unit fixture while binding
 // every product import to the actual ASAR, rather than workspace source.
 const fixture=path.join(root,"test/fixtures/portable-kit.cjs");
 let seedCode=fs.readFileSync(fixture,"utf8").replace(/require\("\.\.\/\.\.\/src\/([^"\n]+)"\)/g,(_m,n)=>"require("+JSON.stringify(archive+"/src/"+n)+")");
 seedCode=seedCode.replace('require("./sprite-kit.cjs")',"require("+JSON.stringify(path.join(root,"test/fixtures/sprite-kit.cjs"))+")");
 const seedFile=path.join(testRoot,"seed.cjs");fs.writeFileSync(seedFile,seedCode);const {seed}=require(seedFile);
 const source=new Store(path.join(testRoot,"source"));source.state.connections=[{id:"source",kind:"openai-compatible",models:[{id:"fixture"}]}];source.newChat("source","fixture");
 const kit=seed(source),server=http.createServer((req,res)=>{req.resume();if(req.method === "POST" && req.url === "/v1/chat/completions"){res.writeHead(200,{"content-type":"text/event-stream"});return res.end("data: "+JSON.stringify({choices:[{delta:{content:"Retained partial archive reply"},finish_reason:null}]})+"\n\n");}res.setHeader("content-type","application/json");if(req.url==="/v1/models")return res.end(JSON.stringify({data:[{id:"fixture"}]}));res.writeHead(404);res.end("{}");});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));source.state.connections[0].base="http://127.0.0.1:"+server.address().port;source.save();
 try{
  const appDir=path.join(testRoot,"application-boundary");fs.mkdirSync(path.join(appDir,"resources"),{recursive:true});
  fs.writeFileSync(path.join(appDir,"Inferint.exe"),"Model-free capture boundary; not executed");
  require("original-fs").copyFileSync(archive,path.join(appDir,"resources/app.asar"));
  const platform={sample:async()=>({ramAvailableBytes:{value:16*1024**3},gpus:[],cpuCount:{value:8}})};
  const inventory=await new(lib("deployment/capture").Capture)({store:source,appDirectory:appDir,platform}).inventory({includeHistory:true,bindings:{source:{mode:"remote"}}});
  assert.equal(inventory.complete,true,JSON.stringify(inventory.issues));
  const packageDirectory=path.join(testRoot,"export");await lib("deployment/package").build(inventory,packageDirectory);
  let installedProject=null,installedAvatars=0;
  const engine=new(lib("deployment/install").Installer)({platform,verifyRunner:async()=>assert.fail("Unexpected native runner"),verifyApp:async({data})=>{
   const store=new Store(data,{recoverWriting:false}),chat=store.state.chats[0],p=new ProjectSpecs({store}).get(chat.projectId);
   assert.equal(p.acceptance,null);assert.equal(new(lib("chat/attachments").ChatAttachments)({store}).preview(chat.id,p.inputs[0].attachments[0].id).text,"Original submitted specification");assert.equal(p.portability.progress.T001.status,"done");assert.deepEqual(p.bindings,[]);
   assert.equal(fs.readFileSync(IO.inside(data,p.portability.sources[0].path),"utf8"),"Original submitted specification");installedProject=p.id;
   const sprites=new SpriteService({root:data,decode:bytes=>!nativeImage.createFromBuffer(bytes).isEmpty()});
   installedAvatars=sprites.list().length;assert.equal(installedAvatars,2);assert.equal(sprites.config.position,"background");assert.equal(sprites.config.upscaling,"smooth");assert.ok(!nativeImage.createFromBuffer(sprites.active().imageData?Buffer.from(sprites.active().imageData.split(',')[1],'base64'):sprites.load(sprites.config.activeId).image).isEmpty());
   assert.equal(sprites.generationProfile,null);return {readable:true,project:true,avatars:installedAvatars};
  }});
  const destination=path.join(testRoot,"destination"),plan=await engine.preview({packageDirectory,destination});assert.deepEqual(plan.blockers,[]);assert.equal((await engine.install({token:plan.token})).status,"ready");
  const sessionsFor=store=>new SessionService({store,resolve:async()=>({connection:{...store.state.connections[0],model:"fixture"},system:"Fixture instructions",history:[],tools:[],generation:{},compression:{enabled:false,threshold:.8}})});
  const bundle=new BundleService(sessionsFor(source)),file=path.join(testRoot,"session.inferint-session");await bundle.export({chatId:source.state.chats[0].id,file});
  const other=new Store(path.join(testRoot,"session-destination"));other.state.connections=[{id:"destination",model:"fixture"}];other.save();
  const imported=await new BundleService(sessionsFor(other)).import({file,connectionId:"destination"}),chat=other.state.chats.find(c=>c.id===imported.chatId);
  assert.notEqual(chat.projectId,kit.id);assert.equal(new ProjectSpecs({store:other}).get(chat.projectId).acceptance,null);assert.equal(chat.projectRestore.status,"review-required");
  const streamConnection={base:source.state.connections[0].base,kind:"openai-compatible",model:"fixture"};
  await assert.rejects(lib("core").complete(streamConnection,"",[]),e=>e.code==="INFERENCE_INCOMPLETE"&&e.partialContent==="Retained partial archive reply");
  await assert.rejects(lib("inference/transport").complete(streamConnection,"",{model:"fixture",messages:[]}),e=>e.code==="INFERENCE_INCOMPLETE");
  assert.equal(hash(),pin);
  const receipt={passed:true,version,archiveSha256:pin,actualArchiveModules:true,actualPackagedExecutableJourney:false,modelFree:true,sourceFixtureData:true,realUploadReferences:true,chatAttachmentPreview:true,prematureEofRejected:true,nativeImageDecode:true,deploymentRoundtrip:true,sessionRoundtrip:true,freshProjectIds:installedProject!==kit.id,avatars:installedAvatars,productionProfileUsed:false,directory:testRoot};
  const q=path.join(root,"docs/qualification-"+version);fs.mkdirSync(q,{recursive:true});fs.writeFileSync(path.join(q,"portable-archive.json"),JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));
 }finally{await new Promise(r=>server.close(r));}
 app.exit(0);
}).catch(error=>{console.error(error.stack);app.exit(1);});
