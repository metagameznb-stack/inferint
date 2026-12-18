'use strict';
// Security regression guards: ephemeral local-server API keys must be delivered
// via environment (LLAMA_API_KEY), never in process argv, and the durable audit
// ledger must not retain query-string secrets. No real models are loaded.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const {QwenServer}=require('../src/memory/qwen-server.cjs');
const {VisionWorker}=require('../src/vision/native.cjs');
const {redactQuerySecrets}=require('../src/observability/journal.cjs');
const sha256=buf=>crypto.createHash('sha256').update(buf).digest('hex');

// Minimal Linux embeddings fixture: tiny fake runtime/model whose sha256/bytes
// match a custom manifest, so launchOwned reaches the launch without a real model.
function embeddingsFixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-secret-guard-')),bundle=path.join(root,'bundle');
 fs.mkdirSync(path.join(bundle,'cpu'),{recursive:true});
 const model=Buffer.from('GGUF controlled guard model'),runtime=Buffer.from('controlled guard server');
 fs.writeFileSync(path.join(bundle,'model.gguf'),model);fs.writeFileSync(path.join(bundle,'cpu','llama-server'),runtime);
 const manifest={name:'Guard Qwen',modelFile:'model.gguf',modelBytes:model.length,modelSha256:sha256(model),alias:'guard-qwen',pooling:'last',dimension:1024,maxTokens:2048,queryPrefix:'Query:',documentPrefix:'',linuxCpuFiles:[{name:'llama-server',sha256:sha256(runtime),bytes:runtime.length}]};
 const state={launches:[]};
 const options={root:path.join(root,'state'),bundleRoot:bundle,manifest,platform:'linux',encrypt:x=>x,decrypt:x=>x,authorize:async()=>{},isBusy:()=>false,pauseBackground:async()=>{},launch:(exe,args,opts)=>{const c=new EventEmitter();c.pid=1;c.exitCode=null;c.kill=()=>true;state.launches.push({exe,args,opts});setTimeout(()=>{c.exitCode=1;c.emit('exit',1);},10);return c;},processAt:async()=>({}),send:async()=>({})};
 const server=new QwenServer(options);
 t.after(async()=>{await server.close();fs.rmSync(root,{recursive:true,force:true});});
 return {server,state};
}

test('embeddings API key is delivered via LLAMA_API_KEY env and never appears in the launch argv',async t=>{
 const f=embeddingsFixture(t);
 await f.server.start('cpu').catch(()=>{});
 const launch=f.state.launches[0];
 assert.ok(launch,'a launch was attempted');
 const key=launch.opts.env.LLAMA_API_KEY;
 assert.match(key||'',/^[a-f0-9]{64}$/,'key is delivered as a 64-hex value via LLAMA_API_KEY env');
 assert.equal(launch.args.includes(key),false,'the key must never appear in argv');
 assert.equal(launch.args.some(a=>a==='--api-key'||a==='--api_key'),false,'no api-key flag may appear in argv');
});

function mockChild(){const c=new EventEmitter();c.stdin=new PassThrough();c.stdout=new PassThrough();c.stderr=new PassThrough();c.exitCode=null;c.pid=4242;c.kill=()=>true;return c;}

test('vision API key is delivered via LLAMA_API_KEY env and never appears in the supervisor launch argv',async()=>{
 const child=mockChild();let captured=null,stdin='';
 child.stdin.on('data',d=>{stdin+=d;});
 const launch=(exe,args,opts)=>{captured={exe,args,opts};setTimeout(()=>{child.exitCode=1;child.emit('exit',1);},10);return child;};
 const worker=new VisionWorker({supervisor:'/fake/vision-supervisor',executable:'/fake/llama-server',model:'/fake/model.gguf',projector:'/fake/projector.gguf',threads:4,context:4096,imageTokens:1024},{launch});
 await assert.rejects(worker.start(),/Vision startup/);
 const row=JSON.parse(stdin);
 assert.ok(Array.isArray(row.args));
 assert.equal(row.args.includes(worker.key),false,'the key must never appear in argv');
 assert.equal(row.args.some(a=>a==='--api-key'||a==='--api_key'),false,'no api-key flag may appear in argv');
 assert.equal(captured.opts.env.LLAMA_API_KEY,worker.key,'key is delivered via LLAMA_API_KEY env');
});

test('the durable audit ledger redacts query-string secrets without touching non-secret params or bare hashes',()=>{
 const url='http://127.0.0.1:45963/v1/audio/transcriptions/realtime?api_key=986f916161ea2ce9270aa6633693d28a8bbf8f6d0564fc637f6556cb36fbb05d&lang=en';
 const out=redactQuerySecrets(url);
 assert.equal(out.includes('986f9161'),false,'query-string secret must be redacted');
 assert.ok(out.includes('api_key=[REDACTED]'),'param name preserved, value redacted');
 assert.ok(out.includes('lang=en'),'non-secret query params survive');
 const sha='06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439';
 assert.equal(redactQuerySecrets('modelSha256='+sha),'modelSha256='+sha,'bare hashes outside query strings are untouched');
});