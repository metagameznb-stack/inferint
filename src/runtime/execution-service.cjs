'use strict';
const path = require('node:path'), crypto = require('node:crypto');
const core = require('../core.cjs');
const {TaskService} = require('../tasks/service.cjs');
const {TaskExecutor} = require('../tasks/executor.cjs');
const {compress} = require('../context/compression.cjs');
const {MAX} = require('./execution-state.cjs');
const {digest} = require('./queue.cjs');
const {ChatExecutor} = require('../chat/executor.cjs');
const {runSegmentedExecution, SegmentRunner} = require('../tasks/segment-execution.cjs');
const {AdmissionQueue} = require('./admission-queue.cjs');

class RuntimeExecutionService {
  constructor({runtime, notify, host, now = Date.now}) { Object.assign(this, {runtime, notify, host, now}); this.active = new Map(); this.queue = new AdmissionQueue({now}); this.runtime.ownership?.attachLiveRuns?.(this.active); }
  readInput(id) {
    const raw = this.runtime.db.prepare('SELECT manifest FROM assets WHERE id=?').get(id);
    if (!raw) throw Error('Execution input asset is missing'); const asset = JSON.parse(raw.manifest);
    if (asset.ownerId !== 'execution-input' || asset.audienceId !== 'local-owner' || asset.mime !== 'application/json' || asset.bytes > MAX || asset.index.length > 1024) throw Error('Invalid execution input scope');
    const chunks = [];
    for (let sequence = 0; sequence < asset.index.length; sequence++) chunks.push(Buffer.from(this.runtime.assets.read({id, ownerId: asset.ownerId, audienceId: asset.audienceId, sequence}).data, 'base64'));
    const bytes = Buffer.concat(chunks); if (bytes.length !== asset.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw Error('Execution input integrity failed');
    try { const value = JSON.parse(bytes.toString('utf8')); if (!value || Object.keys(value).some(k => !['chat', 'config'].includes(k))) throw Error(); return value; } catch { throw Error('Invalid execution input'); }
  }
  start(input) {
    if (!input || Object.keys(input).some(k => !['assetId', 'expectedRevision', 'priority'].includes(k)) || !Number.isSafeInteger(input.expectedRevision)) throw Error('Invalid execution admission');
    // UA-T04 stage 4c-2: a full capacity gate is no longer a blind first-come
    // reject. The admission is QUEUED with an optional priority and aged so no
    // waiter starves; a freed slot drains the queue by effective priority. The
    // queue is bounded and in-memory — durable task admission stays with T01 —
    // so this extends the existing gate, never a parallel scheduler.
    if (this.active.size >= 2) return this._enqueue(input);
    return this._admit(input);
  }
  // The post-capacity-gate admission body, shared by start and the queue drain.
  _admit(input, bundle) {
    bundle ||= this.readInput(input.assetId);
    const meta = this.runtime.executions.acquire({...bundle, expectedRevision: input.expectedRevision});
    // UA-T04: durable admission lease for this execution's model endpoint.
    // A crashed predecessor's leases are released here (its session ownership
    // would already block a live takeover); the heartbeat keeps a live lease
    // reclaim-proof, and every exit path releases the owner's leases.
    this.runtime.leases.releaseOwner({owner: meta.chat_id});
    this.runtime.leases.acquire({kind: 'model_endpoint', resourceKey: 'runtime-execution:' + meta.chat_id, owner: meta.chat_id, epoch: meta.epoch});
    const entry = {meta, controller: new AbortController(), done: null}; this.active.set(meta.chat_id, entry);
    entry.heartbeat = setInterval(() => { try { this.runtime.leases.heartbeat({kind: 'model_endpoint', resourceKey: 'runtime-execution:' + meta.chat_id, owner: meta.chat_id, epoch: meta.epoch}); } catch {} }, 40000);
    entry.heartbeat.unref?.();
    // A durable ownership record exists before the acknowledgement or first model request.
    // A pre-run failure (setup throwing before runObserved's own try/finally)
    // must clean up exactly like the finally at the end of runObserved: clear
    // the heartbeat, release the admission leases, free the slot and drain.
    entry.done = new Promise(resolve => setImmediate(resolve)).then(() => this.run(entry)).catch(() => {clearInterval(entry.heartbeat); this.releaseLeases(meta.chat_id); this.active.delete(meta.chat_id); this.notify({type: 'execution-stopped', chatId: meta.chat_id, epoch: meta.epoch, failure: 'Runtime execution failed before its checkpoint could be finalized; recover before continuing'}); this._drain();});
    return meta;
  }
  _enqueue(input) {
    // Validate + snapshot the input now (immediate-fail parity with the old
    // reject path) and carry the bundle so the drain does not re-read it.
    const bundle = this.readInput(input.assetId);
    const item = this.queue.enqueue({priority: input.priority ?? 0, input, bundle});
    if (!item) throw Error('Runtime execution capacity reached'); // bounded backpressure
    return {queued: true, chatId: bundle.chat?.id ?? null, position: this.queue.size};
  }
  _drain() {
    // Admit waiters into every freed slot, highest effective priority first.
    // A waiter whose admission is now stale is dropped (surfaced, never silent).
    while (this.active.size < 2 && this.queue.size) {
      const waiter = this.queue.pick();
      if (!waiter) break;
      try { this._admit(waiter.input, waiter.bundle); }
      catch { this.notify({type: 'execution-admission-stale', chatId: waiter.bundle?.chat?.id ?? null}); }
    }
  }
  // UA-T04 stage 1.5: cancel a queued (not-yet-started) admission by chat id.
  // The host uses this when a run is aborted while still waiting for capacity;
  // a started execution is untouched (it is stopped via stop(), not here).
  cancelQueued(chatId) {
    const removed = this.queue.removeWhere(item => item.bundle?.chat?.id === chatId);
    return {cancelled: !!removed, chatId};
  }
  releaseLeases(chatId) {
    try { this.runtime.leases.releaseOwner({owner: chatId}); } catch {}
  }
  // UA-T04 stage 4c: a typed wait must not hold an inference slot. Release
  // the owner's admission leases and stop the heartbeat AT the wait
  // transition (deterministic, idempotent); the execution's finally release
  // stays as the safety net. Re-admission happens with the next start once
  // the wait clears — resume starts a new execution (new epoch).
  wait(chatId) {
    const entry = this.active.get(chatId);
    if (!entry) return { waiting: false };
    clearInterval(entry.heartbeat);
    entry.heartbeat = null;
    entry.waiting = true;
    this.releaseLeases(chatId);
    return { waiting: true, chatId };
  }
  // UA-T05 stage 5b: opt-in segmented execution. When config.segmentBudget is
  // set and the execution's canonical task is admitted, the run becomes one
  // SegmentRunner segment: budget carries across runs through checkpoints
  // (cumulative), and a stalled verdict escalates to a typed wait (resource)
  // on the canonical projection — releasing admission leases at the
  // transition. Unadmitted tasks and budget-less runs keep the plain path.
  async runSegmented(entry, chat, config, chatId, epoch, runSignal, executor) {
    const budget = config.segmentBudget === true ? { minutes: config.maxMinutes || 30 } : config.segmentBudget;
    const repo = this.runtime.executions;
    if (!budget || !repo || !chat.taskRecord) return executor.run({ chatId, signal: runSignal });
    let admitted = null;
    try { admitted = repo.readTask(chat.taskRecord.id); } catch { admitted = null; }
    if (!admitted) return executor.run({ chatId, signal: runSignal });
    const runner = this.segments || (this.segments = new SegmentRunner({ repo }));
    // Alpha contract §4 (slice 1): charge the run's ACTUAL consumption from
    // the existing authorities — canonical task usage counters (model rounds,
    // tool actions) and delivered message usage (tokens) — never invented ones.
    const usage = () => {
      const record = chat.taskRecord, tokens = { value: 0 };
      for (const message of chat.messages || []) {
        const u = message && message.usage;
        if (!u) continue;
        for (const field of ['prompt_tokens', 'completion_tokens'])
          if (Number.isSafeInteger(u[field]) && u[field] > 0) tokens.value += u[field];
      }
      return {
        rounds: record?.usage?.rounds || 0,
        actions: record?.usage?.actions || 0,
        tokens: tokens.value,
      };
    };
    const result = await runSegmentedExecution({ runner, repo, taskId: chat.taskRecord.id, budget, task: chat.taskRecord, usage, body: () => executor.run({ chatId, signal: runSignal }), yolo: { enabled: config.yolo === true } });
    // Item 18 step 5: best-effort failures are journaled — the audit trail
    // shows what a YOLO run attempted without asking and what failed. Never
    // a silent success: the failures stay visible in the durable ledger.
    if (result.bestEffort)
      require('../observability/journal.cjs').observe(
        path.basename(this.runtime.root) === 'runtime'
          ? path.dirname(this.runtime.root)
          : this.runtime.root,
        'execution.best-effort-failure',
        { chatId, taskId: chat.taskRecord.id, failures: result.bestEffort },
      );
    if (result.verdict === 'stalled') {
      this.notify({ type: 'execution-stalled', chatId, epoch, revision: entry.meta.revision, checkpointId: result.checkpointId, escalated: result.escalated, reason: result.reason });
      if (result.escalated) this.wait(chatId);
    }
    return result;
  }
  run(entry) {
    const root=path.basename(this.runtime.root)==='runtime'?path.dirname(this.runtime.root):this.runtime.root;
    return require('../observability/journal.cjs').within(root,{chatId:entry.meta.chat_id,epoch:entry.meta.epoch,category:'runtime-execution'},()=>this.runObserved(entry));
  }
  async runObserved(entry) {
    const repo = this.runtime.executions, chatId = entry.meta.chat_id, epoch = entry.meta.epoch;
    const {value} = repo.read(chatId), chat = value.chat, config = value.config;
    const emit = type => this.notify({type, chatId, epoch, revision: entry.meta.revision, status: entry.meta.status});
    if (config.mode === 'chat') return this.runChat(entry, value);
    const localStore = {
      root: path.dirname(this.runtime.root), state: {chats: [chat], taskWorkspaces: {[chat.taskRecord.id]: config}},
      save: () => { entry.meta = repo.write(chatId, epoch, entry.meta.revision, {chat, config}, 'running'); emit('execution-changed'); },
      audit: (action, details) => core.Store.prototype.audit.call(localStore, action, details)
    };
    const runBudget=(config.maxMinutes||30)*60000,runDeadline=Date.now()+runBudget;
    const runSignal=AbortSignal.any([entry.controller.signal,AbortSignal.timeout(runBudget)]);
    const ask = (method, args) => this.host({chatId, taskId: chat.taskRecord.id, epoch, method, args,waitBudgetMs:Math.max(1,Math.min(runBudget,runDeadline-Date.now()))}, runSignal);
    let toolState = {tools: [], localNames: [], effects: {}};
    const capabilities = {
      tools: ({network = true} = {}) => toolState.tools.filter(t => network || toolState.localNames.includes(t.function.name)),
      local: name => toolState.localNames.includes(name), effect: name => toolState.effects[name] || 'write',
      call: async (name, args, options) => {const result = await ask('capabilityCall', {name, args, callId: options.context.callId}); if (result.delivery) options.onDelivery(result.delivery); return result.value;},
      deliveryMarker: (receipt, content) => {if (digest(JSON.parse(content)) !== receipt.digest) throw Error('Runtime tool result differs from its delivery receipt'); return {id: receipt.id, jobId: receipt.jobId, digest: receipt.digest, format: receipt.format};},
      ackDelivery: receipt => ask('capabilityAck', receipt)
    };
    const tasks = new TaskService({store: localStore, onUpdate: () => emit('execution-changed')});
    // UA-T04 stage 4c: every blocked transition is a typed wait — release the
    // admission leases at the transition, not at the next boundary. The
    // executor returns on blocked; the finally release stays the safety net.
    const baseBlock = tasks.block.bind(tasks);
    tasks.block = (task, reason, kind) => { const result = baseBlock(task, reason, kind); this.wait(chatId); return result; };
    tasks.change(chatId, task => tasks.event(task, 'runtime_owner', {pid: process.pid, epoch}));
    const resolve = async () => {const resolved = await ask('resolve', {}); toolState = resolved.capabilities; return resolved.context;};
    const measure = (connection, messages, tools) => ask('measure', {messages, tools});
    const executor = new TaskExecutor({tasks, store: localStore, capabilities, resolve, measure, environmentPolicy: this.runtime.managed,
      boundary:()=>this.runtime.inputs.boundary({chat,epoch,save:()=>localStore.save()}),
      projectCode:config.projectMap&&chat.projectId?(action,args)=>ask('projectCode',{action,args}):null,
      projectChecks:chat.projectChecksRequired&&chat.projectId?(action,args)=>ask('projectChecks',{action,args}):null,
      onDelta: data => this.notify({type: 'execution-delta', chatId, epoch, revision: entry.meta.revision, data}),
      onUpdate: () => emit('execution-changed'),
      compact: async (_chat, context, signal, system, tools, observations=[]) => {
        tools ||= [...require('../tasks/executor.cjs').CODING_TOOLS, ...capabilities.tools({network: config.execution?.network !== 'deny'})];
        const result = await compress({chat, connection: context.connection, history: c=>[...core.conversationHistory(c),...observations], system,
          measure: (messages, currentTools) => measure(context.connection, messages, currentTools),
          complete: (messages, options) => core.complete(context.connection, context.key, messages, {...options, generation: {temperature: .2,...(context.generation?.nativeSettings?{nativeSettings:context.generation?.nativeSettings}:{})}, reasoningEffort: 'none'}),
          checkpoint: () => repo.archive({chat, config}), signal, tools, reservedReply: context.generation?.max_tokens || 2048,
          progress: (label, percent) => this.notify({type: 'execution-progress', chatId, epoch, label, percent})});
        chat.summary = result.summary; chat.messages = result.messages; chat.lastCompression = {at: new Date().toISOString(), before: result.before, after: result.after, archive: result.archive}; localStore.save();
      }
    });
    let failure = null;
    try { await this.runSegmented(entry, chat, config, chatId, epoch, runSignal, executor); }
    catch (error) { failure = String(error.message).slice(0, 1000); try {tasks.interrupted(chatId, failure);} catch {} }
    finally {
      for (const message of chat.messages) if (message.status === 'writing') message.status = 'interrupted';
      try { entry.meta = repo.write(chatId, epoch, entry.meta.revision, {chat, config}, 'stopped'); }
      catch { failure = 'Runtime checkpoint could not be finalized; ownership retained for recovery'; }
      clearInterval(entry.heartbeat); this.releaseLeases(chatId);
      this.active.delete(chatId); this.notify({type: 'execution-stopped', chatId, epoch, revision: entry.meta.revision, failure});
      this._drain(); // UA-T04 4c-2: a freed slot admits the next-highest-priority waiter
    }
  }
  async runChat(entry, {chat, config}) {
    const repo = this.runtime.executions, chatId = chat.id, epoch = entry.meta.epoch;
    const store = {root: path.dirname(this.runtime.root), state: {chats: [chat]}, save: () => {
      entry.meta = repo.write(chatId, epoch, entry.meta.revision, {chat, config}, 'running');
      this.notify({type: 'execution-changed', chatId, epoch, revision: entry.meta.revision});
    }};
    const executor = new ChatExecutor({store, config,
      boundary:()=>this.runtime.inputs.boundary({chat,epoch,save:()=>store.save()}),
      ask: (method, args) => this.host({chatId, taskId: chat.taskRecord?.id || chatId, epoch, method, args}, entry.controller.signal),
      archive: () => repo.archive({chat, config}), cancel: error => entry.controller.abort(error),
      progress: (label, percent) => this.notify({type: 'execution-progress', chatId, epoch, label, percent}),
      delta: data => this.notify({type: 'execution-delta', chatId, epoch, revision: entry.meta.revision, data}),
      deliveryMarker: (receipt, content) => {
        if (digest(receipt.format === 'text' ? content : JSON.parse(content)) !== receipt.digest) throw Error('Saved tool content differs from the durable result');
        return {id: receipt.id, jobId: receipt.jobId, digest: receipt.digest, format: receipt.format};
      }});
    let failure = null, result;
    try {result = await executor.run({chatId, trackTask: config.trackTask, signal: entry.controller.signal});}
    catch (error){failure = String(error.message).slice(0, 1000);}
    finally {
      for (const message of chat.messages) if (message.status === 'writing') message.status = 'interrupted';
      try {entry.meta = repo.write(chatId, epoch, entry.meta.revision, {chat, config}, 'stopped');}
      catch {failure = 'Runtime checkpoint could not be finalized; ownership retained for recovery';}
      clearInterval(entry.heartbeat); this.releaseLeases(chatId);
      this.active.delete(chatId); this.notify({type: 'execution-stopped', chatId, epoch, revision: entry.meta.revision, failure, result});
      this._drain(); // UA-T04 4c-2: a freed slot admits the next-highest-priority waiter
    }
  }
  stop({chatId, epoch, cause='cancelled'}) {
    if(!['cancelled','deadline'].includes(cause))throw Error('Invalid execution stop cause');
    const entry=this.active.get(chatId);if(!entry||entry.meta.epoch!==epoch)return {stopping:false};
    entry.controller.abort(cause==='deadline'?new DOMException('Execution time budget exhausted','TimeoutError'):Error('Execution stopped by user'));
    return {stopping:true};
  }
  async close() { const entries = [...this.active.values()]; for (const entry of entries) {clearInterval(entry.heartbeat); this.releaseLeases(entry.meta.chat_id); entry.controller.abort(Error('Runtime shutting down'));} await Promise.allSettled(entries.map(e => e.done)); }
}
module.exports = {RuntimeExecutionService};
