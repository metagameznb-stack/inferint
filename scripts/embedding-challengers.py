"""Expanded, frozen CPU embedding artifact comparison; see protocol."""
import os
os.environ['OPENBLAS_NUM_THREADS']='1';os.environ['OMP_NUM_THREADS']='4'
import argparse,hashlib,importlib.util,json,pathlib,socket,subprocess,time,urllib.error,urllib.request
import numpy as np
import pyarrow.parquet as pq
from tokenizers import Tokenizer
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';WORK=CACHE/'challengers';OUT=ROOT/'docs/benchmarks/embedding-footprint'
spec=importlib.util.spec_from_file_location('bench',ROOT/'scripts/embedding-benchmark.py');bench=importlib.util.module_from_spec(spec);spec.loader.exec_module(bench)
def sha(p):return bench.hash_file(p)
def read(p):return json.loads(p.read_text(encoding='utf8'))
def write(p,v):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(v,separators=(',',':')),encoding='utf8')
def variants():
 return [
 {'id':'bge-q8','backend':'gguf','model':str(CACHE/'models/bge-q8_0.gguf'),'tokenizer':str(CACHE/'models/minilm-tokenizer.json'),'dimension':384,'pooling':'cls','prefix':bench.PREFIX,'padId':0,'capacity':512},
 {'id':'leaf-int8','backend':'onnx','model':str(WORK/'leaf/onnx/model_quantized.onnx'),'tokenizer':str(WORK/'leaf/tokenizer.json'),'dimension':768,'pooling':'exported','prefix':read(WORK/'leaf/config_sentence_transformers.json')['prompts']['query'],'padId':0,'capacity':512,'mrl384':True},
 {'id':'granite-int8','backend':'onnx','model':str(WORK/'granite/onnx/model_quantized.onnx'),'tokenizer':str(WORK/'granite/tokenizer.json'),'dimension':384,'pooling':'exported','prefix':'','padId':50283,'capacity':8192},
 {'id':'qwen-q8','backend':'gguf','model':str(WORK/'qwen/Qwen3-Embedding-0.6B-Q8_0.gguf'),'tokenizer':str(WORK/'qwen-tokenizer/tokenizer.json'),'dimension':1024,'pooling':'last','prefix':read(WORK/'qwen-tokenizer/config_sentence_transformers.json')['prompts']['query'],'padId':151643,'capacity':2048,'mrl384':True}]
def tokenizer(v):
 tok=Tokenizer.from_file(v['tokenizer']);tok.no_truncation();tok.no_padding();return tok
