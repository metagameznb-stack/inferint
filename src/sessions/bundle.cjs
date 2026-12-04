'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {pipeline} = require('node:stream/promises');
const {Transform} = require('node:stream');
const yazl = require('yazl');
const yauzl = require('yauzl');
const core = require('../core.cjs');
const {digest, fileHash} = require('./native-slots.cjs');
const {historyHash} = require('./service.cjs');
const {validateTask,suspendRestoredTask}=require('../tasks/service.cjs');

const JSON_LIMIT = 64 * 1024 ** 2;
const BINARY_LIMIT = 64 * 1024 ** 3;
const TOTAL_LIMIT = 128 * 1024 ** 3;
const clone = value => JSON.parse(JSON.stringify(value));
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const validName = name => /^(manifest\.json|checkpoint\.json|attachments\/[a-f0-9]{64}|native\/state\.bin|project-(?:data|checks)\/[a-f0-9-]{36}\.json|project-files\/[a-f0-9]{64}|project-history\/[a-f0-9-]{36}\/(?:previous\/)*(?:record\.json|checks\.json|sources\/[a-f0-9]{64}))$/.test(name);

function regular(file) {
  for (let at = path.resolve(file); ; at = path.dirname(at)) {
    if (fs.existsSync(at) && fs.lstatSync(at).isSymbolicLink()) throw Error('Bundle files cannot traverse links');
    if (path.dirname(at) === at) break;
  }
  if (!fs.statSync(file).isFile()) throw Error('Bundle source must be a regular file');
}

function validateCheckpoint(state) {
  if(state?.conversation?.taskRecord)validateTask(state.conversation.taskRecord);
  if (state?.schema !== 'harbor.session/1' || !Array.isArray(state.conversation?.messages) ||
      typeof state.conversation.model !== 'string' || !state.configuration ||
      state.integrity !== digest({conversation:state.conversation, configuration:state.configuration, native:state.native}) ||
      state.historyHash !== historyHash(state.conversation)) throw Error('Checkpoint schema or integrity verification failed');
  for (const message of state.conversation.messages) {
    if (!message || !['system','user','assistant','tool'].includes(message.role) ||
        !(typeof message.content === 'string' || Array.isArray(message.content) || message.content === null)) throw Error('Invalid conversation message');
    if (message.status === 'writing') throw Error('Checkpoint contains an active response');
  }
}

// Open entries lazily; never extract archive paths into the filesystem.
async function openArchive(file) {
  regular(file);
  const zip = await new Promise((resolve,reject) => yauzl.open(file,{lazyEntries:true,autoClose:false,strictFileNames:true},(e,z)=>e?reject(e):resolve(z)));
  try {
    const entries = new Map(); let total = 0;
    await new Promise((resolve,reject) => {
      zip.on('error',reject); zip.on('end',resolve);
      zip.on('entry',entry => {
        try {
          if (entries.size >= 4096 || !validName(entry.fileName) || entries.has(entry.fileName) ||
              entry.generalPurposeBitFlag & 1 || entry.compressionMethod !== 0 ||
              ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000) throw Error('Unsupported, duplicate or unsafe bundle entry');
          const limit = entry.fileName.endsWith('.json') ? JSON_LIMIT : BINARY_LIMIT;
          total += entry.uncompressedSize;
          if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize > limit || total > TOTAL_LIMIT) throw Error('Bundle exceeds supported size limits');
          entries.set(entry.fileName,entry); zip.readEntry();
        } catch(e) { reject(e); }
      });
      zip.readEntry();
    });
    const stream = entry => new Promise((resolve,reject)=>zip.openReadStream(entry,(e,s)=>e?reject(e):resolve(s)));
    const readJSON = async name => {
      const entry = entries.get(name); if (!entry) throw Error('Missing required bundle entry: '+name);
      const chunks=[]; let size=0;
      for await (const chunk of await stream(entry)) { size+=chunk.length; if(size>JSON_LIMIT) throw Error('JSON entry too large'); chunks.push(chunk); }
      const data=Buffer.concat(chunks); return {data,value:JSON.parse(data.toString('utf8'))};
    };
    return {zip,entries,stream,readJSON};
  } catch(e) { zip.close(); throw e; }
}

class BundleService {
  constructor(sessions) { this.sessions=sessions; this.store=sessions.store; }

