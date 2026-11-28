'use strict';
function selection(value,profiles,{saved=false}={}){
 const ids=value||require('./deployment.cjs').defaults(profiles),routes={},compute={};
 for(const kind of ['stt','tts']){routes[kind]=ids.routes?.[kind]??(saved?'custom':'auto');compute[kind]=ids.compute?.[kind]??(routes[kind]==='custom'?(profiles.find(p=>p.id===ids[kind])?.compute||'cpu'):'auto');if(!['auto','resident','local','custom'].includes(routes[kind])||!['auto','cpu','cuda'].includes(compute[kind]))throw Error('Choose a supported speech source and compute mode');}
 return {stt:ids.stt,tts:ids.tts,routes,compute};
}
function routeSpeech(kind,selected,resident,profiles){
 const preference=selected.routes?.[kind]||'custom',status=resident?.[kind]||{support:'unavailable',reason:'Select a conversation to check resident audio.'};
 if(preference==='resident'||preference==='auto'&&status.support==='yes')return status.support==='yes'||preference==='resident'&&status.support==='unknown'?{kind:'resident',label:'Resident · '+resident.model,identity:resident.identity,protocol:status.protocol,reason:status.support==='yes'?'The running model reports '+(kind==='stt'?'audio input.':'speech output.'):'Resident selected explicitly; audio capability is unconfirmed.'}:{kind:'blocked',reason:status.reason||'Resident speech support is unconfirmed.'};
 if(preference==='auto'&&status.support!=='no')return {kind:'blocked',reason:(status.reason||'Resident audio capability is unknown.')+' Choose a local source explicitly or reconnect the resident.'};
 const profile=preference==='custom'?profiles.find(p=>p.id===selected[kind]&&p.modality===kind):profiles.find(p=>p.id===(kind==='stt'?'english-stt-cpu':'english-tts-cpu'))||profiles.find(p=>p.modality===kind&&p.compute==='cpu'&&(kind==='stt'||p.engine==='magpie'));
 return profile?{kind:'local',id:profile.id,label:profile.label,reason:preference==='auto'?'Resident does not report this audio capability; local fallback loads on demand.':'Local speech model selected explicitly.'}:{kind:'blocked',reason:'Select an available local '+kind.toUpperCase()+' profile.'};
}
module.exports={selection,routeSpeech};
