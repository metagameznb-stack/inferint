'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const refs = require('../src/renderer/web-references.js');

test('isToolMessage only marks cap_web_* tool results', () => {
  assert.equal(refs.isToolMessage({role:'tool',toolName:'cap_web_search'}), true);
  assert.equal(refs.isToolMessage({role:'tool',toolName:'cap_web_research'}), true);
  assert.equal(refs.isToolMessage({role:'tool',toolName:'cap_web_open'}), true);
  assert.equal(refs.isToolMessage({role:'tool',toolName:'cap_memory_search'}), false);
  assert.equal(refs.isToolMessage({role:'tool'}), false);
  assert.equal(refs.isToolMessage({role:'assistant',toolName:'cap_web_search'}), false);
  assert.equal(refs.isToolMessage(null), false);
});

test('summarize turns search previews into clickable reference links', () => {
  const s = refs.summarize({toolName:'cap_web_search',webQuery:'rust release',content:JSON.stringify({status:'ok',jobId:'j1',results:[{id:'r1',url:'https://example.org/a',title:'A page',snippet:'snippet'},{id:'r2',url:'https://example.org/b',title:''}]})});
  assert.equal(s.kind,'results');
  assert.equal(s.label,'Web search');
  assert.equal(s.query,'rust release');
  assert.equal(s.references.length,2);
  assert.deepEqual(s.references[0],{title:'A page',url:'https://example.org/a',snippet:'snippet',jobId:'j1'});
  assert.equal(s.references[1].title,'https://example.org/b');
});

test('summarize marks opened pages as saved sources', () => {
  const s = refs.summarize({toolName:'cap_web_open',content:JSON.stringify({status:'ok',jobId:'j1',sourceId:'s1',url:'https://example.org/p',title:'P',text:'body',coverage:'complete'})});
  assert.equal(s.kind,'results');
  assert.equal(s.references[0].sourceId,'s1');
  assert.equal(s.references[0].jobId,'j1');
  assert.equal(s.label,'Web page');
});

test('summarize collects research sources with their job', () => {
  const s = refs.summarize({toolName:'cap_web_research',webQuery:'q',content:JSON.stringify({status:'ok',jobId:'j2',sources:[{sourceId:'a',url:'https://example.org/1',title:'One'},{sourceId:'b',url:'https://example.org/2',title:'Two'}]})});
  assert.equal(s.kind,'results');
  assert.equal(s.references.length,2);
  assert.equal(s.references[0].jobId,'j2');
});

test('summarize flags needs_input as in-chat assistance with handoff details', () => {
  const s = refs.summarize({toolName:'cap_web_search',content:JSON.stringify({status:'needs_input',jobId:'j3',handoffId:'h3',reason:'challenge_required',url:'https://example.org/x',message:'Verify in your browser'})});
  assert.equal(s.kind,'assistance');
  assert.equal(s.jobId,'j3');
  assert.equal(s.handoffId,'h3');
  assert.equal(s.reason,'challenge_required');
  assert.equal(s.message,'Verify in your browser');
});

test('summarize degrades gracefully on errors, notes and malformed payloads', () => {
  assert.equal(refs.summarize({toolName:'cap_web_search',content:JSON.stringify({error:'network_error',message:'dns failure'})}).kind,'error');
  const note = refs.summarize({toolName:'cap_web_search',content:JSON.stringify({status:'rate_limited',message:'slow down'})});
  assert.equal(note.kind,'note');
  assert.equal(note.status,'rate_limited');
  assert.equal(refs.summarize({toolName:'cap_web_search',content:'not json'}).kind,'note');
  assert.equal(refs.summarize({toolName:'cap_web_search',content:null}).kind,'note');
  assert.equal(refs.summarize({}).kind,'note');
});