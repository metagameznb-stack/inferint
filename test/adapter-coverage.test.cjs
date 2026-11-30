"use strict";
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const I=require('../src/runner-settings-import.cjs'),A=require('../src/runner-adapters.cjs'),cli=require('../src/native-cli.cjs');
const revision='a'.repeat(40),source='https://github.com/example/server/blob/'+revision+'/args.py';
const options=(bytes,extra)=>({runner:'example',source,revision,sha256:I.hash(bytes),format:'python-argparse',scope:'startup',...extra});
const read=(text,extra)=>{const bytes=Buffer.from(text);return I.importSettings(bytes,options(bytes,extra));};
test('static Python CLI parsing retains aliases, list arity, switches and literal bounds without executing source',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-static-source-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const marker=path.join(root,'not-executed');
 const c=read(`import nonexistent_upstream_module\nopen(${JSON.stringify(marker)}, 'w').write('unsafe')\nparser.add_argument('--devices','-d',type=int,nargs='+')\nparser.add_argument('--enabled',action='store_true')\nparser.add_argument('--limit',type=check_range(int,1,8))\n# Unicode: café 中文\n`);
 assert.equal(fs.existsSync(marker),false);const devices=c.settings.find(d=>d.key==='--devices');assert.equal(devices.type,'array');assert.equal(devices.cli.arity,'many');assert.deepEqual(devices.cli.aliases,['-d']);assert.deepEqual(cli.compile(['--devices','0','1','--other','keep'],'--devices',[2,3],devices),['--other','keep','--devices','2','3']);
 const spec={scopes:['startup'],settings:c.settings};assert.throws(()=>require('../src/runner-settings-staging.cjs').prepare(spec,{startup:{'--limit':9}}),/boundary/);assert.throws(()=>require('../src/runner-settings-staging.cjs').prepare(spec,{startup:{'--devices':['bad']}}),/native type/);
});
test('annotated records exclude derived/no-CLI fields and retain custom parsers as unresolved',()=>{
 const c=read(`class Args:\n enabled: A[bool, 'switch'] = False\n hidden: A[int, Arg(no_cli=True)] = 2\n derived = Derived(fn='must.not.run')\n config: A[dict, Arg(type_parser=json.loads)] = None\n custom: A[int, Arg(type_parser=untrusted_parser)] = 1\n workers: A[list[int], Arg(aliases=['--jobs'])] = []\n`,{format:'python-annotated'});
 assert.deepEqual(c.settings.map(d=>d.key),['--config','--custom','--enabled','--workers']);assert.equal(c.settings[0].cli.arity,'json');assert.ok(c.unresolved.includes('--custom'));assert.deepEqual(cli.compile([],'--config',{backend:'native'},c.settings[0]),['--config','{"backend":"native"}']);assert.throws(()=>cli.compile([],'--custom',1,c.settings[1]),/\$argv/);
});
test('environment extraction reads declared names without importing Python or running Go',()=>{
 const p=read(`environment_variables={'VLLM_TEST': lambda: must_not_run()}\nclass E:\n SGLANG_TEST=EnvBool(False)\n ignored='VLLM_NOT_A_LOOKUP'\n`,{format:'python-env',scope:'environment'});assert.deepEqual(p.settings.map(d=>d.key),['SGLANG_TEST','VLLM_TEST']);
 const g=read('package env\nvar Threads = Uint("OLLAMA_TEST", 0)\nvar GPU = String("CUDA_VISIBLE_DEVICES")',{format:'go-env',scope:'environment'});assert.deepEqual(g.settings.map(d=>d.key),['CUDA_VISIBLE_DEVICES','OLLAMA_TEST']);
});
test('declarative Zod import preserves nested boundaries and false unions without executing refinements',()=>{
 const c=read('const gpu = z.object({ratio:z.number().min(0).max(1)}); export const load = z.object({context:z.number().int().min(1),gpu:gpu.optional(),seed:z.number().int().or(z.literal(false)).optional()}).superRefine(()=>{throw new Error("do not run")});',{format:'zod-object',scope:'model',pointer:'load'});
 assert.equal(c.settings.find(d=>d.key==='context').type,'integer');const spec={scopes:['model'],settings:c.settings};assert.throws(()=>require('../src/runner-settings-staging.cjs').prepare(spec,{model:{context:0}}),/boundary/);assert.throws(()=>require('../src/runner-settings-staging.cjs').prepare(spec,{model:{gpu:{ratio:2}}}),/boundary/);assert.doesNotThrow(()=>require('../src/runner-settings-staging.cjs').prepare(spec,{model:{seed:false,gpu:{ratio:0.5}}}));
});
test('OpenAPI constraints validate exclusive bounds, nested objects, unions and array items',()=>{
 const text=JSON.stringify({properties:{options:{type:'object',required:['count'],additionalProperties:false,properties:{count:{type:'integer',exclusiveMinimum:0},stop:{oneOf:[{type:'string'},{type:'array',items:{type:'string'},minItems:1}]}}}}}),c=read(text,{format:'openapi',scope:'request'}),spec={scopes:['request'],settings:c.settings},prepare=x=>require('../src/runner-settings-staging.cjs').prepare(spec,{request:{options:x}});
 for(const v of [{},{count:0},{count:1,extra:true},{count:1,stop:[]},{count:1,stop:[2]}])assert.throws(()=>prepare(v));assert.doesNotThrow(()=>prepare({count:1,stop:['END']}));
});
test('large generated catalogs remain bounded separately from the 256-KiB native input budget',()=>{
 assert.ok(A.settings('sglang').settings.length>1400);assert.ok(A.settings('vllm').settings.length>600);assert.ok(A.settings('halogen').settings.length>120);assert.ok(A.settings('lmstudio').settings.length>50);assert.ok(A.settings('ollama').settings.some(d=>d.key==='OLLAMA_CONTEXT_LENGTH'));
 assert.throws(()=>A.stageSettings('sglang',{request:{huge:'x'.repeat(256*1024)}}),/256 KiB/);
});
test('per-server rules reject unsupported boundaries, conflicting grammars and invalid SDK combinations',()=>{
 assert.throws(()=>A.stageSettings('vllm',{startup:{'--gpu-memory-utilization':0}}),/boundary/);assert.doesNotThrow(()=>A.stageSettings('vllm',{startup:{'--gpu-memory-utilization':null}}));
 for(const kind of ['vllm','sglang']){assert.throws(()=>A.stageSettings(kind,{request:{top_p:0}}),/boundary/);assert.throws(()=>A.stageSettings(kind,{request:{json_schema:{},regex:'a'}}),/exclusive/);assert.doesNotThrow(()=>A.stageSettings(kind,{request:{top_k:-1,top_p:null}}));}
 assert.throws(()=>A.stageSettings('lmstudio',{model:{gpu:{ratio:2}}}),/anyOf/);assert.throws(()=>A.stageSettings('lmstudio',{model:{autoFit:true,contextLength:8192}}),/conflict/);assert.throws(()=>A.stageSettings('lmstudio',{model:{speculativeDraftMinTokens:8,speculativeDraftMaxTokens:4}}),/ordering/);assert.throws(()=>A.stageSettings('strata',{startup:{sampling:{top_k:65}}}),/boundary/);
});
test('aliases conflict explicitly and real imported BooleanOptionalAction flags compile false correctly',()=>{
 const spec=A.settings('vllm'),d=spec.settings.find(d=>d.cli?.arity==='boolean-optional');assert.ok(d);assert.deepEqual(cli.compile([],d.key,false,d),[d.cli.negative]);const alias=spec.settings.find(d=>d.cli?.aliases?.length);assert.ok(alias);assert.throws(()=>A.stageSettings('vllm',{startup:{[alias.key]:1,[alias.cli.aliases[0]]:2}}),/aliases/);
});
test('full launch recipes preserve interpreter, endpoint, model and credential arguments',()=>{
 const before=['server.py','--model','fixture','--host','127.0.0.1','--port','8080','--custom-old','1'],after=[...before.slice(0,-2),'--custom-new','value with spaces'];assert.deepEqual(cli.recipe(before,after),after);
 for(const next of [['other.py',...after.slice(1)],after.map(x=>x==='8080'?'9000':x),after.map(x=>x==='fixture'?'other':x),[...after,'--api-key','secret']])assert.throws(()=>cli.recipe(before,next),/cannot replace|unchanged/);
 const mapped=A.nativeSettings('openai-compatible').profile('openai-compatible',{profile:{id:'p',base:'http://127.0.0.1:8080',args:before}},{startup:{$argv:after}},A.settings('openai-compatible'));assert.deepEqual(mapped.next.args,after);assert.ok(mapped.changes.some(c=>c.id==='native.launch-arguments'));
 assert.equal(cli.humanInteger('1k'),1000);assert.equal(cli.humanInteger('1K'),1024);assert.equal(cli.humanInteger('25.6k'),25600);
 assert.throws(()=>cli.resourceChanges(['--ctx-size','8192'],[]),/explicit replacement/);
 for(const flag of ['--model-id','--server-port','--admin-api-key'])assert.throws(()=>cli.recipe(['server.py',flag,'old'],['server.py',flag,'new']),/unchanged/);
 for(const key of ['HALOGEN_PORT','HALOGEN_MODEL_ID','HALOGEN_API_KEY'])assert.throws(()=>A.nativeSettings('halogen').profile('halogen',{profile:{args:['--serve'],base:'http://127.0.0.1:8080'}},{environment:{[key]:'changed'}},A.settings('halogen')),/stopped launch profile/);
});
test('bounded adapter query parameters are encoded, deduplicated and never accept raw URL query strings',async()=>{
 const called=[],r=A.createRegistry([{id:'fixture',probes:[{key:'native.config',route:'/server_info',query:{config_format:'json'}}],detect:d=>d.native.config?.ok===true}]);const c=await r.probe(async route=>{called.push(route);return {ok:true};});assert.equal(c.kind,'fixture');assert.deepEqual(called,['/server_info?config_format=json']);
 assert.throws(()=>A.createRegistry([{id:'bad',probes:[{key:'native.config',route:'/server_info?config_format=json'}],detect:()=>true}]),/relative API/);assert.throws(()=>A.createRegistry([{id:'bad',probes:[{key:'native.config',route:'/server_info',query:{config_format:'x'.repeat(257)}}],detect:()=>true}]),/query/);
 assert.doesNotThrow(()=>A.createRegistry([{id:'same',probes:[{key:'native.config',route:'/server_info',query:{config_format:'json'}},{key:'native.config',route:'/server_info',query:{config_format:'json'}}],detect:()=>true}]));
});
test('TabbyAPI native identity wins over llama-shaped metadata and retains actual loaded context',async()=>{
 const calls=[],found=await A.inspect(async route=>{calls.push(route);if(route==='/v1/models')return {data:[{id:'loaded',owned_by:'tabbyAPI'},{id:'other'}]};if(route==='/props')return {default_generation_settings:{n_ctx:8192},total_slots:1};if(route==='/.well-known/serviceinfo')return {version:0.1,software:{name:'TabbyAPI',repository:'https://github.com/theroyallab/tabbyAPI'},api:{openai:{relative_url:'/v1'}}};if(route==='/v1/model')return {id:'loaded',parameters:{max_seq_len:8192,max_batch_size:1}};throw Error('HTTP 401');});
 assert.equal(found.kind,'tabbyapi');assert.equal(found.adapter.version,null);assert.equal(found.models.find(m=>m.id==='loaded').context,8192);assert.equal(found.models.find(m=>m.id==='other').context,null);assert.ok(calls.includes('/v1/model/load_options'));assert.ok(!calls.some(r=>/\/load$|\/generate|token\/encode/.test(r)));
 const tokenizer=A.runtime({...found,model:'loaded'}).tokenizer;assert.ok(tokenizer);assert.deepEqual(await tokenizer.encode(async(route,body)=>{assert.equal(route,'/v1/token/encode');assert.equal(body.add_bos_token,false);return {tokens:[1,2]};},'test'),[1,2]);
});
test('KoboldCpp identity wins over emulated Ollama routes without claiming active context',async()=>{
 const found=await A.inspect(async route=>{if(route==='/v1/models')return {data:[{id:'k-model',owned_by:'koboldcpp'}]};if(route==='/api/version')return {version:'emulated'};if(route==='/api/tags')return {models:[{name:'k-model'}]};if(route==='/api/extra/version')return {result:'KoboldCpp',version:'1.0',llm:true,vision:false};if(route==='/api/v1/model')return {result:'k-model'};if(route==='/api/extra/true_max_context_length')return {value:8192};throw Error('HTTP 404');});assert.equal(found.kind,'koboldcpp');assert.equal(found.context,null);assert.equal(found.adapter.rows.find(r=>r.id==='context.configured').value,8192);
});
test('TGI native model-list fallback requires its router identity and never bypasses model-list authentication',async()=>{
 const info={router:'text-generation-router',model_id:'tgi-model',version:'3.3.6',max_total_tokens:8192,max_input_tokens:4096,max_concurrent_requests:4};const found=await A.inspect(async route=>{if(route==='/info')return info;throw Error('HTTP 404');});assert.equal(found.kind,'tgi');assert.equal(found.models[0].id,'tgi-model');assert.equal(found.models[0].loaded,null);
 const calls=[];await assert.rejects(A.inspect(async route=>{calls.push(route);throw Error('HTTP 401');}),/401/);assert.deepEqual(calls,['/v1/models']);
});
test('launch-only catalogs never identify an unknown compatible service by names or ports',async()=>{
 const found=await A.inspect(async route=>{if(route==='/v1/models')return {data:[{id:'mlx-lmdeploy'}]};throw Error('HTTP 404');});assert.equal(found.kind,'openai-compatible');assert.ok(found.adapter.staging.settings.some(d=>d.key==='$argv'));assert.equal(A.nativeSettings('mlx-lm').profile instanceof Function,true);assert.ok(A.settings('lmdeploy').settings.length>10);
});
test('offline manifest rebuild validates hashes and paths before writing review artifacts',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-catalog-rebuild-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const input=path.join(root,'inputs');fs.mkdirSync(input);const bytes=Buffer.from('{"properties":{"workers":{"type":"integer"}}}');fs.writeFileSync(path.join(input,'source.json'),bytes);const manifest=path.join(root,'manifest.json'),spec={schema:'inferint.upstream-catalog-manifest/1',catalogs:[{input:'source.json',output:'catalog.json',options:options(bytes,{format:'json-schema',scope:'request'})}]};fs.writeFileSync(manifest,JSON.stringify(spec));const output=path.join(root,'review'),{rebuild}=require('../scripts/rebuild-runner-catalogs.cjs');assert.equal(rebuild({manifest,inputDirectory:input,outputDirectory:output})[0].settings,1);assert.throws(()=>rebuild({manifest,inputDirectory:input,outputDirectory:output}),/new review/);spec.catalogs[0].input='../source.json';fs.writeFileSync(manifest,JSON.stringify(spec));assert.throws(()=>rebuild({manifest,inputDirectory:input,outputDirectory:path.join(root,'bad')}),/filenames/);assert.equal(fs.existsSync(path.join(root,'bad')),false);
});
test('metadata ingestion rejects oversized responses instead of retaining an unbounded schema',async t=>{
 const server=http.createServer((req,res)=>{if(req.url==='/v1/models'){res.setHeader('Content-Type','application/json');res.end('{"padding":"'+'x'.repeat(8*1024**2)+'"}');}else{res.statusCode=404;res.end('{}');}});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});await assert.rejects(require('../src/core.cjs').inspect('http://127.0.0.1:'+server.address().port),/8 MiB/);
});
