'use strict';
// Discord Bot API adapter (master doc item 6, Tier 1): official Gateway +
// REST API only. The bot connects OUT to the Gateway (no public endpoint):
// hello -> identify (intents) -> READY -> dispatch events, with heartbeat
// watchdog and session resume. Outbound is REST v10 (messages, attachments,
// button components for approvals).
//
// Honesty rules baked in:
// - Identify is validated by the platform: READY means connected; auth/intent
//   rejections (close 4004/4010/4011/4013/4014) surface honestly, never a
//   fake "connected".
// - Heartbeat watchdog: no ACK within two platform intervals means the
//   connection is dead — force a reconnect instead of pretending.
// - Reconnect: on a non-fatal drop the adapter resumes the session once
//   (missed events inside the platform's resume window are replayed); if the
//   session is invalid it re-identifies, and events missed while fully down
//   are lost — documented, never silently claimed.
// - Bot messages (including our own) are never routed inbound: no echo loops.
// - MESSAGE_CONTENT is a privileged intent; the capability registry documents
//   the platform's verification threshold. This adapter requests it and lets
//   the platform's 4014 (disallowed intents) speak if the bot is over it.
// - REST 429 honored with the platform's retry_after; sends serialized.
// - Attachment cap: 8 MB default (platform limit; Boost raises it — the
//   registry documents that fact). Enforced before upload.
//
// Adapter contract (src/channels/service.cjs): { platform, start, stop, send, status }.

const fs = require('node:fs');
const path = require('node:path');

const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
const API = 'https://discord.com/api/v10';
const ATTACHMENT_CAP_BYTES = 8 * 1024 * 1024; // default cap; Boost raises it (registry fact).
// GUILDS | GUILD_MESSAGES | DIRECT_MESSAGES | MESSAGE_CONTENT
const INTENTS = (1 << 0) | (1 << 9) | (1 << 12) | (1 << 14);
const FATAL_CLOSES = new Set([4004, 4010, 4011, 4013, 4014]); // auth/shard/intent problems.

// Default transports: real WebSocket + real fetch. Injectable for tests.
function wsTransport(url) {
  const WS = require('ws');
  return new WS.WebSocket(url);
}
async function restTransport(url, { method = 'GET', headers = {}, body = null, form = null } = {}) {
  const init = { method, headers };
  if (form) init.body = form;
  else if (body !== null) { init.headers = { ...headers, 'content-type': 'application/json' }; init.body = JSON.stringify(body); }
  const res = await fetch(url, init);
  return {
    status: res.status,
    headers: res.headers,
    json: async () => res.json().catch(() => null),
    bytes: async () => Buffer.from(await res.arrayBuffer()),
  };
}

