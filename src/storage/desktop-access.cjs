'use strict';
// Reading clipboard contents requires an explicit native confirmation. No global
// clipboard-read permission is granted to pages, subframes or remote clients.
async function paste({dialog,window,clipboard}){
 const result=await dialog.showMessageBox(window,{type:'question',title:'Paste clipboard text',message:'Read your clipboard and paste its text into this draft? Review it before sharing.',buttons:['Cancel','Paste text'],defaultId:0,cancelId:0});
 if(result.response!==1)return {cancelled:true};const text=clipboard.readText();if(Buffer.byteLength(text,'utf8')>2*1024**2)throw Error('Clipboard text is too large; paste a smaller excerpt');return {text};
}
function canWrite(w,permission,details,window,url){return permission==='clipboard-sanitized-write'&&w===window?.webContents&&details?.isMainFrame===true&&details.requestingUrl===url;}
module.exports={paste,canWrite};
