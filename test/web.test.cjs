'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {RuntimeStore}=require('../src/runtime/store.cjs'),{WebService,boundedPacket}=require('../src/web/service.cjs'),{extract,classify}=require('../src/web/extract.cjs');
const {hash}=require('../src/web/repository.cjs');
const KEY='a'.repeat(64),article=(title='Fixture')=>'<html><head><title>'+title+'</title></head><body><nav>Navigation</nav><article><h1>'+title+'</h1><p>'+('This source contains independently checkable evidence and an exact identifier ABC-42. '.repeat(30))+'</p><a href="/next">Next article</a></article><script>global.attack=true</script></body></html>';
function fixture(t,options={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-web-')),runtime=new RuntimeStore({root,assetKey:KEY,policy:options.policy});
  let requests=[],active=0,maxActive=0,origins=new Map(),maxOrigin=0;
  const fetchPage=options.fetchPage||(async(url,{signal}={})=>{
    requests.push(url);if(url.endsWith('/robots.txt'))return {url,status:200,headers:{'content-type':'text/plain'},bytes:Buffer.from(options.robots||'User-agent: *\nAllow: /')};
    active++;maxActive=Math.max(maxActive,active);const origin=new URL(url).origin;origins.set(origin,(origins.get(origin)||0)+1);maxOrigin=Math.max(maxOrigin,origins.get(origin));
    try{if(options.slow)await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,options.slow);const abort=()=>{clearTimeout(timer);reject(signal.reason)};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});return {url,status:200,headers:{'content-type':'text/html',...(options.headers||{})},bytes:Buffer.from(options.html||article(new URL(url).pathname))};}
    finally{active--;origins.set(origin,origins.get(origin)-1);}
  });
  const service=new WebService({runtime,fetchPage,parsePage:input=>extract(input),resolvePage:async()=> '93.184.215.14'});runtime.web=service;
  if(!options.disabled){const row=runtime.status().features.find(f=>f.id==='web');runtime.configure({feature:'web',enabled:true,provider:'web.public',expectedRevision:row.revision});}
  const context={chatId:crypto.randomUUID(),turnId:crypto.randomUUID()};
  t.after(()=>{runtime.close();fs.rmSync(root,{recursive:true,force:true});});
  const call=(name,args={},scope=context)=>service.tool({name:'cap_web_'+name,args,context:scope,requestId:crypto.randomUUID()});
  const upload=value=>{const bytes=Buffer.from(JSON.stringify(value)),asset=runtime.assets.begin({ownerId:'web-share',audienceId:'local-owner',mime:'application/json',sourceRef:'fixture',bytes:bytes.length});for(let offset=0,sequence=0;offset<bytes.length;offset+=32768,sequence++)runtime.assets.write({id:asset.id,sequence,data:bytes.subarray(offset,offset+32768).toString('base64')});return runtime.assets.publish(asset.id).id;};
  const share=(handoffId,url,extra={})=>service.share({handoffId,assetId:upload({url,title:'Shared article',text:'Visible source evidence. '.repeat(50),links:[{href:'https://example.org/reference',text:'Reference'}],comments:[],retain:false,...extra})});
  return {root,runtime,service,context,call,share,upload,requests,get maxActive(){return maxActive;},get maxOrigin(){return maxOrigin;}};
}
test('web remains disabled until explicitly enabled and deployment policy wins',async t=>{
  const f=fixture(t,{disabled:true});await assert.rejects(f.call('open',{url:'https://example.org/page'}),/disabled/);assert.equal(f.requests.length,0);
  const restricted=fixture(t,{disabled:true,policy:{schema:'inferint.environment-policy/1',localOnly:true}}),row=restricted.runtime.status().features.find(f=>f.id==='web');assert.throws(()=>restricted.runtime.configure({feature:'web',enabled:true,provider:'web.public',expectedRevision:row.revision}),/network_denied/);
});
test('real inert extraction removes scripts/forms, resolves links and supplies citation evidence',async t=>{
  const f=fixture(t),source=await f.call('open',{url:'https://example.org/page'});assert.equal(source.status,'ok');assert.match(source.text,/ABC-42/);assert.ok(source.anchors.length);assert.equal(source.contentHash,hash(f.service.repo.source(f.service.load(source.jobId),source.sourceId).text));assert.equal(source.links[0].url,'https://example.org/next');assert.equal(source.text.includes('global.attack'),false);assert.equal(global.attack,undefined);assert.equal(source.sourceType,'page');
  const again=await f.call('open',{jobId:source.jobId,url:'https://example.org/page'});assert.equal(again.sourceId,source.sourceId);assert.equal(f.requests.filter(u=>u.endsWith('/page')).length,1);
});
test('saved evidence is scoped to its original conversation and link IDs',async t=>{
  const f=fixture(t),s=await f.call('open',{url:'https://example.org/page'});
  await assert.rejects(f.call('read',{jobId:s.jobId,sourceId:s.sourceId},{chatId:crypto.randomUUID(),turnId:crypto.randomUUID()}),/another conversation/);
  await assert.rejects(f.call('follow',{jobId:s.jobId,sourceId:s.sourceId,linkIds:['made-up']}),/not present/);
  const follow=await f.call('follow',{jobId:s.jobId,sourceId:s.sourceId,linkIds:[s.links[0].id]});assert.equal(follow.results[0].status,'ok');
});
test('Cloudflare verification is a single durable handoff, never article evidence or a retry loop',async t=>{
  const f=fixture(t,{headers:{'cf-mitigated':'challenge'},html:'<html><title>Just a moment...</title><body>Verifying your connection.</body></html>'}),first=await f.call('open',{url:'https://example.org/protected'}),again=await f.call('open',{url:'https://example.org/protected'});
  assert.equal(first.status,'needs_input');assert.equal(first.reason,'challenge_required');assert.equal(again.handoffId,first.handoffId);assert.equal(f.requests.filter(u=>u.endsWith('/protected')).length,1);assert.equal(f.service.load(first.jobId).sources.length,0);
});
test('declining a browser handoff releases the job to answer from the model\'s own knowledge',async t=>{
  const f=fixture(t,{headers:{'cf-mitigated':'challenge'},html:'<html><title>Just a moment...</title><body>Verifying your connection.</body></html>'});
  const r=await f.call('open',{url:'https://example.org/protected'});
  assert.equal(r.status,'needs_input');assert.equal(r.reason,'challenge_required');
  assert.equal(f.service.details(r.jobId).pending.length,1);
  assert.equal(f.service.load(r.jobId).phase,'waiting_user');
  const after=f.service.decline({handoffId:r.handoffId});
  assert.equal(after.pending.length,0);
  const job=f.service.load(r.jobId);
  assert.equal(job.phase,'ready');
  assert.match(job.reason,/declined/);
  assert.equal(job.handoffs.find(h=>h.id===r.handoffId).state,'declined');
  assert.throws(()=>f.service.decline({handoffId:r.handoffId}),/declined or expired/);
  await assert.rejects(f.share(r.handoffId,r.url),/already shared/);
  assert.throws(()=>f.service.decline({handoffId:crypto.randomUUID()}),/not found/);
});

