"""Reproducible CPU retrieval/footprint benchmark; see frozen PROTOCOL.md."""
import os
os.environ['OPENBLAS_NUM_THREADS']='1';os.environ['OMP_NUM_THREADS']='4';os.environ['MKL_NUM_THREADS']='1'
import argparse,csv,hashlib,http.client,json,math,pathlib,platform,socket,statistics,subprocess,sys,threading,time,urllib.error,urllib.request,zipfile
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';RESULTS=CACHE/'results';RESULTS.mkdir(exist_ok=True)
SEED='inferint-embedding-footprint-v1';DATASETS=['scifact','nfcorpus','fiqa','arguana','scidocs'];THREADS=4
PREFIX='Represent this sentence for searching relevant passages: '
def hash_file(path):
 h=hashlib.sha256()
 with pathlib.Path(path).open('rb') as stream:
  for part in iter(lambda:stream.read(1024**2),b''):h.update(part)
 return h.hexdigest()
def stable(value):return hashlib.sha256((SEED+':'+value).encode()).hexdigest()
def freeze_data():
 import pyarrow.parquet as pq
 from tokenizers import Tokenizer
 tok=Tokenizer.from_file(str(CACHE/'models/minilm-tokenizer.json'));bge=Tokenizer.from_file(str(CACHE/'models/bge-tokenizer.json'));tok.no_truncation();tok.no_padding();bge.no_truncation();bge.no_padding()
 if tok.get_vocab()!=bge.get_vocab():raise RuntimeError('A common vocabulary was not established')
 evaluation=[];selection=[]
 for dataset in DATASETS:
  base=CACHE/'datasets-hf'/dataset;corpus={str(row['_id']):row for row in pq.read_table(base/'corpus-00000-of-00001.parquet').to_pylist()};queries={str(row['_id']):row['text'] for row in pq.read_table(base/'queries-00000-of-00001.parquet').to_pylist()};qrels={}
  with (base/'test.tsv').open(encoding='utf8') as stream:
   for row in csv.DictReader(stream,delimiter='\t'):
    if int(row['score'])>0:qrels.setdefault(row['query-id'],{})[row['corpus-id']]=int(row['score'])
  selected=sorted([qid for qid in qrels if qid in queries],key=lambda qid:stable(dataset+':query:'+qid))[:40];positives={doc for qid in selected for doc in qrels[qid]}
  if not positives<=corpus.keys():raise RuntimeError('Missing positive document')
  negatives=sorted(corpus.keys()-positives,key=lambda doc:stable(dataset+':distractor:'+doc))[:500];docs=sorted(positives|set(negatives));chunks=[];chunk_docs=[];document_windows={}
  for doc_index,doc in enumerate(docs):
   body=((corpus[doc].get('title') or '')+'\n'+corpus[doc]['text']).strip();tokens=tok.encode(body,add_special_tokens=False).ids;windows=0
   for at in range(0,max(1,len(tokens)),188):
    segment=tokens[at:at+220];chunks.append([101]+segment+[102]);chunk_docs.append(doc_index);windows+=1
    if at+220>=len(tokens):break
   document_windows[doc]=windows
  questions=[];truncated=0
  for qid in selected:
   tokens=tok.encode(queries[qid],add_special_tokens=False).ids;truncated+=len(tokens)>220;questions.append({'id':qid,'tokens':tokens[:220],'originalTokens':len(tokens),'qrels':qrels[qid]})
  evaluation.append({'dataset':dataset,'docIds':docs,'chunks':chunks,'chunkDocs':chunk_docs,'queries':questions});selection.append({'dataset':dataset,'queryIds':selected,'documentIds':docs,'positiveDocuments':len(positives),'distractorDocuments':len(negatives),'documentCount':len(docs),'passageCount':len(chunks),'queryCount':len(questions),'truncatedQueries':truncated,'qrels':{qid:qrels[qid] for qid in selected},'documentWindows':document_windows})
  print('FROZEN',dataset,'documents',len(docs),'passages',len(chunks),'queries',len(questions),'queryTruncations',truncated,flush=True)
 (CACHE/'evaluation.json').write_text(json.dumps(evaluation,separators=(',',':')),encoding='utf8');(CACHE/'evaluation-selection.json').write_text(json.dumps(selection,indent=2),encoding='utf8')
 (CACHE/'evaluation-freeze.json').write_text(json.dumps({'seed':SEED,'evaluationSha256':hash_file(CACHE/'evaluation.json'),'selectionSha256':hash_file(CACHE/'evaluation-selection.json'),'protocolSha256':hash_file(ROOT/'docs/benchmarks/embedding-footprint/PROTOCOL.md'),'tokenizerSha256':hash_file(CACHE/'models/minilm-tokenizer.json'),'vocabularyEqual':True,'contentTokens':220,'overlapTokens':32,'queries':200},indent=2),encoding='utf8')
