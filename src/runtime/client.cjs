'use strict';
const path = require('node:path'), net = require('node:net'), crypto = require('node:crypto');

class CapabilityRuntime {
  constructor({root, policyFile = null, assetKey = null, speechBundle = null, visionBundle = null, launch, onExit = () => {}}) {
    this.root = path.resolve(root); this.policyFile = policyFile; this.launch = launch; this.onExit = onExit;
    this.token = crypto.randomBytes(32).toString('hex'); this.assetKey = assetKey; this.speechBundle = speechBundle; this.visionBundle = visionBundle; this.child = null; this.endpoint = null; this.closed = false;
    this.executionListeners = new Set(); this.hostRequests = new Map(); this.executionHost = null;
  }
  async start() {
    if (this.child) throw Error('Capability runtime already started');
    const modulePath = path.join(__dirname, 'worker.cjs');
    const electron = process.versions.electron;
    this.child = this.launch ? this.launch(modulePath) : electron ? require('electron').utilityProcess.fork(modulePath, [], {stdio: 'ignore', serviceName: 'Inferint capability runtime'}) : require('node:child_process').fork(modulePath, [], {stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true, execArgv: []});
    const child = this.child;
    child.on('message', message => this.executionMessage(message));
    child.once('exit', (exitCode,signal) => { require('../observability/journal.cjs').observe(require('../observability/components.cjs').rootOf(this.root),'runtime.process.exited',{exitCode,signalled:!!signal,expected:this.closed}); this.exited = true; clearInterval(this.brokerTimer); this.endpoint = null; if (!this.closed) this.onExit(); });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(Error('Capability runtime startup timed out')); }, 10000);
      const exited = () => { clearTimeout(timer); reject(Error('Capability runtime exited during startup')); };
      child.once('exit', exited);
      child.once('error', reject);
      child.once('message', message => {
        clearTimeout(timer); child.removeListener('exit', exited);
        if (!message.ready) { child.kill(); return reject(Error(message.error || 'Capability runtime failed')); }
        this.endpoint = message.endpoint; resolve();
      });
      const init = {root: this.root, token: this.token, policyFile: this.policyFile, assetKey: this.assetKey, speechBundle: this.speechBundle, visionBundle: this.visionBundle};
      if (child.postMessage) child.postMessage(init); else child.send(init);
      this.assetKey = null;
    });
    this.brokerTimer = setInterval(() => {try {this.post({type: 'execution-broker-ping'});} catch {}}, 2000); this.brokerTimer.unref();
    return this.call('status');
  }
  post(value) {if (this.exited) throw Error('Runtime process has exited'); if (this.child?.postMessage) this.child.postMessage(value); else if (this.child?.connected) this.child.send(value, () => {}); else throw Error('Runtime IPC channel is unavailable');}
  async executionMessage(message) {
    if(message?.type==='model-idle-event'){for(const listener of this.executionListeners)listener(message);return;}
    if(message?.type==='vision-event'){for(const listener of this.executionListeners)listener(message);return;}
    if(message?.type==='speech-event'){for(const listener of this.executionListeners)listener(message);return;}
    if(message?.type==='web-changed'){for(const listener of this.executionListeners)listener(message);return;}
    if (message?.type === 'execution-host-cancel') {this.hostRequests.get(message.id)?.abort(); return;}
    if (message?.type === 'execution-host-request') {
      const controller = new AbortController(); this.hostRequests.set(message.id, controller);
      try {if (!this.executionHost || Buffer.byteLength(JSON.stringify(message)) > 8 * 1024 ** 2) throw Error('Execution host is unavailable'); const {trace,...payload}=message;const diagnostics=require('../observability/journal.cjs');if(trace){for(const key of ['correlationId','parentId'])diagnostics.safeId(trace[key]);}const result = await diagnostics.within(require('../observability/components.cjs').rootOf(this.root),{category:'runtime-host',method:message.method},()=>require('../observability/components.cjs').invoke(require('../observability/components.cjs').rootOf(this.root),'runtime-host',message.method||'request',()=>this.executionHost(payload,controller.signal)),trace||{}); if (Buffer.byteLength(JSON.stringify(result)) > 8 * 1024 ** 2) throw Error('Execution host response exceeds limits'); this.post({type: 'execution-host-reply', id: message.id, result});}
      catch (error) {try {this.post({type: 'execution-host-reply', id: message.id, error: String(error.message).slice(0, 1000), code: error.code});} catch {}}
      finally {this.hostRequests.delete(message.id);} return;
    }
    if (message?.type?.startsWith('execution-')) for (const listener of this.executionListeners) listener(message);
  }
  async executionView(chatId) {
    const view = await this.call('executionView', chatId), chunks = []; let total = 0;
    try {while (total < view.bytes) {const part = await this.call('executionChunk', {ticket: view.ticket, offset: total}); const bytes = Buffer.from(part.data, 'base64'); if (!bytes.length || (total += bytes.length) > 8 * 1024 ** 2) throw Error('Invalid checkpoint transfer'); chunks.push(bytes);} return {...view, value: JSON.parse(Buffer.concat(chunks).toString('utf8'))};}
    finally {await this.call('executionViewClose', view.ticket).catch(() => {});}
  }
  async importAsset(manifest, chunks, {signal} = {}) {
    signal?.throwIfAborted();
    const upload = await this.call('assetBegin', manifest);
    let sequence = 0;
    try {
      for await (const chunk of chunks) {
        signal?.throwIfAborted();
        const bytes = Buffer.from(chunk);
        for (let at = 0; at < bytes.length; at += upload.chunkBytes) {
          signal?.throwIfAborted();
          await this.call('assetWrite', {id: upload.id, sequence: sequence++, data: bytes.subarray(at, at + upload.chunkBytes).toString('base64')});
        }
      }
      signal?.throwIfAborted(); return await this.call('assetPublish', upload.id);
    } catch (e) { await this.call('assetAbort', upload.id).catch(() => {}); throw e; }
  }
  async queueDescriptor(jobId, destination, value, {signal} = {}) {
    const {digest, INLINE, MAX_RESULT} = require('./queue.cjs');
    const text = JSON.stringify(value);
    if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_RESULT) throw Error('Provider result exceeds the durable queue limit');
    if (Buffer.byteLength(text) <= INLINE) return {kind: 'inline', value};
    const asset = await this.importAsset({ownerId: 'queue:' + jobId, audienceId: 'queue:' + digest(destination), mime: 'application/json', bytes: Buffer.byteLength(text), sourceRef: 'result:' + jobId}, [Buffer.from(text)], {signal});
    return {kind: 'asset', id: asset.id, sha256: asset.sha256};
  }
  async queueValue(result, destination) {
    const {digest, MAX_RESULT} = require('./queue.cjs'); let value;
    if (result.descriptor.kind === 'inline') value = result.descriptor.value;
    else {
      const chunks = []; let total = 0;
      for (let sequence = 0; ; sequence++) {
        if (sequence >= 1024) throw Error('Saved result chunk count exceeds limits');
        const part = await this.call('assetRead', {id: result.descriptor.id, ownerId: 'queue:' + result.jobId, audienceId: 'queue:' + digest(destination), sequence});
        const bytes = Buffer.from(part.data, 'base64'); total += bytes.length;
        if (total > MAX_RESULT) throw Error('Saved result exceeds queue limits'); chunks.push(bytes);
        if (part.last) break;
      }
      const bytes = Buffer.concat(chunks);
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== result.descriptor.sha256) throw Error('Saved result digest mismatch');
      try { value = JSON.parse(bytes.toString('utf8')); } catch { throw Error('Saved result is invalid'); }
    }
    if (digest(value) !== result.digest) throw Error('Saved result identity mismatch'); return value;
  }
  call(method, params = null, {signal} = {}) {
    if (!this.endpoint || this.closed) return Promise.reject(Error('Capability runtime is unavailable; capability actions are disabled'));
    const active=require('../observability/journal.cjs').current(),trace=active?{correlationId:active.correlationId,parentId:active.spanId||active.correlationId}:undefined;
    const frame = JSON.stringify({token: this.token, method, params,...(trace?{trace}:{})}) + '\n';
    if (Buffer.byteLength(frame) > 131072) return Promise.reject(Error('Runtime request exceeds limits'));
    return new Promise((resolve, reject) => {
      const socket = net.createConnection(this.endpoint), chunks = []; let size = 0, settled = false;
      const abort=()=>finish(signal.reason||Error('Runtime request cancelled'));
      const finish = (error, result) => { if (settled) return; settled = true; signal?.removeEventListener('abort',abort);socket.destroy(); error ? reject(error) : resolve(result); };
      socket.setTimeout(method.startsWith('vision')||method.startsWith('speech')&&method!=='speechFrame'?180000:['memoryEmbeddingProbe','memoryProjectEmbed'].includes(method)?180000:method==='memoryTool'?75000:['webTool','webContinue'].includes(method)?330000:method==='webShare'?30000:5000, () => finish(Error('Capability runtime request timed out; inspect operation state before retrying')));
      signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
      socket.on('connect', () => socket.write(frame));
      socket.on('error', () => finish(Error('Capability runtime connection failed')));
      socket.on('data', chunk => {
        size += chunk.length; if (size > 131072) return finish(Error('Runtime response exceeds limits'));
        chunks.push(chunk);
        const bytes = Buffer.concat(chunks), end = bytes.indexOf(10);
        if (end < 0) return;
        try {
          const result = JSON.parse(bytes.subarray(0, end).toString('utf8'));
          if (!result.ok) { const error = Error(result.error); error.code = result.code; finish(error); }
          else finish(null, result.result);
        } catch { finish(Error('Invalid runtime response')); }
      });
      socket.on('close', () => finish(Error('Runtime closed the request without a receipt')));
    });
  }
  async close() {
    if (this.closed) return;
    clearInterval(this.brokerTimer);
    this.closed = true; this.endpoint = null;
    const child = this.child;
    if (!child || this.exited || child.exitCode != null || child.signalCode != null) return;
    for (const controller of this.hostRequests.values()) controller.abort();
    await new Promise(resolve => { const timer = setTimeout(() => {child.kill(); resolve();}, 12000); child.once('exit', () => { clearTimeout(timer); resolve(); }); this.post({type: 'execution-shutdown'}); });
  }
}
module.exports = {CapabilityRuntime};
