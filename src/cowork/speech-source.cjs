'use strict';
// Resolve only evidence already displayed by this session, never renderer text.
function speechSource(state,p){
 if(!p||Object.keys(p).some(k=>!['kind','id','requestId'].includes(k))||!['observation','video','transcript','motion'].includes(p.kind)||typeof p.id!=='string'||p.id.length>100)throw Error('Choose a retained Co-work answer');
 const row=p.kind==='observation'?state.history.find(r=>r.id===p.id):p.kind==='video'?state.video.results.find(r=>r.id===p.id):p.kind==='motion'?state.video.timeline?.entries?.find(r=>['motion','motion-summary'].includes(r.kind)&&r.status==='complete'&&r.id===p.id):state.video.timeline?.entries?.find(r=>r.kind==='audio'&&r.status==='complete'&&r.id===p.id)||(state.video.transcript?.id===p.id?state.video.transcript:null);
 if(!row)throw Error('This Co-work answer is no longer available');
 const feature=p.kind==='observation'?(row.source.kind==='camera'?'vision.camera':'vision.screen'):'vision.video';
 const features=[feature,...(p.kind!=='transcript'?['vision.image']:[]),...(row.source?.kind==='browser'?['vision.browser']:[])];
 if(features.some(f=>!state.permissions?.[f]))throw Error('The source capability is unavailable');
 const text=row.explanation||row.text;if(typeof text!=='string'||!text.trim()||text.length>30000)throw Error('This answer exceeds the speech text budget or has no text');
 const caption=row.caption||(row.sourceName||'Selected video')+(p.kind==='video'?' @ '+row.time.toFixed(3)+'s':p.kind==='transcript'?' audio @ '+row.start.toFixed(2)+'s':'');
 return {text,features,chatId:row.chatId||null,source:{kind:'cowork',evidenceKind:p.kind,evidenceId:row.id,caption,chatId:row.chatId||null,untrusted:true},caption};
}
module.exports={speechSource};
