'use strict';
// Actual desktop and authenticated browser UI. Uses only disposable test profiles.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
async function run({win,browser,wait,result,root,restart}){
 const desktop=s=>win.webContents.executeJavaScript(s,true),web=s=>browser.webContents.executeJavaScript(s,true);
 await wait(()=>web('!!window.InferintUIHelp'),'shared interface help ready');
 // The availability journey leaves its setup dialog open. Finish that screen
 // before testing keyboard focus in the desktop conversation underneath it.
 await desktop('[...document.querySelectorAll("dialog[open]")].forEach(d=>d.close())');
 for(const [name,js]of [['desktop',desktop],['portal',web]]){
  const coverage=await js('(()=>{InferintUIHelp.refresh();return InferintUIHelp.audit()})()');
  assert.ok(coverage.controls>100,JSON.stringify(coverage));assert.equal(coverage.covered,coverage.controls);assert.deepEqual(coverage.uncovered,[]);assert.ok(coverage.panels>=8);
  if(restart){
   if(name==='desktop'){assert.equal(await js('InferintUIHelp.enabled()'),false);await js('document.getElementById("ui-tooltips-toggle").click()');result.desktopHelpPreferenceSurvivesRestart=true;}
   else{assert.equal(await js('InferintUIHelp.enabled()'),true);result.portalFreshPrivateBrowserUsesDefault=true;}
  }
  else{
   // Hidden Electron test windows may change activeElement without dispatching
   // focusin. Deliver that browser event explicitly, keeping the real handler,
   // delay, tooltip and accessibility assertions unchanged.
   assert.equal(await js('(()=>{const n=document.getElementById("new-chat");n.scrollIntoView({block:"center"});n.focus();n.dispatchEvent(new FocusEvent("focusin",{bubbles:true}));return document.activeElement===n})()'),true);
   await wait(()=>js('!!document.getElementById("ui-help-tooltip")&&!document.getElementById("ui-help-tooltip").hidden'),'keyboard tooltip');
   if(name==='desktop')fs.writeFileSync(path.join(root,'interface-help-tooltip.png'),(await win.webContents.capturePage()).toPNG());
   assert.ok(await js('document.getElementById("new-chat").getAttribute("aria-describedby").includes("ui-help-tooltip")'));
   await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
   assert.equal(await js('document.getElementById("ui-help-tooltip").hidden'),true);
   await js('document.getElementById("ui-tooltips-toggle").click()');
   assert.equal(await js('InferintUIHelp.enabled()'),false);
   await js('InferintUIHelp.show(document.getElementById("prompt-mode"))');
   assert.equal(await js('document.getElementById("ui-help-tooltip").hidden'),true);
   await js('document.getElementById("ui-tooltips-toggle").click()');
   assert.equal(await js('InferintUIHelp.enabled()'),true);
   await js('document.querySelector("#view-chat .ui-panel-help").click()');
   assert.equal(await js('document.getElementById("ui-help-guide").open'),true);
   assert.ok(await js('document.querySelectorAll("#ui-help-guide dt").length>8'));
   if(name==='desktop')fs.writeFileSync(path.join(root,'interface-help-panel.png'),(await win.webContents.capturePage()).toPNG());
   await js('document.querySelector("#ui-help-guide button").click()');
   await js('(()=>{const d=document.createElement("dialog");d.id="help-test-modal";const h=document.createElement("h2");h.textContent="Modal help check";const n=document.createElement("input");n.id="help-test-field";n.setAttribute("aria-label","Example field");d.append(h,n);document.body.append(d);d.showModal();n.focus();n.dispatchEvent(new FocusEvent("focusin",{bubbles:true}));})()');
   await wait(()=>js('!!document.getElementById("ui-help-tooltip")&&!document.getElementById("ui-help-tooltip").hidden'),'dialog control tooltip');
   assert.equal(await js('document.getElementById("ui-help-tooltip").parentElement.id'),'help-test-modal');
   await js('document.getElementById("help-test-modal").close();document.getElementById("help-test-modal").remove()');
   result[name+'ModalHelpInTopLayer']=true;
  }
  result[name+'HelpCoverage']=coverage;
  if(!restart){
   await js('InferintUIHelp.setEnabled(false)');
   if(name==='portal'){
    await new Promise(resolve=>{browser.webContents.once('did-finish-load',resolve);browser.webContents.reload();});
    await wait(()=>web('!!window.InferintUIHelp&&document.body.dataset.onboarding==="false"'),'portal help preference after reload');
    assert.equal(await web('InferintUIHelp.enabled()'),false);result.portalHelpPreferenceSurvivesReload=true;
   }
  }
 }
 if(!restart){
  const screens={};
  for(const view of ['chat','servers','health','runners','coding','memory','cowork','vision','speech','web','extensions','logs']){
   await desktop('setView('+JSON.stringify(view)+')');
   await desktop('InferintUIHelp.refresh()');
   const r=await desktop('(()=>{const v=document.querySelector(".view:not([hidden])");const nodes=[...v.querySelectorAll("[data-ui-help]")];return {controls:nodes.length,missing:[...v.querySelectorAll("input,select,textarea,button,summary,progress,meter")].filter(n=>!n.closest(".ui-panel-help")&&!n.matches(".setting-help-trigger,[data-ui-help-toggle]")&&!n.dataset.uiHelp).map(n=>n.id),fallback:nodes.filter(n=>n.dataset.uiHelp==="context").map(n=>({id:n.id,label:InferintUIHelp.labelFor(n)}))}})()');
   assert.deepEqual(r.missing,[],view);screens[view]=r;
  }
  await desktop('setView("chat")');
  fs.writeFileSync(path.join(root,'interface-help-audit.json'),JSON.stringify(screens,null,2));
  const image=await win.webContents.capturePage();fs.writeFileSync(path.join(root,'interface-help.png'),image.toPNG());
 }
 result.interfaceHelp=true;
}
module.exports={run};