function createDiscordAdapter({ target = null, connect = wsTransport, request = restTransport, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), reconnectDelayMs = 5000 } = {}) {
  let ws = null;
  let onInbound = null;
  let running = false;
  let token = null;
  let sessionId = null;
  let seq = null;
  let lastAckAt = 0;
  let heartbeatInterval = 45000;
  let heartbeatTimer = null;
  let tail = Promise.resolve(); // serialized outbound queue
  let connected = false;
  let generation = 0; // guards against overlapping reconnects
  let startSettle = null; // set while start() is pending; READY/RESUMED settle it directly

  function sendJson(payload) {
    try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload)); } catch { /* dying socket */ }
  }
  function identify() {
    sendJson({ op: 2, d: { token, intents: INTENTS, properties: { os: process.platform, browser: 'inferint', device: 'inferint' } } });
  }
  function startHeartbeat() {
    stopHeartbeat();
    lastAckAt = Date.now();
    heartbeatTimer = setInterval(() => {
      if (!running) return;
      if (Date.now() - lastAckAt > heartbeatInterval * 2) {
        try { ws && ws.close(4000, 'heartbeat timeout'); } catch { /* already gone */ }
        return;
      }
      sendJson({ op: 1, d: seq });
    }, heartbeatInterval);
    if (heartbeatTimer.unref) heartbeatTimer.unref();
  }
  function stopHeartbeat() {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  async function onMessage(raw) {
    let payload;
    try { payload = JSON.parse(typeof raw === 'string' ? raw : raw.toString()); } catch { return; }
    const { op, d, t, s } = payload;
    if (typeof s === 'number') seq = s;
    if (op === 10) { // Hello: resume if we have a session, else identify fresh
      heartbeatInterval = Math.max(Number(d && d.heartbeat_interval) || 45000, 1000);
      if (sessionId && seq !== null) sendJson({ op: 6, d: { token, session_id: sessionId, seq } });
      else identify();
      return;
    }
    if (op === 11) { lastAckAt = Date.now(); return; } // heartbeat ACK
    if (op === 0) {
      if (t === 'READY') { sessionId = d.session_id; connected = true; startHeartbeat(); if (startSettle) startSettle(); return; }
      if (t === 'MESSAGE_CREATE') {
        if (d.author && d.author.bot) return; // no echo loops, ours included
        if (typeof d.content !== 'string' || !d.content.trim()) return;
        if (onInbound) await onInbound({ text: d.content, meta: { channelId: d.channel_id, authorId: d.author && d.author.id } });
        return;
      }
      if (t === 'INTERACTION_CREATE' && d.type === 3) {
        const customId = d.data && d.data.custom_id;
        if (typeof customId === 'string' && onInbound) {
          // Type 6 (DEFERRED_UPDATE_MESSAGE): ACK the component interaction
          // without a loading state (official interaction response type).
          sendJson({ op: 4, d: { id: d.id, type: 6 } });
          await onInbound({ text: customId, meta: { interaction: true, channelId: d.channel_id, messageId: d.message && d.message.id } });
        }
        return;
      }
      if (t === 'RESUMED') { connected = true; startHeartbeat(); if (startSettle) startSettle(); return; }
    }
    if (op === 9) { // Invalid session: the documented recovery is a fresh IDENTIFY,
      // sent right away (IDENTIFY is legal on an open socket). Waiting for a new
      // Hello would risk a silent stall — the heartbeat keeps ACKing a dead
      // session, so the socket never drops and no message ever routes again.
      sessionId = null; seq = null; connected = false;
      identify();
    }
  }

  function attach() {
    const myGen = ++generation;
    ws = connect(GATEWAY);
    ws.onopen = () => { /* waiting for Hello */ };
    ws.onmessage = (ev) => { onMessage(ev.data).catch(() => {}); };
    ws.onerror = () => { /* onclose follows */ };
    ws.onclose = (ev) => {
      const code = ev && ev.code;
      connected = false;
      stopHeartbeat();
      if (!running || myGen !== generation) return;
      if (code === 4009) { sessionId = null; seq = null; } // session timeout: fresh identify next
      if (FATAL_CLOSES.has(code)) { running = false; return; } // credential/intent problem: stop honestly
      // Non-fatal drop: resume/re-identify after a backoff (Hello handles it).
      setTimeout(() => { if (running && myGen === generation) attach(); }, reconnectDelayMs).unref?.();
    };
  }

  const adapter = {
    platform: 'discord',

    async start({ credential, onInbound: sink }) {
      if (running) throw Error('Adapter already running');
      if (typeof credential !== 'string' || !credential.trim()) throw Error('Discord credential missing');
      token = credential.trim();
      onInbound = sink;
      running = true;
      sessionId = null; seq = null; connected = false;
      await new Promise((resolve, reject) => {
        let settled = false;
        let probe = null, deadline = null;
        const done = (err) => {
          if (settled) return;
          settled = true;
          if (probe) clearInterval(probe);
          if (deadline) clearTimeout(deadline);
          if (startSettle === done) startSettle = null;
          err ? reject(err) : resolve();
        };
        // READY/RESUMED settles start() directly: resolution must never depend
        // on the (unref'd) probe poll — on a quiet event loop the poll can
        // never fire and the promise is stranded (node:test cancels it).
        startSettle = done;
        probe = setInterval(() => {
          if (connected) done();
          else if (!running) done(Error('Discord adapter stopped during connect'));
        }, 25);
        if (probe.unref) probe.unref();
        deadline = setTimeout(() => done(Error('Discord gateway did not reach READY in time')), 15000);
        if (deadline.unref) deadline.unref();
        attach();
        const prevClose = ws.onclose;
        ws.onclose = (ev) => {
          prevClose(ev);
          if (!settled && !running) done(Error('Discord gateway closed before READY (code ' + (ev && ev.code) + ') — credential or intents rejected'));
        };
      });
      return { phase: 'connected', platform: 'discord' };
    },

    async stop() {
      running = false;
      connected = false;
      generation++; // orphan any pending reconnect
      if (startSettle) { const settle = startSettle; startSettle = null; settle(Error('Discord adapter stopped during connect')); }
      stopHeartbeat();
      try { ws && ws.close(1000); } catch { /* already gone */ }
      ws = null;
      onInbound = null;
      return { phase: 'disconnected', platform: 'discord' };
    },

    async send({ kind = 'text', payload = {} }) {
      const run = tail.then(() => this._send({ kind, payload }));
      tail = run.catch(() => {}); // keep the queue alive after failures
      return run;
    },

    async _send({ kind, payload }) {
      if (!running) throw Error('Adapter not running');
      if (!target) throw Error('Channel has no target configured; set a Discord channel id before delivering');
      const url = API + '/channels/' + encodeURIComponent(String(target)) + '/messages';
      const headers = { authorization: 'Bot ' + token };
      for (let attempt = 0; ; attempt++) {
        try {
          if (kind === 'approval') {
            const id = String(payload.id || payload.nonce || Date.now());
            return await this._post(url, {
              headers,
              body: {
                content: String(payload.prompt || payload.text || 'Approve this action?').slice(0, 2000),
                components: [{ type: 1, components: [
                  { type: 2, style: 3, label: 'Approve', custom_id: 'approve:' + id },
                  { type: 2, style: 4, label: 'Decline', custom_id: 'decline:' + id },
                ] }],
              },
            });
          }
          if (kind === 'file') {
            if (payload.bytes && payload.bytes.length > ATTACHMENT_CAP_BYTES)
              throw Error('Discord attachments are capped at 8 MB by default (platform limit; Boost raises it); file was not uploaded');
            const form = new FormData();
            if (typeof payload.text === 'string' && payload.text.trim()) form.append('content', payload.text.slice(0, 2000));
            if (payload.path) {
              const stat = fs.statSync(payload.path);
              if (stat.size > ATTACHMENT_CAP_BYTES)
                throw Error('Discord attachments are capped at 8 MB by default (platform limit; Boost raises it); file was not uploaded');
              form.append('files[0]', new Blob([fs.readFileSync(payload.path)]), path.basename(payload.path));
            } else throw Error('File delivery needs a local path');
            return await this._post(url, { headers, form });
          }
          const text = String(payload.text || '').slice(0, 2000);
          if (!text.trim()) throw Error('Empty message');
          return await this._post(url, { headers, body: { content: text } });
        } catch (e) {
          if (e && e.retryAfterMs && attempt === 0) { await sleep(e.retryAfterMs); continue; }
          throw e;
        }
      }
    },

    async _post(url, { headers, body = null, form = null }) {
      const res = await request(url, { method: 'POST', headers, body, form });
      if (res.status === 429) {
        const data = await res.json().catch(() => ({}));
        const wait = Math.min(Math.max(Number(data && data.retry_after) || 5, 1), 300) * 1000;
        const err = Error('Discord rate limit; retrying after ' + wait + 'ms');
        err.retryAfterMs = wait;
        throw err;
      }
      const data = await res.json().catch(() => null);
      if (res.status < 200 || res.status >= 300 || !data)
        throw Error('Discord send failed: HTTP ' + res.status + ' ' + String((data && (data.message || data.error)) || '').slice(0, 200));
      return data;
    },

    status() {
      return { running, connected, platform: 'discord', target: target || null, session: sessionId ? 'active' : 'none', seq };
    },
  };
  return adapter;
}

module.exports = { createDiscordAdapter, ATTACHMENT_CAP_BYTES, INTENTS };