def native_variant():return {**next(v for v in variants() if v['id']=='granite-int8'),'id':'granite-q8-gguf','backend':'gguf','pooling':'cls','model':str(WORK/'granite-native/granite-embedding-small-english-r2.Q8_0.gguf'),'inputId':'granite-int8'}
def freeze():
 old=read(CACHE/'evaluation-freeze.json');assert sha(CACHE/'evaluation.json')==old['evaluationSha256'];data=read(CACHE/'evaluation.json');base=Tokenizer.from_file(str(CACHE/'models/minilm-tokenizer.json'));base.no_truncation();base.no_padding();raw=[]
 for topic in data:
  name=topic['dataset'];folder=CACHE/'datasets-hf'/name;corpus={str(r['_id']):r for r in pq.read_table(folder/'corpus-00000-of-00001.parquet').to_pylist()};queries={str(r['_id']):r['text'] for r in pq.read_table(folder/'queries-00000-of-00001.parquet').to_pylist()};passages=[];window_tokens=[];boundary_changes=0
  for doc_id in topic['docIds']:
   text=((corpus[doc_id].get('title') or '')+'\n'+corpus[doc_id]['text']).strip();encoded=base.encode(text,add_special_tokens=False)
   for at in range(0,max(1,len(encoded.ids)),188):
    end=min(at+220,len(encoded.ids));span=text[encoded.offsets[at][0]:encoded.offsets[end-1][1]] if end>at else '';passages.append(span);window_tokens.append(encoded.ids[at:end]);boundary_changes+=base.encode(span,add_special_tokens=False).ids!=encoded.ids[at:end]
    if at+220>=len(encoded.ids):break
  assert len(passages)==len(topic['chunks']) and all(ids==chunk[1:-1] for ids,chunk in zip(window_tokens,topic['chunks']))
  qs=[]
  for q in topic['queries']:
   text=queries[q['id']];encoded=base.encode(text,add_special_tokens=False);assert encoded.ids[:220]==q['tokens']
   if len(encoded.ids)>220:text=text[:encoded.offsets[219][1]]
   qs.append({'id':q['id'],'text':text,'qrels':q['qrels']})
  raw.append({'dataset':name,'docIds':topic['docIds'],'chunkDocs':topic['chunkDocs'],'passages':passages,'queries':qs,'boundaryReencodeChanges':boundary_changes})
 write(WORK/'raw-spans.json',raw);inputs={}
 for v in variants():
  tok=tokenizer(v);topics=[];lengths=[];source_tok=Tokenizer.from_file(str(WORK/'granite-source/tokenizer.json')) if v['id']=='granite-int8' else None
  if source_tok:source_tok.no_truncation();source_tok.no_padding();assert source_tok.get_vocab()==tok.get_vocab()
  for t in raw:
   docs=[tok.encode(text,add_special_tokens=True).ids for text in t['passages']];qs=[tok.encode(v['prefix']+q['text'],add_special_tokens=True).ids for q in t['queries']]
   if source_tok:assert docs==[source_tok.encode(text,add_special_tokens=True).ids for text in t['passages']] and qs==[source_tok.encode(q['text'],add_special_tokens=True).ids for q in t['queries']]
   lengths.extend(map(len,docs+qs));topics.append({'dataset':t['dataset'],'documents':docs,'queries':qs})
  assert max(lengths)<=v['capacity'];path=WORK/(v['id']+'-inputs.json');write(path,topics);inputs[v['id']]={'sha256':sha(path),'maxTokens':max(lengths),'documentPassages':sum(len(t['documents']) for t in topics),'queries':sum(len(t['queries']) for t in topics),'tokenizerSha256':sha(pathlib.Path(v['tokenizer']))}
  print('FROZEN',v['id'],inputs[v['id']],flush=True)
 write(WORK/'freeze.json',{'originalEvaluationSha256':old['evaluationSha256'],'rawSpansSha256':sha(WORK/'raw-spans.json'),'protocolSha256':sha(OUT/'CHALLENGERS-PROTOCOL.md'),'assetManifestSha256':sha(WORK/'asset-manifest.json'),'inputs':inputs})
