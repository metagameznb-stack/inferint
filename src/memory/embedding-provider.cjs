'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http');
const {PlatformAdapter}=require('../platform.cjs');
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const PROBE='Inferint embedding identity probe: blue birds cross a quiet river. 42';
const canonical=value=>process.platform==='win32'?path.resolve(value).toLowerCase():path.resolve(value);
function endpoint(value){const u=new URL(value);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.search||u.hash||/%|\.\./.test(u.pathname))throw Error('Use an explicit http://127.0.0.1:port local embedding endpoint');return u.href.replace(/\/$/,'').replace(/\/v1$/,'');}
async function artifact(file){
  if(typeof file!=='string'||!path.isAbsolute(file)||canonical(await fs.realpath(file))!==canonical(file))throw Error('Select an absolute local artifact without links');
  const handle=await fs.open(file,'r');
  try{const before=await handle.stat();if(!before.isFile()||before.size<1||before.size>16*1024**3)throw Error('Invalid embedding artifact size');const hash=crypto.createHash('sha256'),buffer=Buffer.alloc(1024**2);let offset=0;
    while(offset<before.size){const part=await handle.read(buffer,0,Math.min(buffer.length,before.size-offset),offset);if(!part.bytesRead)throw Error('Embedding artifact changed while hashing');hash.update(buffer.subarray(0,part.bytesRead));offset+=part.bytesRead;}
    const after=await handle.stat();if(stamp(before)!==stamp(after))throw Error('Embedding artifact changed while hashing');return {path:file,sha256:hash.digest('hex'),stamp:stamp(after),bytes:after.size};
  }finally{await handle.close();}
}
function stamp(s){return JSON.stringify([s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs]);}
async function unchanged(pin){if(canonical(await fs.realpath(pin.path))!==canonical(pin.path)||stamp(await fs.stat(pin.path))!==pin.stamp)throw Error('Pinned embedding artifact changed; probe a new profile');}
function normalized(value,dimension){if(!Array.isArray(value)||value.length!==dimension||value.some(n=>typeof n!=='number'||!Number.isFinite(n)))throw Error('Embedding dimension or finite-vector validation failed');const norm=Math.hypot(...value);if(!Number.isFinite(norm)||norm<1e-10||norm>1e12)throw Error('Embedding has an invalid norm');const result=Float32Array.from(value,n=>n/norm);const length=Math.hypot(...result);return Float32Array.from(result,n=>n/length);}
async function request(base,route,body,key,signal){
  const combined=AbortSignal.any([AbortSignal.timeout(15000),...(signal?[signal]:[])]);
  const url=new URL(endpoint(base)+route),payload=body?Buffer.from(JSON.stringify(body)):null;
  // Literal loopback socket, no DNS, environment proxy or redirect handling.
  return new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port:Number(url.port),family:4,path:url.pathname,method:payload?'POST':'GET',signal:combined,headers:{...(payload?{'Content-Type':'application/json','Content-Length':payload.length}:{}),...(key?{Authorization:'Bearer '+key}:{})}},res=>{
    if(res.statusCode<200||res.statusCode>=300){res.destroy();reject(Error('Local embedding server returned HTTP '+res.statusCode));return;}const chunks=[];let size=0;
    res.on('error',()=>reject(Error('Embedding response was interrupted')));res.on('data',chunk=>{size+=chunk.length;if(size>2*1024**2){res.destroy();reject(Error('Embedding response exceeds 2 MiB'));}else chunks.push(chunk);});res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('Embedding server returned invalid JSON'));}});
  });req.on('error',error=>reject(combined.aborted?combined.reason:Error('Local embedding server is unavailable')));req.end(payload);});
}
class LlamaEmbeddingProvider {
  constructor(profile,{processAt=port=>new PlatformAdapter().processAt(port),send=request}={}){Object.assign(this,{profile,processAt,send});}
  async call(route,body,signal){return this.send(this.profile.endpoint,route,body,this.profile.key||'',signal);}
  async identity(signal){
    const p=this.profile,process=await this.processAt(Number(new URL(p.endpoint).port));
    if(!process.executable?.value||canonical(process.executable.value)!==canonical(p.runtime.path)||!Number.isSafeInteger(process.pid?.value))throw Error('Embedding endpoint process does not match the selected runtime');
    const args=process.arguments?.value;if(!Array.isArray(args)||!args.some(a=>['--embedding','--embeddings'].includes(a)))throw Error('Local runtime must expose its explicit embedding launch flag');
    const pooling=args.find(a=>a.startsWith('--pooling='))?.slice(10)||args[args.indexOf('--pooling')+1];if(pooling!==p.pooling)throw Error('Embedding runtime pooling differs from this profile');
    const [props,models]=await Promise.all([this.call('/props',null,signal),this.call('/v1/models',null,signal)]);
    if(typeof props.model_path!=='string'||canonical(props.model_path)!==canonical(p.modelArtifact.path)||typeof props.build_info!=='string'||!props.build_info||!Array.isArray(models.data)||models.data.length!==1||models.data[0].id!==p.model)throw Error('Embedding model/runtime identity is unavailable or changed');
    const meta=models.data[0].meta,context=props.default_generation_settings?.n_ctx;
    if(!Number.isSafeInteger(meta?.n_ctx_train)||!Number.isSafeInteger(context)||p.maxTokens>Math.min(meta.n_ctx_train,context))throw Error('Embedding token budget exceeds the reported native or active model context');
    return digest({build:props.build_info,modelPath:canonical(props.model_path),model:p.model,meta:{n_ctx_train:meta.n_ctx_train,n_vocab:meta.n_vocab,n_embd:meta.n_embd,vocab_type:meta.vocab_type},context,pooling:p.pooling});
  }
  async tokenize(content,signal){const result=await this.call('/tokenize',{content,add_special:true,parse_special:false},signal);if(!Array.isArray(result.tokens)||result.tokens.length>32768||result.tokens.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('Embedding tokenizer returned invalid tokens');return result.tokens;}
  async embedTokens(inputs,signal){const result=await this.call('/v1/embeddings',{model:this.profile.model,input:inputs,encoding_format:'float'},signal);
    if(result.model!==this.profile.model||!Array.isArray(result.data)||result.data.length!==inputs.length)throw Error('Embedding response model or batch identity mismatch');
    const ordered=new Map();for(const row of result.data){if(!Number.isSafeInteger(row.index)||row.index<0||row.index>=inputs.length||ordered.has(row.index))throw Error('Embedding response indexes are invalid');ordered.set(row.index,row.embedding);}
    const dimension=this.profile.dimension||ordered.get(0)?.length;if(!Number.isSafeInteger(dimension)||dimension<2||dimension>1024)throw Error('Embedding dimension must be between 2 and 1024');return Array.from({length:inputs.length},(_,i)=>normalized(ordered.get(i),dimension));
  }
  async guard(signal){
    await Promise.all([unchanged(this.profile.runtime),unchanged(this.profile.modelArtifact)]);
    if(await this.identity(signal)!==this.profile.identity)throw Error('Pinned embedding server identity changed; probe a new profile');
    const tokens=await this.tokenize(this.profile.documentPrefix+PROBE,signal);if(digest(tokens)!==this.profile.tokenizerFingerprint)throw Error('Pinned embedding tokenizer changed');
    const vector=(await this.embedTokens([tokens],signal))[0],expected=this.profile.probeVector;let dot=0;for(let i=0;i<vector.length;i++)dot+=vector[i]*expected[i];if(dot<0.99999)throw Error('Pinned embedding behavior changed; probe a new profile');
  }
  async query(content,signal){await this.guard(signal);const tokens=await this.tokenize(this.profile.queryPrefix+content,signal);if(!tokens.length||tokens.length>this.profile.maxTokens)throw Error('Query exceeds this embedding profile’s token budget');const result=(await this.embedTokens([tokens],signal))[0];await this.guard(signal);return result;}
  async segments(chunk,signal){
    await this.guard(signal);const pending=[{start:chunk.start,end:chunk.end,text:chunk.text}],ready=[];
    while(pending.length){signal?.throwIfAborted();const part=pending.shift(),tokens=await this.tokenize(this.profile.documentPrefix+part.text,signal);
      if(tokens.length<=this.profile.maxTokens&&tokens.length){ready.push({...part,tokens});continue;}
      if(part.text.length<2||ready.length+pending.length>=63)throw Error('Source cannot fit the embedding token/subdivision budget');let mid=Math.floor(part.text.length/2);if(/[\uD800-\uDBFF]/.test(part.text[mid-1]))mid--;if(mid<1)throw Error('Source Unicode span exceeds embedding budget');
      pending.unshift({start:part.start,end:part.start+mid,text:part.text.slice(0,mid)},{start:part.start+mid,end:part.end,text:part.text.slice(mid)});
    }
    for(let at=0;at<ready.length;at+=4){const batch=ready.slice(at,at+4),vectors=await this.embedTokens(batch.map(part=>part.tokens),signal);batch.forEach((part,i)=>{part.vector=vectors[i];part.tokenCount=part.tokens.length;delete part.tokens;});}
    await this.guard(signal);return ready;
  }
  static async probe(input,options){
    const allowed=['endpoint','model','modelPath','runtimePath','pooling','queryPrefix','documentPrefix','maxTokens','key'];if(!input||Object.keys(input).some(k=>!allowed.includes(k)))throw Error('Invalid embedding profile');
    const p={adapter:'llama.cpp.local/1',endpoint:endpoint(input.endpoint),model:input.model,pooling:input.pooling,queryPrefix:input.queryPrefix||'',documentPrefix:input.documentPrefix||'',maxTokens:input.maxTokens,key:input.key||'',normalization:'l2-float32',metric:'cosine',recipe:'bounded-source-subdivision/1'};
    if(typeof p.model!=='string'||!p.model.trim()||p.model.length>200||!['cls','mean','last'].includes(p.pooling)||!Number.isSafeInteger(p.maxTokens)||p.maxTokens<32||p.maxTokens>8192||[p.queryPrefix,p.documentPrefix,p.key].some(s=>typeof s!=='string'||s.length>512||s.includes('\0'))||/[^\x21-\x7e]/.test(p.key))throw Error('Invalid model, pooling, instructions or token budget');
    [p.modelArtifact,p.runtime]=await Promise.all([artifact(input.modelPath),artifact(input.runtimePath)]);
    const provider=new this(p,options);p.identity=await provider.identity();const tokens=await provider.tokenize(p.documentPrefix+PROBE);if(tokens.length>p.maxTokens)throw Error('Embedding identity probe exceeds configured token budget');p.tokenizerFingerprint=digest(tokens);const vector=(await provider.embedTokens([tokens]))[0];p.dimension=vector.length;p.probeVector=Array.from(vector);await provider.guard();
    p.tokenizerSha256=p.modelArtifact.sha256;p.created=new Date().toISOString();p.id=crypto.randomUUID();p.profileHash=digest(Object.fromEntries(Object.entries(p).filter(([key])=>!['id','created','key'].includes(key))));return p;
  }
}
module.exports={LlamaEmbeddingProvider,artifact,unchanged,normalized,endpoint,digest,request};
