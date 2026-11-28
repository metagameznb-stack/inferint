"""CPU reranking follow-up; no production profiles or application code changed."""
import os
os.environ['OPENBLAS_NUM_THREADS']='1';os.environ['OMP_NUM_THREADS']='4'
import argparse,hashlib,importlib.util,json,pathlib,shutil,subprocess,time,urllib.request,zipfile
import numpy as np
import pyarrow.parquet as pq
from tokenizers import Tokenizer
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';OUT=ROOT/'docs/benchmarks/embedding-footprint';WORK=CACHE/'rerankers'
spec=importlib.util.spec_from_file_location('embedding_bench',ROOT/'scripts/embedding-benchmark.py');bench=importlib.util.module_from_spec(spec);spec.loader.exec_module(bench)
def sha(p):return bench.hash_file(p)
def encode_pair(tok,q,d):
 a=tok.encode(q,add_special_tokens=False);b=tok.encode(d,add_special_tokens=False);qtr=len(a.ids)>220;dtr=len(b.ids)>220;a.truncate(220);b.truncate(220);pair=tok.post_process(a,b,add_special_tokens=True)
 return {'ids':pair.ids,'types':pair.type_ids},qtr,dtr
def metrics(ranks,ids,questions):
 rows=[]
 for order,q in zip(ranks,questions):
  grades=[q['qrels'].get(ids[int(i)],0) for i in order[:10]];ideal=sorted(q['qrels'].values(),reverse=True)[:10];dcg=sum((2**g-1)/np.log2(i+2) for i,g in enumerate(grades));idcg=sum((2**g-1)/np.log2(i+2) for i,g in enumerate(ideal))
  rows.append({'queryId':q['id'],'ndcg10':float(dcg/idcg),'recall10':sum(g>0 for g in grades)/len(q['qrels']),'top10':[ids[int(i)] for i in order[:10]]})
 return rows
class Backend:
 def __init__(self,name):self.name=name;self.process=None;self.monitor=None
 def start(self):
  self.log=(WORK/self.name/'backend.log').open('w',encoding='utf8');started=time.perf_counter();self.args=['C:/Program Files/nodejs/node.exe',str(ROOT/'scripts/reranker-benchmark-worker.cjs'),str(WORK/self.name/'model.onnx')]
  self.process=subprocess.Popen(self.args,stdout=subprocess.PIPE,stderr=self.log,text=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0));self.monitor=bench.Monitor(self.process.pid);line=self.process.stdout.readline()
  if not line:raise RuntimeError('Reranker failed to start: '+self.name)
  self.ready=json.loads(line);self.port=self.ready['port'];self.startup_ms=(time.perf_counter()-started)*1000
  import psutil
  self.modules=sorted({m.path for m in psutil.Process(self.process.pid).memory_maps() if m.path.lower().endswith(('.dll','.exe','.node'))})
 def score(self,pairs):
  request=urllib.request.Request(f'http://127.0.0.1:{self.port}',json.dumps({'pairs':pairs,'padId':getattr(self,'pad_id',0)}).encode(),headers={'Content-Type':'application/json'})
  with urllib.request.urlopen(request,timeout=180) as response:result=json.load(response)['scores']
  if len(result)!=len(pairs) or not np.isfinite(result).all():raise RuntimeError('Invalid score count or values')
  return result
 def close(self):
  memory=self.monitor.finish() if self.monitor else {}
  if self.process and self.process.poll() is None:
   self.process.terminate()
   try:self.process.wait(timeout=10)
   except subprocess.TimeoutExpired:self.process.kill();self.process.wait()
  if hasattr(self,'log'):self.log.close()
  return memory
def prepare():
 freeze=json.loads((CACHE/'evaluation-freeze.json').read_text());assert sha(CACHE/'evaluation.json')==freeze['evaluationSha256']
 data=json.loads((CACHE/'evaluation.json').read_text());tok=Tokenizer.from_file(str(CACHE/'models/minilm-tokenizer.json'));tok.no_truncation();tok.no_padding();prepared=[]
 for topic in data:
  name=topic['dataset'];base=CACHE/'datasets-hf'/name;corpus={str(r['_id']):r for r in pq.read_table(base/'corpus-00000-of-00001.parquet').to_pylist()};queries={str(r['_id']):r['text'] for r in pq.read_table(base/'queries-00000-of-00001.parquet').to_pylist()};passages=[];window_tokens=[];boundary_changes=0
  for doc_id in topic['docIds']:
   text=((corpus[doc_id].get('title') or '')+'\n'+corpus[doc_id]['text']).strip();encoded=tok.encode(text,add_special_tokens=False)
   for at in range(0,max(1,len(encoded.ids)),188):
    end=min(at+220,len(encoded.ids));span=text[encoded.offsets[at][0]:encoded.offsets[end-1][1]] if end>at else '';passages.append(span);window_tokens.append(encoded.ids[at:end]);boundary_changes+=tok.encode(span,add_special_tokens=False).ids!=encoded.ids[at:end]
    if at+220>=len(encoded.ids):break
  assert len(passages)==len(topic['chunks'])
  assert all(tokens==chunk[1:-1] for tokens,chunk in zip(window_tokens,topic['chunks']))
  saved=np.load(CACHE/'results'/f'bge-q8_0-{name}.npz');similarity=saved['queries']@saved['documents'].T;doc_scores=np.full((40,len(topic['docIds'])),-np.inf,np.float32);best_passage=np.zeros_like(doc_scores,dtype=np.int32)
  for i,doc in enumerate(topic['chunkDocs']):
   changed=similarity[:,i]>doc_scores[:,doc];best_passage[changed,doc]=i;doc_scores[:,doc]=np.maximum(doc_scores[:,doc],similarity[:,i])
  dense=np.argsort(-doc_scores,axis=1,kind='stable');dense_rows=metrics(dense,topic['docIds'],topic['queries']);reference=json.loads((CACHE/'results/bge-q8_0.json').read_text());expected=next(t for t in reference['topics'] if t['dataset']==name)['perQuery'];assert all(a['top10']==b['top10'] for a,b in zip(dense_rows,expected));questions=[]
  for i,q in enumerate(topic['queries']):
   text=queries[q['id']];encoded=tok.encode(text,add_special_tokens=False);assert encoded.ids[:220]==q['tokens']
   if len(encoded.ids)>220:text=text[:encoded.offsets[219][1]]
   candidates=[int(index) for index in dense[i,:40]];spans=[passages[int(best_passage[i,index])] for index in candidates]
   questions.append({'question':q,'text':text,'candidates':candidates,'passages':spans})
  prepared.append({'dataset':name,'docIds':topic['docIds'],'questions':questions,'dense':dense_rows,'passageBoundaryReencodeChanges':boundary_changes});print('PREPARED',name,'boundaryReencodeChanges',boundary_changes,flush=True)
 return prepared,freeze