  async export({chatId,stateId,file,includeCache=false}) {
    if (typeof includeCache !== 'boolean') throw Error('Invalid native export choice');
    if (!stateId) stateId=(await this.sessions.save({chatId,name:'Export checkpoint'})).id;
    const state=clone(this.sessions.read(chatId,stateId)); validateCheckpoint(state);
    const files=new Map(), warnings=[];
    const addFile=async (name,source,required=true) => {
      regular(source); const identity=await fileHash(source);
      if(identity.bytes>BINARY_LIMIT) throw Error('Attachment or native state exceeds 64 GiB');
      files.set(name,{source,...identity,required}); return name;
    };
    const Projects=require('../portable/projects.cjs');
    const project=state.conversation.projectId?await Projects.capture(this.store.root,[state.conversation.projectId],{chats:this.store.state.chats}):null;
    if(project){for(const d of project.sources)await addFile(d.target,d.source);warnings.push('The current project documents and historical evidence were bundled; destination execution requires fresh review.');}
    const attachments=[], archivedSources=new Set();
    const addAttachment=async (source,inputId=null) => {
      // Only explicit attachments and captured create_file results are read; no URL fetching.
      regular(source); const identity=await fileHash(source), name=(project?.manifest.entries.some(e=>e.attachments.some(a=>a.sha256===identity.sha256))?'project-files/':'attachments/')+identity.sha256;
      await addFile(name,source);
      attachments.push({entry:name,name:path.basename(source),source,...(inputId?{inputId}:{})});
    };
    for(const attachment of state.conversation.attachments||[]) {
      if(typeof attachment.path!=='string') throw Error('Attachment has no available local file');
      await addAttachment(attachment.path,attachment.schema==='inferint.chat-attachment/1'?attachment.id:null);
    }
    for(const attachment of state.conversation.bundleAttachments||[]) {if(attachment.inputId&&state.conversation.attachments?.some(a=>a.id===attachment.inputId))continue;await addAttachment(attachment.path,attachment.inputId); if(attachment.source) { attachments.at(-1).source=attachment.source; archivedSources.add(attachment.source); } }
    let archivePath=state.conversation.lastCompression?.archive;
    const visited=new Set(),archivedMessages=[];
    while(archivePath && !archivedSources.has(archivePath)) {
      if(visited.has(archivePath) || visited.size>=256) throw Error('Invalid or excessive compression archive chain');
      visited.add(archivePath);
      const relative=path.relative(path.join(this.store.root,'archives'),archivePath);
      const source=core.outputPath(path.join(this.store.root,'archives'),relative);
      regular(source);if(fs.statSync(source).size>JSON_LIMIT)throw Error('Compression archive exceeds 64 MiB');
      const archived=JSON.parse(await fsp.readFile(source,'utf8'));
      if(!Array.isArray(archived.messages))throw Error('Invalid compression archive');
      await addAttachment(source);archivedMessages.push(...archived.messages);archivePath=archived.lastCompression?.archive;
    }
    for(const message of [...state.conversation.messages,...archivedMessages]) {
      if(Array.isArray(message.content)) for(const part of message.content) {
        if(part.type==='image_url' && !/^data:image\/[a-z0-9.+-]+;base64,/i.test(part.image_url?.url||'')) throw Error('External image references must be embedded before portable export');
        if(['file','input_file','input_audio','audio','video_url'].includes(part.type)) throw Error('This attachment type has no validated portable representation');
      }
      if(message.role==='tool' && typeof message.content==='string') {
        let result; try { result=JSON.parse(message.content); } catch { continue; }
        if(result?.created===true && typeof result.path==='string') {
          if(archivedSources.has(result.path)) continue;
          const outputs=path.resolve(this.store.root,'outputs')+path.sep;
          if(!path.resolve(result.path).startsWith(outputs)) { warnings.push('A historical generated file outside this workspace was not bundled.'); continue; }
          await addAttachment(result.path);
        }
      }
    }
    if(includeCache && state.native?.status==='saved') {
      try {
        const source=this.sessions.native.file(state.native.filename);
        const identity=await fileHash(source);
        if(identity.sha256!==state.native.sha256 || identity.bytes!==state.native.bytes) throw Error('Native cache integrity mismatch');
        await addFile('native/state.bin',source,false);
      } catch(e) { warnings.push('Native cache omitted: '+e.message); delete state.native; }
    } else { delete state.native; if(includeCache) warnings.push('No native cache was saved for this checkpoint.'); }
    state.integrity=digest({conversation:state.conversation,configuration:state.configuration,native:state.native});
    const checkpoint=Buffer.from(JSON.stringify(state));
    if(checkpoint.length>JSON_LIMIT) throw Error('Checkpoint exceeds 64 MiB');
    const records=[{path:'checkpoint.json',bytes:checkpoint.length,sha256:sha(checkpoint),required:true},...Array.from(files,([name,f])=>({path:name,bytes:f.bytes,sha256:f.sha256,required:f.required}))];
    if(records.length>4094 || records.reduce((sum,f)=>sum+f.bytes,0)>TOTAL_LIMIT-JSON_LIMIT) throw Error('Bundle exceeds supported size limits');
    const manifest={schema:'harbor.bundle/1',minimumReader:project?2:1,...(project?{projects:project.manifest}:{}),created:new Date().toISOString(),checkpointId:state.id,files:records,attachments,warnings};
    const manifestData=Buffer.from(JSON.stringify(manifest)); if(manifestData.length>JSON_LIMIT) throw Error('Manifest too large');
    const temp=file+'.'+crypto.randomUUID()+'.tmp';
    const zip=new yazl.ZipFile();
    zip.addBuffer(manifestData,'manifest.json',{compress:false}); zip.addBuffer(checkpoint,'checkpoint.json',{compress:false});
    for(const [name,source] of files) zip.addFile(source.source,name,{compress:false});
    try {
      const output=fs.createWriteStream(temp,{flags:'wx',mode:0o600});
      const writing=pipeline(zip.outputStream,output);
      zip.on('error',e=>zip.outputStream.destroy(e)); zip.end({forceZip64Format:true}); await writing;
      // Verify the actual exported bytes, including files that may have changed during the write.
      const checked=await this.inspect(temp); try { await this.verifyEntries(checked); } finally { checked.archive.zip.close(); }
      const fd=await fsp.open(temp,'r+');try{await fd.sync();}finally{await fd.close();}
      await fsp.rename(temp,file);
    } catch(e) { zip.outputStream.destroy(); await fsp.rm(temp,{force:true}).catch(()=>{}); throw e; }
    this.sessions.audit('session.bundle.exported',{chatId,stateId,includeCache:files.has('native/state.bin')});
    return {file,warnings,nativeIncluded:files.has('native/state.bin')};
  }

