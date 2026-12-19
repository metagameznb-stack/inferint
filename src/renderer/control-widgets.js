/* Reusable, schema-driven controls. No runner, IPC, or model dependencies. */

(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.InferintControlWidgets=api;})(globalThis,function(){

'use strict';

const TITLES={response:'Response length',sampling:'Response style',placement:'GPU placement',batching:'Batching',generation:'Generation',capacity:'Conversation size & simultaneous requests',compute:'Compute',cache:'Conversation memory',extension:'Context extension / YaRN','extension-advanced':'Advanced YaRN tuning',other:'Other controls'};

function descriptor(def,value){return {id:def.id,widget:def.type==='boolean'?'toggle':def.type==='enum'?'choice':'slider',group:def.ui?.group||'other',step:def.ui?.step??(def.type==='integer'?1:0.01),min:def.min,max:def.max,value:value??null,known:value!==undefined&&value!==null};}

function grouped(defs){const groups=new Map();for(const def of defs){const id=def.ui?.group||'other';if(!groups.has(id))groups.set(id,{id,title:TITLES[id]||id,settings:[]});groups.get(id).settings.push(def);}return [...groups.values()];}

function render(defs,{reloadScope='',overrides={},values={},defaults={},locked=false,onChange=()=>{}}={}){

 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};

 const modules=node('div','control-modules'),staged={...values,...overrides},helpBindings=[];function dependencies(){for(const field of modules.querySelectorAll('[data-requires-setting]'))field.dataset.dependencyInactive=String(staged[field.dataset.requiresSetting]!==field.dataset.requiresValue);setLocked(modules,locked);for(const update of helpBindings)update();}

 for(const group of grouped(defs)){const module=node('section','control-module');module.dataset.module=group.id;module.append(node('h3',null,group.title));const body=node('div','module-fields');

 for(const originalDef of group.settings){const def=globalThis.InferintSettingHelp?.decorate(originalDef)||originalDef;const request=def.scope==='next-request',defaultText=def.defaultModeLabel||'Runner default',unknownText=def.unknownLabel||'Not reported',initial=request?(overrides[def.id]??null):(values[def.id]??null),meta=descriptor(def,initial);let selected=initial,dirty=false,useDefault=request&&initial===null;const field=node('div','modular-setting');field.dataset.settingId=def.id;field.controlDefinition=def;field.dataset.compatible=String(def.available!==false);if(def.requires){field.dataset.requiresSetting=def.requires.setting;field.dataset.requiresValue=def.requires.value;}if(def.compatibility&&!globalThis.InferintSettingTooltips)field.append(node('p','compatibility-note',def.compatibility.status+': '+def.compatibility.reason));

 const top=node('div','widget-heading'),label=node('label',null,def.label),scope=node('span','setting-source',request?'Next request':/process restart/i.test(reloadScope)?'Server restart required':'Reload required');top.append(label);if(globalThis.InferintSettingTooltips){const context=()=>({values:staged,value:staged[def.id],dirty:field.dataset.dirty==='true'});const trigger=InferintSettingTooltips.button(def,context),support=node('span','setting-support'),advice=node('span','setting-advice'),line=node('div','setting-status-line');top.append(trigger);line.append(support,advice);field.append(line);helpBindings.push(()=>{const d=InferintSettingHelp.describe(def,context());support.textContent=d.status;support.dataset.support=def.available===false?'unavailable':d.status.includes('Conditionally')?'conditional':'supported';support.title=d.reason;advice.hidden=!d.notRecommended&&!d.invalid;advice.textContent=d.invalid?'Invalid value / prerequisite':'Not recommended';InferintSettingTooltips.refresh(trigger);});}top.append(scope);field.append(top);const state=node('div','widget-value',initial===null?(request?defaultText:unknownText):typeof initial==='boolean'?(initial?'On':'Off'):String(initial)),observed=node('small','muted',request?'Runner default: '+(defaults[def.id]??'not reported'):(def.observedLabel||'Observed')+': '+(initial===null?'not reported':String(initial)));state.setAttribute('aria-live','polite');field.append(state,observed);if(def.rangeSource)field.append(node('small','muted','Range: '+def.rangeSource));

 const row=node('div','widget-input-row'),help=node('small','widget-help muted',request?'Applies to Inferint requests; global runner defaults stay separate.':'Changes are staged until reviewed and applied.');

 if(def.requires)help.dataset.dependencyHelp=def.requires.setting==='rope_scaling'?' Select YaRN to enable this parameter.':def.requires.setting==='gpu_layer_mode'?' Select custom GPU placement to enable this parameter.':' Select the required setting to enable this parameter.';const reset=node('button','widget-reset','Reset draft');reset.type='button';reset.dataset.widgetInput='';reset.dataset.inactive='true';reset.disabled=true;

 function commit(value,valid=true){selected=value;staged[def.id]=value;dirty=!Object.is(value,initial);field.dataset.dirty=String(dirty);field.dataset.invalid=String(!valid);reset.dataset.inactive=String(!dirty&&valid);reset.disabled=locked||(!dirty&&valid);state.textContent=valid?(dirty?'Staged: ':'')+(value===null?(request?defaultText:'Unknown'):typeof value==='boolean'?(value?'On':'Off'):String(value)):'Enter a valid value';onChange(def.id,dirty?value:undefined,{valid});dependencies();}

 function manage(n,inactive=false){n.dataset.widgetInput='';n.dataset.inactive=String(inactive);n.disabled=locked||inactive;return n;}

 let refresh;

 if(meta.widget==='choice'){const select=node('select','setting-choice');select.dataset.settingInput=def.id;select.id='control-'+def.id;label.htmlFor=select.id;select.setAttribute('aria-label',def.label);const unknown=node('option',null,unknownText+' — choose a value');unknown.value='';unknown.disabled=true;select.append(unknown);if(initial!==null&&!def.options.includes(initial)){const current=node('option',null,'Current: '+initial+' (read-only)');current.value=initial;current.disabled=true;select.append(current);}for(const option of def.options){const item=node('option',null,def.optionLabels?.[option]||option);item.value=option;if(def.disabledOptions?.[option]){item.disabled=true;item.title=def.disabledOptions[option];}select.append(item);}manage(select);refresh=()=>{select.value=selected??'';};select.onchange=()=>commit(select.value);row.append(select);refresh();}else if(meta.widget==='toggle'){

  const toggle=node('button','setting-toggle');toggle.type='button';toggle.dataset.settingInput=def.id;label.htmlFor='control-'+def.id;toggle.id=label.htmlFor;

  refresh=()=>{const known=selected!==null;toggle.setAttribute('role',known?'switch':'checkbox');toggle.setAttribute('aria-checked',known?String(selected):'mixed');toggle.dataset.value=known?String(selected):'unknown';toggle.replaceChildren(node('span','toggle-track'),node('span','toggle-label',known?(selected?'On':'Off'):'Unknown'));};

  manage(toggle);toggle.onclick=()=>{commit(selected===null?true:!selected);refresh();};row.append(toggle);refresh();

 }else{

  const range=node('input','setting-slider'),exact=node('input','setting-exact');range.type='range';exact.type='number';range.dataset.settingInput=def.id;range.setAttribute('aria-label',def.label+' slider');exact.setAttribute('aria-label',def.label+' exact value');label.htmlFor='control-'+def.id;exact.id=label.htmlFor;for(const input of [range,exact]){input.min=def.min;input.max=def.max;input.step=input===range?meta.step:(def.type==='integer'?1:meta.step);manage(input,!meta.known);}

  const choose=node('button','widget-choose',request?'Use custom value':'Set a value');choose.type='button';manage(choose);

  refresh=()=>{const active=selected!==null&&selected!==undefined&&!useDefault&&selected>=def.min&&selected<=def.max;range.dataset.inactive=String(!active);exact.dataset.inactive=String(!active);range.disabled=locked||!active;exact.disabled=locked||!active;range.value=active?selected:def.min;exact.value=active?selected:(selected!=null&&!useDefault?selected:'');exact.placeholder=useDefault?defaultText:'Unknown';range.style.visibility=active?'visible':'hidden';choose.hidden=active;};

  choose.onclick=()=>{useDefault=false;const knownDefault=def.suggestedValue??defaults[def.id],seed=typeof knownDefault==='number'&&knownDefault>=def.min&&knownDefault<=def.max?knownDefault:def.min;commit(seed);refresh();};

  range.oninput=()=>{useDefault=false;commit(Number(range.value));exact.setAttribute('aria-invalid','false');exact.value=range.value;};

  exact.oninput=()=>{const value=exact.value===''?NaN:Number(exact.value),valid=Number.isFinite(value)&&value>=def.min&&value<=def.max&&(def.type!=='integer'||Number.isInteger(value));exact.setAttribute('aria-invalid',String(!valid));commit(valid?value:undefined,valid);if(valid)range.value=value;};

  row.append(range,exact,choose);const bounds=node('div','slider-bounds');bounds.append(node('span',null,String(def.min)),node('span',null,String(def.max)));field.append(bounds);

  if(request){const defaultLabel=node('label','default-control'),toggle=node('input');toggle.type='checkbox';toggle.setAttribute('role','switch');toggle.setAttribute('aria-label','Use runner default for '+def.label);manage(toggle);toggle.checked=useDefault;toggle.onchange=()=>{useDefault=toggle.checked;if(useDefault)commit(null);else{const suggested=def.suggestedValue??defaults[def.id],seed=typeof suggested==='number'?Math.max(def.min,Math.min(def.max,suggested)):def.min;commit(seed);}refresh();};defaultLabel.append(toggle,node('span',null,def.defaultToggleLabel||'Use runner default'));field.append(defaultLabel);const prevRefresh=refresh;refresh=()=>{toggle.checked=useDefault;prevRefresh();};}

  refresh();

 }

 reset.onclick=()=>{selected=initial;useDefault=request&&initial===null;commit(initial);refresh();};row.append(reset);if(def.help)help.textContent=def.help;field.append(row,help);body.append(field);

 }

 module.append(body);modules.append(module);

 }

 dependencies();return modules;

}

function setLocked(panel,locked){for(const input of panel.querySelectorAll('[data-widget-input]'))input.disabled=locked||input.dataset.inactive==='true'||input.closest('.modular-setting')?.dataset.compatible==='false'||input.closest('.modular-setting')?.dataset.dependencyInactive==='true';}

return {descriptor,grouped,render,setLocked};

});