def run():
 data,freeze=prepare();manifest=json.loads((WORK/'manifest.json').read_text());protocol=sha(OUT/'RERANKER-PROTOCOL.md');base_tokenizer=Tokenizer.from_file(str(CACHE/'models/minilm-tokenizer.json'))
 for candidate in manifest:
  name=candidate['id'];output=WORK/name/'result.json'
  if output.exists():print('EXISTING',name,flush=True);continue
  for asset in candidate['files']:assert sha(CACHE/asset['path'])==asset['sha256']
  tok=Tokenizer.from_file(str(WORK/name/'tokenizer.json'));padding=tok.padding;tok.no_truncation();tok.no_padding();backend=Backend(name);backend.pad_id=padding['pad_id'] if padding else next((tok.token_to_id(token) for token in ['[PAD]','<pad>'] if tok.token_to_id(token) is not None),0)
  try:
   backend.start();public=[('Which planet is known as the Red Planet?','Mars is known as the Red Planet.'),('Which planet is known as the Red Planet?','Pasta can be cooked in boiling water.'),('How do bees make honey?','Bees collect flower nectar and convert it into honey.'),('How do bees make honey?','A database stores rows in tables.')];probes=[]
   for q,d in public:
    pair,_,_=encode_pair(tok,q,d);encoded=tok.encode(q,d);assert pair['ids']==encoded.ids and pair['types']==encoded.type_ids;probes.append(pair)
   one=[backend.score([p])[0] for p in probes];batch=backend.score(probes);permuted=backend.score(list(reversed(probes)))[::-1]
   if not (batch[0]>batch[1] and batch[2]>batch[3]):raise RuntimeError('Public relevance sanity check failed: '+name)
   if max(abs(a-b) for a,b in zip(batch,permuted))>.001:raise RuntimeError('Batch pair order consistency failed')
   setup={'publicScores':batch,'singleVsBatchMaxAbsLogitDifference':max(abs(a-b) for a,b in zip(one,batch)),'permutationMaxAbsDifference':max(abs(a-b) for a,b in zip(batch,permuted)),'pairSpecialAndTypeTokenParity':True,'commonEmbeddingVocabulary':tok.get_vocab()==base_tokenizer.get_vocab(),'padId':backend.pad_id,'jinaSetupCorrectionSha256':sha(OUT/'RERANKER-JINA-SETUP.md') if name=='jina-tiny' else None}
   times=[];topics=[];trunc_q=0;trunc_d=0
   for topic in data:
    ranks=[];query_records=[]
    for item in topic['questions']:
     pairs=[]
     for passage in item['passages']:
      pair,qtr,dtr=encode_pair(tok,item['text'],passage);pairs.append(pair);trunc_q+=qtr;trunc_d+=dtr
     started=time.perf_counter();scores=[]
     for at in range(0,len(pairs),4):scores.extend(backend.score(pairs[at:at+4]))
     elapsed=(time.perf_counter()-started)*1000;times.append(elapsed);order=np.argsort(-np.array(scores),kind='stable');ranks.append([item['candidates'][int(j)] for j in order]);query_records.append({'queryId':item['question']['id'],'candidateIds':[topic['docIds'][i] for i in item['candidates']],'scores':scores,'rerankMs':elapsed})
    rows=metrics(ranks,topic['docIds'],[i['question'] for i in topic['questions']]);topics.append({'dataset':topic['dataset'],'perQuery':rows,'predictions':query_records});print('TOPIC',name,topic['dataset'],'nDCG',round(np.mean([r['ndcg10'] for r in rows])*100,3),flush=True)
   memory=backend.close();record={'candidate':candidate,'evaluationSha256':freeze['evaluationSha256'],'protocolSha256':protocol,'baselineModelSha256':sha(CACHE/'models/bge-q8_0.gguf'),'setup':setup,'threads':4,'batchPairs':4,'topDocuments':40,'passageBoundaryReencodeChanges':{t['dataset']:t['passageBoundaryReencodeChanges'] for t in data},'extraTruncatedQueryPairs':trunc_q,'extraTruncatedPassages':trunc_d,'startupMs':backend.startup_ms,'rerank40LatencyMs':{'p50':float(np.percentile(times,50)),'p95':float(np.percentile(times,95)),'samples':len(times),'values':times},'memory':memory,'loadedModules':backend.modules,'backendReady':backend.ready,'arguments':backend.args,'topics':topics}
   output.write_text(json.dumps(record,indent=2),encoding='utf8');print('DONE',name,record['rerank40LatencyMs']['p50'],memory,flush=True)
  finally:backend.close()
if __name__=='__main__':run()
