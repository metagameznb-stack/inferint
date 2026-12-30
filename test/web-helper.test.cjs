'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {BrowserHelperServer}=require('../src/web/helper-server.cjs');
test('browser helper requires its secret, approved extension origin and loopback host',async t=>{
  let shares=0;const bridge={available:()=>true,share:async(id,page)=>{shares++;assert.equal(id,'handoff');assert.equal(page.method,'browser_helper');return {status:'ok'};}},controls={refresh:async()=>{},snapshot:{web:{jobs:[{id:'job',pending:[{id:'handoff',url:'https://example.org/page'}]}]}}};
  const helper=new BrowserHelperServer({bridge,controls}),info=await helper.start();t.after(()=>helper.close());const base='http://127.0.0.1:'+info.port,origin='chrome-extension://'+'a'.repeat(32),headers={Origin:origin,Authorization:'Bearer '+info.pairCode};
  assert.equal((await fetch(base+'/pending')).status,403);assert.equal((await fetch(base+'/pending',{headers:{...headers,Origin:'https://malicious.example.org'}})).status,403);
  assert.equal((await fetch(base+'/pending',{headers:{...headers,Authorization:'Bearer '+'x'.repeat(32)}})).status,403);
  const listed=await fetch(base+'/pending',{headers});assert.equal(listed.status,200);assert.equal((await listed.json()).requests.length,1);
  assert.equal((await fetch(base+'/pending',{headers:{...headers,Origin:'chrome-extension://'+'b'.repeat(32)}})).status,403);
  const result=await fetch(base+'/share',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({handoffId:'handoff',page:{url:'https://example.org/page',title:'Fixture',text:'Visible evidence',retain:false}})});assert.equal(result.status,200);assert.equal(shares,1);
  helper.expires=0;assert.equal((await fetch(base+'/pending',{headers})).status,403);
});

test('browser watcher binds the requested query, carries its native grant, and revocation cancels pending automatic work',async t=>{
 let paused=0,pages=0;const pending={id:'handoff',url:'https://example.org/article?q=one'},controls={refresh:async()=>{},snapshot:{web:{jobs:[{id:'job',pending:[pending]}]}},client:{call:async(name,args)=>{if(name==='webHandoffLink')return {url:pending.url,jobId:'job'};if(name==='webWatchGrant')return {grantId:'grant',jobId:'job',expires:Date.now()+60000};if(name==='webAutoPause'){paused++;return {}; }throw Error(name);}}},bridge={available:()=>true,share:async(id,page,grant)=>{assert.equal(id,'handoff');assert.equal(grant,'grant');assert.equal(page.retain,false);pages++;return {status:'ok',jobId:'job'};}};
 const helper=new BrowserHelperServer({bridge,controls}),info=await helper.start();t.after(()=>helper.close());const headers={Origin:'chrome-extension://'+'c'.repeat(32),Authorization:'Bearer '+info.pairCode,'Content-Type':'application/json'},post=async(route,body)=>{const r=await fetch('http://127.0.0.1:'+info.port+route,{method:'POST',headers,body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 assert.equal((await post('/watch',{handoffId:'handoff',url:'https://example.org/article?q=two'})).status,400);const w=await post('/watch',{handoffId:'handoff',url:pending.url});assert.ok(w.watch.token);assert.equal((await post('/watch/share',{token:w.watch.token,page:{url:'https://example.org/elsewhere'}})).status,400);assert.equal(pages,0);
 assert.equal((await post('/watch/share',{token:w.watch.token,page:{url:pending.url,retain:true}})).status,'ok');assert.equal(pages,1);assert.equal((await post('/watch/share',{token:w.watch.token,page:{url:pending.url}})).status,400);await helper.close();assert.equal(paused,1);
});

test('browser watch grants are pruned on stop, expiry and share so the session budget frees',async t=>{
  let paused=0,seq=0;const pending={id:'handoff',url:'https://example.org/article?q=one'};
  const controls={refresh:async()=>{},snapshot:{web:{jobs:[{id:'job',pending:[pending]}]}},client:{call:async(name)=>{
    if(name==='webHandoffLink')return {url:pending.url,jobId:'job'};
    if(name==='webWatchGrant')return {grantId:'grant-'+(seq++),jobId:'job',expires:Date.now()+60000};
    if(name==='webAutoPause'){paused++;return {};}
    throw Error(name);
  }}};
  const bridge={available:()=>true,share:async()=>({status:'ok',jobId:'job'})};
  const helper=new BrowserHelperServer({bridge,controls}),info=await helper.start();t.after(()=>helper.close());
  const headers={Origin:'chrome-extension://'+'d'.repeat(32),Authorization:'Bearer '+info.pairCode,'Content-Type':'application/json'};
  const post=async(route,body)=>{const r=await fetch('http://127.0.0.1:'+info.port+route,{method:'POST',headers,body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
  // 60 create+stop cycles: stopped watches must not accumulate grant records,
  // so the 60-grant session budget is never exhausted by churn.
  for(let i=0;i<60;i++){
    if(i%20===0)helper.requests=0; // stay under the 60/min rate limit
    const w=await post('/watch',{handoffId:'handoff',url:pending.url});
    assert.ok(w.watch.token,'watch '+i+' created');
    assert.equal((await post('/watch/stop',{token:w.watch.token})).stopped,true);
  }
  assert.equal(helper.grants.length,0,'stopped watches pruned their grants');
  helper.requests=0;
  // The next watch is admitted now that the budget is free.
  const extra=await post('/watch',{handoffId:'handoff',url:pending.url});
  assert.ok(extra.watch.token,'grants budget freed by pruning');
  // Expiry sweep revokes best-effort and prunes the grant too.
  for(const w of helper.watches.values())w.expires=Date.now()-1;
  const pausedBefore=paused;
  await post('/watch/check',{token:extra.watch.token,page:{url:pending.url}});
  assert.equal(helper.watches.size,0,'expired watch swept');
  assert.equal(helper.grants.length,0,'expired watch pruned its grant');
  assert.ok(paused>pausedBefore,'expired watch revoked best-effort');
  // A successful share prunes its grant as well.
  helper.requests=0;
  const w2=await post('/watch',{handoffId:'handoff',url:pending.url});
  assert.ok(w2.watch.token);
  assert.equal((await post('/watch/share',{token:w2.watch.token,page:{url:pending.url,retain:true}})).status,'ok');
  assert.equal(helper.grants.length,0,'shared watch pruned its grant');
});
