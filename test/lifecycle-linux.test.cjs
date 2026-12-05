'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {LinuxStartup,quote}=require('../src/lifecycle/linux.cjs'),{LifecycleService}=require('../src/lifecycle/service.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-startup-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const calls=[],provider=new LinuxStartup({name:'Inferint-1234567890abcdef',config:path.join(root,'data/lifecycle/config.json'),supervisor:path.join(root,'monitor'),home:root,env:{},execute:async(exe,args)=>{calls.push([exe,args]);return args.includes('show')?'LoadState=not-found\nFragmentPath=\nDropInPaths=\n':'yes\n';}});return {root,calls,provider};}
test('Linux unit preview escapes specifiers and shell syntax; registration never enables lingering',async t=>{
 const f=fixture(t),p=f.provider;assert.equal(fs.existsSync(p.file),false);assert.equal(quote('a%u$HOME"b'),'"a%%u$$HOME\\"b"');
 assert.throws(()=>quote('a\nb'),/path/);assert.match(p.text({startAtBoot:false}),/WantedBy=graphical-session.target/);assert.match(p.text({startAtBoot:true}),/WantedBy=default.target/);assert.doesNotMatch(p.text({}),/NoNewPrivileges=yes|--no-sandbox/);
 // Windows can inspect Linux unit bytes; ownership/mode checks run natively.
 if(process.platform==='linux'){
  await p.apply({enabled:true,startAtLogin:true});assert.equal(fs.statSync(p.file).mode&0o777,0o600);assert.match(fs.readFileSync(p.file,'utf8'),/KillMode=process/);
  assert.equal(f.calls.some(([exe])=>exe.endsWith('loginctl')),false);
  await p.apply({enabled:true,startAtBoot:true});assert.ok(f.calls.some(([,args])=>args[0]==='show-user'));assert.equal(f.calls.some(([,args])=>args.includes('enable-linger')),false);
  await p.apply({enabled:false});assert.equal(fs.existsSync(p.file),false);assert.equal(f.calls.some(([,args])=>args.includes('stop')),false);
 }
});
test('Linux registration refuses foreign or linked units and leaves failed grants disabled',async t=>{
 const f=fixture(t);if(process.platform!=='linux')return;
 fs.mkdirSync(f.provider.directory,{recursive:true,mode:0o700});fs.writeFileSync(f.provider.file,'[Service]\nExecStart=/other\n',{mode:0o600});
 await assert.rejects(f.provider.apply({enabled:true,startAtLogin:true}),/not owned/);assert.equal(f.calls.length,0);
 fs.unlinkSync(f.provider.file);fs.symlinkSync(path.join(f.root,'missing'),f.provider.file);await assert.rejects(f.provider.apply({enabled:false}),/not owned/);fs.unlinkSync(f.provider.file);
 f.provider.execute=async(exe,args)=> args.includes('show')?'LoadState=not-found\nFragmentPath=\nDropInPaths=\n':'no\n';await assert.rejects(f.provider.apply({enabled:true,startAtBoot:true}),/lingering/);assert.equal(fs.existsSync(f.provider.file),false);
});
test('Linux lifecycle policy binds exact-case profile and boot mode; failed service start disables new policy',async t=>{
 const f=fixture(t);fs.mkdirSync(path.join(f.root,'src'));for(const file of ['app','monitor','src/main.cjs'])fs.writeFileSync(path.join(f.root,file),'test');
 let fail=false,starts=0;const provider={apply:async()=>{},start:async()=>{starts++;if(fail)throw Error('service denied');}};
 const service=new LifecycleService({platform:'linux',store:{root:f.root,state:{profiles:[]},audit(){}},app:{getPath:()=>path.join(f.root,'app'),getAppPath:()=>f.root},supervisor:path.join(f.root,'monitor'),linuxStartup:provider});
 const preview=service.prepare({enabled:true,startAtLogin:true,startAtBoot:true});assert.match(preview.effects.join(' '),/lingering/);assert.equal(fs.existsSync(service.file),false);
 await service.apply(preview.token);assert.equal(service.status().startAtBoot,true);assert.equal(service.status().preLoginChatSupported,false);assert.equal(starts,1);
 fail=true;await assert.rejects(service.apply(service.prepare({enabled:true,startAtLogin:true}).token),/denied/);assert.equal(service.status().enabled,false);
});

test('Linux startup rejects manager overrides, changed unit bytes and foreign loaded units',async t=>{
 const f=fixture(t);if(process.platform!=='linux')return;
 const p=f.provider,plan={enabled:true,startAtLogin:true};await p.apply(plan);
 p.execute=async()=> 'LoadState=loaded\nFragmentPath=/etc/systemd/user/foreign.service\nDropInPaths=\n';await assert.rejects(p.start(plan),/foreign/);
 p.execute=async()=> 'LoadState=loaded\nFragmentPath='+p.file+'\nDropInPaths=/etc/systemd/user/service.d/override.conf\n';await assert.rejects(p.start(plan),/foreign/);
 fs.appendFileSync(p.file,'Environment=UNREVIEWED=1\n');await assert.rejects(p.start(plan),/changed/);
});