def quantize_onnx():
 import onnxruntime as ort,onnx
 from onnxruntime.quantization import quantize_dynamic,QuantType
 target=CACHE/'models/bge-int8.onnx'
 if not target.exists():quantize_dynamic(str(CACHE/'models/bge-f32.onnx'),str(target),weight_type=QuantType.QUInt8,per_channel=False,reduce_range=False)
 record={'runtime':ort.__version__,'onnx':onnx.__version__,'sourceSha256':hash_file(CACHE/'models/bge-f32.onnx'),'resultSha256':hash_file(target),'recipe':{'method':'quantize_dynamic','weight_type':'QUInt8','per_channel':False,'reduce_range':False},'bytes':target.stat().st_size}
 (CACHE/'onnx-quantization.json').write_text(json.dumps(record,indent=2),encoding='utf8');print('ONNX_QUANT',json.dumps(record),flush=True)
def variants():
 result=[]
 for family in ['bge','minilm']:
  for precision in ['f16','q8_0','q4_k_m','iq4_xs']:result.append({'id':family+'-'+precision,'family':family,'precision':precision,'backend':'gguf','path':str(CACHE/'models'/f'{family}-{precision}.gguf'),'pooling':'cls' if family=='bge' else 'mean'})
  for precision in ['f32','int8']:result.append({'id':family+'-onnx-'+precision,'family':family,'precision':precision,'backend':'onnx','path':str(CACHE/'models'/f'{family}-{precision}.onnx'),'pooling':'cls' if family=='bge' else 'mean'})
 return result
class Monitor:
 def __init__(self,pid):self.pid=pid;self.peak_rss=0;self.peak_private=0;self.stop=threading.Event();self.thread=threading.Thread(target=self.run,daemon=True);self.thread.start()
 def run(self):
  import psutil
  process=psutil.Process(self.pid)
  while not self.stop.is_set():
   try:
    memory=process.memory_info();self.peak_rss=max(self.peak_rss,memory.rss);self.peak_private=max(self.peak_private,getattr(memory,'private',0))
   except psutil.Error:pass
   self.stop.wait(.02)
 def finish(self):self.stop.set();self.thread.join();return {'peakWorkingSetBytes':self.peak_rss,'peakPrivateBytes':self.peak_private,'samplingMs':20}
