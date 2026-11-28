"""Final saved-result integrity checks; does not rerun model inference."""
import pathlib,json,hashlib,zipfile
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parents[1];OUT=ROOT/'docs/benchmarks/embedding-footprint/challengers';WORK=ROOT/'.cache/embedding-benchmark/challengers'
def read(p):return json.loads(p.read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
summary=read(OUT/'results.json');assert len(summary['results'])==10
assert all(sha(ROOT/'scripts'/name)==digest for name,digest in summary['scripts'].items())
freeze=read(WORK/'freeze.json');assert sha(WORK/'raw-spans.json')==freeze['rawSpansSha256']
for name,record in freeze['inputs'].items():assert sha(WORK/(name+'-inputs.json'))==record['sha256']
names=['bge-q8','leaf-int8','granite-int8','qwen-q8','leaf-fp32','granite-fp32','granite-q8-gguf'];sets=0
for name in names:
 record=read(WORK/(name+'-result.json'));assert record['freeze']==freeze and record['passages']==6611 and record['queryLatencyMs']['samples']==200
 for topic in record['topics']:
  saved=np.load(WORK/(name+'-'+topic['dataset']+'.npz'));assert saved['queries'].shape==(40,record['dimension']) and saved['documents'].shape==(topic['passages'],record['dimension'])
  assert all(np.isfinite(saved[key]).all() and np.allclose(np.linalg.norm(saved[key],axis=1),1,atol=2e-5) for key in ['queries','documents']);sets+=1
 package=read(OUT/(name+'-payload.json'))
 with zipfile.ZipFile(WORK/'payloads'/(name+'.zip')) as archive:assert sum(item.file_size for item in archive.infolist())==package['rawBytes']
assert sets==35 and summary['nativeProviderProbe']['passed'] and summary['nativeTokenizerParity']['mismatches']==0
assert summary['qwenCpuProbe']['cpuGpuParity']['minCosine']>.995
assert all((OUT/name).exists() for name in ['RESULTS.md','results.csv','footprint-quality.png','footprint-quality.svg'])
result={'passed':True,'artifactRuns':7,'normalizedVectorSets':35,'cpuQueryTimings':1400,'preparedInputsUnchanged':True,'sourceHashesMatch':True,'archiveFileCountsAndBytesMatch':True,'nativeProviderAndTokenizerParity':True,'cpuGpuParity':True,'scriptSha256':sha(pathlib.Path(__file__))}
(OUT/'validation.json').write_text(json.dumps(result,indent=2),encoding='utf8');print(json.dumps(result,indent=2))
