'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {DEFAULTS,preflight,compare}=require('../src/optimization/experiment-policy.cjs');
const GIB=1024**3;
test('resource gate fails closed for stale, missing, hot or insufficient pools, including proposed growth',()=>{
  const s={at:10000,ramFreeBytes:40*GIB,gpuFreeBytes:10*GIB,diskFreeBytes:100*GIB,temperatureC:50};
  assert.equal(preflight(s,{gpuBytes:6*GIB},11000).ok,true);
  for(const x of [{...s,at:0},{...s,gpuFreeBytes:null},{...s,ramFreeBytes:20*GIB},{...s,temperatureC:90}]) assert.equal(preflight(x,{},11000).ok,false);
  assert.equal(preflight(s,{gpuBytes:8*GIB},11000).ok,false);
  assert.equal(preflight(s,{gpuBytes:-1},11000).ok,false);
  assert.equal(preflight(s,{gpuBytes:null},11000).ok,false);
  assert.equal(preflight(s,{ramBytes:null},11000).ok,false);
  assert.equal(preflight({...s,temperatureC:-1},{},11000).ok,false);
  assert.equal(preflight(s,{diskBytes:95*GIB},11000).ok,false);
  assert.equal(DEFAULTS.ramReserveBytes,24*GIB);
});
test('comparison protects latency and prefill and refuses drift or undersampling',()=>{
  const group=(d,t=100,p=1000)=>Array.from({length:6},()=>({valid:true,decodeTps:d,ttftMs:t,prefillTps:p,wallMs:1000}));
  assert.equal(compare(group(100),group(120),group(101)).status,'candidate');
  assert.equal(compare(group(100),group(120,110),group(100)).status,'rejected');
  assert.equal(compare(group(100),group(120,100,900),group(100)).status,'rejected');
  assert.equal(compare(group(100),group(120),group(115)).reason,'control_drift');
  assert.equal(compare(group(100).slice(0,2),group(120),group(100)).reason,'insufficient_repetitions');
  assert.equal(compare(group(100),group(102),group(100)).status,'no_proven_gain');
  const broken=group(120);broken[0].valid=false;assert.equal(compare(group(100),broken,group(100)).status,'rejected');
});
