'use strict';
// Campaign-0 slice-1 pin: a missing speech/vision bundle manifest (ENOENT)
// must surface an honest, non-technical reason — not a raw ENOENT string —
// and must never be mistaken for a successful load. Other load failures keep
// their real message so genuine faults stay diagnosable.
const {test}=require('node:test');
const assert=require('node:assert');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {SpeechService}=require('../src/speech/base-service.cjs');
const {VisionService}=require('../src/vision/service.cjs');

const missing=path.join(os.tmpdir(),'inferint-absence-'+Date.now()+'-'+process.pid,'bundle.json');
const db={prepare:()=>({get:()=>undefined,all:()=>[],run:()=>{}})};
const runtime=()=>({db});

test('speech: missing bundle manifest reports an honest staged-assets reason',async()=>{
  const service=new SpeechService({runtime:runtime(),bundleFile:missing});
  const status=await service.status();
  assert.strictEqual(status.available,false,'absence must never look available');
  assert.match(status.error,/Speech assets are not staged on this machine/);
  assert.doesNotMatch(status.error,/ENOENT/,'raw ENOENT must not leak to the user');
});

test('vision: missing bundle manifest reports an honest staged-assets reason',async()=>{
  const service=new VisionService({runtime:runtime(),bundleFile:missing});
  const status=await service.status({chatId:null});
  assert.strictEqual(status.available,false);
  assert.match(status.error,/Local vision assets are not staged on this machine/);
  assert.doesNotMatch(status.error,/ENOENT/);
});

test('speech: non-ENOENT load failures keep their real message',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-bundle-'));
  const bad=path.join(dir,'bundle.json');
  fs.writeFileSync(bad,'{not json');
  const service=new SpeechService({runtime:runtime(),bundleFile:bad});
  const status=await service.status();
  assert.strictEqual(status.available,false);
  assert.ok(status.error,'a real fault must still surface');
  assert.doesNotMatch(status.error,/not staged on this machine/,'only ENOENT maps to the staged-assets reason');
});