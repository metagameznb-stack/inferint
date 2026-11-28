"""Fixed, exploratory document-level fusion using cached benchmark vectors."""
import os
os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['OMP_NUM_THREADS']='1'
import hashlib,json,math,pathlib,re,sqlite3
import numpy as np
import pyarrow.parquet as pq
from tokenizers import Tokenizer
ROOT=pathlib.Path(__file__).resolve().parents[1]
CACHE=ROOT/'.cache/embedding-benchmark'
OUT=ROOT/'docs/benchmarks/embedding-footprint'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def score(order,ids,questions):
 rows=[]
 for indices,q in zip(order,questions):
  rels=q['qrels'];grades=[rels.get(ids[int(i)],0) for i in indices[:10]]
  dcg=sum((2**g-1)/math.log2(i+2) for i,g in enumerate(grades))
  ideal=sum((2**g-1)/math.log2(i+2) for i,g in enumerate(sorted(rels.values(),reverse=True)[:10]))
  rows.append({'queryId':q['id'],'ndcg10':dcg/ideal,'recall10':sum(g>0 for g in grades)/len(rels),'top10':[ids[int(i)] for i in indices[:10]]})
 return rows
def main():
 freeze=json.loads((CACHE/'evaluation-freeze.json').read_text())
 assert sha(CACHE/'evaluation.json')==freeze['evaluationSha256']
 protocol_hash=sha(OUT/'HYBRID-PROTOCOL.md')
 data=json.loads((CACHE/'evaluation.json').read_text())
 tok=Tokenizer.from_file(str(CACHE/'models/minilm-tokenizer.json'));tok.no_truncation();tok.no_padding()
 results={name:[] for name in ['bm25','bge-iq4_xs:dense','bge-iq4_xs:hybrid','bge-q8_0:dense','bge-q8_0:hybrid']}
 for topic in data:
  dataset=topic['dataset'];ids=topic['docIds'];questions=topic['queries'];base=CACHE/'datasets-hf'/dataset
  corpus={str(row['_id']):row for row in pq.read_table(base/'corpus-00000-of-00001.parquet').to_pylist()}
  queries={str(row['_id']):row['text'] for row in pq.read_table(base/'queries-00000-of-00001.parquet').to_pylist()}
  db=sqlite3.connect(':memory:');db.execute("CREATE VIRTUAL TABLE docs USING fts5(title,text,tokenize='unicode61')")
  for i,doc_id in enumerate(ids):db.execute('INSERT INTO docs(rowid,title,text) VALUES(?,?,?)',(i+1,corpus[doc_id].get('title') or '',corpus[doc_id]['text']))
  lexical=[]
  for q in questions:
   text=queries[q['id']];encoded=tok.encode(text,add_special_tokens=False)
   assert encoded.ids[:220]==q['tokens']
   if len(encoded.ids)>220:text=text[:encoded.offsets[219][1]]
   terms=list(dict.fromkeys(re.findall(r'\w+',text)))[:20]
   expression=' OR '.join('"'+term+'"' for term in terms)
   lexical.append([r[0]-1 for r in db.execute('SELECT rowid FROM docs WHERE docs MATCH ? ORDER BY bm25(docs),rowid LIMIT 40',(expression,))] if expression else [])
  db.close();results['bm25'].append({'dataset':dataset,'perQuery':score(lexical,ids,questions)})
  for candidate in ['bge-iq4_xs','bge-q8_0']:
   saved=np.load(CACHE/'results'/f'{candidate}-{dataset}.npz')
   similarity=saved['queries']@saved['documents'].T
   doc_scores=np.full((40,len(ids)),-np.inf,np.float32)
   for i,doc in enumerate(topic['chunkDocs']):doc_scores[:,doc]=np.maximum(doc_scores[:,doc],similarity[:,i])
   dense=np.argsort(-doc_scores,axis=1,kind='stable')
   dense_rows=score(dense,ids,questions)
   original=json.loads((CACHE/'results'/f'{candidate}.json').read_text())
   old=next(t for t in original['topics'] if t['dataset']==dataset)['perQuery']
   assert all(a['top10']==b['top10'] and abs(a['ndcg10']-b['ndcg10'])<1e-12 for a,b in zip(dense_rows,old))
   hybrid=[]
   for semantic,keyword in zip(dense,lexical):
    scores={}
    for branch in [semantic[:40],keyword]:
     for rank,index in enumerate(branch,1):scores[int(index)]=scores.get(int(index),0)+1/(60+rank)
    hybrid.append(sorted(scores,key=lambda i:(-scores[i],ids[i])))
   results[candidate+':dense'].append({'dataset':dataset,'perQuery':dense_rows})
   results[candidate+':hybrid'].append({'dataset':dataset,'perQuery':score(hybrid,ids,questions)})
  print('DONE',dataset,flush=True)
 rng=np.random.default_rng(20261117);indices=rng.integers(0,40,size=(5000,5,40));summary={}
 def array(topics,key):return np.array([[q[key] for q in t['perQuery']] for t in topics])
 for name,topics in results.items():
  quality=array(topics,'ndcg10');row={'ndcg10':float(quality.mean())*100,'recall10':float(array(topics,'recall10').mean())*100,'perDataset':{t['dataset']:float(np.mean([q['ndcg10'] for q in t['perQuery']]))*100 for t in topics}}
  if name.endswith(':hybrid'):
   delta=quality-array(results[name.replace(':hybrid',':dense')],'ndcg10');boots=delta[np.arange(5)[None,:,None],indices].mean(axis=(1,2))*100
   row.update(deltaDensePoints=float(delta.mean())*100,deltaDense95=[float(v) for v in np.percentile(boots,[2.5,97.5])])
  summary[name]=row
 output={'scope':'Exploratory follow-up on an already observed reduced-corpus test set; document-level recipe, not production path or independent confirmation','evaluationSha256':freeze['evaluationSha256'],'followUpProtocolSha256':protocol_hash,'scriptSha256':sha(pathlib.Path(__file__)),'modelWeightBytesAdded':0,'queries':200,'summary':summary,'perQuery':results}
 (OUT/'hybrid-results.json').write_text(json.dumps(output,indent=2),encoding='utf8')
 lines=['# Exploratory hybrid quality check','','Reuses the previous 200 test queries. This is not an independent confirmation or a measurement of the production excerpt-fusion path. See [the fixed recipe](HYBRID-PROTOCOL.md).','','| Recipe | nDCG@10 | Recall@10 | Gain vs own dense baseline | Paired 95% interval |','|---|---:|---:|---:|---|']
 for name,row in summary.items():
  delta=f"{row['deltaDensePoints']:+.2f}" if 'deltaDensePoints' in row else '—';ci=' / '.join(f'{v:+.2f}' for v in row['deltaDense95']) if 'deltaDense95' in row else '—'
  lines.append(f"| {name} | {row['ndcg10']:.2f} | {row['recall10']:.2f} | {delta} | {ci} |")
 lines+=['','No additional model weights are used. This does not measure total application RAM, latency, answer grounding or shipping footprint. The app already has hybrid retrieval with different candidate/span handling; do not describe this experiment as a new implemented app feature.','','[Complete per-query results](hybrid-results.json).']
 (OUT/'HYBRID-RESULTS.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
 print(json.dumps(summary,indent=2),flush=True)
if __name__=='__main__':main()
