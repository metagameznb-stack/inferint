"""Pinned, local-only challenger embedding assets."""
import importlib.util,json,pathlib,concurrent.futures,hashlib
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';WORK=CACHE/'challengers'
spec=importlib.util.spec_from_file_location('prepare',ROOT/'scripts/embedding-benchmark-prepare.py');prepare=importlib.util.module_from_spec(spec);spec.loader.exec_module(prepare)
metadata=json.loads((WORK/'metadata.json').read_text())
requests=[
 ('leaf','MongoDB/mdbr-leaf-ir',['onnx/model.onnx','onnx/model.onnx_data','onnx/model_quantized.onnx','onnx/model_quantized.onnx_data','tokenizer.json','tokenizer_config.json','config.json','config_sentence_transformers.json','1_Pooling/config.json','2_Dense/config.json','modules.json','README.md']),
 ('granite','onnx-community/granite-embedding-small-english-r2-ONNX',['onnx/model.onnx','onnx/model.onnx_data','onnx/model_quantized.onnx','onnx/model_quantized.onnx_data','tokenizer.json','tokenizer_config.json','config.json','README.md']),
 ('granite-source','ibm-granite/granite-embedding-small-english-r2',['tokenizer.json','tokenizer_config.json','config.json','1_Pooling/config.json','modules.json','README.md']),
 ('qwen','Qwen/Qwen3-Embedding-0.6B-GGUF',['Qwen3-Embedding-0.6B-Q8_0.gguf','README.md']),
 ('qwen-tokenizer','Qwen/Qwen3-Embedding-0.6B',['tokenizer.json','tokenizer_config.json','config.json','config_sentence_transformers.json','1_Pooling/config.json','README.md'])]
manifest=[];jobs=[]
for name,repo,names in requests:
 info=metadata[repo];record={'id':name,'repo':repo,'revision':info['sha'],'license':info.get('cardData',{}).get('license'),'files':[]}
 for source in names:
  meta=next(f for f in info['siblings'] if f['rfilename']==source);url=f"https://huggingface.co/{repo}/resolve/{info['sha']}/{source}";target=WORK/name/source
  item={'source':source,'url':url,'path':str(target.relative_to(CACHE)),'expectedSha256':meta.get('lfs',{}).get('sha256'),'expectedGitBlob':meta.get('blobId'),'expectedBytes':meta.get('size')};record['files'].append(item);jobs.append((url,target,item))
 manifest.append(record)
def fetch(job):
 url,target,item=job;prepare.download(url,target,item['expectedSha256'])
 def blob(path):
  data=path.read_bytes();return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\x00'+data).hexdigest()
 if not item['expectedSha256'] and item['expectedGitBlob'] and blob(target)!=item['expectedGitBlob']:
  retry=target.with_suffix(target.suffix+'.verified');prepare.download(url+'?download=true',retry)
  if blob(retry)!=item['expectedGitBlob']:raise RuntimeError('Pinned Git blob mismatch: '+str(target))
  retry.replace(target)
 item['sha256']=prepare.sha(target);item['bytes']=target.stat().st_size
 if item['expectedBytes'] is not None:assert item['bytes']==item['expectedBytes']
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 for future in [pool.submit(fetch,job) for job in jobs]:future.result()
(WORK/'asset-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
print('COMPLETE',len(jobs),'pinned files',flush=True)
