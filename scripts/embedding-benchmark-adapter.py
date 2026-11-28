import importlib.util,json,pathlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';spec=importlib.util.spec_from_file_location('bench',ROOT/'scripts/embedding-benchmark.py');bench=importlib.util.module_from_spec(spec);spec.loader.exec_module(bench)
summary=json.loads((ROOT/'docs/benchmarks/embedding-footprint/results.json').read_text());candidates=[row for row in summary['results'] if row['backend']=='gguf'];best=min([row for row in candidates if row['deltaBestPP']>=-1],key=lambda row:row['payloadMB']) if any(row['deltaBestPP']>=-1 for row in candidates) else max(candidates,key=lambda row:row['ndcg10']);variant=next(v for v in bench.variants() if v['id']==best['id']);backend=bench.Backend(variant)
try:
 backend.start();config={'endpoint':f'http://127.0.0.1:{backend.port}','model':'inferint-embedding-benchmark','modelPath':variant['path'],'runtimePath':backend.args[0],'pooling':variant['pooling'],'queryPrefix':bench.PREFIX if variant['family']=='bge' else '', 'documentPrefix':'','maxTokens':512 if variant['family']=='bge' else 256}
 request=CACHE/'adapter-probe-input.json';output=CACHE/'adapter-probe.json';request.write_text(json.dumps({'config':config,'output':str(output)},indent=2));subprocess.run(['C:/Program Files/nodejs/node.exe',str(ROOT/'scripts/embedding-benchmark-adapter-probe.cjs'),str(request)],check=True)
finally:backend.close()
output_dir=ROOT/'docs/benchmarks/embedding-footprint'
probe=json.loads(output.read_text());probe['candidate']=variant['id']
(output_dir/'project-provider-probe.json').write_text(json.dumps(probe,indent=2),encoding='utf8')
summary['projectProviderProbe']=probe
(output_dir/'results.json').write_text(json.dumps(summary,indent=2),encoding='utf8')
report=output_dir/'RESULTS.md'
with report.open('a',encoding='utf8') as stream:
 stream.write(f"\n## Actual project provider check\n\nThe actual `LlamaEmbeddingProvider` successfully probed **{variant['id']}** and embedded eight independent query strings through its real Windows process identity, file, tokenizer and behavior guards. Initial probe: **{probe['probeMs']:.0f} ms**. Guarded query p50/p95: **{probe['guardedQueryMs']['p50']:.0f} / {probe['guardedQueryMs']['p95']:.0f} ms**. These eight smoke-test calls are separate from the 200-query raw-backend latency measurements; they include the current adapter's repeated checks and have a much smaller sample. This confirms direct provider compatibility, not full chat or answer-grounding acceptance. See [the probe record](project-provider-probe.json).\n")