class Backend:
 def __init__(self,v):self.v=v;self.process=None;self.monitor=None;self.log=None
 def call(self,path,body):
  request=urllib.request.Request(f'http://127.0.0.1:{self.port}'+path,json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'})
  try:
   with urllib.request.urlopen(request,timeout=240) as response:return json.load(response)
  except urllib.error.HTTPError as error:raise RuntimeError(str(error)+' '+error.read().decode()[:500]) from error
 def start(self):
  v=self.v;self.log=(WORK/(v['id']+'.backend.log')).open('w',encoding='utf8');started=time.perf_counter()
  if v['backend']=='gguf':
   with socket.socket() as sock:sock.bind(('127.0.0.1',0));self.port=sock.getsockname()[1]
   runtime=pathlib.Path('E:/agent/llama.cpp/b11960-cuda13.4') if v.get('qualityGpu') else CACHE/'llama-cpu-min'
   self.args=[str(runtime/'llama-server.exe'),'-m',v['model'],'--host','127.0.0.1','--port',str(self.port),'--alias','inferint-embedding-benchmark','--embedding','--pooling',v['pooling'],'--parallel','1','--ctx-size','2048','--batch-size','2048','--ubatch-size','2048','--threads','4','--threads-batch','4','--n-gpu-layers','99' if v.get('qualityGpu') else '0','--no-warmup'];self.process=subprocess.Popen(self.args,stdout=self.log,stderr=self.log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0));self.monitor=bench.Monitor(self.process.pid)
   for _ in range(1200):
    if self.process.poll() is not None:raise RuntimeError('Backend exited: '+v['id'])
    try:self.call('/health',None);break
    except (OSError,urllib.error.URLError):time.sleep(.05)
    except RuntimeError as error:
     if 'HTTP Error 503:' not in str(error):raise
     time.sleep(.05)
   else:raise RuntimeError('Backend startup timed out')
  else:
   self.args=['C:/Program Files/nodejs/node.exe',str(ROOT/'scripts/embedding-challengers-worker.cjs'),v['model']];self.process=subprocess.Popen(self.args,stdout=subprocess.PIPE,stderr=self.log,text=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0));self.monitor=bench.Monitor(self.process.pid);line=self.process.stdout.readline()
   if not line:raise RuntimeError('ONNX backend exited: '+v['id'])
   self.ready=json.loads(line);self.port=self.ready['port']
  self.startup_ms=(time.perf_counter()-started)*1000
  import psutil
  self.modules=sorted({m.path for m in psutil.Process(self.process.pid).memory_maps() if m.path.lower().endswith(('.exe','.dll','.node'))})
 def embed(self,inputs):
  result=self.call('/v1/embeddings',{'model':'inferint-embedding-benchmark','input':inputs,'encoding_format':'float','padId':self.v['padId']});rows=sorted(result['data'],key=lambda r:r['index']);matrix=np.asarray([r['embedding'] for r in rows],np.float32)
  assert matrix.shape==(len(inputs),self.v['dimension']) and np.isfinite(matrix).all();lengths=np.linalg.norm(matrix,axis=1,keepdims=True);assert np.all(lengths>1e-8);return matrix/lengths
 def close(self):
  memory=self.monitor.finish() if self.monitor else {}
  if self.process and self.process.poll() is None:
   self.process.terminate()
   try:self.process.wait(timeout=10)
   except subprocess.TimeoutExpired:self.process.kill();self.process.wait()
  if self.log:self.log.close()
  return memory
def setup(native=False):
 probes=['What is the capital of China?','Explain gravity','The capital of China is Beijing.','Gravity is a force that attracts two bodies towards each other. It gives weight to physical objects and is responsible for the movement of planets around the sun.','A public setup probe about encrypted project memory.','The deadline was moved to Friday.','Python dictionaries map keys to values.','Scientific experiments require reproducible evidence.'];records={}
 for v in ([native_variant()] if native else variants()):
  tok=tokenizer(v);texts=[v['prefix']+p if i<2 else p for i,p in enumerate(probes)];inputs=[tok.encode(p,add_special_tokens=True).ids for p in texts];b=Backend(v)
  try:
   b.start()
   if v['backend']=='gguf':assert all(b.call('/tokenize',{'content':text,'add_special':True,'parse_special':False})['tokens']==ids for text,ids in zip(texts,inputs))
   matrix=np.concatenate([b.embed(inputs[i:i+4]) for i in range(0,8,4)]);single=np.concatenate([b.embed([ids]) for ids in inputs[:4]]);assert matrix[0]@matrix[2]>matrix[0]@matrix[3] and matrix[1]@matrix[3]>matrix[1]@matrix[2];record={'dimension':v['dimension'],'nativeTokenizerParity':v['backend']=='gguf','publicPairCosines':(matrix[:2]@matrix[2:4].T).tolist(),'singleVsBatchMinCosine':float(np.min(np.sum(single*matrix[:4],axis=1))),'modules':b.modules};assert record['singleVsBatchMinCosine']>.98
   if v['id']=='qwen-q8':
    expected=np.array([[.764556825,.141425088],[.135497361,.599954963]]);record['publisherExampleMaxAbsCosineError']=float(np.max(np.abs(matrix[:2]@matrix[2:4].T-expected)));assert record['publisherExampleMaxAbsCosineError']<.06
  finally:b.close()
  if v['backend']=='onnx' or native:
   source=next(x for x in variants() if x['id']=='granite-int8') if native else v
   ref={**source,'id':v['id']+'-reference','model':source['model'].replace('model_quantized.onnx','model.onnx')};b=Backend(ref)
   try:b.start();reference=np.concatenate([b.embed(inputs[i:i+4]) for i in range(0,8,4)]);cosines=np.sum(reference*matrix,axis=1);record['nativeQ8VsFP32' if native else 'int8VsFP32']={'minCosine':float(cosines.min()),'meanCosine':float(cosines.mean())};assert cosines.min()>(.99 if native else .98)
   finally:b.close()
  records[v['id']]=record;print('SETUP',v['id'],record,flush=True)
 write(WORK/('granite-native-setup.json' if native else 'setup.json'),records)
