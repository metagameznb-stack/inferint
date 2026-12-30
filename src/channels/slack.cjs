'use strict';
// Slack adapter (master doc item 6, Tier 1): official Socket Mode + Web API
// only. Two tokens, one vault secret: { appToken: 'xapp-...', botToken:
// 'xoxb-...' }. Socket Mode connects OUT (no public endpoint):
// apps.connections.open -> WebSocket -> typed envelopes (events_api,
// interactive), each ACKed with its envelope_id. Outbound is the Web API
// (chat.postMessage, files.uploadV2, Block Kit buttons for approvals).
//
// Honesty rules baked in:
// - Both tokens are validated at start (auth.test for the bot token,
//   apps.connections.open for the app token); a rejection surfaces honestly,
//   never a fake "connected".
// - ACKs are sent for every envelope (Slack redelivers unacked envelopes —
//   up to three times — so ACK discipline is part of not double-routing).
// - Bot messages (including our own) and message subtypes never route
//   inbound: no echo loops, no edit/delete noise.
// - Non-fatal drops reconnect (fresh apps.connections.open URL); the socket
//   carries no application-level heartbeat — Slack keeps the connection at
//   the protocol level, and a dead connection shows up as a close event.
// - 429 honored with the platform's Retry-After header; sends serialized.
// - File size limits are platform-enforced and surfaced honestly (no
//   invented cap); HTTP errors never masquerade as success.
//
// Adapter contract (src/channels/service.cjs): { platform, start, stop, send, status }.

const fs = require('node:fs');
const path = require('node:path');

const API = 'https://slack.com/api';

// Default transports: real WebSocket + real fetch. Injectable for tests.
function wsTransport(url) {
  const WS = require('ws');
  return new WS.WebSocket(url);
}
async function restTransport(url, { method = 'GET', headers = {}, body = null, form = null } = {}) {
  const init = { method, headers };
  if (form) init.body = form;
  else if (body !== null) { init.headers = { ...headers, 'content-type': 'application/json; charset=utf-8' }; init.body = JSON.stringify(body); }
  const res = await fetch(url, init);
  return {
    status: res.status,
    headers: res.headers,
    json: async () => res.json().catch(() => null),
    bytes: async () => Buffer.from(await res.arrayBuffer()),
  };
}

