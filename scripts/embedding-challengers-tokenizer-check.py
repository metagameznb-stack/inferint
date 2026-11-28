"""Post-timing native-payload tokenizer parity for the two ONNX families."""
import json,pathlib,subprocess,importlib.util
ROOT=pathlib.Path(__file__).resolve().parents[1];WORK=ROOT/'.cache/embedding-benchmark/challengers'
spec=importlib.util.spec_from_file_location('challengers',ROOT/'scripts/embedding-challengers.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
data=module.read(WORK/'raw-spans.json');records={}
for v in module.variants():
 if v['backend']!='onnx':continue
 texts=[text for topic in data for text in topic['passages']]+[v['prefix']+q['text'] for topic in data for q in topic['queries']];tok=module.tokenizer(v);process=subprocess.run(['C:/Program Files/nodejs/node.exe',str(ROOT/'scripts/embedding-challengers-tokenizer.cjs'),str(pathlib.Path(v['tokenizer']).parent)],input=json.dumps(texts),text=True,stdout=subprocess.PIPE,check=True);actual=json.loads(process.stdout);assert len(actual)==len(texts);differences=[i for i,(text,ids) in enumerate(zip(texts,actual)) if tok.encode(text,add_special_tokens=True).ids!=ids]
 records[v['id']]={'strings':len(texts),'mismatches':len(differences),'firstMismatchIndices':differences[:20]};print(v['id'],records[v['id']],flush=True)
module.write(WORK/'tokenizer-parity.json',records)
