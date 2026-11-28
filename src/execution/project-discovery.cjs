'use strict';
const fs=require('node:fs'),path=require('node:path');
const {validateConfig}=require('../tasks/workspace.cjs');
function executable(name,root,environment=process.env){
 for(const folder of (environment.PATH||environment.Path||'').split(path.delimiter)){
  if(!folder||/WindowsApps/i.test(folder))continue;const candidate=path.resolve(folder,name+(process.platform==='win32'?'.exe':'')),relative=path.relative(path.resolve(root),candidate);
  if(relative===''||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))continue;
  try{if(fs.statSync(candidate).isFile())return candidate;}catch{}
 }return null;
}
function discoverProject(root,{dataRoot,environment=process.env}={}){
 validateConfig({root,commands:[],verifications:[]},{dataRoot});const suggestions=[],warnings=[],sources=[];
 function read(name){const file=path.join(root,name);try{const st=fs.lstatSync(file);if(st.isSymbolicLink()||!st.isFile()||st.size>1024**2){warnings.push(name+' is not a bounded regular metadata file');return null;}sources.push(name);return fs.readFileSync(file,'utf8');}catch(e){if(e.code!=='ENOENT')warnings.push(name+': '+e.message);return null;}}
 const node=executable('node',root,environment),python=executable(process.platform==='win32'?'python':'python3',root,environment),cargo=executable('cargo',root,environment),go=executable('go',root,environment);
 const packageText=read('package.json');if(packageText){try{const data=JSON.parse(packageText),npm=node&&path.join(path.dirname(node),'node_modules','npm','bin','npm-cli.js');
  for(const name of ['test','build','lint','typecheck'])if(typeof data.scripts?.[name]==='string'&&data.scripts[name].length<=8000){
   if(node&&npm&&fs.existsSync(npm))suggestions.push({name,executable:node,args:[npm,'run',name],timeoutMs:60000,source:'package.json scripts.'+name,explanation:data.scripts[name],validated:false});else warnings.push('package.json declares '+name+'; choose Node and its npm CLI manually because executable discovery is incomplete.');
  }
 }catch{warnings.push('package.json could not be parsed; no scripts were loaded or executed.');}}
 const pyproject=read('pyproject.toml'),pytest=read('pytest.ini');if(pyproject||pytest){if(python)suggestions.push({name:'test-python',executable:python,args:['-m','pytest'],timeoutMs:60000,source:pytest?'pytest.ini':'pyproject.toml',explanation:'Suggested pytest invocation. Its installation and project configuration have not been executed or verified.',validated:false});else warnings.push('Python metadata found; choose the Python executable manually.');}
 if(read('Cargo.toml')){if(cargo)suggestions.push({name:'test-rust',executable:cargo,args:['test','--offline'],timeoutMs:120000,source:'Cargo.toml',explanation:'Offline Cargo tests; dependencies must already be available.',validated:false});else warnings.push('Cargo.toml found; Cargo is not located.');}
 if(read('go.mod')){if(go)suggestions.push({name:'test-go',executable:go,args:['test','./...'],timeoutMs:120000,source:'go.mod',explanation:'Go tests can execute project code and may require dependency access. Review the execution/network policy.',validated:false});else warnings.push('go.mod found; Go is not located.');}
 return {schema:'harbor.project-discovery/1',root,sources,suggestions,warnings,executedCommands:0,notice:'Metadata suggestions only. No repository code, package installation or executable probes ran.'};
}
module.exports={discoverProject,executable};