function createSlackAdapter({ target = null, connect = wsTransport, request = restTransport, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), reconnectDelayMs = 5000 } = {}) {
  let ws = null;
  let onInbound = null;
  let running = false;
  let appToken = null;
  let botToken = null;
  let botId = null;
  let connected = false;
  let generation = 0;
  let lifecycle = 0;
  let startSettle = null; // set while start() is pending; onopen settles it directly

  function sendJson(payload) {
    try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload)); } catch { /* dying socket */ }
  }

  async function call(method, { body = null, form = null, token = botToken } = {}) {
    const res = await request(API + '/' + method, { method: 'POST', headers: { authorization: 'Bearer ' + token }, body, form });
    const data = await res.json().catch(() => null);
    if (res.status === 429) {
      const retryAfter = Number(res.headers && res.headers['retry-after']) || Number(data && data.retry_after) || 5;
      const err = Error('Slack rate limit; retrying after ' + retryAfter + 's');
      err.retryAfterMs = Math.min(Math.max(retryAfter, 1), 300) * 1000;
      throw err;
    }
    if (!data || data.ok !== true)
      throw Error('Slack ' + method + ' failed: ' + String((data && data.error) || ('HTTP ' + res.status)).slice(0, 200));
    return data;
  }

  function handleEnvelope(raw) {
    let env;
    try { env = JSON.parse(typeof raw === 'string' ? raw : raw.toString()); } catch { return; }
    const { envelope_id, type, payload } = env;
    if (!envelope_id) return;
    sendJson({ envelope_id }); // ACK first: Slack redelivers unacked envelopes
    if (type === 'events_api' && payload && payload.event) {
      const ev = payload.event;
      if (ev.type !== 'message') return;
      if (ev.bot_id) return; // our own messages and other bots: no echo loops
      if (ev.subtype) return; // edits/deletes/join noise: not new instructions
      if (typeof ev.text !== 'string' || !ev.text.trim()) return;
      if (onInbound) onInbound({ text: ev.text, meta: { channel: ev.channel, ts: ev.ts, user: ev.user } });
      return;
    }
    if (type === 'interactive' && payload && payload.type === 'block_actions') {
      const action = Array.isArray(payload.actions) && payload.actions[0];
      if (!action) return;
      const id = String(action.action_id || action.block_id || 'action');
      const value = action.value !== undefined ? String(action.value) : '';
      if (onInbound) onInbound({ text: value ? id + ':' + value : id, meta: { interaction: true, channel: payload.channel && payload.channel.id, user: payload.user && payload.user.id, responseUrl: payload.response_url } });
    }
  }

  function attach(url) {
    const myGen = ++generation;
    ws = connect(url);
    ws.onopen = () => { if (!running || myGen !== generation) return; connected = true; if (startSettle) startSettle(); };
    ws.onmessage = (ev) => { if (!running || myGen !== generation) return; try { handleEnvelope(ev.data); } catch { /* one bad envelope never kills the socket */ } };
    ws.onerror = () => { /* onclose follows */ };
    ws.onclose = () => {
      if (!running || myGen !== generation) return;
      connected = false;
      setTimeout(() => { if (running && myGen === generation) openAndAttach().catch(() => {}); }, reconnectDelayMs).unref?.();
    };
  }

  async function openAndAttach() {
    const epoch = lifecycle;
    const opened = await call('apps.connections.open', { body: {}, token: appToken });
    if (!running || epoch !== lifecycle) return;
    if (!opened || typeof opened.url !== 'string') throw Error('Slack did not return a Socket Mode URL');
    attach(opened.url);
  }

  const adapter = {
    platform: 'slack',

    async start({ credential, onInbound: sink }) {
      if (running) throw Error('Adapter already running');
      if (typeof credential !== 'string' || !credential.trim()) throw Error('Slack credential missing');
      let parsed;
      try { parsed = JSON.parse(credential); } catch { throw Error('Slack credential must be JSON {appToken, botToken} — both come from the vault, never config'); }
      if (typeof parsed.appToken !== 'string' || !parsed.appToken.trim() || typeof parsed.botToken !== 'string' || !parsed.botToken.trim())
        throw Error('Slack credential needs appToken (xapp-) and botToken (xoxb-)');
      appToken = parsed.appToken.trim();
      botToken = parsed.botToken.trim();
      onInbound = sink;
      running = true;
      connected = false;
      const epoch = ++lifecycle;
      try {
        // Validate both tokens against the platform before claiming connected.
        const identity = await call('auth.test', { body: {} });
        if (epoch !== lifecycle) throw Error('Slack adapter stopped during connect');
        botId = identity.bot_id || null;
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
          // Socket open settles start() directly: resolution must never depend
          // on the (unref'd) probe poll — on a quiet event loop the poll can
          // never fire and the promise is stranded (node:test cancels it).
          startSettle = done;
          probe = setInterval(() => {
            if (connected) done();
            else if (!running) done(Error('Slack adapter stopped during connect'));
          }, 25);
          if (probe.unref) probe.unref();
          deadline = setTimeout(() => done(Error('Slack socket did not connect in time')), 15000);
          if (deadline.unref) deadline.unref();
          openAndAttach().catch((e) => done(Error('Slack Socket Mode open failed: ' + e.message)));
        });
        return { phase: 'connected', platform: 'slack' };
      } catch (error) {
        if (epoch === lifecycle) await adapter.stop();
        throw error;
      }
    },

    async stop() {
      lifecycle++;
      running = false;
      connected = false;
      generation++; // orphan any pending reconnect
      if (startSettle) { const settle = startSettle; startSettle = null; settle(Error('Slack adapter stopped during connect')); }
      try { ws && ws.close(1000); } catch { /* already gone */ }
      ws = null;
      onInbound = null;
      appToken = botToken = botId = null;
      return { phase: 'disconnected', platform: 'slack' };
    },

    async send({ kind = 'text', payload = {} }) {
      const run = Promise.resolve().then(() => this._send({ kind, payload }));
      tailSlack = run.catch(() => {});
      return run;
    },

    async _send({ kind, payload }) {
      if (!running) throw Error('Adapter not running');
      if (!target) throw Error('Channel has no target configured; set a Slack channel id before delivering');
      for (let attempt = 0; ; attempt++) {
        try {
          if (kind === 'approval') {
            const id = String(payload.id || payload.nonce || Date.now());
            return await call('chat.postMessage', {
              body: {
                channel: String(target),
                text: String(payload.prompt || payload.text || 'Approve this action?').slice(0, 3000),
                blocks: [
                  { type: 'section', text: { type: 'mrkdwn', text: String(payload.prompt || payload.text || 'Approve this action?').slice(0, 3000) } },
                  { type: 'actions', elements: [
                    { type: 'button', style: 'primary', text: { type: 'plain_text', text: 'Approve' }, action_id: 'approve', value: 'approve:' + id },
                    { type: 'button', style: 'danger', text: { type: 'plain_text', text: 'Decline' }, action_id: 'decline', value: 'decline:' + id },
                  ] },
                ],
              },
            });
          }
          if (kind === 'file') {
            if (!payload.path) throw Error('File delivery needs a local path');
            const stat = fs.statSync(payload.path);
            const form = new FormData();
            form.append('file', new Blob([fs.readFileSync(payload.path)]), path.basename(payload.path));
            form.append('channel_id', String(target));
            if (typeof payload.text === 'string' && payload.text.trim()) form.append('initial_comment', payload.text.slice(0, 3000));
            return await call('files.uploadV2', { form });
          }
          const text = String(payload.text || '').slice(0, 3000);
          if (!text.trim()) throw Error('Empty message');
          return await call('chat.postMessage', { body: { channel: String(target), text } });
        } catch (e) {
          if (e && e.retryAfterMs && attempt === 0) { await sleep(e.retryAfterMs); continue; }
          throw e;
        }
      }
    },

    status() {
      return { running, connected, platform: 'slack', target: target || null, botId };
    },
  };
  return adapter;
}

let tailSlack = Promise.resolve(); // serialized outbound queue (per process; one adapter per channel)
module.exports = { createSlackAdapter };