'use strict';
class ResidentRecognizer{
 constructor(config){this.config=config;this.parts=[];this.bytes=0;this.controller=null;}
 async start(){this.info={ready:true,resident:true,model:this.config.model,streaming:false};return this.info;}
 async connect(options){this.options=options;this.parts=[];this.bytes=0;this.controller=new AbortController();}
 frame(bytes){if(!this.controller||this.controller.signal.aborted)throw Error('Resident capture is not active');if(this.bytes+bytes.length>1920000)throw Error('Resident dictation is limited to 60 seconds');this.parts.push(Buffer.from(bytes));this.bytes+=bytes.length;}
 async commit(){const controller=this.controller;if(!controller)throw Error('Resident capture is not active');const data=Buffer.concat(this.parts).toString('base64');this.parts=[];this.bytes=0;const row=await this.config.host({method:'speechResidentTranscribe',...this.config.binding,data},controller.signal);controller.signal.throwIfAborted();this.provider=row.provider;this.options.onText({type:'conversation.item.input_audio_transcription.completed',event_id:'resident-final',transcript:row.text});}
 disconnect(){this.controller?.abort();this.controller=null;this.parts=[];this.bytes=0;}
 close(){this.disconnect();this.info=null;}
}
class ResidentSynthesizer{
 constructor(config){this.config=config;this.pending=null;}
 async start(){this.info={ready:true,resident:true,warmed:true,model:this.config.model,speakers:this.config.voices?.length||1,voices:this.config.voices};return this.info;}
 async synthesize(text,{speaker=0,id}={}){if(this.pending)throw Error('Resident speech queue is full');const pending={controller:new AbortController()};this.pending=pending;try{return await this.config.host({method:'speechResidentSynthesize',...this.config.binding,text,speaker,segmentId:id},pending.controller.signal);}finally{if(this.pending===pending)this.pending=null;}}
 close(){this.pending?.controller.abort();this.pending=null;this.info=null;}
}
module.exports={ResidentRecognizer,ResidentSynthesizer};