  async inspect(file) {
    const archive=await openArchive(file);
    try {
      const {value:manifest}=await archive.readJSON('manifest.json');
      if(manifest?.schema!=='harbor.bundle/1' || ![1,2].includes(manifest.minimumReader) || !Array.isArray(manifest.files) || manifest.files.length>4095 || !Array.isArray(manifest.attachments) || manifest.attachments.length>4096) throw Error('Unsupported session bundle schema');
      const listed=new Map();
      for(const record of manifest.files) {
        if(!record || !validName(record.path) || record.path==='manifest.json' || listed.has(record.path) ||
           !/^[a-f0-9]{64}$/.test(record.sha256) || !Number.isSafeInteger(record.bytes) || record.bytes<0 || typeof record.required!=='boolean' ||
           (record.path!=='native/state.bin' && !record.required)) throw Error('Invalid bundle manifest');
        const entry=archive.entries.get(record.path);
        if((!entry || entry.uncompressedSize!==record.bytes) && record.required) throw Error('Missing or invalid required bundle entry: '+record.path);
        listed.set(record.path,record);
      }
      for(const name of archive.entries.keys()) if(name!=='manifest.json'&&!listed.has(name)) throw Error('Unlisted bundle entry');
      if(!listed.has('checkpoint.json')) throw Error('Missing checkpoint record');
      const {data,value:state}=await archive.readJSON('checkpoint.json');
      if(sha(data)!==listed.get('checkpoint.json').sha256) throw Error('Checkpoint hash mismatch');
      validateCheckpoint(state);
      for(const a of manifest.attachments) if(!a || !/^(attachments|project-files)\/[a-f0-9]{64}$/.test(a.entry) || !listed.has(a.entry) || listed.get(a.entry).sha256!==a.entry.split('/')[1] || typeof a.name!=='string'||a.inputId!==undefined&&(typeof a.inputId!=='string'||!/^[a-f0-9-]{36}$/.test(a.inputId))) throw Error('Invalid attachment reference');
      if(manifest.attachments.some(a=>a.entry.startsWith('project-files/'))&&!manifest.projects)throw Error('Project source attachment requires its library manifest');
      if(manifest.projects){
        if(manifest.minimumReader!==2)throw Error('Portable projects require bundle reader 2');
        for(const d of require('../portable/projects.cjs').files(manifest.projects)){
          const f=listed.get(d.target);if(!f||!f.required||f.sha256!==d.sha256||f.bytes!==d.bytes)throw Error('Portable project bundle reference mismatch');
        }
        if(!manifest.projects.entries.some(e=>e.id===state.conversation.projectId))throw Error('Bundled conversation project is missing');
      }
      if(state.native?.status==='saved') {
        const n=listed.get('native/state.bin');
        if(n && (n.sha256!==state.native.sha256 || n.bytes!==state.native.bytes)) throw Error('Native descriptor does not match manifest');
      }
      return {archive,manifest,state,listed};
    } catch(e) { archive.zip.close(); throw e; }
  }

