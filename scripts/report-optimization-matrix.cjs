'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {median}=require('../src/optimization/experiment-policy.cjs');
const root=path.resolve(__dirname,'../.cache/optimization-matrix'),report=JSON.parse(fs.readFileSync(path.join(root,'report.json'),'utf8'));
const read=name=>fs.existsSync(path.join(root,name))?fs.readFileSync(path.join(root,name),'utf8').trim().split('\n').filter(Boolean).map(x=>JSON.parse(x)):[];
const samples=read('samples.jsonl').filter(s=>!s.warmup),telemetry=read('telemetry.jsonl');
const cells=report.cells.filter((c,i,all)=>i===all.findLastIndex(x=>x.server===c.server&&x.model===c.model));
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'—';
const csv=[['server','model','architecture_family','configuration','state','decode_tokens_per_second','decode_metric_source','short_prompt_visible_ttft_ms','long_prompt_visible_ttft_ms','prefill_tokens_per_second','prefill_metric_source','quality_smoke','sample_count','max_output_tokens']];
const lines=['# Live inference optimization lab','',`Updated: ${new Date().toISOString()}`,'',
'These are hardware-specific, concurrency-one experiments using existing local models and isolated runner ports. A screening maximum is not a certified winner. No installed desktop profile was changed and no configuration was automatically staged or applied to production.','',
'The three server products are llama.cpp, Ollama and LM Studio; their tested backends share llama.cpp lineage. This is adapter/product coverage, not three independent kernel implementations. vLLM, SGLang and Halogen are not qualified by these Windows/NVIDIA measurements. The existing large Strata model was excluded from this first matrix because its previous logs showed extreme VRAM pressure and its full host allocation was not calibrated against the conservative RAM reserve.','',
'## Resource policy and observed headroom','',
`Preflight reserves: 3 GiB GPU memory, 24 GiB physical RAM and 8 GiB disk. A fresh check precedes launches, control transactions and samples; a background monitor samples every 1.5 seconds. Proposed weight, KV and workspace growth is conservatively budgeted. This reduces risk; sampled telemetry cannot guarantee that no transient allocation can fail.`, '',
`Observed across ${telemetry.length} telemetry snapshots: minimum free VRAM ${fmt(Math.min(...telemetry.map(t=>t.gpuFreeBytes))/1024**3,2)} GiB; minimum free RAM ${fmt(Math.min(...telemetry.map(t=>t.ramFreeBytes))/1024**3,2)} GiB; maximum GPU temperature ${fmt(Math.max(...telemetry.map(t=>t.temperatureC)),0)} °C.`, '',
'## Measurements','',
'Decode is engine-native where the server reports timings; otherwise it is client-visible streaming throughput derived from the server token count. Prefill is native where available; otherwise it is effective input tokens divided by client-visible TTFT, which includes transport/scheduling and possibly reasoning. These definitions are recorded per sample and must not be compared as identical metrics across engines. Warmups are excluded. Shared template prefixes can remain cached; cached-token counts are retained. These are warm-service measurements, not certified cold-prefill measurements. The separate capacity probes disable prompt caching.','',
'| Server | Model | Configuration | Decode tok/s | TTFT short / long ms | Prefill tok/s | Quality smoke |',
'|---|---|---|---:|---:|---:|---|'];
for(const c of cells){for(const x of c.configs){
 const rows=samples.filter(s=>s.server===c.server&&s.model===c.model&&s.config.name===x.config.name&&s.valid),short=rows.filter(s=>s.workload==='decode'),long=rows.filter(s=>s.workload==='prefill');
 const qualityFile=path.join(root,c.server.replaceAll('.','-'),c.model,x.config.name,'quality.json');const q=fs.existsSync(qualityFile)?JSON.parse(fs.readFileSync(qualityFile,'utf8')):null;
 const quality=q?(q.pass?'pass':'FAIL'):'unavailable',d=short.length?median(short.map(s=>s.decodeTps)):null,t=short.length?median(short.map(s=>s.ttftMs)):null,lt=long.length?median(long.map(s=>s.ttftMs)):null,p=long.length?median(long.map(s=>s.prefillTps)):null;
 csv.push([c.server,c.model,c.family,x.config.name,x.state,d,short[0]?.decodeSource,t,lt,p,long[0]?.prefillSource,quality,rows.length,x.config.maxTokens??256]);
 lines.push(`| ${c.server} | ${c.model} (${c.family}) | ${x.config.name}${x.config.maxTokens&&x.config.maxTokens!==256?' ('+x.config.maxTokens+'-token budget)':''}${x.state==='completed'?'':' — '+x.state} | ${fmt(d)} | ${fmt(t)} / ${fmt(lt)} | ${fmt(p)} | ${quality} |`);
 if(x.error)lines.push('',`Failure in ${c.server}/${c.model}/${x.config.name}: ${x.error.replaceAll('|','/').slice(0,1000)}`,'');
 }
 if(c.error)lines.push('',`Cell status: ${c.state}. ${c.error}`,'');
 if(c.confirmation)lines.push('',`A–B–A confirmation (${c.server}/${c.model}): \`${JSON.stringify(c.confirmation)}\``,'');
 if(c.confirmationDeferred)lines.push('',`Confirmation deferred (${c.server}/${c.model}): ${c.confirmationDeferred}`,'');
}
const extraFile=path.join(root,'supplemental.json');
if(fs.existsSync(extraFile)){
 const extra=JSON.parse(fs.readFileSync(extraFile,'utf8'));
 lines.push('','## Supplemental speculation, placement and restoration','', '| Model / server | Configuration | State | Decode tok/s | TTFT ms | Exact output agreement with control |','|---|---|---|---:|---:|---|');
 for(const e of extra){const s=e.groups?.decode||[],b=extra.find(x=>x.model===e.model&&x.config.name==='supplement-control'),pairs=Object.entries(e.groups||{}).flatMap(([w,g])=>g.map((v,i)=>[v.responseHash,b?.groups?.[w]?.[i]?.responseHash]));
  lines.push(`| ${e.model}${e.server?' / '+e.server:''} | ${e.config.name} | ${e.state}${e.error?' ('+e.error.slice(0,150).replaceAll('|','/')+')':''} | ${s.length?fmt(median(s.map(x=>x.decodeTps))):'—'} | ${s.length?fmt(median(s.map(x=>x.ttftMs))):'—'} | ${pairs.length?pairs.filter(([a,b])=>a===b).length+'/'+pairs.length:'—'} |`);
 }
 lines.push('','Exact agreement is only a check on these fixed prompts. A speed gain with divergent output is not established as lossless. Lifecycle recall artifacts distinguish unchanged/reopened durable history from the model’s ability to repeat a saved identifier.','');
}
const capFile=path.join(root,'capacity.json');
if(fs.existsSync(capFile)){
 const cap=JSON.parse(fs.readFileSync(capFile,'utf8'));
 lines.push('','## Exact-token context checks (llama.cpp only)','', '| Model | Allocated context | State | Accepted without truncation | Raw exact / final-channel exact retrieval |','|---|---:|---|---|---|');
 for(const c of cap){const finalMatches=c.checks.filter(x=>{const expected=crypto.createHash('sha256').update(c.model+'-'+c.config.context+'-'+x.depth).digest('hex').slice(0,12).toUpperCase(),marker='<|channel|>final<|message|>',at=x.response.lastIndexOf(marker),final=at>=0?x.response.slice(at+marker.length).replace(/<\|(?:return|end)\|>\s*$/,'').trim():x.response.trim();return final===expected;}).length;
  lines.push(`| ${c.model} | ${c.config.context} | ${c.state}${c.error?' ('+c.error.slice(0,150).replaceAll('|','/')+')':''} | ${c.checks.filter(x=>x.acceptedWithoutTruncation).length}/${c.checks.length} | ${c.checks.filter(x=>x.retrievalPass).length}/${c.checks.length} / ${finalMatches}/${c.checks.length} |`);
 }
 lines.push('','Requests use the server’s chat-template/tokenizer, target at least 90% of capacity minus a 256-token allowance, reserve 128 output tokens and disable prompt caching. Verification codes appear at 5%, 50% and 90% document depth. Native GPT-OSS completions include Harmony analysis/final framing: raw exact-match and the separately parsed final-channel exact-match are both reported, rather than interpreting a formatting difference as lost context. Raw completions and exact token counts remain in capacity.json. This does not certify other servers, concurrency, or every long-context task.','');
}
for(const name of ['long-speculation','long-speculation-warm']){
 const longFile=path.join(root,name+'.json');if(!fs.existsSync(longFile))continue;
 const long=JSON.parse(fs.readFileSync(longFile,'utf8')),warm=name.endsWith('-warm');
 // Timing lines can be flushed after the HTTP completion. For single-request MTP
 // profiles, join only when the entire log has exactly one statistic per sample.
 for(const c of long.cells.filter(c=>c.phase==='mtp'&&c.state==='completed')){
  const log=path.join(root,name,String(c.context),c.phase,'server.log');if(!fs.existsSync(log)||fs.statSync(log).size>16*1024**2)continue;
  const raw=fs.readFileSync(log),matches=[...raw.toString('utf8').matchAll(/draft acceptance = ([\d.]+)\s*\(\s*(\d+) accepted\s*\/\s*(\d+) generated\), mean len\s*=\s*([\d.]+)/g)];
  if(matches.length===c.samples.length){c.acceptanceProvenance={method:'ordered single-request native log; exact sample/count agreement',log,sha256:crypto.createHash('sha256').update(raw).digest('hex')};c.samples.forEach((s,i)=>{const m=matches[i];s.stats={acceptance:Number(m[1]),accepted:Number(m[2]),proposed:Number(m[3]),meanLength:Number(m[4])};});}
 }
 fs.writeFileSync(path.join(root,name+'-verified-native-stats.json'),JSON.stringify(long,null,2));
 lines.push('',warm?'## Warm cached-history speculation':'## Longer-conversation speculation experiment','',
 'The same Qwen 0.8B artifact is tested with real tokenized multi-turn histories at roughly 80% of allocated context. Workloads separate a novel prose answer from reuse of repeated Python templates. Controls, MTP and n-gram arms receive identical token IDs. '+(warm?'Each workload is primed independently; measured requests must confirm at least 90% of the input came from the native prefix cache.':'Native prefix caching is disabled to isolate speculation.')+' Each arm excludes a warmup and retains three measured repetitions per workload; these are screening comparisons.','',
 '| Context | Arm | Workload | Input / cached tokens | Decode tok/s | TTFT ms | Draft acceptance | Exact code-copy trials |','|---:|---|---|---:|---:|---:|---:|---|');
 for(const c of long.cells){for(const w of ['novel-prose','copy-code']){const s=c.samples.filter(x=>!x.warmup&&x.workload===w&&x.valid),stats=s.filter(x=>x.stats);lines.push(`| ${c.context} | ${c.phase}${c.state==='completed'?'':' ('+c.state+')'} | ${w} | ${s[0]?.inputTokens??'—'} / ${s[0]?.cachedInputTokens??(warm?'—':0)} | ${s.length?fmt(median(s.map(x=>x.decodeTps))):'—'} | ${s.length?fmt(median(s.map(x=>x.ttftMs))):'—'} | ${stats.length?fmt(median(stats.map(x=>x.stats.acceptance))*100)+'%':'—'} | ${w==='copy-code'?s.filter(x=>x.copyIsExactSubstring).length+'/'+s.length:'—'} |`);}
  if(c.error)lines.push('',`Long-context arm error: ${c.error}`,'');
 }
 lines.push('','Longer history alone does not establish a speculation gain. Interpret measured acceptance, end-to-end latency, prompt processing, output agreement and headroom together. N-gram prompt reuse and learned MTP drafting are separate mechanisms. Raw samples and comparisons are in long-speculation.json.','');
}
const stagedFile=path.join(root,'staging-smoke.json');if(fs.existsSync(stagedFile)){lines.push('','## Live native staging checks','');for(const s of JSON.parse(fs.readFileSync(stagedFile,'utf8')))lines.push(`- ${s.server}: ${s.state}; persisted/reopened draft ${s.draftId??'unavailable'}; runtime unchanged ${s.runnerUnchanged??'unknown'}; apply available ${s.applyAvailable??'unknown'}.${s.error?' '+s.error:''}`);lines.push('','These are private lab drafts. Staging an arbitrary native value is distinct from executable, verified control.','');}
lines.push('', '## Interpretation and limits','',
'- Three screening repetitions per workload/configuration; six repetitions in each A–B–A group only for prospective decode winners. Protected TTFT and prefill gates can reject a faster decode result. Missing checks remain unqualified.',
'- LM Studio/GPT-OSS exhausted the common 256-token budget in reasoning without an answer. Its separate rerun reserves 768 tokens and is explicitly labelled; do not compare its workload budget with the 256-token cells as identical. The native API rejected reasoning-off for this model. The pilot also found and fixed LM Studio’s string `reasoning` response-field handling in the shared harness client.',
'- Arithmetic is a small quality smoke, not a model-quality benchmark. Its sampling policy is recorded by the runner script version; older smoke calls used runner defaults. No broad accuracy, full-context retrieval or concurrency qualification follows from a pass.',
'- Requested GPU layer counts and configured KV types are not proof of effective execution. Consult discovery reports and native logs for observed allocation, placement and warnings.',
'- Models are existing quantizations. This run does not manufacture a lower-bit weight quantization and call it equivalent quality.',
'- YaRN is applicable to context extension, not a general decode-speed switch. Avoid artificial extension beyond the workload requirement and trained context. Existing model-native scaling is preserved.',
 '- Memory-mapped weights exercise disk-backed loading; cached RAM access is not evidence of sustained SSD expert offload. Storage media were not benchmarked as an expert-streaming tier.',
'- MTP/draft speculation requires compatible model weights, tokenizer and engine support. Unsupported experiments must remain explicit failures rather than silently falling back.',
'- Shared Inferint discovery, chat, generation controls, checkpointed lifecycle transactions, observed state and restoration artifacts live beside each configuration. Native flags launched by this lab are separate from a production adapter’s ability to apply arbitrary settings.',
'', '## Evidence and reuse','',
'`inventory.json` records hardware and model file identity; `telemetry.jsonl` preserves resource observations; `samples.jsonl` preserves token counts, hashes, timing definitions, configuration and raw server timings; `report.json` retains completed, failed and interrupted attempts. Per-configuration directories contain native logs, discovery, quality and harness transaction checkpoints. These records support later calibration; persistent user-hardware learning and the desktop Optimize workflow remain separate work.','',
'Official references: [llama.cpp b11960](https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md), [Ollama memory/KV configuration](https://docs.ollama.com/faq), [Ollama model creation](https://docs.ollama.com/api/create), [LM Studio loading](https://lmstudio.ai/docs/developer/rest/load).','');
fs.writeFileSync(path.join(root,'results.csv'),csv.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n');
fs.writeFileSync(path.join(root,'REPORT.md'),lines.join('\n'));
console.log(JSON.stringify({cells:cells.map(c=>({server:c.server,model:c.model,state:c.state})),samples:samples.length,report:path.join(root,'REPORT.md')}));
