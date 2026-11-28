import json,pathlib,sys
import numpy as np
sys.path.insert(0,str(pathlib.Path(__file__).parent))
import importlib.util
spec=importlib.util.spec_from_file_location('bench',pathlib.Path(__file__).with_name('embedding-benchmark.py'));bench=importlib.util.module_from_spec(spec);spec.loader.exec_module(bench)
from tokenizers import Tokenizer
tok=Tokenizer.from_file(str(bench.CACHE/'models/minilm-tokenizer.json'));tok.no_truncation();tok.no_padding()
texts=['The dog sleeps in the blue kennel.','A car needs regular maintenance.','HTTP error 429 indicates rate limiting.','Replace the old API setting with the revised configuration.','Researchers found no evidence supporting the original claim.','Which document describes a deadline extension?','An unusually long context: '+('alpha beta gamma delta. '*25),'Unicode café naïve 東京 and emoji 🐕.']
inputs=[[101]+tok.encode(text,add_special_tokens=False).ids+[102] for text in texts];vectors={};logs={}
for variant in bench.variants():
 if variant['id'] not in ['bge-f16','bge-onnx-f32','minilm-f16','minilm-onnx-f32']:continue
 backend=bench.Backend(variant)
 try:
  backend.start();matrix,_=bench.encode_all(backend,inputs);vectors[variant['id']]=matrix;logs[variant['id']]={'modules':backend.modules,'memory':backend.close()}
 finally:backend.close()
result={'publicProbeCount':len(texts),'comparisons':{},'backendAudit':logs}
for family in ['bge','minilm']:
 cos=np.sum(vectors[family+'-f16']*vectors[family+'-onnx-f32'],axis=1);result['comparisons'][family]={'meanCosine':float(cos.mean()),'minCosine':float(cos.min()),'values':cos.tolist()}
 if cos.min()<.99:raise RuntimeError('Reference backend parity failed for '+family+': '+str(cos))
(bench.CACHE/'reference-parity.json').write_text(json.dumps(result,indent=2),encoding='utf8');print(json.dumps(result['comparisons']),flush=True)