def cpu_probe(v,prepared):
 cpu=Backend({**v,'id':v['id']+'-cpu-probe','qualityGpu':False});inputs=[ids for t in prepared for ids in t['documents']];order=sorted(range(len(inputs)),key=lambda i:len(inputs[i]));selected=[order[int(i)] for i in np.linspace(0,len(order)-1,128,dtype=np.int32)];saved=[np.load(WORK/(v['id']+'-'+t['dataset']+'.npz')) for t in prepared];gpu_docs=np.concatenate([a['documents'] for a in saved]);gpu_queries=np.concatenate([a['queries'] for a in saved]);latencies=[];query_vectors=[];passage_vectors=[]
 try:
  cpu.start()
  for _ in range(3):cpu.embed([inputs[selected[0]]])
  started=time.perf_counter()
  for at in range(0,len(selected),4):passage_vectors.extend(cpu.embed([inputs[i] for i in selected[at:at+4]]))
  seconds=time.perf_counter()-started
  for t in prepared:
   for ids in t['queries']:
    started=time.perf_counter();query_vectors.append(cpu.embed([ids])[0]);latencies.append((time.perf_counter()-started)*1000)
  comparisons=np.concatenate([np.sum(np.asarray(passage_vectors)*gpu_docs[selected],axis=1),np.sum(np.asarray(query_vectors)*gpu_queries,axis=1)]);assert comparisons.min()>.995
  return {'queryLatencyMs':{'p50':float(np.percentile(latencies,50)),'p95':float(np.percentile(latencies,95)),'samples':200,'values':latencies},'samplePassages':128,'sampleIndices':selected,'sampleEncodingSeconds':seconds,'passagesPerSecond':128/seconds,'startupMs':cpu.startup_ms,'cpuGpuParity':{'vectors':len(comparisons),'minCosine':float(comparisons.min()),'meanCosine':float(comparisons.mean())},'memory':cpu.close(),'loadedModules':cpu.modules,'arguments':cpu.args}
 finally:cpu.close()
