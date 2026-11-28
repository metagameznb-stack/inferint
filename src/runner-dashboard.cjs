"use strict";
// A read-only projection of captured evidence. It does not infer runner defaults.
const FLAG_DEFS = [
 ['capacity','Total context requested',['--ctx-size','-c','--max-context']],
 ['capacity','Request slots requested',['--parallel','-np']],
 ['compute','GPU layers requested',['--gpu-layers','--n-gpu-layers','-ngl']],
 ['compute','Flash attention requested',['--flash-attn','-fa']],
 ['compute','Generation CPU threads',['--threads','-t']],
 ['compute','Prompt CPU threads',['--threads-batch','-tb']],
 ['compute','Batch size',['--batch-size','-b']],
 ['compute','Micro-batch size',['--ubatch-size','-ub']],
 ['compute','GPU devices',['--device','-dev']],
 ['cache','KV key format',['--cache-type-k','-ctk']],
 ['cache','KV value format',['--cache-type-v','-ctv']],
 ['cache','KV format',['--kv']],
 ['cache','Unified KV cache',['--kv-unified']],
 ['model','Model file',['--model','-m','--native']],
 ['model','Vision projector',['--mmproj','-mm']],
 ['model','Model alias',['--alias','-a']],
 ['model','Reasoning mode requested',['--reasoning','-rea']],
 ['model','Reasoning output requested',['--reasoning-format']],
 ['model','Jinja templates',['--jinja','--no-jinja']],
 ['server','Listen address',['--host']],
 ['server','Port',['--port']],
 ['server','Allowed browser origins',['--cors-origins']],
 ['server','Cross-origin credentials',['--cors-credentials','--no-cors-credentials']],
 ['server','Slot monitoring endpoint',['--slots','--no-slots']],
 ['server','Configuration file',['--config']]
];
const NAMES={temperature:'Temperature',top_k:'Top K',top_p:'Top P',min_p:'Min P',max_tokens:'Reply token limit',n_predict:'Prediction token limit',seed:'Random seed',repeat_penalty:'Repetition penalty',repeat_last_n:'Repetition window',presence_penalty:'Presence penalty',frequency_penalty:'Frequency penalty',samplers:'Sampler order',n_keep:'Prompt tokens kept',n_discard:'Prompt tokens discarded',reasoning_format:'Reasoning output format',ignore_eos:'Ignore end-of-sequence',stream:'Streaming default'};
function parseFlags(args){const out=[];for(let i=0;i<(args||[]).length;i++){const arg=args[i];if(!/^--?[a-zA-Z]/.test(arg))continue;const eq=arg.indexOf('=');if(eq>=0){out.push({flag:arg.slice(0,eq),value:arg.slice(eq+1)});continue;}const next=args[i+1];let value=null;if(next!==undefined&&(!next.startsWith('-')||/^-\d/.test(next)))value=args[++i];out.push({flag:arg,value,presenceOnly:value===null});}return out;}
function runnerDashboard(obs,{stale=false}={}){
 if(!obs)return {version:'harbor.runner-dashboard/1',sections:[],stale:true,at:null};
 const sections=new Map();const add=(group,id,label,value,source,provenance,help='',unit=null)=>{if(!sections.has(group))sections.set(group,[]);sections.get(group).push({id,label,value:value??null,source,provenance:value==null?'unknown':provenance,help,unit});};
 const runtime=obs.observedRuntime||{},props=runtime.properties||{},status=runtime.status||{},slots=runtime.slots,gen=props.default_generation_settings||{};
 const perSlot=gen.n_ctx??(obs.runner.kind==='llama.cpp'?obs.runner.context?.value:null);
 if(obs.runner.kind==='llama.cpp')add('capacity','context.per_slot','Context per slot',perSlot,'/props.default_generation_settings.n_ctx or model API','runtime','Tokens available to each request slot; distinct from requested total capacity.');
 if(['llama.cpp','strata'].includes(obs.runner.kind))add('capacity','slots','Concurrent request slots',props.total_slots??status.concurrency?.serving??(Array.isArray(slots)?slots.length:null),'/props.total_slots or slot/status API','runtime');
 if(['llama.cpp','strata'].includes(obs.runner.kind))add('capacity','slots.busy','Busy request slots',Array.isArray(slots)&&slots.every(s=>typeof s.is_processing==='boolean')?slots.filter(s=>s.is_processing===true).length:null,'/slots.is_processing','runtime');
 if(obs.runner.kind==='strata')add('capacity','context.strata','Reported native context',status.context?.native,'/v1/status.context.native','runtime');
 const parsed=parseFlags(obs.process?.arguments?.value),used=new Set();
 for(const [group,label,aliases]of (['llama.cpp','strata'].includes(obs.runner.kind)?FLAG_DEFS:[])){const entries=parsed.filter(f=>aliases.includes(f.flag));entries.forEach(f=>used.add(f));const f=entries.at(-1);add(group,'launch.'+aliases[0],label,f?(f.presenceOnly?'Present':f.value):null,f?'Process command line: '+f.flag:'Process command line','launch',f?'Launch request; runtime activation is not independently confirmed.':'No explicit launch flag captured; no default inferred.');}
 const params=gen.params&&typeof gen.params==='object'?gen.params:Object.fromEntries(Object.entries(gen).filter(([k])=>k!=='n_ctx'));
 for(const [key,value]of Object.entries(params)){const group=/penalty|repeat|dry_|mirostat|adaptive|xtc|dynatemp/.test(key)?'sampling':/temperature|top_|min_p|typical_p|samplers|seed/.test(key)?'generation':'other';add(group,'defaults.'+key,NAMES[key]||key.replaceAll('_',' '),value,'/props.default_generation_settings'+(gen.params?'.params.':'.')+key,'reported-default','Server-reported generation default. Individual requests can override this value; sentinels such as -1 are preserved.');}
 for(const [key,value]of Object.entries(props.modalities||{}))add('capabilities','modality.'+key,key[0].toUpperCase()+key.slice(1)+' input',value,'/props.modalities.'+key,'runtime','Runner capability report; not a quality guarantee or proof that Inferint exposes this input.');
 for(const [key,value]of Object.entries(props.chat_template_caps||{}))add('capabilities','template.'+key,key.replace(/^supports_/,'').replaceAll('_',' '),value,'/props.chat_template_caps.'+key,'runtime','Chat-template capability reported by the runner.');
 for(const f of parsed.filter(f=>!used.has(f)))add('unmapped','flag.'+f.flag,f.flag,f.presenceOnly?'Present':f.value,'Process command line','launch','Unmapped flag: exact observed value, meaning and valid range unknown.');
 const adapter=runtime.adapter;
 if(adapter?.schemaId){for(const row of adapter.rows||[]){const group=row.id.startsWith('context')||row.id.startsWith('runner.parallel')?'capacity':row.id.startsWith('memory')||row.id.startsWith('compute')?'compute':row.id.startsWith('cache')?'cache':row.id.startsWith('capability')?'capabilities':'model';if(['llama.cpp','strata'].includes(obs.runner.kind)&&['context.per_slot','runner.parallel'].includes(row.id))continue;add(group,'adapter.'+row.id+(row.instance||row.model?'@'+(row.instance||row.model):''),row.label+(row.instance||row.model?' · '+(row.instance||row.model):''),row.value,row.source,row.provenance,'Adapter '+adapter.schemaId+'; '+(row.unit||'')+'; read-only. Configuration reports do not independently verify backend execution.',row.unit);}}
 const titles={capacity:'Context & concurrency',compute:'Compute & acceleration',cache:'KV cache',model:'Model & reasoning',server:'Server & access',generation:'Generation defaults',sampling:'Sampling & repetition',capabilities:'Reported capabilities',other:'Additional generation defaults',unmapped:'Other launch flags'};
 return {version:'harbor.runner-dashboard/1',at:obs.captured||null,stale:stale||!!obs.stale,runner:obs.runner.kind,sections:[...sections].sort((a,b)=>["capacity","generation","compute","cache","model","sampling","capabilities","server","other","unmapped"].indexOf(a[0])-["capacity","generation","compute","cache","model","sampling","capabilities","server","other","unmapped"].indexOf(b[0])).map(([id,rows])=>({id,title:titles[id],rows})),requestNote:'Inferint chat sends streaming=true and a per-request reply budget (up to 4096 tokens, scaled to context). These can differ from server defaults. Tools depend on explicitly enabled Inferint capabilities.'};
}
module.exports={runnerDashboard,parseFlags};
