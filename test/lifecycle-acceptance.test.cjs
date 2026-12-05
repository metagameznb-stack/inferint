'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{inspect}=require('../scripts/parity/p3-native-preflight.cjs');
test('native acceptance refuses WSL and missing desktop grants even when GNOME variables are supplied',()=>{
 const linux={platform:'linux',release:'6.8.0-generic',uid:1000,osRelease:'ID=ubuntu\nVERSION_ID="24.04"\n',env:{XDG_SESSION_TYPE:'wayland',XDG_CURRENT_DESKTOP:'ubuntu:GNOME',WAYLAND_DISPLAY:'wayland-0'}};
 const native=inspect(linux);assert.equal(native.nativeDesktopAcceptanceReady,true);assert.equal(native.physicalBootVerified,false);assert.equal(native.preLoginChatQualified,false);
 assert.equal(inspect({...linux,release:'6.6.87-microsoft-standard-WSL2'}).nativeDesktopAcceptanceReady,false);
 assert.equal(inspect({...linux,env:{...linux.env,WSL_INTEROP:'/run/WSL/socket'}}).nativeDesktopAcceptanceReady,false);
 assert.equal(inspect({...linux,env:{}}).nativeDesktopAcceptanceReady,false);assert.equal(inspect({...linux,uid:0}).nativeDesktopAcceptanceReady,false);
});
