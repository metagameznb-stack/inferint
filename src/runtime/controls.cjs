'use strict';
const {CapabilityRuntime} = require('./client.cjs');
const {digest, route} = require('./queue.cjs');

// Desktop owns legacy conversation state for now. New capability authority and
// operation records have a single writer in the separate runtime process.
class CapabilityControls {
  constructor({root, policyFile, assetKey, speechBundle = null, visionBundle = null, onChange = () => {}, onRevoke = () => {}}) {
    this.onChange = onChange; this.onRevoke = onRevoke;
    this.snapshot = {available: false, features: [], attention: [], error: 'Capability runtime is starting'};
    this.client = new CapabilityRuntime({root, policyFile, assetKey, speechBundle, visionBundle, onExit: () => {
      this.snapshot = {...this.snapshot, available: false, error: 'Capability runtime stopped. New capability actions are disabled; restart Inferint to recover.'};
      this.onRevoke(); this.onChange(this.snapshot);
    }});
  }
  async start() {
    try { this.snapshot = {available: true, ...await this.client.start()}; }
    catch { this.snapshot = {available: false, features: [], attention: [], error: 'Capability controls are unavailable. Check the deployment policy and runtime data. New capability actions are disabled.'}; }
    this.onChange(this.snapshot); return this.snapshot;
  }
  async refresh() {
    if (!this.snapshot.available) throw Error(this.snapshot.error);
    this.snapshot = {available: true, ...await this.client.call('status')};
    this.onChange(this.snapshot); return this.snapshot;
  }
  async registerProviders(input) {
    const old = this.feature('web')?.revision;
    this.snapshot = {available: true, ...await this.client.call('registerProviders', input)};
    if (old !== this.feature('web')?.revision) this.onRevoke('web');
    this.onChange(this.snapshot); return this.snapshot;
  }
  feature(id) { return this.snapshot.available ? this.snapshot.features.find(f => f.id === id) : null; }
  async configure(input) {
    if (!this.snapshot.available) throw Error(this.snapshot.error);
    const before = this.feature(input.feature)?.revision;
    // Block new calls while the authority change is being committed.
    this.changing = true;
    try {
      this.snapshot = {available: true, ...await this.client.call('configure', input)};
      if (before !== this.feature(input.feature)?.revision) this.onRevoke(input.feature);
      this.onChange(this.snapshot); return this.snapshot;
    } finally { this.changing = false; }
  }
  async authorize(feature, provider) {
    const row = this.feature(feature);
    if (this.changing || !row || !row.effective || row.provider !== provider) throw Error(row?.reason || 'Capability is unavailable');
    return this.client.call('authorize', {feature, provider, revision: row.revision});
  }
  async reconcile(input) {
    await this.client.call('reconcile', input); return this.refresh();
  }
  async operation(feature, provider, request, work, {signal, sourceKey = require('node:crypto').randomUUID(), effect = 'read', destination = {actorId: 'local-owner', audienceId: 'private', routeId: 'preview'}, onDelivery, format = 'json'} = {}) {
    const authorization = await this.authorize(feature, provider);
    signal?.throwIfAborted();
    destination = route(destination);
    const job = await this.client.call('queuePut', {feature, provider, revision: authorization.revision, request, route: destination, sourceKey, effect});
    let claim, heartbeat, active = false, invoked = false;
    const controller = new AbortController(), combined = AbortSignal.any([controller.signal, ...(signal ? [signal] : [])]);
    try {
      if (!job.duplicate) {
        claim = await this.client.call('queueClaim', {id: job.id, route: destination, revision: authorization.revision});
        active = true;
        heartbeat = setInterval(() => this.client.call('queueRenew', {id: job.id, route: destination, token: claim.token}).catch(() => { if (active) controller.abort(Error('Durable worker claim was lost')); }), 15000); heartbeat.unref?.();
        combined.throwIfAborted(); invoked = true;
        const value = await work(claim.request, {signal: combined});
        combined.throwIfAborted();
        const descriptor = await this.client.queueDescriptor(job.id, destination, value, {signal: combined});
        active = false; clearInterval(heartbeat);
        await this.client.call('queueResult', {id: job.id, route: destination, token: claim.token, result: descriptor, format});
      }
      const result = await this.client.call('queueTake', {jobId: job.id, route: destination, claim: typeof onDelivery === 'function'});
      const value = await this.client.queueValue(result, destination);
      combined.throwIfAborted();
      // Recheck after possibly large result transfer, before exposing buffered content.
      await this.authorize(feature, provider);
      if (onDelivery) onDelivery({id: result.id, jobId: result.jobId, digest: result.digest, format: result.format, route: destination, token: result.token});
      return value;
    } catch (e) {
      const state = e.code === 'CAPABILITY_DECLINED' ? 'cancelled' : effect === 'read' || !invoked ? (combined.aborted ? 'cancelled' : 'failed') : 'outcome_unknown';
      try { if (claim) await this.client.call('queueFail', {id: job.id, route: destination, token: claim.token, state}); }
      catch { /* Revocation or a crashed runtime owns the durable recovery state. */ }
      if ((state === 'outcome_unknown' || job.duplicate) && e.code !== 'CAPABILITY_DECLINED') e.code = 'UNRESOLVED_TOOL';
      throw e;
    } finally { active = false; clearInterval(heartbeat); await this.refresh().catch(() => {}); }
  }
  deliveryMarker(receipt, content) {
    const value = receipt.format === 'text' ? content : JSON.parse(content);
    if (digest(value) !== receipt.digest) throw Error('Saved tool content differs from the durable result');
    return {id: receipt.id, jobId: receipt.jobId, digest: receipt.digest, format: receipt.format};
  }
  async ackDelivery(receipt) {
    await this.client.call('queueAck', {id: receipt.id, route: receipt.route, token: receipt.token, digest: receipt.digest}); await this.refresh();
  }
  async adoptMessages(chats) {
    let adopted = 0;
    for (const chat of chats) for (const message of chat.messages || []) {
      const marker = message.runtimeDelivery;
      if (!marker || message.role !== 'tool' || message.status !== 'complete') continue;
      const destination = {actorId: 'local-owner', audienceId: 'private', routeId: 'conversation', chatId: chat.id, ...(chat.taskRecord?.id ? {taskId: chat.taskRecord.id} : {}), callId: message.tool_call_id};
      try {
        this.deliveryMarker(marker, message.content);
        const result = await this.client.call('queueAdopt', {id: marker.id, route: destination, digest: marker.digest, proofRef: 'message:' + message.id}); if (!result.duplicate) adopted++;
      } catch { /* Imported, changed, foreign or unproven messages confer no authority. */ }
    }
    await this.refresh(); return {adopted};
  }
  close() { return this.client.close(); }
}
module.exports = {CapabilityControls};
