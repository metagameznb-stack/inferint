'use strict';
// Image studio — the dedicated image creation workspace (advanced location).
// Doubles as the avatar creation workflow for the same generation pipeline via
// the mode toggle. Every action runs through the existing sprite IPC, so the
// local Klein workflow and ComfyUI backend behave identically to the desktop
// mascot workflow: same reference images, same job model, same library.
window.InferintImageStudio=(function(){
 let options={call:async()=>{throw Error('Image studio is not wired');},notice:()=>{}};
 let mode='image',status=null,opts=null,busy=false,backend='',promptText='',planText='';
 const $=id=>document.getElementById(id);
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
 function button(label,onclick,disabled){const b=el('button',null,label);b.type='button';b.onclick=onclick;if(disabled)b.disabled=true;return b;}
 async function refresh(){const rows=await Promise.all([options.call('sprite-status'),options.call('sprite-generation-options')]);status=rows[0];opts=rows[1];render();await refreshPlan().catch(()=>{});}
 function choices(){return (opts&&opts.generationChoices)||[];}
 function currentBackend(){const list=choices();return list.some(c=>c.id===backend)?backend:(list[0]&&list[0].id)||'';}
 async function run(fn){if(busy)return;busy=true;render();try{await fn();}catch(error){options.notice(error.message);}finally{busy=false;try{await refresh();}catch(_){}}}
 async function refreshPlan(){const id=currentBackend();planText='';const box=$('studio-plan');if(!id){if(box)box.textContent=(opts&&opts.localGenerator&&opts.localGenerator.reason)||'Generation setup is optional. No model is required for saved avatars, static images or imported sheets.';return;}try{const plan=await options.call('sprite-generation-plan',{backend:id});planText=(plan&&(plan.summary||plan.text||plan.reason))||'';}catch(error){planText=error.message;}const target=$('studio-plan');if(target)target.textContent=planText||'Plan unavailable for this backend.';}
 function generatorCard(panel){
  const card=el('section','card');card.append(el('h3',null,'Generation workflow'));
  const generator=status&&status.generator;
  card.append(el('p','muted',generator?'Configured: '+generator.adapter+(generator.backend?' · '+generator.backend:'')+(generator.endpoint?' · '+generator.endpoint:''):'No generation backend is configured yet. Local generation is optional — starters, references and imports never need a model.'));
  if(opts&&opts.generationWarning)card.append(el('p','muted',opts.generationWarning));
  if(opts&&opts.localGenerator&&opts.localGenerator.reason&&opts.localGenerator.status!=='ready')card.append(el('p','muted',opts.localGenerator.reason));
  const row=el('div','form-row');
  const select=el('select');select.id='studio-backend';
  for(const choice of choices()){const option=document.createElement('option');option.value=choice.id;option.textContent=choice.label||choice.id;select.append(option);}
  if(choices().length){for(const option of select.options)if(option.value===currentBackend())option.selected=true;select.onchange=()=>{backend=select.value;refreshPlan().catch(()=>{});};row.append(el('label',null,'Backend'));row.append(select);}
  card.append(row);
  const plan=el('p','muted');plan.id='studio-plan';plan.textContent=planText;card.append(plan);
  const actions=el('div','profile-actions');
  if(!generator&&opts&&opts.localGenerator&&opts.localGenerator.status!=='ready')actions.append(button('Prepare optional local generator…',()=>run(()=>options.call('sprite-generator-setup'))));
  if(status&&status.job)actions.append(button('Restore models from interrupted generation',()=>run(()=>options.call('sprite-recover'))));
  if(actions.childNodes.length)card.append(actions);
  panel.append(card);
 }
 function referenceCard(panel){
  const card=el('section','card');card.append(el('h3',null,'Reference image'));
  const reference=status&&status.reference;
  card.append(el('p','muted',reference?'Reference ready: '+reference.name:'Choose a reference picture. Generated images and avatars are built from it; 1–4 references are supported by the local workflow.'));
  const actions=el('div','profile-actions');
  actions.append(button('Choose reference image…',()=>run(()=>options.call('sprite-reference'))));
  actions.append(button('Use reference as static avatar',()=>run(()=>options.call('sprite-use-static'))));
  card.append(actions);
  const preview=el('img');preview.id='studio-reference-preview';preview.alt='Selected reference';preview.hidden=true;
  card.append(preview);
  panel.append(card);
  if(reference)options.call('sprite-reference-preview').then(row=>{const target=$('studio-reference-preview');if(target&&row&&row.imageData){target.src=row.imageData;target.hidden=false;}}).catch(()=>{});
 }
 function imageMode(panel){
  const card=el('section','card');card.append(el('h3',null,'Create from a prompt and reference'));
  const prompt=el('textarea');prompt.id='studio-prompt';prompt.rows=2;prompt.maxLength=500;prompt.placeholder='Describe the image to create (style hints, subject, mood)…';
  prompt.value=promptText;prompt.oninput=()=>{promptText=prompt.value;};
  card.append(prompt);
  card.append(el('p','muted','The reference image carries the subject; the prompt shapes style and detail. Generation runs locally with your configured backend.'));
  const actions=el('div','profile-actions');
  actions.append(button(busy?'Working…':'Generate image',()=>run(()=>options.call('sprite-generate',{style:promptText,backend:currentBackend()||undefined})),busy));
  actions.append(button('Cancel',()=>run(()=>options.call('sprite-cancel')),busy));
  card.append(actions);
  if(status&&status.job)card.append(el('p','muted','Job '+status.job.id+' · phase: '+status.job.phase));
  panel.append(card);
 }
 function avatarMode(panel){
  const card=el('section','card');card.append(el('h3',null,'Avatar creation'));
  card.append(el('p','muted','The same workflow as the desktop mascot: pick a starter, choose a reference, import a sheet, or generate an animated sprite sheet from references plus style hints.'));
  const builtins=(status&&status.builtins)||[];
  if(builtins.length){const grid=el('div','profile-actions');for(const item of builtins)grid.append(button(item.name,()=>run(()=>options.call('sprite-starter',item.id))));card.append(grid);}
  const actions=el('div','profile-actions');
  actions.append(button('Import avatar sheet…',()=>run(()=>options.call('sprite-import'))));
  actions.append(button('Import generator profile…',()=>run(()=>options.call('sprite-generator-import'))));
  card.append(actions);
  panel.append(card);
 }
 function library(panel){
  const avatars=(status&&status.avatars)||[];
  if(!avatars.length)return;
  const card=el('section','card');card.append(el('h3',null,'Library'));
  const grid=el('div','extension-grid');
  for(const avatar of avatars){const item=el('article','card');
   if(avatar.imageData){const img=el('img');img.src=avatar.imageData;img.alt=avatar.name||'avatar';img.className='studio-preview';item.append(img);}
   item.append(el('strong',null,avatar.name||avatar.id));
   if(avatar.active)item.append(el('span','tag','Active'));
   grid.append(item);}
  card.append(grid);panel.append(card);
 }
 function render(){
  const panel=$('image-studio-panel');if(!panel)return;
  panel.replaceChildren();
  const intro=el('div','section-intro');
  intro.append(el('h2',null,'Image studio.'));
  intro.append(el('p',null,status&&status.warning?status.warning:'Create images and avatars with your local generation workflow. The workspace doubles as the avatar creation workflow — switch modes below.'));
  panel.append(intro);
  const toggle=el('div','profile-actions');toggle.id='studio-modes';
  for(const [id,label] of [['image','Image creation'],['avatar','Avatar creation']]){
   const b=button(label,()=>{mode=id;render();});
   b.dataset.mode=id;b.setAttribute('aria-pressed',String(mode===id));
   if(mode===id)b.className='primary';
   toggle.append(b);}
  panel.append(toggle);
  generatorCard(panel);
  if(mode==='image'){imageMode(panel);referenceCard(panel);}else{avatarMode(panel);referenceCard(panel);}
  library(panel);
 }
 function init(value){options=value||options;render();refreshPlan().catch(()=>{});}
 function prefill(text){mode='image';promptText=String(text==null?'':text).slice(0,500);render();}
 function event(data){if(data&&data.type==='status'&&data.status){status=data.status;render();}}
 return {init,refresh,render,event,prefill,mode:()=>mode};
})();