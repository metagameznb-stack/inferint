'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{EventEmitter}=require('node:events');
const {QwenServer}=require('../src/memory/qwen-server.cjs');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-qwen-')),bundle=path.join(root,'bundle'),gpu=path.join(root,'gpu');fs.mkdirSync(path.join(bundle,'cpu'),{recursive:true});fs.mkdirSync(gpu);const model=Buffer.from('GGUF controlled Qwen model'),runtime=Buffer.from('verified server'),library=Buffer.from('verified runtime library');fs.writeFileSync(path.join(bundle,'model.gguf'),model);for(const folder of [path.join(bundle,'cpu'),gpu]){fs.writeFileSync(path.join(folder,'llama-server.exe'),runtime);fs.writeFileSync(path.join(folder,'ggml.dll'),library);}
 const entries=[{name:'llama-server.exe',sha256:hash(runtime),bytes:runtime.length},{name:'ggml.dll',sha256:hash(library),bytes:library.length}],manifest={name:'Fixture Qwen',modelFile:'model.gguf',modelBytes:model.length,modelSha256:hash(model),alias:'qwen-fixture',pooling:'last',dimension:1024,maxTokens:2048,queryPrefix:'Instruct: Retrieve relevant evidence\nQuery:',cpuFiles:entries,gpuFiles:entries};
 const key=crypto.randomBytes(32),encrypt=text=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');},decrypt=text=>{const b=Buffer.from(text,'base64'),decipher=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));decipher.setAuthTag(b.subarray(-16));return Buffer.concat([decipher.update(b.subarray(12,-16)),decipher.final()]).toString('utf8');};
 const state={authorized:true,busy:false,launches:[],sends:[],pauses:[],owner:null};let nextPid=10000;
 const options={root:path.join(root,'state'),bundleRoot:bundle,manifest,platform:'win32',encrypt,decrypt,authorize:async()=>{if(!state.authorized)throw Error('Memory authorization revoked');},isBusy:()=>state.busy,pauseBackground:async id=>state.pauses.push(id),launch:(exe,args,opts)=>{const child=new EventEmitter();child.pid=nextPid++;child.exitCode=null;child.kill=()=>{child.exitCode=0;queueMicrotask(()=>child.emit('exit',0));return true;};state.child=child;state.launches.push({exe,args,opts});return child;},processAt:async()=>({pid:{value:state.owner??state.child.pid}}),send:async(...args)=>{state.sends.push(args);return {status:'ok'};}};
 const server=new QwenServer(options);t.after(async()=>{await server.close();fs.rmSync(root,{recursive:true,force:true});});return {root,bundle,gpu,manifest,options,state,server};
}
function profile(f,id='profile-a'){return {id,model:f.manifest.alias,dimension:1024,modelSha256:f.manifest.modelSha256,profileHash:'a'.repeat(64)};}
test('Qwen launcher uses pinned model and mode-specific flags, protects the key and owns shutdown',async t=>{
 const f=fixture(t);await f.server.setGpu(path.join(f.gpu,'llama-server.exe'));const result=await f.server.start('gpu'),launch=f.state.launches[0];assert.equal(result.input.pooling,'last');assert.equal(result.input.maxTokens,2048);assert.match(result.input.queryPrefix,/Instruct:/);assert.equal(launch.args[launch.args.indexOf('--device')+1],'CUDA0');assert.equal(launch.args[launch.args.indexOf('--n-gpu-layers')+1],'99');assert.equal(launch.opts.windowsHide,true);assert.equal(launch.opts.shell,false);const config=fs.readFileSync(path.join(f.root,'state/qwen-runtime.json'),'utf8');assert.equal(config.includes(result.input.key),false);assert.equal(JSON.stringify(await f.server.status()).includes(result.input.key),false);await f.server.stop();assert.equal(f.state.child.exitCode,0);assert.equal((await f.server.status()).running,false);
});
test('model, dependency and executable substitution are rejected before a process is launched',async t=>{
 const f=fixture(t);fs.appendFileSync(path.join(f.bundle,'model.gguf'),'tampered');await assert.rejects(f.server.start('cpu'),/pinned Q8/);assert.equal(f.state.launches.length,0);fs.writeFileSync(path.join(f.bundle,'model.gguf'),'GGUF controlled Qwen model');fs.appendFileSync(path.join(f.bundle,'cpu/ggml.dll'),'tampered');await assert.rejects(f.server.start('cpu'),/hash|verified build/);await assert.rejects(f.server.setGpu(path.join(f.gpu,'unverified.exe')),/llama-server.exe/);assert.equal(f.state.launches.length,0);
});
test('an unexpected DLL blocks runtime selection and an unrelated port owner receives no credential',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.gpu,'ggml-extra.dll'),'unverified');await assert.rejects(f.server.setGpu(path.join(f.gpu,'llama-server.exe')),/unverified library/);f.state.owner=999999;await assert.rejects(f.server.start('cpu'),/another process/);assert.equal(f.state.sends.length,0);assert.equal(f.state.child.exitCode,0);
});
test('GPU is explicit, cannot silently become CPU, and conflicting concurrent starts do not switch modes',async t=>{
 const f=fixture(t);await assert.rejects(f.server.start('gpu'),/Choose the installed/);assert.equal(f.state.launches.length,0);await f.server.start('cpu');await assert.rejects(f.server.start('gpu'),/Stop Qwen/);assert.equal(f.state.launches.length,1);assert.equal(f.state.launches[0].args[f.state.launches[0].args.indexOf('--n-gpu-layers')+1],'0');
});
test('a profile is reused across explicit restarts without consuming another stored profile',async t=>{
 const f=fixture(t);await f.server.start('cpu');let probes=0;const p=await f.server.registerProfile([],async input=>{probes++;assert.equal(input.modelPath,path.join(f.bundle,'model.gguf'));return profile(f);});const first=f.server.result();await f.server.stop();await f.server.start('cpu');const second=await f.server.registerProfile([p],async()=>{throw Error('Unexpected duplicate probe');});assert.equal(second.id,p.id);assert.equal(probes,1);assert.equal(f.server.result().input.endpoint,first.input.endpoint);assert.equal(f.server.result().input.key,first.input.key);
});
test('chat priority pauses only this profile and a GPU build cannot resume while chat is active',async t=>{
 const f=fixture(t);await f.server.setGpu(path.join(f.gpu,'llama-server.exe'));await f.server.start('gpu');await f.server.registerProfile([],async()=>profile(f));f.state.busy=true;await f.server.chatActivity(true);await f.server.chatActivity(true);assert.deepEqual(f.state.pauses,['profile-a']);await assert.rejects(f.server.assertBuildAllowed('profile-a'),/chat is active/);await f.server.assertBuildAllowed('unrelated-profile');f.state.busy=false;await f.server.chatActivity(false);await f.server.assertBuildAllowed('profile-a');assert.deepEqual(f.state.pauses,['profile-a']);
});
test('GPU start is blocked during a reply, CPU remains an explicit available choice',async t=>{
 const f=fixture(t);f.state.busy=true;await assert.rejects(f.server.start('gpu'),/active reply/);await f.server.start('cpu');await f.server.registerProfile([],async()=>profile(f));await f.server.assertBuildAllowed('profile-a');assert.equal(f.state.pauses.length,0);
});
test('revocation during readiness kills the owned process and does not publish a profile',async t=>{
 const f=fixture(t);f.server.send=async()=>{f.state.authorized=false;return {};};await assert.rejects(f.server.start('cpu'),/authorization revoked/);assert.equal(f.state.child.exitCode,0);assert.equal(f.server.profileId,null);
});
test('a stop during pending authorization cancels startup before spawning',async t=>{
 const f=fixture(t);let release;f.server.authorize=()=>new Promise(resolve=>{release=resolve;});const pending=f.server.start('cpu');await f.server.stop();release();await assert.rejects(pending,/cancelled/);assert.equal(f.state.launches.length,0);
});
test('runtime settings do not allow a non-port value to reach the launch arguments',async t=>{
 const f=fixture(t);fs.mkdirSync(path.join(f.root,'state'));fs.writeFileSync(path.join(f.root,'state/qwen-runtime.json'),JSON.stringify({port:'--other-option'}));await assert.rejects(f.server.start('cpu'),/port settings/);assert.equal(f.state.launches.length,0);
});

