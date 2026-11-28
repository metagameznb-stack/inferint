'use strict';
const path=require('node:path'),bases=require('../resources/vision/base-candidates.json'),vision=require('../resources/vision/candidates.json');
function baseSetup(root,state,id='qwen35-4b'){
 const saved=state.environment.approved.process,executable=saved.executable.value,p=bases.profiles.find(p=>p.id===id);if(!p)throw Error('Unknown benchmark base profile');
 if(id==='qwen35-4b'){const args=[...saved.arguments.value],modelFile=args[args.indexOf('--model')+1],projectorFile=args[args.indexOf('--mmproj')+1];if(!/Qwen3\.5-4B-Q4_K_M\.gguf$/.test(modelFile))throw Error('Saved model differs from authorized Qwen3.5-4B');return {executable,args,modelFile,projectorFile,model:'harbor-qwen3.5-4b',port:18082,source:'Saved Qwen3.5-4B setup on a dedicated test port; saved settings unchanged'};}
 const v=p.visionProfile&&vision.profiles.find(v=>v.id===p.visionProfile),directory=path.join(root,'.cache/vision',v?'models':'base-models',v?.id||p.id),modelFile=path.join(directory,(v||p).model.file),projectorFile=v&&path.join(directory,v.projector.file),model='benchmark-'+id,args=['--model',modelFile,'--host','127.0.0.1','--port',String(p.port),'--ctx-size','16384','--parallel','2','--n-gpu-layers','999','--flash-attn','on','--threads','8','--threads-batch','8','--jinja','--reasoning','off','--alias',model,'--slots'];if(projectorFile)args.push('--mmproj',projectorFile);
 return {executable,args,modelFile,projectorFile,model,port:p.port,modelPin:(v||p).model,projectorPin:v?.projector,source:'Isolated benchmark configuration from resources/vision/base-candidates.json; no saved runner edits'};
}
module.exports={baseSetup};
