"""Build the auditable result table and size/quality recommendation after runs."""
import csv,hashlib,importlib.util,json,math,pathlib,platform,shutil,statistics,sys,zipfile
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';OUT=ROOT/'docs/benchmarks/embedding-footprint';OUT.mkdir(parents=True,exist_ok=True)
def sha(p):
 h=hashlib.sha256()
 with pathlib.Path(p).open('rb') as stream:
  for part in iter(lambda:stream.read(1024**2),b''):h.update(part)
 return h.hexdigest()
def read(name):return json.loads((CACHE/name).read_text(encoding='utf-8-sig'))
def arrays(record):return np.asarray([[q['ndcg10'] for q in topic['perQuery']] for topic in record['topics']])
def payload(record):
 variant=record['variant'];kind=variant['backend'];files=[]
 if kind=='gguf':
  base=CACHE/'llama-cpu-min';files=[(p,p.relative_to(base).as_posix()) for p in base.rglob('*') if p.is_file()]
 else:
  base=CACHE/'node-cpu';files=[(p,p.relative_to(base).as_posix()) for p in base.rglob('*') if p.is_file()]
  files.extend([(ROOT/'scripts/embedding-benchmark-wordpiece.cjs','wordpiece.cjs'),(CACHE/'models'/f"{variant['family']}-tokenizer.json",'tokenizer.json')])
  worker=(ROOT/'scripts/embedding-benchmark-ort-worker.cjs').read_text();worker=worker.replace("process.env.INFERINT_BENCH_ORT_DIR||path.resolve(__dirname,'../.cache/embedding-benchmark/node-cpu/node_modules/onnxruntime-node')","path.join(__dirname,'node_modules/onnxruntime-node')")
  generated=CACHE/'payloads'/variant['id']/'worker.cjs';generated.parent.mkdir(parents=True,exist_ok=True);generated.write_text(worker,encoding='utf8');files.append((generated,'worker.cjs'))
 model=pathlib.Path(variant['path']);files.append((model,'model'+model.suffix))
 profile={'model':variant['family'],'format':variant['precision'],'pooling':variant['pooling'],'queryPrefix':'Represent this sentence for searching relevant passages: ' if variant['family']=='bge' else '', 'documentPrefix':'','recommendedInputLimit':512 if variant['family']=='bge' else 256,'benchmarkContentTokens':220,'modelSha256':record['modelSha256'],'extraLlamaArgs':['--override-kv','tokenizer.ggml.token_type_count=int:2'] if variant['precision']=='iq4_xs' else [],'scope':'Benchmark payload prototype, not an installed application release'}
 generated=CACHE/'payloads'/variant['id']/'profile.json';generated.parent.mkdir(parents=True,exist_ok=True);generated.write_text(json.dumps(profile,indent=2),encoding='utf8');files.append((generated,'profile.json'))
 package=CACHE/'payloads'/(variant['id']+'.zip')
 with zipfile.ZipFile(package,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as archive:
  for source,target in files:archive.write(source,target)
 manifest={'rawBytes':sum(p.stat().st_size for p,_ in files),'zipBytes':package.stat().st_size,'zipSha256':sha(package),'files':[{'path':target,'bytes':p.stat().st_size,'sha256':sha(p)} for p,target in files]}
 (CACHE/'payloads'/variant['id']/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8');return manifest
def main():
 records=[json.loads(p.read_text()) for p in sorted((CACHE/'results').glob('*.json')) if not p.name.endswith('.pilot.json')]
 if len(records)!=12 or any(len(r['topics'])!=5 or r['passages']!=6611 or r['queryLatencyMs']['samples']!=200 or r['pilot'] for r in records):raise RuntimeError('All twelve full runs must finish before reporting')
 freeze=read('evaluation-freeze.json');assert all(r['evaluationSha256']==freeze['evaluationSha256'] and r['protocolSha256']==freeze['protocolSha256'] for r in records)
 rng=np.random.default_rng(20261116);indices=rng.integers(0,40,size=(5000,5,40));best=max(records,key=lambda r:r['macroMetrics']['ndcg10']);best_a=arrays(best);rows=[]
 for record in records:
  name=record['variant']['id'];a=arrays(record);boots=a[np.arange(5)[None,:,None],indices].mean(axis=(1,2));deltas=(a-best_a)[np.arange(5)[None,:,None],indices].mean(axis=(1,2));family_ref=next(r for r in records if r['variant']['id']==record['variant']['family']+'-onnx-f32');f_delta=(a-arrays(family_ref))[np.arange(5)[None,:,None],indices].mean(axis=(1,2));package=payload(record)
  row={'id':name,'family':record['variant']['family'],'backend':record['variant']['backend'],'precision':record['variant']['precision'],'modelMB':record['modelBytes']/1e6,'payloadMB':package['rawBytes']/1e6,'downloadMB':package['zipBytes']/1e6,'ndcg10':record['macroMetrics']['ndcg10']*100,'ndcg95Low':float(np.percentile(boots,2.5))*100,'ndcg95High':float(np.percentile(boots,97.5))*100,'deltaBestPP':float((a-best_a).mean())*100,'deltaBest95Low':float(np.percentile(deltas,2.5))*100,'deltaBest95High':float(np.percentile(deltas,97.5))*100,'deltaFamilyFP32PP':float((a-arrays(family_ref)).mean())*100,'deltaFamily95Low':float(np.percentile(f_delta,2.5))*100,'deltaFamily95High':float(np.percentile(f_delta,97.5))*100,'recall10':record['macroMetrics']['recall10']*100,'hit10':record['macroMetrics']['hit10']*100,'queryP50Ms':record['queryLatencyMs']['p50'],'queryP95Ms':record['queryLatencyMs']['p95'],'peakWorkingSetMiB':record['memory']['peakWorkingSetBytes']/1024**2,'peakPrivateMiB':record['memory']['peakPrivateBytes']/1024**2,'passagesPerSecond':record['passagesPerSecond'],'startupMs':record['startupMs'],'modelSha256':record['modelSha256'],'payloadSha256':package['zipSha256'],'perDataset':{topic['dataset']:topic['metrics']['ndcg10']*100 for topic in record['topics']}}
  row['nearBestTier']=row['deltaBestPP']>=-1.0;rows.append(row)
 recommended=min((row for row in rows if row['nearBestTier']),key=lambda row:row['payloadMB']);smallest=min(rows,key=lambda row:row['payloadMB'])
 for row in rows:row['pareto']=not any(other['payloadMB']<=row['payloadMB'] and other['ndcg10']>=row['ndcg10'] and (other['payloadMB']<row['payloadMB'] or other['ndcg10']>row['ndcg10']) for other in rows if other is not row)
 fields=[key for key in rows[0] if key!='perDataset']+['scifact','nfcorpus','fiqa','arguana','scidocs']
 with (OUT/'results.csv').open('w',newline='',encoding='utf8') as stream:
  writer=csv.DictWriter(stream,fieldnames=fields);writer.writeheader()
  for row in sorted(rows,key=lambda r:r['payloadMB']):writer.writerow({**{key:value for key,value in row.items() if key!='perDataset'},**row['perDataset']})
 summary={'schema':'inferint.embedding-footprint-benchmark/1','selectionRule':'Smallest incremental payload within 1.0 absolute nDCG@10 percentage point of the best measured candidate','queries':200,'documents':3642,'passages':6611,'families':2,'variants':12,'sharedRawVectorIndexBytes':6611*384*4,'evaluation':freeze,'hardware':{**read('hardware.json'),'processor':read('cpu-hardware.json')},'cpuThreads':4,'batchPassages':4,'gpu':False,'bestQuality':best['variant']['id'],'recommended':recommended['id'],'smallest':smallest['id'],'recommendation':recommended,'smallestOption':smallest,'results':rows,'limits':['Reduced BEIR corpora with all sampled gold documents and 500 distractors per domain; not full-BEIR leaderboard scores','Public benchmark data may overlap pretraining; held-out here means no benchmark tuning/training on these queries','Only dense document retrieval measured; no generated-answer grounding/hallucination score','Queries capped at 220 content tokens; 21 of 40 ArguAna queries truncated consistently for all models','Payloads count incremental inference/model/tokenizer files; existing Electron/Node host, Windows/CRT prerequisites and full-app installer are excluded','Warm-filesystem process startups and one-host timings; no cold-boot, isolated-machine or cross-platform performance guarantee','CPU-only packages and tokenizer prototype tested for this workload, not production deployment certification','IQ4_XS converter differs from F16/Q8/Q4_K_M references and needs a disclosed missing-metadata override','Embedding vectors remain float32; weight quantization does not shrink the shared vector index']}
 (OUT/'results.json').write_text(json.dumps(summary,indent=2),encoding='utf8')
 for name in ['evaluation-freeze.json','evaluation-selection.json','dataset-manifest.json','asset-manifest.json','aggressive-manifest.json','metadata.json','model-configs.json','reference-parity.json','harness-checks.json','onnx-quantization.json','requirements-lock.txt','llama-cpu-portable-manifest.json','onnx-node-cpu-manifest.json','gguf-precision-inventory.json','hardware.json','cpu-hardware.json']:
  source=CACHE/name
  if source.exists():shutil.copyfile(source,OUT/name)
 shutil.copyfile(CACHE/'full-run.log',OUT/'run.log')
 shutil.copyfile(CACHE/'node-ort/package-lock.json',OUT/'onnx-node-package-lock.json')
 (OUT/'script-hashes.json').write_text(json.dumps({p.name:sha(p) for p in sorted((ROOT/'scripts').glob('embedding-benchmark*')) if p.is_file()},indent=2),encoding='utf8')
 raw=OUT/'runs';raw.mkdir(exist_ok=True)
 for record in records:
  name=record['variant']['id'];shutil.copyfile(CACHE/'results'/(name+'.json'),raw/(name+'.json'));shutil.copyfile(CACHE/'payloads'/name/'manifest.json',raw/(name+'.payload.json'))
 table=['| Candidate | Weights MB | Added files MB | ZIP MB | nDCG@10 | Peak RAM MiB | Query p50/p95 ms |','|---|---:|---:|---:|---:|---:|---:|']
 for row in sorted(rows,key=lambda r:r['payloadMB']):table.append(f"| {row['id']} | {row['modelMB']:.2f} | {row['payloadMB']:.2f} | {row['downloadMB']:.2f} | {row['ndcg10']:.2f} | {row['peakWorkingSetMiB']:.1f} | {row['queryP50Ms']:.1f} / {row['queryP95Ms']:.1f} |")
 best_row=next(row for row in rows if row['id']==best['variant']['id'])
 boundary=' '.join(f"**{row['id']}** misses the one-point tier by only **{-row['deltaBestPP']-1:.3f} points**; that mechanical cutoff is not evidence of a meaningful quality difference." for row in rows if -1.1<row['deltaBestPP']<-1)
 delta_table=['| Dataset | Recommended | Best overall candidate | Difference (points) |','|---|---:|---:|---:|']
 for dataset,value in recommended['perDataset'].items():delta_table.append(f"| {dataset} | {value:.2f} | {best_row['perDataset'][dataset]:.2f} | {value-best_row['perDataset'][dataset]:+.2f} |")
 text=f'''# Embedding model footprint benchmark

Recommended compact near-best-quality payload: **{recommended['id']}**. It adds **{recommended['payloadMB']:.2f} MB** of model/runtime files (**{recommended['downloadMB']:.2f} MB** ZIP), scores **{recommended['ndcg10']:.2f} nDCG@10**, and is **{abs(recommended['deltaBestPP']):.2f} percentage points** below the best observed ranking score. The smallest tested payload is **{smallest['id']}** at **{smallest['payloadMB']:.2f} MB**, scoring **{smallest['ndcg10']:.2f}**. These are measurements on the specified reduced-corpus workload, not universal quality guarantees.

The choice applies the [pre-result protocol](PROTOCOL.md): select the smallest added-file payload within one absolute nDCG@10 point of the best observed candidate, then inspect memory, latency and uncertainty. Point-estimate Pareto status and paired bootstrap intervals are in [the complete JSON](results.json) and [CSV](results.csv). Scores are ranking metrics scaled to 0–100, not percentages of answers factually correct.

## Measured candidates

{chr(10).join(table)}

![Measured size and ranking quality, with sampling uncertainty](footprint-quality.png)

## Quality tradeoff and uncertainty

Best observed macro score: **{best_row['id']}**, **{best_row['ndcg10']:.2f}**. The selected compact candidate's paired difference versus that reference is **{recommended['deltaBestPP']:+.2f} points**, with a **95% bootstrap interval [{recommended['deltaBest95Low']:+.2f}, {recommended['deltaBest95High']:+.2f}]**. We use 5,000 paired bootstrap resamples stratified by dataset (40 queries per dataset). These intervals describe query sampling variability on these fixed reduced corpora; they do not cover runtime-to-runtime variance, model selection bias, or generalization to private project notes. The one-point tier uses the predeclared point-estimate rule and does not establish statistical equivalence.

{boundary}

{chr(10).join(delta_table)}

Point-estimate size/quality Pareto candidates: {', '.join('**'+row['id']+'**' for row in sorted(rows,key=lambda r:r['payloadMB']) if row['pareto'])}. A lower-bit variant can score slightly higher on a finite test set without proving that quantization improves retrieval.

“Added files” includes the exercised CPU inference runtime, weights, and ONNX tokenizer/host prototype where needed. ZIPs use DEFLATE level 9. The existing Electron/Node host, Windows/CRT prerequisites, source text and full app installer are excluded. This is an incremental payload comparison, not a promise that a bare Windows installation needs no prerequisites. Peak RAM is sampled backend working set; peak private commitment is separate in the CSV. Query latency includes local HTTP embedding and response validation, not tokenization, vector ranking or Inferint's per-call process/authority checks. Startup uses a warm filesystem cache. Python is measurement tooling, not part of the proposed shipped payload.

## Workload and controls

- AMD Ryzen 7 5800X, 8 physical / 16 logical cores; four inference threads, four-passage batches, one model at a time, CPU only. No existing inference service or installed app profile changed.
- 200 test queries: 40 each from SciFact, NFCorpus, FiQA, ArguAna and SCIDOCS. Include every positive document for these queries plus 500 fixed random non-positive distractors per dataset. Totals: 3,642 documents and 6,611 passages. This is substantially smaller than full BEIR and should not be compared directly to leaderboard scores.
- Common 220-token document windows, 32-token overlap and maximum-cosine passage-to-document aggregation. No document coverage is silently dropped. Query content is capped at 220 tokens for all candidates; 21 ArguAna queries are shortened. BGE uses its retrieval prefix and CLS pooling; MiniLM uses mean pooling and no prefix.
- Shared vocabulary verified. The small JS WordPiece prototype matches the HF tokenizer on all 3,842 selected documents/queries. This does not claim universal tokenizer edge-case or production-adapter qualification.
- GGUF F16 and ONNX FP32 reference embeddings agree with minimum cosine above 0.99999 on eight public setup probes. Quantized artifacts are then evaluated on the same frozen queries; no model-specific test tuning is performed.
- All outputs are checked for count, dimension, finite values and norm. Hand-calculated ranking metrics and preservation of all selected gold labels are checked. Every result binds to the same evaluation/protocol SHA-256.

All candidates produce 384-dimensional normalized float32 vectors. The raw vector index is therefore the same **10.15 MB** for this corpus; encrypted storage/metadata adds overhead. Smaller weight files do not reduce that index. The existing application's corpus/source budgets and end-to-end M2 gates are separate from this direct backend benchmark.

## Precision and runtime caveats

Q8_0 and Q4_K_M are locally derived from each family's pinned F16 reference with llama.cpp build 11960. Some BERT tensors fall back to other precisions: the Q4 name is not a claim that every weight uses four bits. IQ4_XS uses separately published converter artifacts; both omit token-type-count metadata and are run with `tokenizer.ggml.token_type_count=int:2`, matching upstream configuration. Their weights are unchanged, but converter differences mean this is an artifact comparison rather than a pure causal test of bit width.

ONNX inference uses the CPU provider in onnxruntime-node 1.31.1. BGE dynamic UINT8 quantization is produced by ONNX Runtime Python 1.32.0; MiniLM INT8 is the publisher's AVX2 artifact. The CPU-only ONNX package is tested without optional DirectML/DXCompiler DLLs. The GGUF payload includes generic x64 and AVX2 CPU backends. These are tested file sets, not custom minimal-runtime builds; additional build-time reductions may be possible but are not measured here.

## Evidence and next step

Use [results.json](results.json), per-query [run records](runs/), the [frozen selection](evaluation-selection.json), hashes/manifests and [run log](run.log) to reproduce or audit the comparison. The model binaries, isolated tooling and candidate ZIPs remain under `.cache/embedding-benchmark`; nothing is enabled as an installed default.

Before shipping, integrate the selected pinned artifact into Inferint's owned-runtime lifecycle, validate full tokenizer/provider behavior, retain applicable licenses/notices, test fresh Windows deployment and run the app-specific grounding/deletion/permission acceptance suite. This benchmark does not qualify generated-answer accuracy, multilingual use, real-user corpora, Linux or the complete M2 milestone.

Dataset source: [BEIR](https://github.com/beir-cellar/beir), using the official [BeIR Hugging Face datasets](https://huggingface.co/BeIR). Model sources and revisions are linked in the asset manifests: [BGE](https://huggingface.co/BAAI/bge-small-en-v1.5), [MiniLM](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), [SciTools BGE GGUF](https://huggingface.co/SciTools/embedding), [second-state MiniLM GGUF](https://huggingface.co/second-state/All-MiniLM-L6-v2-Embedding-GGUF), and the [BGE](https://huggingface.co/cstr/bge-small-en-v1.5-GGUF) / [MiniLM](https://huggingface.co/cstr/all-MiniLM-L6-v2-GGUF) IQ4_XS artifacts.
'''
 (OUT/'RESULTS.md').write_text(text,encoding='utf8');print(json.dumps({'recommended':recommended['id'],'smallest':smallest['id'],'bestQuality':best['variant']['id'],'variants':len(rows)},indent=2))
if __name__=='__main__':main()
