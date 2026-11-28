'use strict';
function observation(name,result){
 let value;try{value=JSON.parse(result);}catch{return {kind:'observation',value:result};}
 if(name==='write_file'||name==='edit_file')return {kind:'artifact',path:value.path,before:value.beforeSha256,sha256:value.sha256,value:{path:value.path,sha256:value.sha256}};
 if(name==='read_file')return {kind:'file',value:{path:value.path,sha256:value.sha256}};
 if(name==='run_command'||name==='verify_command')return {kind:'test',value:{command:value.command,status:value.status,exitCode:value.exitCode,changes:value.appliedChanges||[]}};
 if(name==='search_files')return {kind:'diagnostic',value:value.matches};
 return {kind:'observation',value};
}
module.exports={observation};
