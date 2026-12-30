'use strict';
// Channel transports (master doc item 6): channels are TRANSPORTS, not brains.
// One session state (store.state.chats), many doors. Inbound channel messages
// are routed through the SAME reviewed chat action catalog the remote portal
// uses — never arbitrary IPC. Outbound results/alerts/approvals go through the
// adapter only after a capability-honesty check (capabilities.cjs). Credentials
// live in the vault under channel:<id> aliases and are resolved only at point of
// use; config stores the alias reference, never the token. Restart is honest:
// channels start disconnected and nothing in flight is replayed.
//
// Adapter contract: { platform, start({credential, onInbound}), stop(),
// send({kind, payload}), status() }. Real platform adapters land with their
// credentials; the loopback adapter (loopback.cjs) proves the framework.

const fs = require('node:fs');
const path = require('node:path');
const { atomic } = require('../core.cjs');
const Catalog = require('../remote/actions.cjs');
const { SecretVault } = require('../storage/secret-vault.cjs');
const { platform, assertSupported } = require('./capabilities.cjs');
const { classifyChannelFailure } = require('./credential-errors.cjs');

const uid = (x) => typeof x === 'string' && /^[a-f0-9-]{36}$/i.test(x);
const SCHEMA = 'inferint.channels/1';

class ChannelService {
  constructor({ store, invoke, vault, adapters = {}, authorize = null }) {
    if (!store || typeof invoke !== 'function' || !(vault instanceof SecretVault))
      throw Error('ChannelService needs a store, an invoke dispatcher and a SecretVault');
    Object.assign(this, { store, invoke, vault, adapters });
    this.authorize = authorize;
    this.file = path.join(store.root, 'channels', 'config.json');
    this.config = this.load();
    this.state = new Map();
    this.connecting = new Map();
    this.reconcile();
  }

  load() {
    try {
      const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (value && value.schema === SCHEMA && Array.isArray(value.channels)) return value.channels;
    } catch (e) { /* first run or unreadable: start clean */ }
    return [];
  }

  save() {
    atomic(this.file, { schema: SCHEMA, channels: this.config });
  }

  row(id) {
    const row = this.config.find((c) => c.id === id);
    if (!row) throw Error('Channel not configured');
    return row;
  }

  // Non-secret view: phase and platform only — never the credential.
  view(id) {
    const s = this.state.get(id);
    return {
      phase: (s && s.phase) || 'disconnected',
      reason: (s && s.reason) || null,
      failure: (s && s.failure) || null,
    };
  }

  list() {
    return this.config.map((c) => ({ id: c.id, platform: c.platform, chatId: c.chatId, enabled: c.enabled, credentialAlias: c.credentialAlias, ...this.view(c.id) }));
  }

