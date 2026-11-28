"""Download pinned benchmark-only assets; never touches installed app profiles."""
import argparse,concurrent.futures,hashlib,json,os,pathlib,sys,time,urllib.request,zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
CACHE=ROOT/'.cache/embedding-benchmark'
CACHE.mkdir(parents=True,exist_ok=True)
UA={'User-Agent':'Inferint-embedding-benchmark/1'}
def get_json(url):
 with urllib.request.urlopen(urllib.request.Request(url,headers=UA),timeout=60) as response:return json.load(response)
def sha(path):
 h=hashlib.sha256()
 with path.open('rb') as stream:
  for chunk in iter(lambda:stream.read(1024**2),b''):h.update(chunk)
 return h.hexdigest()
def download(url,path,expected=None):
 path.parent.mkdir(parents=True,exist_ok=True)
 if path.exists() and (not expected or sha(path)==expected):return
 temp=path.with_suffix(path.suffix+'.partial')
 for attempt in range(4):
  try:
   with urllib.request.urlopen(urllib.request.Request(url,headers=UA),timeout=120) as response,temp.open('wb') as output:
    while chunk:=response.read(1024**2):output.write(chunk)
   if expected and sha(temp)!=expected:raise RuntimeError('Asset SHA-256 mismatch: '+path.name)
   temp.replace(path);print('Downloaded',path.name,path.stat().st_size,flush=True);return
  except Exception:
   if attempt==3:raise
   time.sleep(2*(attempt+1))
def metadata():
 repos=['SciTools/embedding','second-state/All-MiniLM-L6-v2-Embedding-GGUF','cstr/bge-small-en-v1.5-GGUF','cstr/all-MiniLM-L6-v2-GGUF','sentence-transformers/all-MiniLM-L6-v2','BAAI/bge-small-en-v1.5']
 result={}
 for repo in repos:
  info=get_json('https://huggingface.co/api/models/'+repo+'?blobs=true')
  result[repo]={'revision':info['sha'],'license':info.get('cardData',{}).get('license'),'files':[{'name':s['rfilename'],'bytes':s.get('size'),'sha256':s.get('lfs',{}).get('sha256')} for s in info['siblings']]}
 (CACHE/'metadata.json').write_text(json.dumps(result,indent=2),encoding='utf8')
 for repo,info in result.items():print(repo,info['revision'],[(f['name'],f['bytes']) for f in info['files'] if f['name'].endswith(('.gguf','.onnx'))],flush=True)
 for package in ['onnxruntime','tokenizers','psutil','numpy','onnx']:
  info=get_json('https://pypi.org/pypi/'+package+'/json');print('PYPI',package,info['info']['version'],flush=True)
def assets():
 data=json.loads((CACHE/'metadata.json').read_text())
 requests=[('SciTools/embedding','bge-small-en-v1.5-f16.gguf','models/bge-f16.gguf'),('second-state/All-MiniLM-L6-v2-Embedding-GGUF','all-MiniLM-L6-v2-ggml-model-f16.gguf','models/minilm-f16.gguf'),('sentence-transformers/all-MiniLM-L6-v2','onnx/model.onnx','models/minilm-f32.onnx'),('sentence-transformers/all-MiniLM-L6-v2','onnx/model_quint8_avx2.onnx','models/minilm-int8.onnx'),('BAAI/bge-small-en-v1.5','onnx/model.onnx','models/bge-f32.onnx'),('sentence-transformers/all-MiniLM-L6-v2','tokenizer.json','models/minilm-tokenizer.json'),('BAAI/bge-small-en-v1.5','tokenizer.json','models/bge-tokenizer.json')]
 manifest=[]
 for repo,name,target in requests:
  item=next((f for f in data[repo]['files'] if f['name']==name),None)
  if item is None:raise ValueError('Missing asset '+repo+'/'+name)
  url='https://huggingface.co/'+repo+'/resolve/'+data[repo]['revision']+'/'+name
  manifest.append({'repo':repo,'revision':data[repo]['revision'],'source':name,'url':url,'path':target,'expectedSha256':item['sha256'],'bytes':item['bytes']})
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
  futures=[pool.submit(download,item['url'],CACHE/item['path'],item['expectedSha256']) for item in manifest]
  for task in futures:task.result()
 for item in manifest:item['sha256']=sha(CACHE/item['path'])
 (CACHE/'asset-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
def datasets():
 for name in ['scifact','nfcorpus','fiqa','arguana','scidocs']:
  url='https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/'+name+'.zip';path=CACHE/'datasets'/f'{name}.zip';download(url,path)
  with zipfile.ZipFile(path) as archive:
   for relative in [f'{name}/corpus.jsonl',f'{name}/queries.jsonl',f'{name}/qrels/test.tsv']:
    dest=CACHE/'datasets'/relative;dest.parent.mkdir(parents=True,exist_ok=True)
    if not dest.exists():dest.write_bytes(archive.read(relative))
  print('Dataset',name,sha(path),flush=True)
def datasets_hf():
 manifest=[]
 for name in ['scifact','nfcorpus','fiqa','arguana','scidocs']:
  for repo,files in [(f'BeIR/{name}',[f'corpus/corpus-00000-of-00001.parquet',f'queries/queries-00000-of-00001.parquet']),(f'BeIR/{name}-qrels',['test.tsv'])]:
   meta=get_json('https://huggingface.co/api/datasets/'+repo+'?blobs=true')
   for filename in files:
    item=next(s for s in meta['siblings'] if s['rfilename']==filename);target=CACHE/'datasets-hf'/name/pathlib.Path(filename).name;expected=item.get('lfs',{}).get('sha256');url='https://huggingface.co/datasets/'+repo+'/resolve/'+meta['sha']+'/'+filename;download(url,target,expected);manifest.append({'repo':repo,'revision':meta['sha'],'source':filename,'sha256':sha(target),'bytes':target.stat().st_size,'path':str(target.relative_to(CACHE))})
 (CACHE/'dataset-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
def aggressive():
 meta=json.loads((CACHE/'metadata.json').read_text());manifest=[]
 for family,repo,name in [('bge','cstr/bge-small-en-v1.5-GGUF','bge-small-en-v1.5-iq4_xs.gguf'),('minilm','cstr/all-MiniLM-L6-v2-GGUF','all-MiniLM-L6-v2-iq4_xs.gguf')]:
  item=next(f for f in meta[repo]['files'] if f['name']==name);url='https://huggingface.co/'+repo+'/resolve/'+meta[repo]['revision']+'/'+name;target=CACHE/'models'/f'{family}-iq4_xs.gguf';download(url,target,item['sha256']);manifest.append({'repo':repo,'revision':meta[repo]['revision'],'source':name,'path':str(target.relative_to(CACHE)),'sha256':sha(target),'bytes':target.stat().st_size})
 (CACHE/'aggressive-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
if __name__=='__main__':
 action=sys.argv[1] if len(sys.argv)>1 else 'metadata'
 {'metadata':metadata,'assets':assets,'datasets':datasets,'datasets-hf':datasets_hf,'aggressive':aggressive}[action]()
