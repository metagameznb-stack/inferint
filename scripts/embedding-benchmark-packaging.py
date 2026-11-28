import hashlib,json,pathlib,shutil,zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark'
def record(name,root):
 files=[p for p in root.rglob('*') if p.is_file()];target=CACHE/(name+'.zip')
 with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as archive:
  for p in files:archive.write(p,p.relative_to(root).as_posix())
 value={'name':name,'rawBytes':sum(p.stat().st_size for p in files),'zipBytes':target.stat().st_size,'files':[{'name':p.relative_to(root).as_posix(),'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in files]}
 (CACHE/(name+'-manifest.json')).write_text(json.dumps(value,indent=2),encoding='utf8');print(name,value['rawBytes'],value['zipBytes'])
source=CACHE/'llama-cpu';target=CACHE/'llama-cpu-min';target.mkdir(exist_ok=True)
for p in source.iterdir():
 if 'quantize' in p.name:continue
 if p.name.startswith('ggml-cpu-') and p.name not in ['ggml-cpu-x64.dll','ggml-cpu-haswell.dll']:continue
 shutil.copyfile(p,target/p.name)
record('llama-cpu-portable',target)
modules=CACHE/'node-ort/node_modules';dest=CACHE/'node-cpu/node_modules';package=dest/'onnxruntime-node';package.mkdir(parents=True,exist_ok=True)
for name in ['dist','bin/napi-v6/win32/x64']:
 src=modules/'onnxruntime-node'/name;dst=package/name;dst.mkdir(parents=True,exist_ok=True)
 for p in src.rglob('*'):
  if not p.is_file() or p.name in ['DirectML.dll','dxcompiler.dll']:continue
  out=dst/p.relative_to(src);out.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,out)
for name in ['package.json','README.md','LICENSE']:
 p=modules/'onnxruntime-node'/name
 if p.exists():shutil.copyfile(p,package/name)
shutil.copytree(modules/'onnxruntime-common',dest/'onnxruntime-common',dirs_exist_ok=True)
record('onnx-node-cpu',CACHE/'node-cpu')
