'use strict';
const fs=require('node:fs'),path=require('node:path');
const {TextDecoder}=require('node:util');
const {LIMITS}=require('./service.cjs');
function registerMemory({handle,controls,store,dialog,window,emit,qwen}) {
  const client=controls.client;
  const drafts=new Map();
  const existing=chatId=>{if(!store.state.chats.some(chat=>chat.id===chatId))throw Error('Conversation not found');};
  const update=async(method,payload)=>{const result=await client.call(method,payload);await controls.refresh();emit();return result;};
  handle('memory-create',p=>update('memoryCreate',p));
  handle('memory-select',p=>{existing(p.chatId);return update('memorySelect',p);});
  handle('memory-selected',p=>{existing(p.chatId);return client.call('memorySelected',{chatId:p.chatId});});
  handle('memory-note',p=>update('memoryImport',{spaceId:p.spaceId,title:p.title,text:p.text,expectedRevision:p.expectedRevision,...(p.sourceId?{sourceId:p.sourceId}:{}),provenance:{kind:'note'}}));
  handle('memory-import-web',p=>update('memoryImportWeb',p));
  handle('memory-details',p=>client.call('memoryDetails',p));
  handle('memory-source',p=>client.call('memoryView',p));
  handle('memory-forget',p=>update('memoryForget',p));
  handle('memory-remember',p=>{if(p.sourceChatId)existing(p.sourceChatId);return update('memoryRemember',p);});
  handle('memory-correct',p=>update('memoryCorrect',p));
  handle('memory-forget-entry',p=>update('memoryForgetEntry',p));
  handle('memory-entries',p=>client.call('memoryEntries',p));
  handle('memory-chat-exclusion',p=>{existing(p.chatId);return update('memoryChatExclusion',p);});
  handle('memory-excluded-chats',()=>client.call('memoryExcludedChats',{}));
  // Item 9 step 3: the opt-in gate for automatic capture (default off). The
  // flag lives on the desktop store; the capture surface (memory/capture.cjs)
  // only offers the memory_remember tool while it is true, and proposals ride
  // the same entries authority as an explicit remember.
  handle('memory-auto-capture',p=>{
    // Read: undefined/null (legacy) or an object without an 'enabled' key
    // (the renderer's boot read sends {}). Write: an explicit boolean.
    if(p===undefined||p===null||(typeof p==='object'&&!('enabled' in p)))return {enabled:store.state.memoryAutoCapture===true};
    if(typeof p!=='object'||typeof p.enabled!=='boolean')throw Error('Invalid auto-capture flag');
    store.state.memoryAutoCapture=p.enabled;store.save();
    return {enabled:p.enabled};
  });
  handle('memory-search',async p=>{existing(p.chatId);const context=await client.call('memoryContext',{chatId:p.chatId});return client.call('memoryTool',{name:'cap_memory_search',args:{query:p.query,...(p.mode?{mode:p.mode}:{})},chatId:p.chatId,revision:context.revision});});
  handle('memory-import-file',async p=>{
    await controls.authorize('memory','memory.local');
    const chosen=await dialog.showOpenDialog(window(),{title:'Import UTF-8 text into this Memory Space',properties:['openFile'],filters:[{name:'Text and Markdown',extensions:['txt','md','markdown']}]});
    if(chosen.canceled||!chosen.filePaths.length)return {cancelled:true};
    const file=chosen.filePaths[0];if(!/\.(?:txt|md|markdown)$/i.test(file))throw Error('Choose a UTF-8 .txt or .md file');
    const fd=fs.openSync(file,'r');let bytes;
    try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size<1||stat.size>LIMITS.sourceBytes)throw Error('Text imports are limited to 256 KiB per source');bytes=Buffer.alloc(stat.size);if(fs.readSync(fd,bytes,0,bytes.length,0)!==bytes.length)throw Error('Source changed while importing');new TextDecoder('utf-8',{fatal:true}).decode(bytes);}finally{fs.closeSync(fd);}
    for(const[token,draft]of drafts)if(draft.expires<Date.now())drafts.delete(token);
    if(drafts.size>=2)throw Error('Close or save the earlier file previews first');
    const token=require('node:crypto').randomUUID(),title=path.basename(file),body=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    drafts.set(token,{bytes,title,spaceId:p.spaceId,expectedRevision:p.expectedRevision,...(p.sourceId?{sourceId:p.sourceId}:{}),expires:Date.now()+300000});
    const timer=setTimeout(()=>drafts.delete(token),300000);timer.unref();
    return {token,title,bytes:bytes.length,text:body.slice(0,12000),totalCharacters:body.length};
  });
  handle('memory-file-cancel',p=>({cancelled:drafts.delete(p.token)}));
  handle('memory-file-save',async p=>{
    const draft=drafts.get(p.token);if(!draft||draft.expires<Date.now())throw Error('File preview expired; select the file again');
    await controls.authorize('memory','memory.local');drafts.delete(p.token);
    const asset=await client.importAsset({ownerId:'memory-import',audienceId:'local-owner',sourceRef:'memory-import:'+draft.spaceId,mime:'text/plain',bytes:draft.bytes.length},[draft.bytes]);
    return update('memoryImportAsset',{assetId:asset.id,spaceId:draft.spaceId,title:draft.title,expectedRevision:draft.expectedRevision,...(draft.sourceId?{sourceId:draft.sourceId}:{})});
  });
  handle('memory-export',async p=>{
    const chosen=await dialog.showSaveDialog(window(),{title:'Export readable memory sources — this file contains private text',defaultPath:'memory-space.json',filters:[{name:'Memory sources JSON',extensions:['json']}]});
    if(chosen.canceled||!chosen.filePath)return {cancelled:true};
    const manifest=await client.call('memoryExport',{spaceId:p.spaceId});
    try{const chunks=[];let total=0;for(let sequence=0;sequence<1024;sequence++){const part=await client.call('assetRead',{id:manifest.id,ownerId:'memory-export',audienceId:'local-owner',sequence}),bytes=Buffer.from(part.data,'base64');chunks.push(bytes);total+=bytes.length;if(total>25*1024**2)throw Error('Export exceeds its budget');if(part.last)break;}
      const bytes=Buffer.concat(chunks);if(total!==manifest.bytes||require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==manifest.sha256)throw Error('Memory export integrity failed');
      fs.writeFileSync(chosen.filePath,bytes,{mode:0o600});return {saved:true,sourcesIncluded:true};
    }finally{await client.call('memoryDiscardExport',{id:manifest.id});}
  });
  handle('memory-embedding-status',p=>client.call('memoryEmbeddingStatus',{spaceId:p.spaceId}));
  handle('memory-embedding-build',async p=>{await qwen?.assertBuildAllowed(p.profileId);return update('memoryEmbeddingBuild',p);});
  handle('memory-embedding-pause',p=>update('memoryEmbeddingPause',p));
  handle('memory-embedding-remove',p=>update('memoryEmbeddingRemove',p));
  handle('memory-retrieval',p=>update('memoryRetrieval',p));
  handle('memory-qwen-status',()=>qwen.status());
  handle('memory-qwen-gpu-runtime',async()=>{await controls.authorize('memory','memory.local');const chosen=await dialog.showOpenDialog(window(),{properties:['openFile'],...(process.platform==='linux'?{title:'Choose the verified llama.cpp b11960 AMD Vulkan llama-server'}:{title:'Choose the verified llama.cpp b11960 CUDA 13.4 server',filters:[{name:'llama.cpp server',extensions:['exe']}]})});if(chosen.canceled||!chosen.filePaths.length)return {cancelled:true};return qwen.setGpu(chosen.filePaths[0]);});
  handle('memory-qwen-start',async p=>{if(!p||Object.keys(p).some(k=>!['spaceId','compute'].includes(k)))throw Error('Invalid Qwen setup');await controls.authorize('memory','memory.local');try{await client.call('modelResourcesNeed',{owner:'memory'});await qwen.start(p.compute);await controls.authorize('memory','memory.local');const status=await client.call('memoryEmbeddingStatus',{spaceId:p.spaceId}),profile=await qwen.registerProfile(status.profiles,input=>client.call('memoryEmbeddingProbe',input));await controls.authorize('memory','memory.local');return {...await qwen.status(),profile};}catch(error){await qwen.stop();throw error;}});
  handle('memory-qwen-stop',async()=>{await controls.authorize('memory','memory.local');if(qwen.profileId)await client.call('memoryEmbeddingPauseBackground',{profileId:qwen.profileId});return qwen.stop();});
  handle('memory-embedding-probe',async p=>{
    await controls.authorize('memory','memory.local');
    const model=await dialog.showOpenDialog(window(),{title:'Select the GGUF model already loaded by your local embedding server',properties:['openFile'],filters:[{name:'GGUF embedding model',extensions:['gguf']}]});if(model.canceled||!model.filePaths.length)return {cancelled:true};
    const runtime=await dialog.showOpenDialog(window(),{title:'Select that local llama.cpp server executable for identity verification',properties:['openFile']});if(runtime.canceled||!runtime.filePaths.length)return {cancelled:true};
    return client.call('memoryEmbeddingProbe',{endpoint:p.endpoint,model:p.model,pooling:p.pooling,queryPrefix:p.queryPrefix,documentPrefix:p.documentPrefix,maxTokens:p.maxTokens,key:p.key||'',modelPath:model.filePaths[0],runtimePath:runtime.filePaths[0]});
  });
}
module.exports={registerMemory};
