'use strict';
// M6c Linux PC-control qualification: real X11/EWMH discovery, AT-SPI tree,
// capture, focus, type and click through the production PcAdapter.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
const {PcAdapter}=require('../src/cowork/pc.cjs');
const root=path.resolve(__dirname,'..');
const work=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-desktop-qualify-'));
const html=`<!doctype html><html><head><title>Inferint Desktop Probe</title></head><body style="font-family:sans-serif;margin:24px">
<h1>Probe</h1>
<label>Name<br><input id="n" aria-label="Name" value=""></label><br><br>
<label>Age<br><input id="a" aria-label="Age" value="30"></label><br><br>
<button id="b" onclick="document.title='clicked'">Click me</button>
</body></html>`;
const htmlSecure=html.replace('Inferint Desktop Probe','Inferint Desktop Probe Secure')
 .replace('</body>','<br><br><label>Secret<br><input type="password" id="p" aria-label="Secret" value="hunter2"></label></body>');
fs.writeFileSync(path.join(work,'probe.html'),html);
fs.writeFileSync(path.join(work,'probe-secure.html'),htmlSecure);
fs.writeFileSync(path.join(work,'probe.py'),`import gi
gi.require_version('Gtk','3.0')
from gi.repository import Gtk
win=Gtk.Window(title='Inferint Desktop Probe')
win.set_default_size(640,460); win.move(80,80)
box=Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=14)
box.set_margin_top(24); box.set_margin_start(24); box.set_margin_end(24)
name=Gtk.Entry(); name.get_accessible().set_name('Name')
age=Gtk.Entry(); age.get_accessible().set_name('Age'); age.set_text('30')
button=Gtk.Button(label='Click me')
button.connect('clicked',lambda b: win.set_title('clicked'))
for widget in (name,age,button): box.pack_start(widget,False,False,0)
win.add(box); win.show_all()
secure=Gtk.Window(title='Inferint Desktop Probe Secure')
secure.set_default_size(640,500); secure.move(140,140)
sbox=Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=14)
sbox.set_margin_top(24); sbox.set_margin_start(24); sbox.set_margin_end(24)
sname=Gtk.Entry(); sname.get_accessible().set_name('Secret name')
spass=Gtk.Entry(); spass.set_visibility(False); spass.set_text('hunter2'); spass.get_accessible().set_name('Secret')
sbutton=Gtk.Button(label='Secure button')
for widget in (sname,spass,sbutton): sbox.pack_start(widget,False,False,0)
secure.add(sbox); secure.show_all()
Gtk.main()
`);
const electron='/usr/bin/python3';
const child=spawn(electron,[path.join(work,'probe.py')],{cwd:root,detached:true,stdio:'ignore',env:{...process.env,GDK_BACKEND:'x11'}});
const evidence={schema:'inferint.desktop-qualification/1',platform:process.platform,date:new Date().toISOString(),checks:[]};
const record=(name,fn)=>fn().then(()=>{evidence.checks.push({name,status:'passed'});console.log('PASS',name);},error=>{evidence.checks.push({name,status:'failed',error:String(error&&error.message||error)});console.log('FAIL',name,String(error&&error.message||error));throw error;});
async function waitForWindow(pc,title,timeoutMs=45000){const deadline=Date.now()+timeoutMs;for(;;){const list=await pc.list().catch(()=>[]);const hit=list.find(w=>w.title===title);if(hit)return {list,hit};if(Date.now()>deadline)throw Error('Timed out waiting for window '+title);await new Promise(r=>setTimeout(r,1000));}}
(async()=>{
 const pc=new PcAdapter();
 assert.equal(pc.available(),true,'PcAdapter must be available on Linux');
 let state;
 try{
  await record('list: probe windows discovered via EWMH',async()=>{
   const {list,hit}=await waitForWindow(pc,'Inferint Desktop Probe');
   const secure=list.find(w=>w.title==='Inferint Desktop Probe Secure');
   assert.ok(hit&&hit.id,'probe window listed');assert.ok(secure,'secure probe window listed');
   assert.equal(list.some(w=>/ChatGPT/i.test(w.title)),false,'denied applications stay out of the list');
   evidence.listCount=list.length;evidence.listTitles=list.map(w=>w.title);state={list,hit,secure};
  });
  await record('observe: AT-SPI tree, bounds and PNG capture',async()=>{
   await pc.select(state.hit.id);
   const obs=await pc.observe();
   assert.match(obs.fingerprint,/^[0-9a-f]{64}$/,'fingerprint is sha256');
   assert.equal(obs.title,'Inferint Desktop Probe');
   assert.equal(obs.target.kind,'pc');
   const inputs=obs.elements.filter(e=>e.role==='input');
   assert.ok(inputs.length>=2,'Name and Age inputs exposed, got '+inputs.length);
   for(const e of obs.elements)assert.ok(e.bounds.width>0&&e.bounds.height>0,'bounds positive for '+e.label);
   assert.ok(obs.elements.every(e=>!/^Secret$/.test(e.label)),'password field omitted from elements');
   assert.match(obs.text,/Password fields are omitted and masked\.$/);
   assert.ok(obs.png.length>1000&&obs.png.length<=2*1024*1024,'png within budget');
   assert.deepEqual([...obs.png.subarray(0,8)],[137,80,78,71,13,10,26,10],'png magic');
   evidence.observeElements=obs.elements.map(e=>({id:e.id,label:e.label,role:e.role,bounds:e.bounds}));
   fs.writeFileSync(path.join(work,'observe.png'),obs.png);
   state.obs=obs;
  });
  await record('act: type into observed input changes the fingerprint',async()=>{
   const name=state.obs.elements.find(e=>e.label==='Name');
   assert.ok(name,'Name input present');
   await pc.perform({type:'type',target:name.id,text:'Mike'},state.obs);
   const after=await pc.observe();
   assert.notEqual(after.fingerprint,state.obs.fingerprint,'fingerprint changed after typing');
   assert.equal(after.title,'Inferint Desktop Probe');
  });
  await record('act: click button changes document title',async()=>{
   const obs=await pc.observe();
   const button=obs.elements.find(e=>e.role==='button'&&/click/i.test(e.label||''));
   assert.ok(button,'probe button present');
   await pc.perform({type:'click',target:button.id},obs);
   await new Promise(r=>setTimeout(r,500));
   const after=await pc.observe();
   assert.equal(after.title,'clicked','click handler ran (title became clicked)');
  });
  await record('guard: password windows block actions and mask capture',async()=>{
   await pc.select(state.secure.id);
   const obs=await pc.observe();
   assert.ok(obs.elements.every(e=>e.label!=='Secret'),'password field omitted');
   assert.match(obs.text,/Password fields are omitted and masked\.$/);
   const any=obs.elements[0];
   await assert.rejects(()=>pc.perform({type:'type',target:any?any.id:'0',text:'x'},obs),/Actions are unavailable in a window containing password controls/);
  });
  await record('guard: stale fingerprint rejected',async()=>{
   await pc.select(state.hit.id);
   const obs=await pc.observe();
   await assert.rejects(()=>pc.perform({type:'type',target:obs.elements[0].id,text:'x'},{...obs,fingerprint:'0'.repeat(64)}),/Window changed/);
  });
  evidence.status='passed';
 }catch(error){evidence.status='failed';evidence.error=String(error&&error.stack||error);throw error;}
 finally{
  try{process.kill(-child.pid,'SIGKILL');}catch{}
  try{child.kill('SIGKILL');}catch{}
  evidence.workdir=work;
  const out=path.join(root,'resources','parity','linux-desktop-m6c-2026-12-16');
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(evidence,null,2));
  console.log(evidence.status==='passed'?'QUALIFICATION PASSED':'QUALIFICATION FAILED');
  process.exitCode=evidence.status==='passed'?0:1;
 }
})();