def run(reference=False,native=False):
 freeze=read(WORK/'freeze.json');assert sha(OUT/'CHALLENGERS-PROTOCOL.md')==freeze['protocolSha256'] and sha(WORK/'raw-spans.json')==freeze['rawSpansSha256'];data=read(WORK/'raw-spans.json');assert set(read(WORK/'setup.json'))=={v['id'] for v in variants()}
 planned=variants()
 if reference:planned=[{**v,'id':v['id'].replace('int8','fp32'),'model':v['model'].replace('model_quantized.onnx','model.onnx')} for v in planned if v['backend']=='onnx']
 if native:planned=[native_variant()];assert read(WORK/'granite-native-setup.json')['granite-q8-gguf']['nativeTokenizerParity']
 for v in sorted(planned,key=lambda x:bench.stable('challenger:'+x['id'])):
  output=WORK/(v['id']+'-result.json')
  if output.exists():print('EXISTING',v['id'],flush=True);continue
  if v['id']=='qwen-q8':v={**v,'qualityGpu':True}
  input_id=v.get('inputId',v['id'].replace('fp32','int8'));path=WORK/(input_id+'-inputs.json');assert sha(path)==freeze['inputs'][input_id]['sha256'];prepared=read(path);backend=Backend(v)
  try:
   backend.start();warm=tokenizer(v).encode('A public benchmark warmup sentence.',add_special_tokens=True).ids
   for _ in range(3):backend.embed([warm])
   topics=[];latencies=[];seconds=0;print('START',v['id'],flush=True)
   for raw,encoded in zip(data,prepared):
    inputs=encoded['documents'];order=sorted(range(len(inputs)),key=lambda i:len(inputs[i]));vectors=np.zeros((len(inputs),v['dimension']),np.float32);started=time.perf_counter()
    for at in range(0,len(order),4):
     batch=order[at:at+4];vectors[batch]=backend.embed([inputs[i] for i in batch])
    elapsed=time.perf_counter()-started;seconds+=elapsed;query_vectors=[]
    for ids in encoded['queries']:
     started=time.perf_counter();query_vectors.append(backend.embed([ids])[0]);latencies.append((time.perf_counter()-started)*1000)
    queries=np.asarray(query_vectors,np.float32);per_query=bench.metrics(queries,vectors,raw['chunkDocs'],raw['docIds'],raw['queries']);topic={'dataset':raw['dataset'],'documents':len(raw['docIds']),'passages':len(inputs),'perQuery':per_query,'encodingSeconds':elapsed};topic['metrics']={k:float(np.mean([q[k] for q in per_query])) for k in ['ndcg10','recall10','mrr10','hit10']}
    if v.get('mrl384'):
     small_d=vectors[:,:384]/np.linalg.norm(vectors[:,:384],axis=1,keepdims=True);small_q=queries[:,:384]/np.linalg.norm(queries[:,:384],axis=1,keepdims=True);topic['mrl384PerQuery']=bench.metrics(small_q,small_d,raw['chunkDocs'],raw['docIds'],raw['queries'])
    topics.append(topic);np.savez_compressed(WORK/(v['id']+'-'+raw['dataset']+'.npz'),documents=vectors,queries=queries);print('TOPIC',v['id'],raw['dataset'],'nDCG',round(topic['metrics']['ndcg10']*100,3),'passages/s',round(len(inputs)/elapsed,2),flush=True)
   memory=backend.close();record={'variant':v,'freeze':freeze,'modelSha256':sha(pathlib.Path(v['model'])),'dimension':v['dimension'],'startupMs':backend.startup_ms,'queryLatencyMs':{'p50':float(np.percentile(latencies,50)),'p95':float(np.percentile(latencies,95)),'samples':len(latencies),'values':latencies},'passages':sum(t['passages'] for t in topics),'encodingSeconds':seconds,'passagesPerSecond':sum(t['passages'] for t in topics)/seconds,'memory':memory,'loadedModules':backend.modules,'arguments':backend.args,'topics':topics,'macroMetrics':{k:float(np.mean([t['metrics'][k] for t in topics])) for k in ['ndcg10','recall10','mrr10','hit10']}}
   if v.get('qualityGpu'):
    print('CPU PROBE',v['id'],flush=True);probe=cpu_probe(v,prepared);record.update(cpuProbe=probe,qwenComputeAmendmentSha256=sha(OUT/'CHALLENGERS-QWEN-COMPUTE.md'),qualityMemory=record['memory'],qualityLoadedModules=record['loadedModules'],qualityArguments=record['arguments'],qualityQueryLatencyMs=record['queryLatencyMs'],qualityEncodingSeconds=record['encodingSeconds'],corpusTimingPassages=128);record.update(memory=probe['memory'],loadedModules=probe['loadedModules'],arguments=probe['arguments'],queryLatencyMs=probe['queryLatencyMs'],passagesPerSecond=probe['passagesPerSecond'],startupMs=probe['startupMs'])
   if reference:record['referencePlanSha256']=sha(OUT/'CHALLENGERS-REFERENCE-PLAN.md')
   if native:record['nativeGranitePlanSha256']=sha(OUT/'CHALLENGERS-GRANITE-NATIVE.md')
   write(output,record);print('DONE',v['id'],record['macroMetrics'],memory,flush=True)
  finally:backend.close()
def native_action():
 assert all((WORK/(name+'-result.json')).exists() for name in ['bge-q8','leaf-int8','granite-int8','qwen-q8','leaf-fp32','granite-fp32'])
 setup(True);run(native=True)
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('action',choices=['freeze','setup','run','references','native']);args=parser.parse_args();{'freeze':freeze,'setup':setup,'run':run,'references':lambda:run(True),'native':native_action}[args.action]()
