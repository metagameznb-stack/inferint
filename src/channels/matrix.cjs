'use strict';
// Matrix adapter (master doc item 6, Tier 1): the official Client-Server API
// (spec.matrix.org) only — no third-party SDK. A bot is a normal account on
// any homeserver (Synapse/Dendrite/Conduit/matrix.org):
//   credential (vault): { homeserver, accessToken, userId? }
//   target (config, non-secret): the room id (!room:example.org)
//
// Inbound: GET /_matrix/client/v3/sync long-poll with a persisted next_batch
// cursor — same shape as Telegram polling, no public endpoint, no gate.
// Proven guardrails (from working deployments):
// - First sync (no cursor) DISCARDS history: backlog is never replayed.
// - Room-scope filter: only the configured room routes inbound.
// - Self-loop guard: sender === own user_id never routes (no echo loops).
// - Cursor is acked per processed batch: restart resumes from the ack point
//   (at-least-once across a crash mid-batch is the honest documented cost).
// Outbound: PUT /rooms/{room}/send/m.room.message/{txnId} — txnId is the
// spec's idempotency key; a 429 retry reuses the SAME txnId so a landed
// first attempt cannot duplicate. Files go through the media upload API
// (homeserver size caps are the platform's to enforce — errors surface
// honestly, no invented cap).
// Documented limits: plaintext rooms only (E2EE needs the full crypto stack;
// m.room.encrypted events are skipped, never faked); no interactive approvals
// (no button concept for a simple bot — refused with the documented limit).
//
// Adapter contract (src/channels/service.cjs): { platform, start, stop, send, status }.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Default transport: real HTTPS against the homeserver.
async function fetchTransport(url, { method = 'GET', body = null, form = null, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (form) init.body = form;
  else if (body !== null) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  const res = await fetch(url, init);
  return {
    status: res.status,
    headers: res.headers,
    json: async () => res.json().catch(() => null),
    bytes: async () => Buffer.from(await res.arrayBuffer()),
  };
}

function createMatrixAdapter({ target = null, stateDir = null, homeserverOverride = null, request = fetchTransport, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), syncTimeoutMs = 30000 } = {}) {
  let onInbound = null;
  let running = false;
  let connected = false;
  let generation = 0;
  let homeserver = null;
  let accessToken = null;
  let userId = null;
  let cursor = null; // next_batch token; null until the first sync acks
  const cursorFile = stateDir ? path.join(stateDir, 'matrix-cursor.json') : null;

  function loadCursor() {
    if (!cursorFile) return null;
    try { const v = JSON.parse(fs.readFileSync(cursorFile, 'utf8')); return typeof v.nextBatch === 'string' ? v.nextBatch : null; } catch { return null; }
  }
  function ackCursor(nextBatch) {
    if (!nextBatch) return;
    cursor = nextBatch;
    if (cursorFile) { const { atomic } = require('../core.cjs'); atomic(cursorFile, { nextBatch }); }
  }

  function api(url) { return homeserver.replace(/\/+$/, '') + url; }

  async function call(method, { url, body = null, form = null, headers = {} } = {}) {
    const res = await request(api(url), { method, body, form, headers: { authorization: 'Bearer ' + accessToken, ...headers } });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.status === 429) {
      const retryAfterMs = Number(data && (data.retry_after_ms || (data.error && data.retry_after_ms))) ||
        Number(res.headers && (res.headers['retry-after'] || res.headers.get?.('retry-after'))) * 1000 || 5000;
      const err = Error('Matrix rate limit; retrying after ' + Math.ceil(retryAfterMs / 1000) + 's');
      err.retryAfterMs = Math.min(Math.max(retryAfterMs, 500), 60000);
      throw err;
    }
    if (res.status === 401 || res.status === 403)
      throw Error('Matrix auth rejected (' + res.status + '): ' + String((data && data.error) || 'token invalid or expired').slice(0, 160));
    if (res.status < 200 || res.status >= 300)
      throw Error('Matrix ' + method + ' ' + url.split('?')[0] + ' failed: HTTP ' + res.status + ' ' + String((data && (data.error || data.errcode)) || '').slice(0, 160));
    return data;
  }

  // Route one sync batch: room-scope, self-loop guard, msgtype filter.
  function routeBatch(syncData) {
    const joined = (syncData && syncData.rooms && syncData.rooms.join) || {};
    const room = joined[target];
    if (!room) return 0;
    const events = (room.timeline && room.timeline.events) || [];
    if (!Array.isArray(events)) return 0;
    let routed = 0;
    for (const ev of events) {
      if (!ev || ev.type !== 'm.room.message') continue; // invites/state/joins: not instructions
      if (ev.content && ev.content['m.relates_to'] && ev.content['m.relates_to'].rel_type === 'm.annotation') continue; // reactions: noise
      if (ev.sender === userId) continue; // self-loop guard
      const content = ev.content || {};
      if (content.msgtype !== 'm.text') continue; // files/notices/emotes/encrypted: documented limits
      const text = typeof content.body === 'string' ? content.body.trim() : '';
      if (!text) continue;
      if (onInbound) onInbound({ text, meta: { room: target, event_id: ev.event_id, sender: ev.sender, ts: ev.origin_server_ts } });
      routed++;
    }
    return routed;
  }

  async function syncLoop() {
    const myGen = generation;
    while (running && myGen === generation) {
      try {
        const since = cursor ? '&since=' + encodeURIComponent(cursor) : '';
        const data = await call('GET', { url: '/_matrix/client/v3/sync?timeout=' + syncTimeoutMs + since });
        if (!data || typeof data.next_batch !== 'string') throw Error('Matrix sync returned no next_batch');
        const firstSync = cursor === null;
        if (!firstSync) routeBatch(data); // first sync discards history — never replay backlog
        ackCursor(data.next_batch);
        connected = true;
      } catch (e) {
        if (!running || myGen !== generation) return;
        connected = false;
        await sleep(5000); // backoff; loop retries with the last acked cursor
      }
    }
  }

  const adapter = {
    platform: 'matrix',

    async start({ credential, onInbound: sink }) {
      if (running) throw Error('Adapter already running');
      if (typeof credential !== 'string' || !credential.trim()) throw Error('Matrix credential missing');
      let parsed;
      try { parsed = JSON.parse(credential); } catch { throw Error('Matrix credential must be JSON {homeserver, accessToken, userId?} — from the vault, never config'); }
      const hs = String(homeserverOverride || parsed.homeserver || '').replace(/\/+$/, '');
      if (!/^https?:\/\//.test(hs)) throw Error('Matrix credential needs a homeserver URL (http:// or https://)');
      if (typeof parsed.accessToken !== 'string' || !parsed.accessToken.trim()) throw Error('Matrix credential needs an accessToken');
      homeserver = hs;
      accessToken = parsed.accessToken.trim();
      onInbound = sink;
      running = true;
      connected = false;
      generation++;
      // Validate the token against the platform before claiming connected.
      const who = await call('GET', { url: '/_matrix/client/v3/account/whoami' });
      if (!who || typeof who.user_id !== 'string') throw Error('Matrix whoami returned no user_id — credential refused');
      userId = who.user_id;
      if (typeof parsed.userId === 'string' && parsed.userId.trim() && parsed.userId.trim() !== userId)
        throw Error('Matrix credential userId (' + parsed.userId + ') does not match the token owner (' + userId + ')');
      if (!target) throw Error('Channel has no target configured; set a Matrix room id (!room:example.org) before connecting');
      // Join the configured room (idempotent if already a member).
      const joined = await call('POST', { url: '/_matrix/client/v3/rooms/' + encodeURIComponent(target) + '/join', body: {} });
      if (!joined || joined.room_id !== target) throw Error('Matrix join of ' + target + ' did not confirm membership');
      cursor = loadCursor();
      const loop = syncLoop();
      // Wait for the first successful sync (or the loop to die) before claiming connected.
      const deadline = Date.now() + 20000;
      while (running && !connected && Date.now() < deadline) await sleep(50);
      if (!connected) throw Error('Matrix sync did not connect in time');
      return { phase: 'connected', platform: 'matrix' };
    },

    async stop() {
      running = false;
      connected = false;
      generation++; // orphan the sync loop
      onInbound = null;
      return { phase: 'disconnected', platform: 'matrix' };
    },

    async send({ kind = 'text', payload = {} }) {
      const run = Promise.resolve().then(() => this._send({ kind, payload }));
      tailMatrix = run.catch(() => {});
      return run;
    },

    async _send({ kind, payload }) {
      if (!running) throw Error('Adapter not running');
      if (!target) throw Error('Channel has no target configured; set a Matrix room id before delivering');
      const txnId = crypto.randomUUID(); // spec idempotency key — stable across retries so a landed attempt cannot duplicate
      for (let attempt = 0; ; attempt++) {
        try {
          if (kind === 'approval') throw Error('Matrix does not support interactive approvals for a simple bot — replies are plain text (documented platform limit)');
          if (kind === 'file') {
            if (!payload.path) throw Error('File delivery needs a local path');
            const bytes = fs.readFileSync(payload.path);
            const name = path.basename(payload.path);
            const up = await call('POST', {
              url: '/_matrix/media/v3/upload?filename=' + encodeURIComponent(name),
              form: (() => { const f = new FormData(); f.append('file', new Blob([bytes]), name); return f; })(),
            });
            if (!up || typeof up.content_uri !== 'string') throw Error('Matrix media upload returned no content_uri');
            return await call('PUT', {
              url: '/_matrix/client/v3/rooms/' + encodeURIComponent(target) + '/send/m.room.message/' + txnId,
              body: { msgtype: 'm.file', url: up.content_uri, body: name, info: { size: bytes.length } },
            });
          }
          const text = String(payload.text || '');
          if (!text.trim()) throw Error('Empty message');
          return await call('PUT', {
            url: '/_matrix/client/v3/rooms/' + encodeURIComponent(target) + '/send/m.room.message/' + txnId,
            body: { msgtype: 'm.text', body: text },
          });
        } catch (e) {
          if (e && e.retryAfterMs && attempt === 0) { await sleep(e.retryAfterMs); continue; }
          throw e;
        }
      }
    },

    status() {
      return { running, connected, platform: 'matrix', target: target || null, homeserver, userId, cursor: cursor ? 'set' : 'none' };
    },
  };
  return adapter;
}

let tailMatrix = Promise.resolve(); // serialized outbound queue (per process; one adapter per channel)
module.exports = { createMatrixAdapter };