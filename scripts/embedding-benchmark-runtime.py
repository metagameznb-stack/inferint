import hashlib,json,pathlib,shutil,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1];CACHE=ROOT/'.cache/embedding-benchmark';SOURCE=pathlib.Path('E:/agent/llama.cpp/b11960-cuda13.4');TARGET=CACHE/'llama-cpu'
TARGET.mkdir(parents=True,exist_ok=True)
NAMES=['llama-server.exe','llama-server-impl.dll','llama-quantize.exe','llama-quantize-impl.dll','llama-common.dll','llama.dll','ggml.dll','ggml-base.dll','mtmd.dll','libomp.dll','LICENSE-LLVM-OpenMP']
for source in [SOURCE/name for name in NAMES]+list(SOURCE.glob('ggml-cpu-*.dll')):
 target=TARGET/source.name
 if not target.exists():shutil.copyfile(source,target)
if len(sys.argv)>1 and sys.argv[1]=='quantize':
 for family in ['bge','minilm']:
  for quant in ['Q8_0','Q4_K_M']:
   target=CACHE/'models'/f'{family}-{quant.lower()}.gguf'
   if target.exists():continue
   with (CACHE/f'{family}-{quant.lower()}-quantize.log').open('w',encoding='utf8') as log:
    result=subprocess.run([str(TARGET/'llama-quantize.exe'),str(CACHE/'models'/f'{family}-f16.gguf'),str(target),quant,'4'],stdout=log,stderr=subprocess.STDOUT,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
   if result.returncode:raise RuntimeError('Quantization failed: '+str(target))
   print('Quantized',target.name,target.stat().st_size,flush=True)
files=[p for p in TARGET.iterdir() if p.is_file() and 'quantize' not in p.name]
archive=CACHE/'llama-cpu-runtime.zip'
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as output:
 for path in files:output.write(path,path.name)
manifest={'source':str(SOURCE),'rawBytes':sum(p.stat().st_size for p in files),'zipBytes':archive.stat().st_size,'files':[{'name':p.name,'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in files]}
(CACHE/'llama-runtime-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
print(json.dumps({'runtimeRaw':manifest['rawBytes'],'runtimeZip':manifest['zipBytes']}),flush=True)
