'use strict';
const fs=require('node:fs'),path=require('node:path');
const {execute,locateGit}=require('./git.cjs');
const loginOK=s=>typeof s==='string'&&/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(s);
const repositoryOK=s=>typeof s==='string'&&s.length<=100&&/^[A-Za-z0-9_.-]+$/.test(s)&&!['.','..','.git'].includes(s);
function repoName(value){const parts=String(value||'').split('/');if(parts.length!==2||!loginOK(parts[0])||!repositoryOK(parts[1]))throw Error('Choose a valid GitHub owner/repository');return parts.join('/');}
function helper(git){if(!git)return null;const candidates=[path.resolve(path.dirname(git),'../mingw64/bin/git-credential-manager.exe'),path.join(path.dirname(git),process.platform==='win32'?'git-credential-manager.exe':'git-credential-manager')];return candidates.find(p=>fs.existsSync(p))||null;}
class GitHub {
 constructor({store,run=execute,fetcher=fetch,git=locateGit(),credentialHelper=helper(git)}){Object.assign(this,{store,run,fetcher,git,credentialHelper});this.token=null;this.epoch=0;this.active=false;}
 status(){return {available:!!this.git&&!!this.credentialHelper,account:this.store.state.githubConnection||null,busy:this.active};}
 async connect(){if(this.active)throw Error('GitHub sign-in is already running');if(!this.credentialHelper)throw Error('Git Credential Manager is required for browser sign-in');this.active=true;this.authAbort=new AbortController();try{const r=await this.run(this.credentialHelper,['github','login','--url','https://github.com','--browser'],{cwd:this.store.root,timeout:180000,maxBytes:65536,signal:this.authAbort.signal});if(r.code!==0)throw Error('GitHub browser sign-in did not complete');const list=await this.run(this.credentialHelper,['github','list','--url','https://github.com','--no-ui'],{cwd:this.store.root,maxBytes:65536});if(list.code!==0)throw Error('GitHub account list could not be read');const accounts=[...new Set(list.stdout.toString('utf8').split(/\r?\n/).map(s=>s.trim()).filter(loginOK))];if(!accounts.length)throw Error('No signed-in GitHub account was returned');return {accounts};}finally{this.active=false;this.authAbort=null;}}
 async credential(login){if(!loginOK(login)||!this.credentialHelper)throw Error('Choose a signed-in GitHub account');const r=await this.run(this.credentialHelper,['get','--no-ui'],{cwd:this.store.root,input:'protocol=https\nhost=github.com\nusername='+login+'\n\n',env:{GCM_INTERACTIVE:'never'},maxBytes:32768});if(r.code!==0)throw Error('GitHub credentials are unavailable. Connect again.');const fields=Object.fromEntries(r.stdout.toString('utf8').split(/\r?\n/).filter(s=>s.includes('=')).map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));if(typeof fields.password!=='string'||!fields.password||fields.password.length>8192||/[\r\n]/.test(fields.password))throw Error('No usable GitHub credential returned');return fields.password;}
 async request(route,token,{method='GET',body}={}){
  const read=method==='GET'&&body===undefined&&/^(?:\/user|\/user\/repos\?per_page=50&sort=pushed&page=\d+|\/repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)$/.test(route);
  const create=method==='POST'&&route==='/user/repos'&&body?.private===true&&body.auto_init===true&&repositoryOK(body.name)&&Object.keys(body).every(k=>['name','private','auto_init','description'].includes(k));
  if(!read&&!create)throw Error('Unsupported GitHub operation');
  let response;
  try{response=await this.fetcher('https://api.github.com'+route,{method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2026-03-10','User-Agent':'Inferint-local-harness',...(create?{'Content-Type':'application/json'}:{})},...(create?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(20000)});}
  catch{throw Error(create?'Repository creation could not be confirmed. Check GitHub before trying again; an existing repository can be selected instead.':'GitHub could not be reached');}
  if(!response.ok)throw Error('GitHub request failed (HTTP '+response.status+'). Reconnect or review repository access.');
  const text=await response.text();if(Buffer.byteLength(text)>4*1024**2)throw Error('GitHub response exceeds limits');
  try{return JSON.parse(text);}catch{throw Error('GitHub returned an invalid response');}
 }
 // Backup destinations have a stricter contract than source-code repositories:
 // a fresh API read must prove exact identity, private visibility and write access.
 async privateRepository(fullName){
  const selected=repoName(fullName),epoch=this.epoch,login=this.store.state.githubConnection?.login;
  const data=await this.request('/repos/'+selected,await this.auth());
  if(epoch!==this.epoch||login!==this.store.state.githubConnection?.login)throw Error('GitHub connection changed');
  if(repoName(data.full_name).toLowerCase()!==selected.toLowerCase()||!Number.isSafeInteger(data.id)||data.id<=0)throw Error('Backup repository identity could not be verified');
  if(data.private!==true||data.visibility&&data.visibility!=='private')throw Error('Backups require a private GitHub repository');
  if(data.archived||data.disabled||data.permissions?.push!==true)throw Error('Choose an active private repository with write access');
  return {id:data.id,fullName:data.full_name,url:'https://github.com/'+data.full_name,private:true};
 }
 async createPrivateRepository(name){
  if(!repositoryOK(name))throw Error('Choose a valid repository name');
  const epoch=this.epoch,login=this.store.state.githubConnection?.login,token=await this.auth();
  if(epoch!==this.epoch||login!==this.store.state.githubConnection?.login)throw Error('GitHub connection changed before repository creation');
  const selected=repoName(login+'/'+name);
  const result=await this.request('/user/repos',token,{method:'POST',body:{name,private:true,auto_init:true,description:'Private Inferint backup repository'}});
  if(epoch!==this.epoch||login!==this.store.state.githubConnection?.login)throw Error('GitHub connection changed during creation. Check GitHub for the repository before retrying.');
  if(result.private!==true||repoName(result.full_name).toLowerCase()!==selected.toLowerCase())throw Error('GitHub did not confirm the expected private repository. Inspect it on GitHub.');
  const verified=await this.privateRepository(selected);
  if(result.id!==verified.id)throw Error('Created repository identity changed. Inspect GitHub before selecting a destination.');
  return verified;
 }
 async select(login){const epoch=++this.epoch,token=await this.credential(login),user=await this.request('/user',token);if(epoch!==this.epoch)throw Error('GitHub connection changed');if(!loginOK(user.login)||user.login.toLowerCase()!==login.toLowerCase())throw Error('GitHub account does not match the selected identity');this.token=token;const before=this.store.state.githubConnection;this.store.state.githubConnection={login:user.login,checked:new Date().toISOString()};try{this.store.save();}catch(e){this.store.state.githubConnection=before;this.token=null;throw e;}return this.status();}
 cancel(){this.authAbort?.abort();return {cancelled:true};}
 disconnect(){this.cancel();this.epoch++;this.token=null;const previous=this.store.state.githubConnection;delete this.store.state.githubConnection;try{this.store.save();}catch(e){this.store.state.githubConnection=previous;throw e;}return this.status();}
 async auth(){const login=this.store.state.githubConnection?.login;if(!login)throw Error('Connect GitHub first');if(this.token)return this.token;const epoch=this.epoch,token=await this.credential(login),user=await this.request('/user',token);if(epoch!==this.epoch||user.login?.toLowerCase()!==login.toLowerCase())throw Error('Stored GitHub identity changed; reconnect');this.token=token;return token;}
 async repositories(page=1){if(!Number.isSafeInteger(page)||page<1||page>100)throw Error('Invalid repository page');const epoch=this.epoch,data=await this.request('/user/repos?per_page=50&sort=pushed&page='+page,await this.auth());if(epoch!==this.epoch)throw Error('GitHub connection changed');if(!Array.isArray(data))throw Error('Invalid repository list');return {page,hasMore:data.length===50,repositories:data.map(r=>({fullName:repoName(r.full_name),private:!!r.private,archived:!!r.archived,description:String(r.description||'').slice(0,500)}))};}
 async cloneAccess(fullName){const epoch=this.epoch,selected=repoName(fullName),data=await this.request('/repos/'+selected,await this.auth());if(epoch!==this.epoch)throw Error('GitHub connection changed');if(repoName(data.full_name).toLowerCase()!==selected.toLowerCase()||data.archived)throw Error('Choose an available, non-archived repository');return {epoch,fullName:selected,url:'https://github.com/'+selected+'.git',login:this.store.state.githubConnection.login,credentialHelper:this.credentialHelper};}
 async clone(access,target,git){
  if(access.epoch!==this.epoch||access.login!==this.store.state.githubConnection?.login)throw Error('GitHub connection changed before cloning');if(!path.isAbsolute(target)||fs.existsSync(target))throw Error('Clone into a new folder');const empty=path.join(this.store.root,'git-empty-global');fs.writeFileSync(empty,'');const helper="!"+"'"+access.credentialHelper.replace(/\\/g,'/').split("'").join("'\"'\"'")+"'";
  const result=await git.raw(['-c','credential.helper=','-c','credential.helper='+helper,'-c','credential.https://github.com.username='+access.login,'-c','credential.interactive=false','-c','http.followRedirects=false','clone','--no-recurse-submodules','--config','core.hooksPath='+git.hooks,'--config','core.fsmonitor=false','--',access.url,target],{cwd:this.store.root,timeout:300000,maxBytes:2*1024**2,env:{GIT_CONFIG_GLOBAL:empty,GIT_CONFIG_NOSYSTEM:'1',GIT_ALLOW_PROTOCOL:'https',GCM_INTERACTIVE:'never'}});
  if(result.code!==0)throw Error('Clone did not complete. Inspect the destination before retrying; no files were removed.');return {root:target,repository:access.fullName};
 }
}
module.exports={GitHub,repoName,loginOK,repositoryOK};
