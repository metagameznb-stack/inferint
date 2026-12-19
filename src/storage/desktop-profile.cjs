'use strict';
// Select one durable profile before Electron acquires its per-profile lock.
// Adopt legacy profiles in place; never copy an open SQLite database or fall back
// to a fresh empty profile when the selected folder is unavailable.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{atomic}=require('../core.cjs'),compat=require('../brand-compat.cjs');
function base(env,key,fallback){return env[key]&&path.isAbsolute(env[key])?env[key]:fallback;}
function directory(folder,platform){fs.mkdirSync(folder,{recursive:true,mode:0o700});const st=fs.lstatSync(folder);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Choose a real profile directory, not a linked folder');if(platform==='linux'){if(st.uid!==process.getuid())throw Error('Profile directory belongs to another user');fs.chmodSync(folder,0o700);if(fs.statSync(folder).mode&0o077)throw Error('This filesystem cannot protect profile permissions. Choose a private Linux filesystem');}return fs.realpathSync.native(folder);}
function configure({app,env=process.env,platform=process.platform,home=os.homedir(),executable=app.getPath('exe'),explicit,profile='inferint'}={}){
 if(!['inferint','inferint-core-preview','inferint-alpha'].includes(profile))throw Error('Unknown application profile');
 const installedWindows=platform==='win32'&&app.isPackaged,located=platform==='linux'||installedWindows;
 const config=path.join(installedWindows?app.getPath('appData'):base(env,'XDG_CONFIG_HOME',path.join(home,'.config')),profile),pointer=path.join(config,'profile-location.json');let selected=explicit,adopted=false;
 // Alpha packages never adopt a production override, portable folder or legacy locator.
 if(profile==='inferint-alpha'){
  const isolated=platform==='linux'?path.join(base(env,'XDG_DATA_HOME',path.join(home,'.local/share')),profile):config;
  if(explicit&&(!path.isAbsolute(explicit)||path.relative(isolated,explicit)))throw Error('Inferint Alpha requires its own profile. Remove the profile override and reopen Inferint Alpha.');
  if(fs.existsSync(pointer)){
   const st=fs.lstatSync(pointer);
   if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>8192)throw Error('Unsafe alpha profile locator');
   const saved=JSON.parse(fs.readFileSync(pointer,'utf8'));
   if(saved.root!==isolated||saved.profile!==profile||saved.schema!=='inferint.profile-location/1'||!fs.existsSync(isolated)||saved.initialized&&!fs.existsSync(path.join(isolated,'state.json')))throw Error('The saved alpha profile is missing or invalid. Restore the alpha folder before reopening.');
  }
  selected=isolated;
 }
 if(located&&!selected&&fs.existsSync(pointer)){
  const st=fs.lstatSync(pointer);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||platform==='linux'&&(st.uid!==process.getuid()||st.mode&0o077)||st.size>8192)throw Error('Saved profile location needs inspection');
  const record=JSON.parse(fs.readFileSync(pointer,'utf8'));if(record.schema!=='inferint.profile-location/1'||record.profile!==profile||!path.isAbsolute(record.root||'')||!fs.existsSync(record.root)||record.initialized&&!fs.existsSync(path.join(record.root,'state.json')))throw Error('The saved profile is missing. Restore its folder or explicitly select the correct profile; no empty replacement was created');selected=record.root;adopted=true;
 }
 if(!selected){selected=compat.dataHome(executable,null,{platform,env,home,profile});if(installedWindows&&!fs.existsSync(selected))selected=config;}if(!path.isAbsolute(selected))throw Error('Profile location must be absolute');
 const root=directory(selected,platform);app.setPath('userData',root);
 if(platform==='linux'){
  const id=require('node:crypto').createHash('sha256').update(root).digest('hex').slice(0,16),cache=directory(path.join(base(env,'XDG_CACHE_HOME',path.join(home,'.cache')),profile,id),platform),logs=directory(path.join(base(env,'XDG_STATE_HOME',path.join(home,'.local/state')),profile,id,'logs'),platform);
  const marker=path.join(root,'profile-layout.json');let layout;
  if(fs.existsSync(marker)){const st=fs.lstatSync(marker);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>8192)throw Error('Profile layout needs inspection');layout=JSON.parse(fs.readFileSync(marker,'utf8'));if(layout.schema!=='inferint.profile-layout/1'||!['legacy-root','browser'].includes(layout.browser))throw Error('Unsupported profile layout');}
  else{layout={schema:'inferint.profile-layout/1',browser:fs.existsSync(path.join(root,'state.json'))?'legacy-root':'browser'};atomic(marker,layout);}
  const browser=layout.browser==='legacy-root'?root:directory(path.join(root,'browser'),platform);app.setPath('sessionData',browser);app.setAppLogsPath(logs);app.commandLine.appendSwitch('disk-cache-dir',path.join(cache,'browser'));
  if(!explicit){directory(config,platform);atomic(pointer,{schema:'inferint.profile-location/1',profile,root,initialized:fs.existsSync(path.join(root,'state.json'))});}
  return {root,cache,logs,pointer:explicit?null:pointer,profile,selection:explicit?'explicit':adopted?'saved':'discovered',layout:'xdg',message:adopted?'Using your saved profile location.':'Your conversations and settings stay in this profile across app updates.'};
 }
 if(installedWindows&&!explicit){directory(config,platform);atomic(pointer,{schema:'inferint.profile-location/1',profile,root,initialized:fs.existsSync(path.join(root,'state.json'))});}
 const relative=path.relative(path.dirname(executable),root),needsMigration=!!installedWindows&&!relative.startsWith('..')&&!path.isAbsolute(relative);
 return {root,profile,needsMigration,pointer:installedWindows&&!explicit?pointer:null,selection:explicit?'explicit':adopted?'saved':'discovered',layout:installedWindows?'app-data':'portable',message:needsMigration?'Your existing data is beside the app. Keep a full copy outside that folder before replacing or removing it.':installedWindows?'Your saved Windows profile stays outside the app installation folder.':'Your explicit or portable Windows profile location is preserved.'};
}
function confirmed(info){if(info.pointer)atomic(info.pointer,{schema:'inferint.profile-location/1',profile:info.profile,root:info.root,initialized:true});}
function activation(root,args,data){try{const selected=require('../tasks/attention.cjs').notificationProfileFromArgs(args)||data?.profile;if(!selected)return true;const a=fs.realpathSync.native(root),b=fs.realpathSync.native(selected);return process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;}catch{return false;}}
module.exports={configure,directory,confirmed,activation};
