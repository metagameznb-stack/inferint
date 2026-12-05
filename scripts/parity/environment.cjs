'use strict';
// Read-only availability probe. No permission dialogs, key reads, service/unit
// writes, device capture, grant creation, installation or privilege changes.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
function command(file,args){const r=spawnSync(file,args,{encoding:'utf8',timeout:4000,maxBuffer:65536,windowsHide:true});return {ok:!r.error&&r.status===0,output:r.stdout?.trim()||'',code:r.error?.code||r.status};}
function probe(){
 const root=path.resolve(__dirname,'../..'),result={schema:'inferint.parity-environment/1',recorded:new Date().toISOString(),platform:process.platform,arch:process.arch,kernel:os.release(),node:process.versions.node,cpu:{model:os.cpus()[0]?.model||null,logical:os.cpus().length},ramBytes:os.totalmem(),environment:process.platform==='linux'&&/microsoft/i.test(os.release())?'wsl':'native',doesNotProve:['Desktop permission grant or revocation','Keyring unlock or before-login availability','Physical device or GPU acceptance']};
 const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');result.source={workerProject:hash('src/native/InferintWorker.csproj'),runtime:hash('src/runtime/worker.cjs'),vault:hash('src/runtime/vault.cjs')};
 if(process.platform==='linux'){
  const release=fs.readFileSync('/etc/os-release','utf8');const value=key=>new RegExp('^'+key+'="?([^"\\n]+)','m').exec(release)?.[1]||null;
  const owns=name=>{const r=command('/usr/bin/busctl',['--user','call','org.freedesktop.DBus','/org/freedesktop/DBus','org.freedesktop.DBus','NameHasOwner','s',name]);return r.ok&&/^b (true|false)$/.test(r.output)?r.output==='b true':null;};
  result.distribution={id:value('ID'),version:value('VERSION_ID')};result.session={displayPresent:!!process.env.DISPLAY,waylandPresent:!!process.env.WAYLAND_DISPLAY,desktop:process.env.XDG_CURRENT_DESKTOP||null,type:process.env.XDG_SESSION_TYPE||null,graphicalTargetActive:command('/usr/bin/systemctl',['--user','is-active','graphical-session.target']).ok};
  result.services={desktopPortal:owns('org.freedesktop.portal.Desktop'),secretService:owns('org.freedesktop.secrets'),kwallet5:owns('org.kde.kwalletd5'),kwallet6:owns('org.kde.kwalletd6')};
  result.facilities={cgroupV2:fs.existsSync('/sys/fs/cgroup/cgroup.controllers'),systemd:command('/usr/bin/systemctl',['--version']).output.split('\n')[0],userAndNetworkNamespaces:command('/usr/bin/unshare',['--user','--map-root-user','--net','/usr/bin/true']).ok};
  const linger=command('/usr/bin/loginctl',['show-user',String(process.getuid()),'--property=Linger','--value']);result.lifecycle={linger:linger.ok?linger.output:null,probeChangedStartup:false};
 }return result;
}
if(require.main===module)console.log(JSON.stringify(probe(),null,2));
module.exports={probe};
