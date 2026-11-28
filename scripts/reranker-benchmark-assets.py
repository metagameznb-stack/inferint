"""Download pinned publisher ONNX rerankers and retain license metadata."""
import importlib.util,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';DEST=CACHE/'rerankers'
spec=importlib.util.spec_from_file_location('prepare',ROOT/'scripts/embedding-benchmark-prepare.py');prepare=importlib.util.module_from_spec(spec);spec.loader.exec_module(prepare)
requests=[('tinybert','cross-encoder/ms-marco-TinyBERT-L2-v2','81d1926f67cb8eee2c2be17ca9f793c7c3bd20cc','onnx/model_quint8_avx2.onnx'),('minilm','cross-encoder/ms-marco-MiniLM-L6-v2','233902d25c440f23af6f7d6e94d2946bac0bee0a','onnx/model_quint8_avx2.onnx'),('jina-tiny','jinaai/jina-reranker-v1-tiny-en','aca45de6945b5dc6399abcd2a9c55ded5dc9111f','onnx/model_int8.onnx')]
manifest=[]
for name,repo,revision,model in requests:
 info=prepare.get_json(f'https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true');assert info['sha']==revision
 files=[]
 for source in [model,'tokenizer.json','config.json','README.md']:
  meta=next(f for f in info['siblings'] if f['rfilename']==source);url=f'https://huggingface.co/{repo}/resolve/{revision}/{source}';target=DEST/name/('model.onnx' if source==model else source)
  prepare.download(url,target,meta.get('lfs',{}).get('sha256'))
  files.append({'source':source,'url':url,'path':str(target.relative_to(CACHE)),'sha256':prepare.sha(target),'bytes':target.stat().st_size})
 manifest.append({'id':name,'repo':repo,'revision':revision,'license':info.get('cardData',{}).get('license'),'files':files})
(DEST/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
print(json.dumps(manifest,indent=2),flush=True)