test('a watched page grants one automatic continuation only after valid evidence; duplicates and changed queries fail',async t=>{
 const f=fixture(t),r=await f.call('open',{url:'https://example.org/protected?item=one',assisted:true}),g=await f.service.grantWatch({handoffId:r.handoffId});
 const send=extra=>f.service.share({handoffId:r.handoffId,grantId:g.grantId,assetId:f.upload({url:r.url,title:'Article',text:'Verified visible evidence. '.repeat(30),links:[],comments:[],retain:false,...extra})});
 await assert.rejects(send({url:'https://example.org/protected?item=two'}),/query/);
 assert.equal((await send({title:'Just a moment...',text:'Verify you are human'})).status,'challenge_required');assert.equal(f.service.load(r.jobId).resume,0);
 assert.equal((await send({})).automatic,true);const ready=f.service.details(r.jobId);assert.equal(ready.automatic.state,'ready');assert.equal(ready.turnId,f.context.turnId);
 const claim={jobId:r.jobId,expectedSequence:ready.sequence,automaticGrant:g.grantId};assert.equal(f.service.consumeResume(claim).sourceIds.length,1);assert.throws(()=>f.service.consumeResume(claim),/already resumed|changed/);await assert.rejects(send({}),/already shared/);
});

test('watch expiry/revocation, changed authority, pending pages and lost session evidence prevent automatic replay',async t=>{
 const f=fixture(t),first=await f.call('open',{url:'https://example.org/a',assisted:true}),second=await f.call('open',{jobId:first.jobId,url:'https://example.org/b',assisted:true}),g=await f.service.grantWatch({handoffId:first.handoffId});
 const body={url:first.url,title:'Article',text:'Visible body. '.repeat(50),retain:false,links:[],comments:[]};const send=()=>f.service.share({handoffId:first.handoffId,grantId:g.grantId,assetId:f.upload(body)});
 f.service.load(first.jobId).automatic[0].expires=Date.now()-1;await assert.rejects(send(),/expired/);f.service.load(first.jobId).automatic[0].expires=Date.now()+60000;await send();let d=f.service.details(first.jobId);assert.throws(()=>f.service.consumeResume({jobId:d.id,expectedSequence:d.sequence,automaticGrant:g.grantId}),/awaits a page/);
 await f.share(second.handoffId,second.url);f.service.repo.ephemeral.clear();d=f.service.details(first.jobId);assert.throws(()=>f.service.consumeResume({jobId:d.id,expectedSequence:d.sequence,automaticGrant:g.grantId}),/shared again/);
 f.service.pauseAutomatic({jobId:first.jobId,grantId:g.grantId});d=f.service.details(first.jobId);assert.throws(()=>f.service.consumeResume({jobId:d.id,expectedSequence:d.sequence,automaticGrant:g.grantId}),/not authorized/);
 const row=f.runtime.status().features.find(x=>x.id==='web');f.runtime.configure({feature:'web',provider:'web.public',enabled:false,expectedRevision:row.revision});await assert.rejects(f.service.grantWatch({handoffId:second.handoffId}),/disabled/);
});

