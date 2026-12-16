'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
const trace=require('../src/observability/components.cjs'),diag=require('../src/observability/journal.cjs');
function root(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-component-log-'));t.after(()=>{trace.close(dir);diag.journal(dir).close();fs.rmSync(dir,{recursive:true,force:true});});return dir;}
test('component spans preserve sync values, this, thrown identities, async results and nested causality',async t=>{
 const dir=root(t),error=Error('PRIVATE_ERROR'),value={text:'PRIVATE_CONTENT'};
 class Service{constructor(){this.number=3;}inner(){return this.number;}outer(){return this.inner();}fail(){throw error;}async work(){return value;}async rejected(){throw error;}}
 const service=trace.instrument(new Service(),dir,'test-service');assert.equal(service.outer(),3);assert.throws(()=>service.fail(),e=>e===error);assert.equal(await service.work(),value);await assert.rejects(service.rejected(),e=>e===error);
 const rows=diag.journal(dir).events({limit:200}),outer=rows.find(r=>r.kind==='component.operation.started'&&r.detail.method==='outer'),inner=rows.find(r=>r.kind==='component.operation.started'&&r.detail.method==='inner');assert.equal(inner.correlationId,outer.correlationId);assert.equal(inner.parentId,outer.detail.operationId);assert.equal(rows.filter(r=>r.kind==='component.operation.failed').length,2);assert.ok(!JSON.stringify(rows).includes('PRIVATE_'));assert.ok(trace.coverage(dir).components.some(r=>r.category==='test-service'));
});
test('failure classifier does not misread words containing oom as out-of-memory',t=>{
 assert.equal(trace.failure(Error('CUDA error: out of memory')).code,'out_of_memory');
 assert.equal(trace.failure(Error('JavaScript heap out of memory')).code,'out_of_memory');
 assert.equal(trace.failure(Error('OOM killer terminated the process')).code,'out_of_memory');
 assert.equal(trace.failure(Error('boom')).code,'operation_failed');
 assert.equal(trace.failure(Error('room for improvement')).code,'operation_failed');
});
test('high-rate data is summarized with exact counts, immediate errors and no payloads',t=>{
 const dir=root(t);class Source{validate(){return true;}frame(value){this.validate();if(value.bad)throw Error('PRIVATE_CAMERA_FAILURE');return value;}stop(){}}
 const source=trace.instrument(new Source(),dir,'camera');for(let i=0;i<1000;i++)source.frame({text:'PRIVATE_FRAME',width:640,height:480});assert.throws(()=>source.frame({bad:true}));let rows=diag.journal(dir).events({limit:200});assert.equal(rows.filter(r=>r.kind==='component.activity.summary').length,0);assert.equal(rows.filter(r=>r.kind==='component.operation.failed').length,1);source.stop();rows=diag.journal(dir).events({limit:200});const summary=rows.find(r=>r.kind==='component.activity.summary'&&r.detail.method==='frame');assert.equal(summary.detail.count,1000);assert.equal(summary.detail.width,640);assert.ok(rows.length<10);assert.ok(!JSON.stringify(rows).includes('PRIVATE_'));
});
test('native process lifecycle retains byte counts without argv, environment, output or errors',t=>{
 const dir=root(t),child=new EventEmitter();child.pid=123;child.stdout=new EventEmitter();child.stderr=new EventEmitter();class Worker{constructor(){this.launch=()=>child;this.info={compute:'cpu'};}start(){return this.launch('PRIVATE_PATH',['PRIVATE_ARG'],{env:{SECRET:'PRIVATE_SECRET'}});}}
 const worker=trace.instrument(new Worker(),dir,'native-test');assert.equal(worker.start(),child);child.stdout.emit('data',Buffer.from('PRIVATE_OUTPUT'));child.stderr.emit('data',Buffer.from('PRIVATE_ERROR'));child.emit('exit',1,null);const rows=diag.journal(dir).events({limit:200}),exited=rows.find(r=>r.kind==='worker.process.exited');assert.equal(exited.detail.exitCode,1);assert.ok(rows.some(r=>r.detail.compute==='cpu'));assert.equal(exited.detail.stdoutBytes,14);assert.ok(!JSON.stringify(rows).includes('PRIVATE_'));
});
test('renderer reports are bounded and retain only known application source locations',t=>{
 const dir=root(t);let now=1;const report=trace.rendererReporter(dir,{now:()=>now,limit:2});const stack='Error: PRIVATE_MESSAGE\n at f (E:\\agent\\inferint\\src\\main.cjs:12:4)\n at secret (E:\\PRIVATE_DIRECTORY\\src\\PRIVATE_FILE.js:2:2)';assert.equal(report({kind:'error',stack}).accepted,true);assert.equal(report({kind:'unhandledrejection',stack}).accepted,true);assert.equal(report({kind:'error',stack}).accepted,false);now+=60001;report({kind:'error',stack});const rows=diag.journal(dir).events({limit:200}),serialized=JSON.stringify(rows);assert.ok(!serialized.includes('PRIVATE_'));assert.ok(serialized.includes('main.cjs'));assert.equal(rows.find(r=>r.kind==='renderer.events.suppressed').detail.count,1);
});
test('logging storage failure cannot change component behavior',t=>{
 const dir=root(t),j=diag.journal(dir);j.failed(Error('disk unavailable'));const object=trace.instrument({work(){return 42;}},dir,'disk-test');assert.equal(object.work(),42);assert.equal(j.health().healthy,false);
});
test('real authenticated runtime RPC keeps the desktop correlation across the process boundary',async t=>{
 const dir=root(t),{CapabilityRuntime}=require('../src/runtime/client.cjs'),runtime=new CapabilityRuntime({root:path.join(dir,'runtime')});t.after(()=>runtime.close());await runtime.start();await diag.within(dir,{category:'test'},()=>runtime.call('visionCancel'),{correlationId:'cross-process-test'});await runtime.close();const rows=diag.journal(dir).events({limit:200});assert.ok(rows.some(r=>r.context.category==='runtime-rpc'&&r.correlationId==='cross-process-test'));assert.ok(!JSON.stringify(rows).includes(runtime.token));
});

test('instrumentation leaves constructor dependencies constructible',t=>{const dir=root(t);class Dependency{constructor(value){this.value=value;}}class Service{constructor(){this.Worker=Dependency;this.factory=Dependency;}create(){return new this.Worker(42);}}const service=trace.instrument(new Service(),dir,'constructor-test');assert.equal(service.Worker,Dependency);assert.equal(service.factory,Dependency);assert.equal(service.create().value,42);});

test('instrumented callbacks inside evidence transactions cannot reenter or poison SQLite',async t=>{const dir=root(t),j=diag.journal(dir).keepOpen(),service=trace.instrument({work(){return 42;}},dir,'transaction-callback');j.batch(tx=>{assert.equal(service.work(),42);tx.append('test.transaction',{count:1});});await Promise.resolve();assert.equal(j.health().healthy,true);assert.ok(j.events({limit:200}).some(r=>r.kind==='component.operation.completed'));});

test('latest diagnostic reader respects filters and returns chronological records',t=>{const dir=root(t),j=diag.journal(dir);for(let i=0;i<6;i++)j.append(i%2?'test.odd':'test.even',{count:i});assert.deepEqual(j.events({latest:true,limit:2}).map(r=>r.detail.count),[4,5]);assert.deepEqual(j.events({latest:true,limit:2,kind:'test.even'}).map(r=>r.detail.count),[2,4]);assert.throws(()=>j.events({latest:'DESC'}),/ordering/);});
