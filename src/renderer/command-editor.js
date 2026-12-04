'use strict';
(function(){
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 function field(parent,label,value,type='text'){const wrapper=el('label',label),input=el('input');input.type=type;input.value=String(value??'');wrapper.append(input);parent.append(wrapper);return input;}
 window.InferintCommandEditor={
  mount(parent,{commands=[],call}){
   const root=el('section'),advanced=el('details'),json=el('textarea'),rows=el('div'),suggestions=el('div'),notice=el('p');
   root.className='command-editor';advanced.append(el('summary','Advanced JSON import/export'));json.rows=7;json.setAttribute('aria-label','Command recipes JSON');json.value=JSON.stringify(commands,null,2);advanced.append(json);root.append(advanced,rows,suggestions,notice);parent.append(root);
   let models=[];
   const serialize=()=>{const values=models.map(m=>({name:m.name.value,executable:m.executable.value,args:m.arguments.map(a=>a.value),timeoutMs:Number(m.timeout.value)}));json.value=JSON.stringify(values,null,2);return values;};
   const add=recipe=>{
    const card=el('fieldset'),legend=el('legend','Command recipe');card.append(legend);const model={card,arguments:[]};
    model.name=field(card,'Recipe name',recipe.name||'check');model.executable=field(card,'Executable path',recipe.executable||'');
    const choose=el('button','Choose executable');choose.type='button';choose.onclick=async()=>{const picked=await call('task-pick-command');if(picked){model.executable.value=picked;serialize();}};card.append(choose);
    const args=el('div');card.append(args);const addArgument=value=>{const row=el('div'),input=el('input'),remove=el('button','Remove argument');input.value=value;input.setAttribute('aria-label','Literal command argument');remove.type='button';row.append(input,remove);args.append(row);model.arguments.push(input);input.oninput=serialize;remove.onclick=()=>{model.arguments=model.arguments.filter(a=>a!==input);row.remove();serialize();};};
    for(const value of recipe.args||[])addArgument(value);
    const more=el('button','Add argument');more.type='button';more.onclick=()=>{addArgument('');serialize();};card.append(more);
    model.timeout=field(card,'Timeout in milliseconds (up to 30 minutes)',recipe.timeoutMs||60000,'number');model.timeout.min='100';model.timeout.max='1800000';
    if(recipe.source)card.append(el('p','Suggestion source: '+recipe.source+' — '+(recipe.explanation||'Review before approval.')));
    const remove=el('button','Remove recipe');remove.type='button';remove.onclick=()=>{models=models.filter(m=>m!==model);card.remove();serialize();};card.append(remove);for(const input of [model.name,model.executable,model.timeout])input.oninput=serialize;
    models.push(model);rows.append(card);serialize();return model;
   };
   for(const recipe of commands)add(recipe);
   const blank=el('button','Add command');blank.type='button';blank.onclick=()=>add({name:'check'+(models.length||''),args:[]});root.append(blank);
   const apply=el('button','Load JSON into editor');apply.type='button';apply.onclick=()=>{try{const recipes=JSON.parse(json.value);if(!Array.isArray(recipes)||recipes.length>20)throw Error('Use an array of up to 20 recipes');rows.replaceChildren();models=[];for(const recipe of recipes)add(recipe);notice.textContent='Recipes loaded. Review every field before approval.';}catch(e){notice.textContent=e.message;}};advanced.append(apply);
   return {json,add,rebase(from,to){const prefix=from.replace(/\\/g,'/').replace(/\/$/,'')+'/';for(const model of models)for(const arg of model.arguments){const value=arg.value.replace(/\\/g,'/');if(value.toLowerCase().startsWith(prefix.toLowerCase()))arg.value=to.replace(/\\/g,'/')+'/'+value.slice(prefix.length);}serialize();notice.textContent='Project argument paths updated for the worktree. Review every command before approval.';},discover(result){suggestions.replaceChildren(el('p',result.notice));for(const recipe of result.suggestions){const button=el('button','Add suggested '+recipe.name);button.type='button';button.onclick=()=>add(recipe);suggestions.append(el('p',recipe.source+': '+recipe.explanation),button);}for(const warning of result.warnings)suggestions.append(el('p',warning));}};
  }
 };
})();
