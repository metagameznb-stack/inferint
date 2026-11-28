'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream'),zlib=require('node:zlib');
const {address,redacted,resolve,request,robotsAllowed}=require('../src/web/network.cjs');
function transport(responses,observed=[]){return(url,options,callback)=>{const req=new EventEmitter();req.destroy=()=>{};req.end=()=>queueMicrotask(()=>{observed.push({url:url.href,options});const value=responses.shift(),res=new PassThrough();res.statusCode=value.status||200;res.headers=value.headers||{'content-type':'text/html'};callback(res);res.end(value.bytes||Buffer.from(value.body||'Fixture body'));});return req;};}
test('web addresses reject local schemes, credentials, IP aliases and private DNS destinations',async()=>{
  for(const value of['file:///secret','http://example.org','https://user:password@example.org','https://127.0.0.1','https://2130706433','https://[::1]','https://machine.local','https://example.org:444'])assert.throws(()=>address(value));
  await assert.rejects(resolve(address('https://example.org'),async()=>[{address:'127.0.0.1'}]),/Private/);
  await assert.rejects(resolve(address('https://example.org'),async()=>[{address:'8.8.8.8'},{address:'169.254.169.254'}]),/Private/);
});
test('redirects revalidate DNS, pin public addresses and remove cross-origin credentials',async()=>{
  const seen=[],lookup=async()=>[{address:'8.8.8.8'}],result=await request('https://example.org/start',{lookup,transport:transport([{status:302,headers:{location:'https://other.example.org/end'}},{body:'Article'}],seen),headers:{'X-Subscription-Token':'fixture-key'}});
  assert.equal(result.url,'https://other.example.org/end');assert.equal(seen[0].options.headers['X-Subscription-Token'],'fixture-key');assert.equal(seen[1].options.headers['X-Subscription-Token'],undefined);assert.equal(seen[1].options.rejectUnauthorized,true);
  await new Promise(resolve=>seen[0].options.lookup('ignored',{all:true},(_error,addresses)=>{assert.deepEqual(addresses,[{address:'8.8.8.8',family:4}]);resolve();}));
  const denied=[];await assert.rejects(request('https://example.org',{lookup:async host=>[{address:host==='other.example.org'?'127.0.0.1':'8.8.8.8'}],transport:transport([{status:302,headers:{location:'https://other.example.org/private'}}],denied)}),/Private/);assert.equal(denied.length,1);
});
test('encoded and decompressed response limits stop oversized content',async()=>{
  const lookup=async()=>[{address:'8.8.8.8'}];await assert.rejects(request('https://example.org',{lookup,maxBytes:20,transport:transport([{bytes:Buffer.alloc(30)}])}),/size limit/);
  const bomb=zlib.gzipSync(Buffer.alloc(20000,65));await assert.rejects(request('https://example.org',{lookup,maxBytes:1000,transport:transport([{headers:{'content-encoding':'gzip'},bytes:bomb}])}),/Decoded page/);
});
test('cancellation and redirect counts are bounded',async()=>{
  const c=new AbortController();c.abort(Error('Cancelled fixture'));await assert.rejects(request('https://example.org',{signal:c.signal}),/Cancelled/);
  await assert.rejects(request('https://example.org/start',{lookup:async()=>[{address:'8.8.8.8'}],redirects:0,transport:transport([{status:302,headers:{location:'/another'}}])}),/redirect limit/);
});
test('robots supports specific agents, longest paths, wildcards and equal-length allow rules',()=>{
  const rules='User-agent: *\nDisallow: /\nUser-agent: Inferint\nDisallow: /private*\nAllow: /private/public\nDisallow: /same\nAllow: /same';assert.equal(robotsAllowed(rules,'https://example.org/article'),true);assert.equal(robotsAllowed(rules,'https://example.org/private/a'),false);assert.equal(robotsAllowed(rules,'https://example.org/private/public/a'),true);assert.equal(robotsAllowed(rules,'https://example.org/same'),true);
});
test('sensitive URL query fields are redacted from citations and browser status',()=>{const value=redacted('https://example.org/page?token=SECRET&query=public#fragment');assert.equal(value.includes('SECRET'),false);assert.equal(value.includes('fragment'),false);assert.ok(value.includes('query=public'));});
test('local search exception is bound to one explicitly reviewed endpoint and cannot redirect',async()=>{
  const binding={origin:'http://127.0.0.1:8080',pathname:'/search'},seen=[];
  const result=await request('http://127.0.0.1:8080/search?q=fixture',{loopbackSearch:binding,transport:transport([{body:'{"results":[]}'}],seen)});assert.equal(result.status,200);
  await assert.rejects(request('http://127.0.0.1:8080/admin',{loopbackSearch:binding,transport:transport([])}),/reviewed endpoint/);
  await assert.rejects(request('http://127.0.0.1:8081/search',{loopbackSearch:binding,transport:transport([])}),/reviewed endpoint/);
  await assert.rejects(request('http://127.0.0.1:8080/search',{loopbackSearch:binding,transport:transport([{status:302,headers:{location:'http://127.0.0.1/admin'}}])}),/redirect limit/);
  assert.throws(()=>address('http://127.0.0.1:8080/search'));
});