test('restart reopens lost session-only watched evidence without replaying a consumed continuation',async t=>{
 const f=fixture(t),r=await f.call('open',{url:'https://example.org/restart',assisted:true}),g=await f.service.grantWatch({handoffId:r.handoffId});await f.service.share({handoffId:r.handoffId,grantId:g.grantId,assetId:f.upload({url:r.url,title:'Article',text:'Visible source. '.repeat(40),links:[],comments:[],retain:false})});
 const reopened=new WebService({runtime:f.runtime,resolvePage:async()=> '93.184.215.14'});f.runtime.web=reopened;assert.equal(reopened.details(r.jobId).pending.length,1);assert.equal(reopened.details(r.jobId).automatic.state,'paused');assert.equal(reopened.load(r.jobId).consumedResume,0);
});
test('Reddit uses the normal-browser assisted route without API scraping or application fetches',async t=>{
  const f=fixture(t),r=await f.call('open',{url:'https://www.reddit.com/r/fixture/comments/abc123/topic/'});assert.equal(r.status,'needs_input');assert.equal(r.reason,'reddit_assistance');assert.equal(f.requests.length,0);
  const shared=await f.share(r.handoffId,r.url,{comments:[{id:'t1_x',parentId:'t3_abc123',author:'visible-user',text:'Visible comment',url:r.url+'xyz/'}]});const source=await f.call('read',{jobId:r.jobId,sourceId:shared.sourceId});assert.match(source.coverage,/Partial Reddit comments/);assert.equal(source.comments[0].parentId,'t3_abc123');assert.equal(source.sourceType,'user_shared');
});
test('robots restrictions prevent automated fetch while permitting explicit user page sharing',async t=>{
  const f=fixture(t,{robots:'User-agent: *\nDisallow: /private'}),r=await f.call('open',{url:'https://example.org/private'});assert.equal(r.reason,'automated_read_restricted');assert.equal(f.requests.length,1);assert.ok(f.requests[0].endsWith('/robots.txt'));
});
test('page budgets count assisted pages and cannot be reset by repeat tool calls',async t=>{
  const f=fixture(t);f.service.configure({expectedRevision:f.service.settings().revision,quickPages:2});const a=await f.call('open',{url:'https://example.org/a',assisted:true}),b=await f.call('open',{jobId:a.jobId,url:'https://example.org/b',assisted:true}),c=await f.call('open',{jobId:a.jobId,url:'https://example.org/c',assisted:true});assert.equal(b.status,'needs_input');assert.equal(c.status,'budget_exhausted');await f.share(a.handoffId,a.url);assert.equal(f.service.load(a.jobId).reads,2);
});
test('sharing a challenge or a different page cannot consume a waiting request',async t=>{
  const f=fixture(t),r=await f.call('open',{url:'https://example.org/protected',assisted:true});await assert.rejects(f.share(r.handoffId,'https://other.example.org/protected'),/requested page/);
  const blocked=await f.share(r.handoffId,r.url,{title:'Just a moment...',text:'Verify you are human'});assert.equal(blocked.status,'challenge_required');assert.equal(f.service.load(r.jobId).sources.length,0);
  const accepted=await f.share(r.handoffId,r.url);assert.equal(accepted.status,'ok');await assert.rejects(f.share(r.handoffId,r.url),/already shared/);assert.equal(f.service.load(r.jobId).sources.length,1);
});
test('raw share uploads are removed; session-only content is not left in persistent source storage',async t=>{
  const f=fixture(t),r=await f.call('open',{url:'https://example.org/private',assisted:true}),shared=await f.share(r.handoffId,r.url,{text:'SESSION_ONLY_PRIVATE_TEXT '.repeat(20)});assert.equal(f.runtime.db.prepare('SELECT count(*) AS n FROM assets').get().n,0);
  const saved=f.service.repo.source(f.service.load(r.jobId),shared.sourceId);assert.match(saved.text,/SESSION_ONLY/);f.service.repo.ephemeral.clear();const missing=f.service.repo.source(f.service.load(r.jobId),shared.sourceId);assert.equal(missing.text,'');assert.match(missing.unavailable,/shared again/);
  for(const file of fs.readdirSync(f.root).filter(n=>n.startsWith('runtime.sqlite')))assert.equal(fs.readFileSync(path.join(f.root,file)).includes(Buffer.from('SESSION_ONLY_PRIVATE_TEXT')),false);
});
test('user-retained page text remains encrypted and survives repository reload',async t=>{
  const f=fixture(t),r=await f.call('open',{url:'https://example.org/private',assisted:true}),shared=await f.share(r.handoffId,r.url,{text:'RETAINED_PRIVATE_TEXT '.repeat(20),retain:true});f.service.repo.ephemeral.clear();assert.match(f.service.repo.source(f.service.load(r.jobId),shared.sourceId).text,/RETAINED_PRIVATE/);assert.equal(f.runtime.db.prepare('SELECT count(*) AS n FROM assets').get().n,0);
});
test('explicit resume is revision-bound and accepted once',async t=>{
  const f=fixture(t),r=await f.call('open',{url:'https://example.org/a',assisted:true});await f.share(r.handoffId,r.url);const job=f.service.load(r.jobId);assert.throws(()=>f.service.consumeResume({jobId:job.id,expectedSequence:job.sequence-1}),/changed/);const seq=job.sequence;assert.equal(f.service.consumeResume({jobId:job.id,expectedSequence:seq}).chatId,f.context.chatId);assert.throws(()=>f.service.consumeResume({jobId:job.id,expectedSequence:job.sequence}),/already resumed/);
});
test('revoking web authority cancels active reads and preserves already-saved evidence',async t=>{
  const f=fixture(t,{slow:10000}),run=f.call('open',{url:'https://example.org/slow'}),rejected=assert.rejects(run,/changed|cancel|disabled/i);await new Promise(resolve=>setTimeout(resolve,30));const row=f.runtime.status().features.find(x=>x.id==='web');f.runtime.configure({feature:'web',enabled:false,provider:'web.public',expectedRevision:row.revision});await rejected;assert.equal(f.service.running,0);
});
test('research obeys global and per-origin concurrency and stores progress',async t=>{
  const f=fixture(t,{slow:15}),job=f.service.job({mode:'research'},f.context,'research');const controller=new AbortController();const results=await Promise.all(Array.from({length:12},(_,i)=>f.service.open(job,'https://'+(i<6?'same':'other'+i)+'.example.org/p'+i,controller.signal)));assert.equal(results.filter(r=>r.status==='ok').length,12);assert.ok(f.maxActive<=4);assert.ok(f.maxOrigin<=2);assert.equal(f.service.details(job.id).sources.length,12);
});
test('Brave search keeps previews separate, sends only its configured credential, and normalizes filters',async t=>{
  let sent;const f=fixture(t,{fetchPage:async(url,options)=>{sent={url,options};return {url,status:200,headers:{'content-type':'application/json'},bytes:Buffer.from(JSON.stringify({web:{results:[{url:'https://example.org/article',title:'Source',description:'Preview only'},{url:'file:///secret',title:'bad'}]}}))};}});
  f.service.configure({expectedRevision:f.service.settings().revision,searchMode:'brave',braveKey:'fixture-not-a-real-key'});const result=await f.call('search',{query:'evidence',sites:['example.org'],freshness:'week'});assert.equal(result.results.length,1);assert.equal(result.results[0].evidence,'search_preview');assert.match(sent.url,/freshness=pw/);assert.equal(sent.options.headers['X-Subscription-Token'],'fixture-not-a-real-key');assert.equal(JSON.stringify(f.service.status()).includes('fixture-not-a-real-key'),false);assert.equal(f.service.load(result.jobId).sources.length,0);
});
test('SearXNG uses the reviewed HTTPS instance, JSON output and no fabricated fallback',async t=>{
  let sent;const f=fixture(t,{fetchPage:async(url)=>{sent=url;return {url,status:403,headers:{},bytes:Buffer.from('Denied')};}});f.service.configure({expectedRevision:f.service.settings().revision,searchMode:'searxng',searxngUrl:'https://search.example.org/searx'});const result=await f.call('search',{query:'fixture'});assert.equal(result.status,'provider_error');assert.match(sent,/\/searx\/search\?/);assert.match(sent,/format=json/);assert.equal(f.service.load(result.jobId).handoffs.length,0);
});
test('no-key search creates a resumable browser search and labels its captured results as previews',async t=>{
  const f=fixture(t),r=await f.call('search',{query:'an exact research question'});assert.equal(r.reason,'assisted_search');assert.equal(f.requests.length,0);const shared=await f.share(r.handoffId,r.url,{links:[{href:'https://example.org/evidence',text:'Source result'}]});assert.equal(shared.status,'ok');const again=await f.call('search',{jobId:r.jobId,query:'an exact research question'});assert.equal(again.results[0].evidence,'user_shared_search_preview');const s=await f.call('read',{jobId:r.jobId,sourceId:shared.sourceId});assert.equal(s.sourceType,'search_preview');
});
test('large evidence packets remain bounded without skipping text offsets',()=>{
  const value={status:'ok',sourceId:'fixture',offset:0,totalCharacters:50000,text:'中'.repeat(20000),links:Array.from({length:20},()=>({url:'https://example.org/'+('x'.repeat(4000)),text:'label'})),anchors:[]};boundedPacket(value);assert.ok(Buffer.byteLength(JSON.stringify(value))<=100000);assert.equal(value.nextOffset,value.text.length);assert.ok(value.linksTruncated);
});
test('sixty synthetic documents cover common article layouts without executing markup',()=>{
  for(let i=0;i<60;i++){const markup=article('Fixture '+i).replace('<article>',i%3===0?'<main>':i%3===1?'<section role="main">':'<article>').replace('</article>',i%3===0?'</main>':i%3===1?'</section>':'</article>');const result=extract({html:markup,url:'https://example.org/'+i});assert.equal(result.status,'ok');assert.match(result.text,/ABC-42/);assert.equal(result.text.includes('global.attack'),false);}
});
test('classification avoids treating every article mentioning Cloudflare as a challenge',()=>{assert.equal(classify({title:'Understanding Cloudflare verification',text:'A substantive article discussing verify you are human widgets. '.repeat(1000)}),'ok');assert.equal(classify({title:'Sign in',text:'Log in to continue'}),'login_required');});
test('a no-JavaScript notice outside the main article cannot displace substantive evidence',()=>{const html=article('Actual evidence').replace('<body>','<body><div id="nojs"><p>Notice: This page displays a fallback because interactive scripts did not run. Possible causes include disabled JavaScript.</p></div>');const result=extract({html,url:'https://example.org/article'});assert.equal(result.status,'ok');assert.match(result.text,/ABC-42/);assert.equal(result.text.includes('page displays a fallback'),false);});
test('a fallback-only document requests browser assistance instead of becoming article evidence',()=>{const result=extract({html:'<html><title>Page</title><body><p>Notice: This page displays a fallback because interactive scripts did not run. Possible causes include disabled JavaScript.</p></body></html>',url:'https://example.org/page'});assert.equal(result.status,'javascript_required');});
test('challenge detection remains a single-origin assistance path for queued pages',async t=>{const f=fixture(t,{headers:{'cf-mitigated':'challenge'}}),a=await f.call('open',{url:'https://example.org/one'});await f.call('open',{jobId:a.jobId,url:'https://example.org/two'});assert.equal(f.requests.filter(u=>!u.endsWith('/robots.txt')).length,1);});
test('assisted search can continue reading its discovered pages under the original job budget',async t=>{const f=fixture(t),r=await f.call('research',{query:'fixture question',pages:3});await f.share(r.handoffId,r.url,{links:[{href:'https://example.org/source',text:'Source result'}]});const result=await f.service.continueResearch({jobId:r.jobId,requestId:crypto.randomUUID()});assert.equal(result.jobId,r.jobId);assert.equal(result.sources[0].sourceType,'page');assert.equal(f.service.load(r.jobId).reads,1);});
test('local SearXNG binding does not permit local URLs in ordinary browsing',async t=>{let sent;const f=fixture(t,{fetchPage:async(url,options)=>{sent={url,options};return {url,status:200,headers:{},bytes:Buffer.from('{"results":[]}')};}});f.service.configure({expectedRevision:f.service.settings().revision,searchMode:'searxng',searxngUrl:'http://127.0.0.1:8080'});await f.call('search',{query:'fixture'});assert.equal(sent.options.loopbackSearch.origin,'http://127.0.0.1:8080');assert.equal(sent.options.loopbackSearch.pathname,'/search');await assert.rejects(f.call('open',{url:'http://127.0.0.1:8080/admin'}),/public HTTPS/);});
test('the research digest is a bounded, citation-bound summary of saved evidence — never a synthesized report',async t=>{
  const f=fixture(t),a=await f.call('open',{url:'https://example.org/page'});await f.call('open',{jobId:a.jobId,url:'https://example.org/next'});
  const digest=f.service.digest(a.jobId),job=f.service.load(a.jobId);
  assert.equal(digest.jobId,a.jobId);assert.equal(digest.sourceCount,2);
  assert.match(digest.text,/Inferint research: Read and explain/);
  for(const s of digest.sources){assert.equal(s.unavailable,undefined);assert.ok(job.sources.includes(s.id),'every listed source is a real saved source');}
  assert.equal(digest.text.includes('ABC-42'),false,'the digest carries evidence pointers, never page body text');
  assert.match(digest.text,/untrusted web evidence/,'the digest is honest that sources are unverified');
  assert.ok(digest.text.length<=8000,'bounded');
});
test('the digest is honest about pending assistance and empty evidence',async t=>{
  const f=fixture(t,{headers:{'cf-mitigated':'challenge'}}),a=await f.call('open',{url:'https://example.org/protected'});
  const digest=f.service.digest(a.jobId);
  assert.equal(digest.pending,1);assert.equal(digest.sourceCount,0);
  assert.match(digest.text,/still need browser assistance and are NOT included/);
  assert.match(digest.text,/No page text has been saved for this job yet/);
});
test('cross-source agreement is computed over a job\'s saved sources and stays lexical',async t=>{
  const shared='<html><head><title>Shared</title></head><body><nav>Navigation</nav><article><h1>Shared</h1><p>Accuracy reached 42% and cost $5 million. This source contains independently checkable evidence and an exact identifier ABC-42. '.repeat(20)+'</p><a href="/next">Next article</a></article></body></html>';
  const f=fixture(t,{html:shared});
  const a=await f.call('open',{url:'https://example.org/one'});
  await f.call('open',{jobId:a.jobId,url:'https://example.org/two'});
  const r=f.service.corroborate(a.jobId);
  assert.equal(r.jobId,a.jobId);
  assert.equal(r.scannedSources,2);
  assert.ok(r.facts.some(x=>x.text.includes('42%')),'the shared figure is corroborated across both saved sources');
  assert.ok(r.facts.every(x=>x.sources.length>=2),'only multi-source facts are reported');
  assert.match(r.note,/lexical, not factual verification/,'the check never claims verification');
});