class Backend:
 def __init__(self,variant):self.variant=variant;self.process=None;self.log=None;self.monitor=None;self.modules=[]
 def start(self):
  variant=self.variant;start=time.perf_counter();self.log=(RESULTS/(variant['id']+'.backend.log')).open('w',encoding='utf8')
  if variant['backend']=='gguf':
   with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
   args=[str(pathlib.Path(os.environ.get('INFERINT_BENCH_LLAMA_DIR',str(CACHE/'llama-cpu-min')))/'llama-server.exe'),'-m',variant['path'],'--host','127.0.0.1','--port',str(port),'--alias','inferint-embedding-benchmark','--embedding','--pooling',variant['pooling'],'--parallel','1','--ctx-size','512','--batch-size','512','--ubatch-size','512','--threads',str(THREADS),'--threads-batch',str(THREADS),'--n-gpu-layers','0','--no-warmup']
   if variant['precision']=='iq4_xs':args+=['--override-kv','tokenizer.ggml.token_type_count=int:2']
   self.process=subprocess.Popen(args,stdout=self.log,stderr=self.log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0));self.monitor=Monitor(self.process.pid);self.port=port
   for _ in range(1200):
    if self.process.poll() is not None:raise RuntimeError('GGUF backend exited; inspect '+str(self.log.name))
    try:
     with urllib.request.urlopen(f'http://127.0.0.1:{port}/health',timeout=.5) as response:
      if response.status==200:break
    except (OSError,urllib.error.URLError):time.sleep(.05)
   else:raise RuntimeError('Backend startup timed out')
  else:
   args=['C:/Program Files/nodejs/node.exe',str(ROOT/'scripts/embedding-benchmark-ort-worker.cjs'),variant['path'],variant['pooling'],str(THREADS)];self.process=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=self.log,text=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0));self.monitor=Monitor(self.process.pid);line=self.process.stdout.readline()
   if not line:raise RuntimeError('ONNX backend exited; inspect '+str(self.log.name))
   ready=json.loads(line);self.port=ready['port'];self.metadata=ready
  self.startup_ms=(time.perf_counter()-start)*1000
  import psutil
  self.modules=sorted({entry.path for entry in psutil.Process(self.process.pid).memory_maps() if entry.path.lower().endswith(('.dll','.node','.exe'))})
  self.args=args;return self
 def embed(self,inputs):
  body=json.dumps({'model':'inferint-embedding-benchmark','input':inputs,'encoding_format':'float'}).encode();request=urllib.request.Request(f'http://127.0.0.1:{self.port}/v1/embeddings',body,headers={'Content-Type':'application/json'})
  try:
   with urllib.request.urlopen(request,timeout=180) as response:result=json.load(response)
  except urllib.error.HTTPError as error:raise RuntimeError(str(error)+' '+error.read().decode()[:600]) from error
  rows=sorted(result['data'],key=lambda row:row['index']);matrix=np.asarray([row['embedding'] for row in rows],dtype=np.float32)
  if matrix.shape!=(len(inputs),384) or not np.isfinite(matrix).all():raise RuntimeError('Invalid embedding shape or values '+str(matrix.shape))
  lengths=np.linalg.norm(matrix,axis=1,keepdims=True)
  if np.any(lengths<1e-8):raise RuntimeError('Invalid embedding norm')
  return matrix/lengths
 def close(self):
  memory=self.monitor.finish() if self.monitor else {}
  if self.process and self.process.poll() is None:
   self.process.terminate()
   try:self.process.wait(timeout=10)
   except subprocess.TimeoutExpired:self.process.kill();self.process.wait()
  if self.log:self.log.close()
  return memory
def encode_all(backend,inputs,batch=4):
 order=sorted(range(len(inputs)),key=lambda i:len(inputs[i]));matrix=np.zeros((len(inputs),384),np.float32);start=time.perf_counter()
 for at in range(0,len(order),batch):
  indices=order[at:at+batch];matrix[indices]=backend.embed([inputs[i] for i in indices])
 return matrix,time.perf_counter()-start
def metrics(query_vectors,doc_vectors,chunk_docs,doc_ids,questions):
 scores=query_vectors@doc_vectors.T;doc_scores=np.full((len(questions),len(doc_ids)),-np.inf,np.float32)
 for i,doc_index in enumerate(chunk_docs):doc_scores[:,doc_index]=np.maximum(doc_scores[:,doc_index],scores[:,i])
 result=[]
 for row,question in zip(doc_scores,questions):
  order=np.argsort(-row,kind='stable')[:10];rels=question['qrels'];relevances=[rels.get(doc_ids[index],0) for index in order];discounts=np.log2(np.arange(2,12));dcg=sum((2**grade-1)/discounts[i] for i,grade in enumerate(relevances));ideal=sorted(rels.values(),reverse=True)[:10];idcg=sum((2**grade-1)/discounts[i] for i,grade in enumerate(ideal));hits=sum(grade>0 for grade in relevances);mrr=next((1/(i+1) for i,grade in enumerate(relevances) if grade>0),0)
  result.append({'queryId':question['id'],'ndcg10':dcg/idcg if idcg else 0,'recall10':hits/len(rels),'mrr10':mrr,'hit10':int(hits>0),'top10':[doc_ids[index] for index in order]})
 return result
