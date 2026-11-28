"""Direct existing Inferint provider smoke check for native Granite."""
import importlib.util,pathlib,json,subprocess
ROOT=pathlib.Path(__file__).resolve().parents[1];WORK=ROOT/'.cache/embedding-benchmark/challengers';spec=importlib.util.spec_from_file_location('challengers',ROOT/'scripts/embedding-challengers.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
assert (WORK/'granite-q8-gguf-result.json').exists()
variant=module.native_variant();backend=module.Backend(variant)
try:
 backend.start();raw=module.read(WORK/'raw-spans.json');prepared=module.read(WORK/'granite-int8-inputs.json');differences=[];count=0
 for text_topic,token_topic in zip(raw,prepared):
  for text,expected in zip(text_topic['passages']+[q['text'] for q in text_topic['queries']],token_topic['documents']+token_topic['queries']):
   actual=backend.call('/tokenize',{'content':text,'add_special':True,'parse_special':False})['tokens']
   if actual!=expected:differences.append(count)
   count+=1
 module.write(WORK/'granite-native-tokenizer-parity.json',{'strings':count,'mismatches':len(differences),'firstMismatchIndices':differences[:20]});print('Native tokenizer parity',count,len(differences),flush=True)
 config={'endpoint':f'http://127.0.0.1:{backend.port}','model':'inferint-embedding-benchmark','modelPath':variant['model'],'runtimePath':backend.args[0],'pooling':'cls','queryPrefix':'','documentPrefix':'','maxTokens':2048};input_path=WORK/'granite-provider-input.json';output=WORK/'granite-provider-probe.json';input_path.write_text(json.dumps({'config':config,'output':str(output)},indent=2),encoding='utf8');subprocess.run(['C:/Program Files/nodejs/node.exe',str(ROOT/'scripts/embedding-benchmark-adapter-probe.cjs'),str(input_path)],check=True);result=json.loads(output.read_text());result['candidate']='granite-q8-gguf';output.write_text(json.dumps(result,indent=2),encoding='utf8')
finally:backend.close()
