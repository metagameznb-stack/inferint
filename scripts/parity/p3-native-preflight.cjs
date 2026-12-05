'use strict';
// Read-only target check. A WSL/private-keyring smoke must never be promoted to
// GNOME/Wayland or physical-boot qualification merely because tests are green.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
function inspect({platform=process.platform,release=os.release(),env=process.env,uid=process.getuid?.(),osRelease=platform==='linux'?fs.readFileSync('/etc/os-release','utf8'):''}={}){
 const barriers=[];
 if(!['win32','linux'].includes(platform)||process.arch!=='x64')barriers.push('Use the Windows x64 or Ubuntu 24.04 x64 acceptance target.');
 if(platform==='linux'){
  if(/microsoft|wsl/i.test(release)||env.WSL_DISTRO_NAME||env.WSL_INTEROP)barriers.push('WSL cannot qualify native desktop login/logout or physical boot.');
  if(!/^ID=ubuntu$/m.test(osRelease)||!/^VERSION_ID="24\.04"$/m.test(osRelease))barriers.push('Use Ubuntu 24.04 for the selected acceptance target.');
  if(uid===0)barriers.push('Run desktop acceptance as an ordinary user.');
  if(env.XDG_SESSION_TYPE!=='wayland'||!/(^|:)gnome(:|$)/i.test(env.XDG_CURRENT_DESKTOP||'')||!env.WAYLAND_DISPLAY)barriers.push('Run from the signed-in GNOME/Wayland desktop, not a headless shell.');
 }
 return {schema:'inferint.p3-native-preflight/1',platform,release,nativeDesktopAcceptanceReady:barriers.length===0,barriers,physicalBootVerified:false,logoffVerified:false,preLoginChatQualified:false,productionChanged:false};
}
if(require.main===module){const result=inspect(),directory=path.resolve(__dirname,'../../.cache/parity-p3');fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,'native-preflight-'+process.platform+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));process.exitCode=result.nativeDesktopAcceptanceReady?0:2;}
module.exports={inspect};
