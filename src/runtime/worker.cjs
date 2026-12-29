'use strict';
const fs = require('node:fs'), path = require('node:path'), net = require('node:net'), crypto = require('node:crypto');
const {RuntimeStore, exact} = require('./store.cjs');
const {RuntimeExecutionService} = require('./execution-service.cjs');
const {WebService,boundedPacket}=require('../web/service.cjs');
const MAX_FRAME = 131072;
let initialized = false, store, server, execution, closing = false, coworkBindings;
let lastBroker = Date.now(), brokerWatch;
const hostPending = new Map();
const notify = data => process.parentPort ? process.parentPort.postMessage(data) : process.send?.(data);
function host(payload, signal) {
  if (closing || hostPending.size >= 32 || Buffer.byteLength(JSON.stringify(payload)) > 8 * 1024 ** 2) return Promise.reject(Error('Execution broker is unavailable or overloaded'));
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const finish = (error, result) => {const row = hostPending.get(id); if (!row) return; hostPending.delete(id); clearTimeout(row.timer); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(result);};
    const abort = () => {notify({type: 'execution-host-cancel', id}); finish(Error('Execution broker request cancelled'));};
    hostPending.set(id, {finish, timer: setTimeout(() => {try{notify({type:'execution-host-cancel',id});}catch{}finish(Error('Execution broker timed out; review unresolved activity'));}, require('./host-deadlines.cjs').timeoutFor(payload))});
    signal?.addEventListener('abort', abort, {once: true}); if (signal?.aborted) return abort();
    const active=require('../observability/journal.cjs').current();notify({type: 'execution-host-request', id, ...payload,...(active?{trace:{correlationId:active.correlationId,parentId:active.spanId||active.correlationId}}:{})});
  });
}
async function shutdown() {
  if (closing) return; closing = true;
  for (const row of [...hostPending.values()]) row.finish(Error('Execution broker disconnected'));
  await execution?.close(); server?.close(); if(store){const dir=path.basename(store.root)==='runtime'?path.dirname(store.root):store.root;store.close();require('../observability/components.cjs').close(dir);require('../observability/journal.cjs').journal(dir).close();} process.exit(0);
}
function same(a, b) {
  if (typeof a !== 'string' || !/^[a-f0-9]{64}$/.test(a)) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
function endpoint(root) {
  // Linux abstract sockets are exclusive and released by the kernel on crash.
  // No stale pathname is unlinked, and no second worker can open the database.
  // Requests retain the same per-launch random-token authentication.
  if (process.platform === 'linux') return '\0inferint-runtime-' + crypto.createHash('sha256').update(process.getuid()+':'+fs.realpathSync(root)).digest('hex');
  return process.platform === 'win32' ? '\\\\.\\pipe\\inferint-runtime-' + crypto.createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 28) : path.join(root, 'runtime.sock');
}
async function boot(value) {
  if (initialized) return;
  initialized = true;
  exact(value, ['root', 'token', 'policyFile', 'assetKey', 'speechBundle', 'visionBundle', 'eventProducers']);
  if (!path.isAbsolute(value.root) || typeof value.token !== 'string' || !/^[a-f0-9]{64}$/.test(value.token)) throw Error('Invalid runtime bootstrap');
  const root = path.resolve(value.root);
  fs.mkdirSync(root, {recursive: true, mode: 0o700});
  if (fs.lstatSync(root).isSymbolicLink()) throw Error('Runtime directory cannot be a link');
  let policy;
  if (value.policyFile) {
    if (!path.isAbsolute(value.policyFile) || fs.statSync(value.policyFile).size > 32768) throw Error('Invalid environment policy path');
    policy = JSON.parse(fs.readFileSync(value.policyFile, 'utf8'));
  }
  const address = endpoint(root);
  // Binding before opening SQLite prevents a second worker recovering the first worker's jobs.
  server = net.createServer(socket => {
    socket.setTimeout(3000, () => socket.destroy());
    let size = 0, chunks = [], used = false;
    socket.on('error', () => {});
    socket.on('data', async chunk => {
      if (used) return socket.destroy();
      size += chunk.length;
      if (size > MAX_FRAME) return socket.destroy();
      chunks.push(chunk);
      const bytes = Buffer.concat(chunks), end = bytes.indexOf(10);
      if (end < 0) return;
      used = true;
      if (end !== bytes.length - 1) return socket.destroy();
      let request;
      try { request = JSON.parse(bytes.subarray(0, end).toString('utf8')); } catch { return socket.destroy(); }
      if (!same(request.token, value.token)) return socket.destroy();
      try {
        exact(request, ['token', 'method', 'params', 'trace']);
        if(request.trace){exact(request.trace,['correlationId','parentId']);for(const key of ['correlationId','parentId'])require('../observability/journal.cjs').safeId(request.trace[key]);}
        socket.setTimeout(0); // Authentication/frame receipt is bounded above; web work has its own deadlines.
        if(['webTool','webContinue'].includes(request.method))socket.once('close',()=>store?.web?.abortRequest(request.params?.requestId));
        if(request.method==='speechTranscribeClip')socket.once('close',()=>{if(store?.speech?.clip?.requestId===request.params?.requestId)store.speech.clip.controller.abort(Error('Video audio cancelled'));});if(request.method==='visionAnalyzeFrame')socket.once('close',()=>{if(store?.vision?.job?.observationRequestId===request.params?.requestId)store.vision.cancel('Observation cancelled');});if(['memoryTool','memoryProjectEmbed'].includes(request.method))socket.once('close',()=>store?.memory?.abortRequest(request.params?.requestId));
        if (!store) throw Error('Runtime is not ready');if(['memoryEmbeddingProbe','memoryEmbeddingBuild','memoryTool'].includes(request.method)){store.memory.authority();store.modelIdle.need('memory');}
        const methods = {automationStatus:()=>store.automations.status(),automationJob:p=>store.automations.job(p.id),automationSave:p=>store.automations.save(p),automationChange:p=>store.automations.change(p),automationDue:()=>store.automations.due(),automationClaim:p=>store.automations.claim(p),automationValid:p=>store.automations.valid(p),automationStarted:p=>store.automations.started(p),automationFinish:p=>store.automations.finish(p),automationHistory:p=>store.automations.history(p.id),automationInbox:p=>store.automations.inbox(p),automationOutput:p=>store.automations.output(p.id),automationRead:p=>store.automations.read(p),automationEventRecord:p=>store.automations.events.record(p),inputPause:p=>store.inputs.pause(p.chatId),inputEnqueue:p=>store.inputs.enqueue(p),inputList:p=>store.inputs.list(p.chatId),inputCancel:p=>store.inputs.cancel(p),inputClaimNext:p=>store.inputs.claimNext(p),inputSettle:p=>store.inputs.settle(p),motionModelActive:p=>store.motionResources.active(p),motionModelIdle:p=>store.motionResources.ready(p),motionModelClosed:p=>store.motionResources.closed(p),modelIdleStatus:()=>({entries:store.modelIdle.status(),memory:store.memoryBudget?.context()??null}),memoryBudgetStatus:()=>store.memoryBudget?.status()??null,modelIdleChoice:p=>store.modelIdle.respond(p),modelResourcesNeed:p=>{if(!['chat','memory','speech','vision','sprite'].includes(p?.owner))throw Error('Unknown model resource function');return store.modelIdle.need(p.owner);},
          visionAnalyzeFrame:p=>store.vision.analyzeFrame(p),visionStatus:p=>store.vision.status(p||{}),visionImportAsset:p=>store.vision.importAsset(p),visionPreview:p=>store.vision.preview(p),visionSelect:p=>store.vision.select(p),visionAnalyze:p=>store.vision.analyze(p),visionImportProfile:p=>store.vision.add(p),visionCancel:()=>store.vision.cancel(),visionClear:()=>store.vision.clear(),visionResult:()=>store.vision.receipt(),visionDiscardAssets:p=>store.vision.discard(p.ids),
          speechTranscribeClip:p=>store.speech.transcribeClip(p),observationDiscard:p=>{if(!['visual-observation','video-audio'].includes(p.owner))throw Error('Invalid observation scope');return store.assets.discard(p.id,p.owner,'local-owner');},speechResidentAudio:p=>store.speech.residentAudio(p),speechStatus:p=>store.speech.status(p||{}),speechVoices:p=>store.speech.voices(p||{}),speechVoice:p=>store.speech.voice(p),speechSelect:p=>store.speech.select(p),speechImport:p=>store.speech.add(p),speechPrepare:p=>store.speech.prepare(p||{}),speechListenPrepare:p=>store.speech.prepareListening(p),speechListenStop:p=>store.speech.stopListening(p),speechCaptureStart:p=>store.speech.captureStart(p||{}),speechFrame:p=>store.speech.frame(p),speechCaptureFinish:p=>store.speech.finish(p),speechCaptureCancel:p=>store.speech.cancelCapture(null,p?.id),speechSpeak:p=>store.speech.speak(p),speechPlayed:p=>store.speech.played(p),speechStop:()=>store.speech.stop(),speechStopPlayback:()=>store.speech.stopPlaybackWait(),
          memoryProjectProfiles:()=>require('../projects/memory/provider.cjs').profiles(store.memory.semantic),memoryProjectEmbed:p=>require('../projects/memory/provider.cjs').embed(store.memory.semantic,p),
          memoryEmbeddingProbe:p=>store.memory.semantic.probe(p),memoryEmbeddingStatus:p=>store.memory.semantic.status(p.spaceId),memoryEmbeddingBuild:p=>store.memory.semantic.start(p),memoryEmbeddingPause:p=>store.memory.semantic.pause(p),memoryEmbeddingPauseBackground:p=>store.memory.semantic.pauseBackground(p),memoryRetrieval:p=>store.memory.semantic.setRetrieval(p),memoryEmbeddingRemove:p=>store.memory.semantic.remove(p),memoryAbortRequest:p=>store.memory.abortRequest(p.requestId),
          memoryCreate:p=>store.memory.create(p),memorySelect:p=>store.memory.select(p),memorySelected:p=>({spaceIds:store.memory.selected(p.chatId)}),memoryContext:p=>store.memory.context(p.chatId),memoryValidate:p=>store.memory.validate(p),memoryImport:p=>store.memory.importText(p),memoryImportAsset:p=>store.memory.importAsset(p),memoryImportWeb:p=>store.memory.importWeb(p),memoryDetails:p=>store.memory.details(p),memoryView:p=>store.memory.view(p),memoryTool:p=>store.memory.search(p),memoryForget:p=>store.memory.forget(p),memoryExport:p=>store.memory.export(p),memoryRemember:p=>store.memory.remember(p),memoryCorrect:p=>store.memory.correct(p),memoryForgetEntry:p=>store.memory.forgetEntry(p),memoryEntries:p=>store.memory.entries(p),memoryChatExclusion:p=>store.memory.setChatExclusion(p),memoryExcludedChats:()=>({chatIds:store.memory.excludedChats()}),memoryDiscardExport:p=>store.assets.discard(p.id,'memory-export','local-owner'),
          webWatchGrant:p=>store.web.grantWatch(p),webAutoPause:p=>store.web.pauseAutomatic(p),webMarkReady:p=>store.web.markReady(p.jobId),webContinue:p=>store.web.continueResearch(p),webSettings:()=>store.web.settings(),webConfigure:p=>store.web.configure(p),webTool:async p=>boundedPacket(await store.web.tool(p)),webAbortRequest:p=>store.web.abortRequest(p.requestId),webShare:p=>store.web.share(p),webDecline:p=>store.web.decline(p),webHandoffLink:p=>store.web.handoffLink(p.id),webCancel:p=>store.web.cancelJob(p.jobId),webDelete:p=>store.web.remove(p.jobId),webDetails:p=>store.web.details(p.jobId),webDigest:p=>store.web.digest(p.jobId),webCorroborate:p=>store.web.corroborate(p.jobId),webView:p=>boundedPacket(store.web.view(p)),webConsumeResume:p=>store.web.consumeResume(p),
          deploymentDiscard:p=>store.assets.discard(p.id,'deployment-export','local-owner'),deploymentCapture:p=>require('../deployment/runtime.cjs').captureAsset(store,p),deploymentRestore:p=>require('../deployment/runtime.cjs').restoreFile(store,p),
          status: () => store.status(), registerProviders: p => store.registerProviders(p), configure: p => store.configure(p), authorize: p => store.authorize(p),
          enqueue: p => store.enqueue(p), start: p => store.start(p), settle: p => store.settle(p),
          resume: p => store.resume(p), reconcile: p => store.reconcile(p), events: p => store.events(p), job: p => store.job(p),
          assetBegin: p => store.assets.begin(p), assetWrite: p => store.assets.write(p),
          assetPublish: p => store.assets.publish(p), assetAbort: p => store.assets.abort(p), assetRead: p => store.assets.read(p),
          queuePut: p => store.queue.put(p), queueRead: p => store.queue.read(p), queueClaim: p => store.queue.claim(p),
          queueRenew: p => store.queue.renew(p), queueResult: p => store.queue.result(p), queueFail: p => store.queue.fail(p),
          recoveryStatus:p=>store.queue.recovery(p?.chatId||null),recoveryDiscardOutput:p=>store.queue.discardOutput(p),queueTake: p => store.queue.take(p), queueAck: p => store.queue.ack(p), queueAdopt: p => store.queue.adopt(p), queueRelease: p => store.queue.release(p), queueCancel: p => store.queue.cancel(p)
          ,executionList: p => store.executions.list(p), executionView: p => store.executions.openView(p), executionChunk: p => store.executions.chunk(p), executionViewClose: p => store.executions.closeView(p),
          executionMirrorAck: p => store.executions.mirrorAck(p), executionRelease: p => {if (execution.active.has(p.chatId)) throw Error('Runtime execution is still active'); return store.executions.release(p);},
          executionProjectionValid: p => store.executions.validProjection(p),
          taskAdmit: p => store.executions.admitTask(p),
          coworkBrowserBind: p => coworkBindings.bind(p),
          coworkBrowserObserve: p => coworkBindings.observe(p),
          coworkBrowserRevalidate: p => coworkBindings.revalidate(p),
          taskRead: p => {const {row, value} = store.executions.readTask(p.taskId); return {...store.executions.taskMeta(row), task: value.task};},
          taskList: p => store.executions.listTasks(p),
          taskTransition: p => store.executions.transitionTask(p.taskId, p),
          taskCancel: p => store.executions.cancelTask(p.taskId, p),
          taskDetach: p => store.executions.detachConversation(p.chatId),
          taskCheckpoint: p => store.executions.commitCheckpoint(p.taskId, p),
          taskCheckpoints: p => store.executions.checkpoints(p.taskId),
          taskReadCheckpoint: p => store.executions.readCheckpoint(p.checkpointId),
          leaseAcquire: p => store.leases.acquire(p),
          leaseAcquireAll: p => store.leases.acquireAll(p.resources, p),
          leaseRelease: p => store.leases.release(p),
          leaseReleaseOwner: p => store.leases.releaseOwner(p),
          leaseHeartbeat: p => store.leases.heartbeat(p),
          leaseReclaim: p => store.leases.reclaimDead(p),
          leaseStatus: () => store.leases.status(),
          executionStart: p => {if (closing) throw Error('Runtime is shutting down'); return execution.start(p);}, executionStop: p => execution.stop(p), executionAdmissionCancel: p => execution.cancelQueued(p.chatId)
        };
        if (!Object.hasOwn(methods, request.method)) throw Error('Unsupported runtime method');
        const diagnostics=require('../observability/journal.cjs'),diagnosticRoot=path.basename(store.root)==='runtime'?path.dirname(store.root):store.root;
        const result=await diagnostics.within(diagnosticRoot,{category:'runtime-rpc',method:request.method},()=>require('../observability/components.cjs').invoke(diagnosticRoot,'runtime-rpc',request.method,()=>methods[request.method](request.params),{sampled:/^(speechFrame|speechResidentAudio|assetWrite|assetRead|queueRenew|.*Status|status|modelIdleStatus)$/.test(request.method)}),request.trace||{});
        const response = JSON.stringify({ok: true, result}) + '\n';
        if (Buffer.byteLength(response) > MAX_FRAME) throw Error('Runtime response exceeds limits');
        socket.end(response);
      } catch (e) {
        socket.end(JSON.stringify({ok: false, error: String(e.message).slice(0, 300), code: e.code || 'RUNTIME_REJECTED'}) + '\n');
      }
    });
  });
  server.maxConnections = 16;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(address, resolve); });
  if (process.platform !== 'win32' && process.platform !== 'linux') fs.chmodSync(address, 0o600);
  require('../observability/journal.cjs').journal(path.basename(root)==='runtime'?path.dirname(root):root).keepOpen();
  store = new RuntimeStore({root, policy, assetKey: value.assetKey});
  // Item 12 stage 2: co-work browser actions bind to canonical task steps in
  // the worker, where the task repository and the durable journal live. The
  // desktop reaches these through the runtime RPC (coworkBrowser* methods).
  coworkBindings = new (require('../cowork/task-actions.cjs').TaskBrowserBindings)({repo: store.executions, journal: require('../observability/journal.cjs').journal(path.basename(root) === 'runtime' ? path.dirname(root) : root)});
  store.modelIdle=new (require('./model-idle.cjs').ModelIdle)({notify,memoryContext:()=>store.memoryBudget?.context()??null});store.motionResources=new (require('../cowork/motion-resources.cjs').MotionResources)({idle:store.modelIdle,host,onError:error=>console.error('Motion unload failed:',error.message)});
  // UA-A02 stage 3: host-owned event producers, registered once at boot. A
  // malformed or duplicate list throws here and fails the boot (fail-closed).
  // UA-A02 stage 4: the three real producers (task completion, workspace file
  // change, scheduler due) are created here against the live registry and held
  // on the store for the in-worker detection sites; any host-supplied extras in
  // value.eventProducers are registered alongside them.
  store.eventProducers = require('../automations/producers.cjs').createEventProducers(store.automations.events);
  store.automations.registerEventProducers([...store.eventProducers.list(), ...(value.eventProducers || [])]);
  const embedding=require('../memory/embedding-provider.cjs');embedding.LlamaEmbeddingProvider=require('../observability/embeddings.cjs').embeddingClass(embedding.LlamaEmbeddingProvider,path.basename(root)==='runtime'?path.dirname(root):root);
  store.web=new WebService({runtime:store,notify});
  store.speech=new (require('../speech/service.cjs').SpeechService)({runtime:store,notify,bundleFile:value.speechBundle,host});
  store.vision=new (require('../vision/service.cjs').VisionService)({runtime:store,notify,bundleFile:value.visionBundle,host});
  execution = new RuntimeExecutionService({runtime: store, notify, host});
  const traces=require('../observability/components.cjs'),diagnosticRoot=traces.rootOf(root);
  for(const [category,object] of Object.entries({web:store.web,speech:store.speech,vision:store.vision,'model-idle':store.modelIdle,execution,assets:store.assets,queue:store.queue,memory:store.memory}))traces.instrument(object,diagnosticRoot,category);
  traces.instrument(store.speech.compute,diagnosticRoot,'speech-compute');traces.instrument(store.vision.compute,diagnosticRoot,'vision-compute');
 store.memoryBudget=new (require('./memory-budget.cjs').MemoryBudget)({modelIdle:store.modelIdle,onEvict:row=>require('../observability/journal.cjs').observe(diagnosticRoot,'memory.evicted',{owner:row.owner,key:row.key,freeBytes:row.freeBytes}),onPressure:row=>require('../observability/journal.cjs').observe(diagnosticRoot,'memory.pressure',{pressure:row.pressure,freeBytes:row.freeBytes,floorBytes:row.floorBytes})});store.memoryBudget.start();
  store.vision.Worker=traces.tracked(store.vision.Worker,diagnosticRoot,'vision-worker');
  for(const name of Object.keys(store.speech.workers))store.speech.workers[name]=traces.tracked(store.speech.workers[name],diagnosticRoot,'speech-worker-'+name);
  for(const [category,service] of Object.entries({speech:store.speech,vision:store.vision}))service.loading.then(()=>{if(service.error)require('../observability/journal.cjs').observe(diagnosticRoot,'component.initialization.failed',{category,...traces.failure(Error(service.error))});});
  process.on('uncaughtExceptionMonitor',error=>require('../observability/journal.cjs').observe(diagnosticRoot,'runtime.uncaught',traces.failure(error)));
  lastBroker = Date.now(); brokerWatch = setInterval(() => {if (!closing && Date.now() - lastBroker > 30000) shutdown();}, 1000); brokerWatch.unref();
  notify({ready: true, endpoint: address});
}
const receive = value => {
  if (value?.type === 'execution-broker-ping') {lastBroker = Date.now(); return;}
  if (value?.type === 'execution-host-reply') {const row = hostPending.get(value.id); if (!row) return; if (Buffer.byteLength(JSON.stringify(value)) > 8 * 1024 ** 2) return row.finish(Error('Execution broker response exceeds limits')); const error = value.error ? Object.assign(Error(value.error), {code: value.code}) : null; return row.finish(error, value.result);}
  if (value?.type === 'execution-shutdown') return shutdown();
  return boot(value).catch(() => { notify({ready: false, error: 'Capability runtime could not initialize; check policy, data and existing runtime.'}); server?.close(); store?.close(); process.exitCode = 1; setTimeout(() => process.exit(1), 20); });
};
if (process.parentPort) process.parentPort.on('message', event => receive(event.data));
else process.on('message', receive);
process.on('disconnect', shutdown);
process.on('SIGTERM', shutdown);
