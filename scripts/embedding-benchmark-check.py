import importlib.util,json,math,pathlib,subprocess,sys
import numpy as np
root=pathlib.Path(__file__).resolve().parents[1];cache=root/'.cache/embedding-benchmark';spec=importlib.util.spec_from_file_location('bench',root/'scripts/embedding-benchmark.py');bench=importlib.util.module_from_spec(spec);spec.loader.exec_module(bench)
record=bench.metrics(np.array([[1.,0.]]),np.array([[.8,.2],[1.,0.],[.5,.5]]),[0,1,2],['A','N','B'],[{'id':'Q','qrels':{'A':2,'B':1}}])[0]
expected=(3/math.log2(3)+1/math.log2(4))/(3+1/math.log2(3));assert abs(record['ndcg10']-expected)<1e-12;assert record['recall10']==1 and record['mrr10']==.5
from tokenizers import Tokenizer
import pyarrow.parquet as pq
tok=Tokenizer.from_file(str(cache/'models/minilm-tokenizer.json'));tok.no_truncation();tok.no_padding();data=json.loads((cache/'evaluation.json').read_text());texts=[]
for topic in data:
 assert len(topic['queries'])==40 and all(set(q['qrels'])<=set(topic['docIds']) for q in topic['queries']);assert all(tokens[0]==101 and tokens[-1]==102 and len(tokens)<=222 for tokens in topic['chunks'])
 corpus={r['_id']:r for r in pq.read_table(cache/'datasets-hf'/topic['dataset']/'corpus-00000-of-00001.parquet').to_pylist()};queries={r['_id']:r['text'] for r in pq.read_table(cache/'datasets-hf'/topic['dataset']/'queries-00000-of-00001.parquet').to_pylist()}
 texts.extend(((corpus[doc].get('title') or '')+'\n'+corpus[doc]['text']).strip() for doc in topic['docIds']);texts.extend(queries[q['id']] for q in topic['queries'])
process=subprocess.run(['C:/Program Files/nodejs/node.exe',str(root/'scripts/embedding-benchmark-wordpiece.cjs'),str(cache/'models/minilm-tokenizer.json')],input=json.dumps(texts),stdout=subprocess.PIPE,text=True,check=True)
actual=json.loads(process.stdout);differences=[]
for i,(text,ids) in enumerate(zip(texts,actual)):
 expected=tok.encode(text,add_special_tokens=False).ids
 if ids!=expected:differences.append({'index':i,'expectedTokens':len(expected),'actualTokens':len(ids),'expectedHead':expected[:15],'actualHead':ids[:15]})
result={'handCalculatedMetricsPassed':True,'goldPreservedForQueries':200,'documentsAndQueriesTokenized':len(texts),'tokenizerDifferences':differences}
(cache/'harness-checks.json').write_text(json.dumps(result,indent=2),encoding='utf8');print(json.dumps({k:v if k!='tokenizerDifferences' else len(v) for k,v in result.items()}),flush=True)
if differences:raise RuntimeError('Tokenizer prototype differs; it must not be used as a shipping tokenizer without repair')