  async verifyEntries(bundle,stage=null) {
    const warnings=[], verified=new Map();
    for(const [name,record] of bundle.listed) {
      if(name==='checkpoint.json') continue;
      const entry=bundle.archive.entries.get(name);
      try {
        if(!entry || entry.uncompressedSize!==record.bytes) throw Error('Missing entry or size mismatch');
        const hash=crypto.createHash('sha256'); let bytes=0;
        const meter=new Transform({transform(chunk,_enc,callback){bytes+=chunk.length;if(bytes>record.bytes)return callback(Error('Entry exceeds declared size'));hash.update(chunk);callback(null,chunk);}});
        const target=stage?path.join(stage,crypto.randomUUID()):null;
        const sink=target?fs.createWriteStream(target,{flags:'wx',mode:0o600}):new Transform({transform(_c,_e,cb){cb();}});
        await pipeline(await bundle.archive.stream(entry),meter,sink);
        if(bytes!==record.bytes || hash.digest('hex')!==record.sha256) throw Error('Entry hash mismatch');
        verified.set(name,target);
      } catch(e) { if(record.required)throw Error(name+': '+e.message); warnings.push('Native cache unavailable; context will rebuild: '+e.message); }
    }
    return {warnings,verified};
  }

  async import({file,connectionId}) {
    if(!this.store.state.connections.some(c=>c.id===connectionId)) throw Error('Select an existing destination connection before importing');
    const bundle=await this.inspect(file);let stage;
    try {
      const staged=[...bundle.listed].filter(([name,d])=>name!=='checkpoint.json'&&(d.required||bundle.archive.entries.has(name))).reduce((n,[,d])=>n+d.bytes,0);
      const attachments=new Set(bundle.manifest.attachments.map(a=>a.entry));
      const projectHashes=new Set(bundle.manifest.projects?.entries.flatMap(e=>e.attachments.map(a=>a.sha256))||[]);
      const attachmentBytes=[...attachments].reduce((n,name)=>n+(projectHashes.has(bundle.listed.get(name).sha256)?0:bundle.listed.get(name).bytes),0);
      const projectBytes=bundle.manifest.projects?require('../portable/projects.cjs').materializationBytes(bundle.manifest.projects):0;
      const stateBytes=fs.existsSync(this.store.file)?fs.statSync(this.store.file).size:0;
      const reserve=staged+attachmentBytes+projectBytes+(bundle.archive.entries.has('native/state.bin')?(bundle.listed.get('native/state.bin')?.bytes||0):0)+stateBytes+2*JSON_LIMIT+512*1024**2;
      const disk=await fsp.statfs(this.store.root);
      if(disk.bavail*disk.bsize<reserve)throw Error('Insufficient disk space for staged session files and restored project/source copies');
      stage=await fsp.mkdtemp(path.join(this.store.root,'.bundle-import-'));
    } catch(error) { bundle.archive.zip.close(); throw error; }
    const created=[];
    try {
      const {warnings,verified}=await this.verifyEntries(bundle,stage),state=clone(bundle.state);
      const chatId=crypto.randomUUID(),id=crypto.randomUUID();
      const conversation={...state.conversation,id:chatId,connectionId,title:state.conversation.title+' (imported)',created:new Date().toISOString(),sessionOrigin:{bundle:true,sourceChatId:state.chatId,sourceStateId:state.id}};
      delete conversation.lastSessionRestore;
      const Projects=require('../portable/projects.cjs');
      const projectIds=bundle.manifest.projects?await Projects.restore({manifest:bundle.manifest.projects,root:this.store.root,namespace:chatId,sourceFor:d=>verified.get(d.target),chatIds:new Map([[state.chatId,chatId]]),created}):new Map();
      conversation.lastSessionRestore={at:new Date().toISOString(),mode:'rebuild',message:'Conversation imported. Use Saved states to review native compatibility; no tools were replayed.'};
      const inputAttachments=conversation.attachments||[];
      conversation.bundleAttachments=[];conversation.attachments=[];
      for(const a of bundle.manifest.attachments) {
        const filename=a.entry.split('/')[1],shared=projectIds.sourceFiles?.get(state.conversation.projectId)?.find(row=>row.sha256===filename&&row.bytes===bundle.listed.get(a.entry)?.bytes),target=shared?.path||core.outputPath(this.store.root,'session-attachments/'+chatId+'/'+filename);
        if(shared){const actual=await fileHash(target);if(actual.sha256!==filename||actual.bytes!==bundle.listed.get(a.entry).bytes)throw Error('Restored project source differs from its attachment');}else if(!created.includes(target)){await fsp.mkdir(path.dirname(target),{recursive:true});await fsp.copyFile(verified.get(a.entry),target,fs.constants.COPYFILE_EXCL);created.push(target);}
        conversation.bundleAttachments.push({name:path.basename(a.name),path:target,source:a.source||null,...(a.inputId?{inputId:a.inputId}:{})});
        const input=inputAttachments.find(input=>input.schema==='inferint.chat-attachment/1'&&(a.inputId?input.id===a.inputId:input.path===a.source)&&input.sha256===filename&&input.bytes===bundle.listed.get(a.entry)?.bytes);
        if(input&&typeof input.id==='string'&&/^[a-f0-9-]{36}$/.test(input.id)&&['text','image','pdf','visual','office','audio'].includes(input.kind))conversation.attachments.push({...input,name:path.basename(input.name),path:target});
      }
      const projectNote=Projects.bindChat(conversation,projectIds);if(projectNote)warnings.push(projectNote);
      suspendRestoredTask(conversation);
      const nativeSource=verified.get('native/state.bin');
      if(state.native?.status==='saved' && nativeSource) {
        const filename='inferint-session-'+crypto.randomUUID()+'.bin',target=this.sessions.native.file(filename);
        await fsp.mkdir(path.dirname(target),{recursive:true});await fsp.copyFile(nativeSource,target,fs.constants.COPYFILE_EXCL);created.push(target);state.native.filename=filename;
      } else { if(state.native?.status==='saved') warnings.push('Native cache is absent; context will rebuild.'); delete state.native; }
      const imported={...state,id,chatId,automatic:false,conversation,historyHash:historyHash(conversation)};
      imported.integrity=digest({conversation,configuration:imported.configuration,native:imported.native});
      const checkpoint=this.sessions.file(chatId,id);core.atomic(checkpoint,imported);created.push(checkpoint);
      for(const file of created){const fd=await fsp.open(file,'r+');try{await fd.sync();}finally{await fd.close();}}
      const priorChats=this.store.state.chats,priorIndex=this.store.state.sessionStates,priorPolicies=this.store.state.contextPolicies;
      const policy=state.configuration.compression;
      if(typeof policy?.enabled==='boolean' && Number.isFinite(policy.threshold) && policy.threshold>=0.5 && policy.threshold<=0.95) this.store.state.contextPolicies={...priorPolicies,[chatId]:{enabled:policy.enabled,threshold:policy.threshold}};
      this.store.state.chats=[conversation,...priorChats];
      this.store.state.sessionStates={...priorIndex,[chatId]:[{id,name:imported.name,created:imported.created,automatic:false,historyHash:imported.historyHash,native:imported.native?{status:imported.native.status,bytes:imported.native.bytes,tokens:imported.native.tokens}:null}]};
      try{this.store.save();}catch(e){this.store.state.chats=priorChats;this.store.state.sessionStates=priorIndex;this.store.state.contextPolicies=priorPolicies;throw e;}
      // All files are committed. Audit/UI errors must not roll back a durable import.
      created.length=0;
      try{this.sessions.audit('session.bundle.imported',{chatId,stateId:id});this.sessions.onUpdate();}catch{}
      return {chatId,stateId:id,warnings,nativeIncluded:!!imported.native};
    } finally { bundle.archive.zip.close();for(const file of created)await fsp.rm(file,{force:true}).catch(()=>{});await fsp.rm(stage,{recursive:true,force:true}); }
  }
}

module.exports={BundleService,validateCheckpoint};