  configure({ id, platform: pid, chatId, enabled = true, credentialAlias, target = null }) {
    platform(pid); // throws for unknown platforms
    if (!uid(id)) throw Error('Invalid channel id');
    if (!uid(chatId) || !this.store.state.chats.some((c) => c.id === chatId))
      throw Error('Channel must bind to an existing conversation');
    if (typeof credentialAlias !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}:[A-Za-z0-9._-]{1,200}$/.test(credentialAlias))
      throw Error('Channel credential must be a vault alias reference (kind:id), never a token');
    // The target is the platform-side destination (chat id / handle) — a
    // routing fact, never a credential. Adapters that deliver need one.
    if (target !== null && (typeof target !== 'string' || !target.trim() || target.length > 256))
      throw Error('Channel target must be a short non-empty string (platform chat id or handle)');
    const row = this.config.find((c) => c.id === id);
    if (this.connecting.has(id) || this.state.get(id)?.session)
      throw Error('Disconnect the channel before changing its configuration');
    const next = { id, platform: pid, chatId, enabled, credentialAlias, target: target?.trim() ?? null };
    if (row) Object.assign(row, next);
    else this.config.push(next);
    this.save();
    // A reconfigured channel must not keep a stale adapter (old target/state).
    delete this.adapters[id];
    return this.view(id);
  }

  async connect(id) {
    if (this.connecting.has(id) || this.state.get(id)?.session)
      throw Error('Channel already connected or changing connection');
    const attempt = this._connect(id);
    this.connecting.set(id, attempt);
    try {
      return await attempt;
    } catch (error) {
      // Classify the failure so the owner sees WHAT broke and how to fix it —
      // a bad credential, an expired token and a dead network are no longer the
      // same flat string. The original message is preserved; kind/recovery are
      // added. Never echoes the credential.
      const failure = classifyChannelFailure(error);
      this.state.set(id, { phase: 'error', failure, reason: failure.message });
      throw Object.assign(error, {
        kind: failure.kind,
        recovery: failure.recovery,
        failure,
      });
    } finally {
      this.connecting.delete(id);
    }
  }
  async _connect(id) {
    const row = this.row(id);
    if (!row.enabled) throw Error('Channel is disabled');
    const gate = this.authorize ? this.authorize({ feature: 'channels.' + row.platform }) : null;
    if (gate && !gate.effective) throw Error('Channel capability gate is off for ' + row.platform);
    let adapter = this.adapters[id];
    if (!adapter && typeof this.adapterFor === 'function') {
      // Desktop wiring builds official-API adapters per configured platform;
      // the cache is invalidated whenever the channel is reconfigured.
      adapter = this.adapterFor(row);
      if (adapter) this.adapters[id] = adapter;
    }
    if (!adapter || typeof adapter.start !== 'function') throw Error('No adapter registered for channel ' + id);
    if (adapter.platform && adapter.platform !== row.platform)
      throw Error('Adapter platform mismatch: configured ' + row.platform + ', adapter is ' + adapter.platform);
    const alias = SecretVault.alias('channel', id);
    if (!this.vault.has(alias)) throw Error('Channel credential missing; store it in the vault under alias ' + alias);
    const credential = this.vault.get(alias); // resolved only at point of use
    const session = Symbol('channel session');
    const fingerprint = this.vault.fingerprint(alias);
    try {
      await adapter.start({ credential, onInbound: (message) => {
        if (this.state.get(id)?.session !== session) return { accepted: false };
        return this.inbound(id, message);
      } });
    } catch (error) {
      await adapter.stop?.();
      throw error;
    }
    this.state.set(id, { phase: 'connected', fingerprint, session });
    return this.view(id);
  }

  async disconnect(id) {
    if (this.connecting.has(id)) await this.connecting.get(id).catch(() => {});
    const s = this.state.get(id);
    const adapter = this.adapters[id];
    if (s?.phase === 'disconnecting') throw Error('Channel is disconnecting');
    if (s?.session) {
      this.state.set(id, { phase: 'disconnecting', session: Symbol('closing') });
      try { await adapter.stop(); }
      catch (error) {
        this.state.set(id, { phase: 'error', session: Symbol('stop failed'), reason: error.message });
        throw error;
      }
    }
    this.state.set(id, { phase: 'disconnected' });
    return this.view(id);
  }

  async inbound(id, message) {
    const row = this.row(id);
    const s = this.state.get(id);
    if (!row.enabled || !s || s.phase !== 'connected') throw Error('Channel is not connected');
    assertSupported(row.platform, 'inbound');
    if (!message || typeof message.text !== 'string' || !message.text.trim()) throw Error('Empty channel message');
    // One session state, many doors: the message enters through the reviewed
    // chat action catalog — the same seam the remote portal uses.
    if (!Catalog.permits('chat-input-add')) throw Error('chat-input-add is not a permitted channel action');
    return this.invoke('chat-input-add', { chatId: row.chatId, text: message.text, channel: { id: row.id, platform: row.platform } }, s.session);
  }

  async deliver(id, opts) {
    try {
      return await this._deliver(id, opts);
    } catch (error) {
      // Classify delivery failures too (rotated credential, provider
      // rejection, network) so the caller can report the issue honestly. The
      // connected phase is left intact — one failed delivery does not take a
      // connected channel down.
      const failure = classifyChannelFailure(error);
      throw Object.assign(error, {
        kind: failure.kind,
        recovery: failure.recovery,
        failure,
      });
    }
  }
  async _deliver(id, { kind = 'text', payload }) {
    const row = this.row(id);
    const s = this.state.get(id);
    if (!row.enabled || !s || s.phase !== 'connected') throw Error('Channel is not connected');
    const capability = kind === 'file' ? 'files' : kind === 'approval' ? 'approvals' : 'outbound';
    assertSupported(row.platform, capability); // honest refusal with the documented limit
    const adapter = this.adapters[id];
    if (!adapter || typeof adapter.send !== 'function') throw Error('No adapter registered for channel ' + id);
    const alias = SecretVault.alias('channel', id);
    if (this.vault.fingerprint(alias) !== s.fingerprint)
      throw Error('Channel credential rotated; reconnect before delivering');
    return adapter.send({ kind, payload, chatId: row.chatId, platform: row.platform });
  }

  // Outbound auto-response leg (item 6): a chat answer returns through the
  // SAME thread the question came from. When `channelId` is given (the journey
  // always passes the recorded origin), delivery is scoped to that one channel;
  // an answer never fans out to other channels bound to the same conversation.
  // Without a scope it reports every enabled bound channel honestly (a
  // disconnected or rotated channel is data, never fatal to the chat turn).
  async respondToChat(chatId, payload, channelId = null) {
    const results = [];
    for (const row of this.config.filter(
      (c) =>
        c.chatId === chatId &&
        c.enabled &&
        (channelId === null || c.id === channelId),
    )) {
      const s = this.state.get(row.id);
      if (!s || s.phase !== 'connected') {
        results.push({
          id: row.id,
          platform: row.platform,
          delivered: false,
          reason: 'Channel is not connected',
        });
        continue;
      }
      try {
        const receipt = await this.deliver(row.id, { kind: 'text', payload });
        results.push({
          id: row.id,
          platform: row.platform,
          delivered: true,
          receipt: receipt ?? null,
        });
      } catch (error) {
        results.push({
          id: row.id,
          platform: row.platform,
          delivered: false,
          reason: error.message,
        });
      }
    }
    return results;
  }

  // Restart honesty: every channel starts disconnected; nothing in flight is
  // replayed and no uncertain effect is re-sent (same rule as the web service).
  reconcile() {
    for (const row of this.config)
      this.state.set(row.id, { phase: 'disconnected', reason: 'Inferint restarted; the channel was not reconnected and nothing in flight was replayed' });
  }
}

module.exports = { ChannelService };