test('Linux GPU embeddings reject a Windows-only runtime manifest',async t=>{
 const f=fixture(t);f.server.platform='linux';await assert.rejects(f.server.start('gpu'),/No verified Linux Vulkan/);assert.equal(f.state.launches.length,0);
});

test('concurrent status and start wait for the complete GPU runtime configuration',async t=>{
 const f=fixture(t),dev=path.join(f.root,'dev.json');fs.writeFileSync(dev,JSON.stringify({gpuExecutable:path.join(f.gpu,'llama-server.exe')}));f.server.devSettings=dev;
 let release,reached;const gate=new Promise(resolve=>{release=resolve;}),reading=new Promise(resolve=>{reached=resolve;}),readFile=fs.promises.readFile;
 t.mock.method(fs.promises,'readFile',async function(file,...args){if(file===dev){reached();await gate;}return readFile.call(this,file,...args);});
 const first=f.server.configuration();await reading;const second=f.server.configuration().then(config=>config.gpuExecutable);await Promise.resolve();await Promise.resolve();release();await first;assert.equal(await second,path.join(f.gpu,'llama-server.exe'));assert.equal((await f.server.status()).gpuConfigured,true);
});
test('Vulkan startup requires explicit AMD selection and complete layer offload',()=>{
 const {PassThrough}=require('node:stream'),{placement,environment}=require('../src/memory/linux-vulkan.cjs');
 const stream=new PassThrough(),confirm=placement(stream);
 stream.write('using device Vulkan0 (AMD Radeon Graphics (RADV GFX1151))\noffloaded 18/29 layers to GPU\n');
 assert.throws(confirm,/offload/);
 stream.write('offloaded 29/29 lay');stream.write('ers to GPU\n');
 assert.equal(confirm().layers,29);
 const other=new PassThrough(),check=placement(other);
 other.write('using device Vulkan0 (software)\noffloaded 29/29 layers to GPU\n');
 assert.throws(check,/offload/);
 assert.deepEqual(environment({PATH:'/usr/bin',LLAMA_ARG_DEVICE:'cpu',GGML_BACKEND_PATH:'other',LD_PRELOAD:'other',VK_DRIVER_FILES:'other'}),{PATH:'/usr/bin'});
});
test('Linux GPU selection requires the exact verified executable and rejects unlisted libraries',async t=>{
 const f=fixture(t);f.server.platform='linux';
 const dir=path.join(f.bundle,'gpu'),exe=path.join(dir,'llama-server');
 fs.mkdirSync(dir);fs.writeFileSync(exe,'verified server',{mode:0o755});
 f.manifest.linuxGpuFiles=[{name:'llama-server',bytes:15,sha256:hash('verified server')}];
 await f.server.verifyRuntime(exe,'gpu');
 await assert.rejects(f.server.verifyRuntime(path.join(dir,'LLAMA-SERVER'),'gpu'),/Select the local/);
 fs.writeFileSync(path.join(dir,'libbad.so.1'),'bad');
 await assert.rejects(f.server.verifyRuntime(exe,'gpu'),/unverified library/);
 fs.unlinkSync(path.join(dir,'libbad.so.1'));fs.appendFileSync(exe,'changed');
 await assert.rejects(f.server.verifyRuntime(exe,'gpu'),/differs/);
});
test('Qwen remains busy until the owned embedding child exits',async t=>{
 const f=fixture(t);await f.server.start('cpu');
 const child=f.state.child;
 let signals=0;child.kill=()=>{signals++;return true;};
 const stopping=f.server.stop(),again=f.server.stop();
 assert.equal((await f.server.status()).running,true);
 await assert.rejects(f.server.start('cpu'),/finish stopping/);
 child.signalCode='SIGTERM';child.emit('exit',null,'SIGTERM');
 await Promise.all([stopping,again]);
 assert.equal(signals,1);assert.equal((await f.server.status()).running,false);
});