def run(selected=None,pilot=False):
 from tokenizers import Tokenizer
 freeze=json.loads((CACHE/'evaluation-freeze.json').read_text());assert hash_file(CACHE/'evaluation.json')==freeze['evaluationSha256'];assert hash_file(ROOT/'docs/benchmarks/embedding-footprint/PROTOCOL.md')==freeze['protocolSha256']
 data=json.loads((CACHE/'evaluation.json').read_text());tok=Tokenizer.from_file(str(CACHE/'models/minilm-tokenizer.json'));tok.no_truncation();tok.no_padding();prefix=tok.encode(PREFIX,add_special_tokens=False).ids
 for variant in sorted(variants(),key=lambda v:stable('run:'+v['id'])):
  if selected and variant['id'] not in selected:continue
  output=RESULTS/(variant['id']+('.pilot.json' if pilot else '.json'))
  if output.exists() and not pilot:print('EXISTING',variant['id'],flush=True);continue
  backend=Backend(variant)
  try:
   backend.start();probe=[101]+tok.encode('A public benchmark warm-up sentence.',add_special_tokens=False).ids+[102]
   for _ in range(3):backend.embed([probe])
   print('START',variant['id'],'startupMs',round(backend.startup_ms,1),flush=True);results=[];latencies=[];total_passages=0;encode_seconds=0
   for topic in data[:1] if pilot else data:
    chunks=topic['chunks'][:32] if pilot else topic['chunks'];passages,seconds=encode_all(backend,chunks);questions=(topic['queries'][:5] if pilot else topic['queries']);queries=[[101]+(prefix if variant['family']=='bge' else [])+q['tokens']+[102] for q in questions];q_vectors=[]
    for tokens in queries:
     start=time.perf_counter();q_vectors.append(backend.embed([tokens])[0]);latencies.append((time.perf_counter()-start)*1000)
    query_vectors=np.asarray(q_vectors,np.float32);total_passages+=len(chunks);encode_seconds+=seconds
    if not pilot:
     rows=metrics(query_vectors,passages,topic['chunkDocs'],topic['docIds'],questions);means={key:float(np.mean([row[key] for row in rows])) for key in ['ndcg10','recall10','mrr10','hit10']};results.append({'dataset':topic['dataset'],'documents':len(topic['docIds']),'passages':len(chunks),'queries':len(questions),'encodingSeconds':seconds,'passagesPerSecond':len(chunks)/seconds,'metrics':means,'perQuery':rows});np.savez_compressed(RESULTS/(variant['id']+'-'+topic['dataset']+'.npz'),documents=passages,queries=query_vectors)
     print('TOPIC',variant['id'],topic['dataset'],'ndcg10',round(means['ndcg10'],4),'passagesPerSecond',round(len(chunks)/seconds,1),flush=True)
   memory=backend.close();record={'variant':variant,'modelBytes':pathlib.Path(variant['path']).stat().st_size,'modelSha256':hash_file(variant['path']),'startupMs':backend.startup_ms,'queryLatencyMs':{'p50':float(np.percentile(latencies,50)),'p95':float(np.percentile(latencies,95)),'samples':len(latencies),'values':latencies},'passages':total_passages,'encodingSeconds':encode_seconds,'passagesPerSecond':total_passages/encode_seconds,'memory':memory,'loadedModules':backend.modules,'arguments':backend.args,'topics':results,'evaluationSha256':freeze['evaluationSha256'],'protocolSha256':freeze['protocolSha256'],'threads':THREADS,'gpu':False,'pilot':pilot}
   if results:record['macroMetrics']={key:float(np.mean([topic['metrics'][key] for topic in results])) for key in ['ndcg10','recall10','mrr10','hit10']}
   output.write_text(json.dumps(record,indent=2),encoding='utf8');print('DONE',variant['id'],record.get('macroMetrics'),memory,flush=True)
  finally:backend.close()
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('action',choices=['freeze','quantize-onnx','run','pilot']);parser.add_argument('--variants',nargs='*');args=parser.parse_args()
 if args.action=='freeze':freeze_data()
 elif args.action=='quantize-onnx':quantize_onnx()
 else:run(args.variants,args.action=='pilot')
