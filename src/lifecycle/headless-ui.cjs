'use strict';
// Portal-bound prompts keep the existing authenticated remote adapter. An
// unattended job must never open a native dialog/browser, hang awaiting clicks,
// or infer consent from the absence of a desktop.
function install({dialog,shell,current,onAttention=()=>{}}){
 const blocked=method=>{onAttention(method);return Error('This action needs your attention. Open it in the portal or switch to the desktop.');};
 for(const method of ['showMessageBox','showOpenDialog','showSaveDialog']){const remote=dialog[method].bind(dialog);dialog[method]=(...args)=>current()?remote(...args):Promise.reject(blocked(method));}
 const error=dialog.showErrorBox.bind(dialog);dialog.showErrorBox=(...args)=>{if(current())return error(...args);onAttention('showErrorBox');};
 for(const method of ['showMessageBoxSync','showOpenDialogSync','showSaveDialogSync'])if(typeof dialog[method]==='function')dialog[method]=()=>{throw blocked(method);};
 for(const method of ['openExternal','openPath','showItemInFolder']){const remote=shell[method].bind(shell);shell[method]=(...args)=>{if(current())return remote(...args);throw blocked(method);};}
}
module.exports={install};
