'use strict';
const GEMMA='gemma4-e2b-q4';
function selection(value={}){const route=value.route??(value.describe?'custom':'auto'),compute=value.compute??'auto';if(!['auto','resident','gemma','custom'].includes(route)||!['auto','cpu','cuda'].includes(compute))throw Error('Choose a supported vision source and compute mode');return {ocr:value.ocr??'english-ocr-fast',describe:value.describe??null,route,compute};}
function routeVision(selected,resident,profiles){
 selected=selection(selected);
 if(selected.route==='resident'&&resident?.support==='unknown')return {kind:'resident',label:'Resident · '+resident.model,reason:'Resident selected explicitly. The endpoint does not report image capability; errors will be shown without a secondary-model retry.'};
 if(selected.route==='resident'||selected.route==='auto'&&resident?.support==='yes')return resident?.support==='yes'?{kind:'resident',label:'Resident · '+resident.model,reason:'The running resident endpoint supports image input.'}:{kind:'blocked',reason:resident?.reason||'Resident image support is not confirmed.'};
 if(selected.route==='auto'&&resident?.support!=='no')return {kind:'blocked',reason:(resident?.reason||'Resident image support is unknown.')+' Choose Gemma or your own model explicitly, or refresh the resident connection.'};
 const id=selected.route==='custom'?selected.describe:GEMMA,profile=profiles.find(p=>p.id===id&&p.engine==='mtmd');
 if(!profile)return {kind:'blocked',reason:selected.route==='custom'?'Select an imported or other compatible vision model.':'Gemma 4 E2B is not staged. Set up the local Gemma assets to use the secondary model.'};
 return {kind:'secondary',id:profile.id,label:profile.label,reason:selected.route==='auto'?'The running resident endpoint reports no image input; Gemma will load only for this analysis.':'A separate vision model was explicitly selected.'};
}
module.exports={GEMMA,selection,routeVision};
