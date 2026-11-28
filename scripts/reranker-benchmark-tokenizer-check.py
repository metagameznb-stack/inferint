"""Verify a shippable JS tokenizer against the actual evaluated pair inputs."""
import importlib.util,json,pathlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parents[1];WORK=ROOT/'.cache/embedding-benchmark/rerankers'
spec=importlib.util.spec_from_file_location('rerank',ROOT/'scripts/reranker-benchmark.py');rerank=importlib.util.module_from_spec(spec);spec.loader.exec_module(rerank)
data,_=rerank.prepare();pairs=list(dict.fromkeys((q['text'],p) for t in data for q in t['questions'] for p in q['passages']));results={}
for name in ['tinybert','minilm','jina-tiny']:
 tok=rerank.Tokenizer.from_file(str(WORK/name/'tokenizer.json'));tok.no_truncation();tok.no_padding()
 process=subprocess.run(['C:/Program Files/nodejs/node.exe',str(ROOT/'scripts/reranker-benchmark-tokenizer.cjs'),str(WORK/name)],input=json.dumps(pairs),text=True,stdout=subprocess.PIPE,check=True)
 actual=json.loads(process.stdout);assert len(actual)==len(pairs);differences=[]
 for i,((q,d),value) in enumerate(zip(pairs,actual)):
  expected=rerank.encode_pair(tok,q,d)[0]
  if expected!=value:differences.append(i)
 results[name]={'pairs':len(pairs),'mismatches':len(differences),'firstMismatchIndices':differences[:10]};print(name,results[name],flush=True)
(WORK/'tokenizer-parity.json').write_text(json.dumps(results,indent=2),encoding='utf8')
if any(v['mismatches'] for v in results.values()):raise RuntimeError('JS pair tokenization differs from benchmark tokenization')
