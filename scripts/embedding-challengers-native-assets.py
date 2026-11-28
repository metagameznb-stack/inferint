"""Fetch the separately planned native Granite conversion."""
import json,pathlib,hashlib,urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1];WORK=ROOT/'.cache/embedding-benchmark/challengers';repo='mradermacher/granite-embedding-small-english-r2-GGUF';metadata=json.loads((WORK/'granite-gguf-metadata.json').read_text())[repo];folder=WORK/'granite-native';folder.mkdir(exist_ok=True);files=[]
for name in ['granite-embedding-small-english-r2.Q8_0.gguf','README.md']:
 item=next(f for f in metadata['siblings'] if f['rfilename']==name);url=f"https://huggingface.co/{repo}/resolve/{metadata['sha']}/{name}";target=folder/name
 if not target.exists():
  with urllib.request.urlopen(url,timeout=120) as response,target.open('wb') as output:
   while part:=response.read(1024**2):output.write(part)
 digest=hashlib.sha256(target.read_bytes()).hexdigest();expected=item.get('lfs',{}).get('sha256');assert not expected or digest==expected
 files.append({'file':name,'url':url,'bytes':target.stat().st_size,'sha256':digest})
(WORK/'granite-native-asset.json').write_text(json.dumps({'repo':repo,'revision':metadata['sha'],'license':metadata.get('cardData',{}).get('license'),'files':files},indent=2),encoding='utf8');print('Downloaded and pinned native Granite Q8',flush=True)
