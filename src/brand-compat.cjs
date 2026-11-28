'use strict';
// These aliases refer to existing data, OS identities and launchers. They are not product branding.
const fs=require('node:fs'),path=require('node:path');
const previous='harbor',previousTitle='Harbor';
function environment(values){for(const [name,value]of Object.entries(values))if(name.startsWith('HARBOR_')){const next='INFERINT_'+name.slice(7);if(values[next]===undefined)values[next]=value;}return values;}
function dataHome(executable,explicit){if(explicit)return explicit;const parent=path.dirname(executable),current=path.join(parent,'inferint-data'),old=path.join(parent,previous+'-data');return !fs.existsSync(path.join(current,'state.json'))&&fs.existsSync(path.join(old,'state.json'))?old:current;}
function profileArgs(args){return args.map(value=>value.startsWith('--'+previous+'-profile=')?'--inferint-profile='+value.slice(('--'+previous+'-profile=').length):value);}
function retireNotificationShortcut(shell,current,executable){const old=path.join(path.dirname(current),previousTitle+' task notifications.lnk');if(!fs.existsSync(old))return false;try{const link=shell.readShortcutLink(old),ownedRoot=fs.realpathSync(path.resolve(path.dirname(executable),'../..')),previousRoot=fs.realpathSync(path.resolve(path.dirname(link.target),'../..'));if(link.appUserModelId!=='local.'+previous+'.harness'||link.description!==previousTitle+' task notification activation'||ownedRoot.toLowerCase()!==previousRoot.toLowerCase())return false;fs.unlinkSync(old);return true;}catch{return false;}}
module.exports={previous,previousTitle,environment,dataHome,profileArgs,retireNotificationShortcut,taskBranch:previous+'/task-',worktrees:'.'+previous+'-worktrees'};
