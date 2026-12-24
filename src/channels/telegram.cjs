'use strict';
// Telegram Bot API adapter (master doc item 6, Tier 1): the platform's official
// API only — getMe credential validation, deleteWebhook before polling,
// getUpdates long-polling inbound, sendMessage/sendDocument outbound,
// inline-keyboard approvals with callback_query handling.
//
// Honesty rules baked in:
// - The update offset is persisted and acked per processed batch; a restart
//   resumes from the ack point, so nothing already processed is replayed
//   (same rule as the channel framework's restart honesty).
// - HTTP 429 is honored with the platform's own retry_after, never spammed.
// - Outbound sends are serialized (one in flight) to stay inside Telegram's
//   per-chat rate limits; the platform's 429 remains the backstop.
// - sendDocument's 50 MB cap is enforced with the documented limit before
//   any upload starts.
// - The transport is injectable (`request`) so tests run without credentials;
//   the default transport is global fetch against api.telegram.org.
//
// Adapter contract (src/channels/service.cjs): { platform, start, stop, send, status }.

const fs = require('node:fs');
const path = require('node:path');

const API = 'https://api.telegram.org';
const DOCUMENT_CAP_BYTES = 50 * 1024 * 1024; // sendDocument cap, documented by Telegram.

// Default transport: real HTTPS against the official Bot API.
async function fetchTransport(url, { method = 'POST', body = null, form = null, signal } = {}) {
  const init = { method, signal };
  if (form) init.body = form;
  else if (body !== null) { init.headers = { 'content-type': 'application/json' }; init.body = JSON.stringify(body); }
  const res = await fetch(url, init);
  return {
    status: res.status,
    json: async () => res.json(),
    bytes: async () => Buffer.from(await res.arrayBuffer()),
  };
}

function createTelegramAdapter({ target = null, stateDir = null, request = fetchTransport, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let onInbound = null;
  let running = false;
  let controller = null;
  let offset = 0;
  let tail = Promise.resolve(); // serialized outbound queue
  const offsetFile = stateDir ? path.join(stateDir, 'telegram-offset.json') : null;

  function loadOffset() {
    if (!offsetFile) return 0;
    try {
      const value = JSON.parse(fs.readFileSync(offsetFile, 'utf8'));
      return Number.isSafeInteger(value.offset) && value.offset >= 0 ? value.offset : 0;
    } catch { return 0; }
  }
  function ackOffset(next) {
    offset = next;
    if (offsetFile) {
      const { atomic } = require('../core.cjs');
      atomic(offsetFile, { offset });
    }
  }

  async function call(method, { body = null, form = null, signal } = {}) {
    const url = API + '/bot' + adapter.credential + '/' + method;
    const res = await request(url, { method: 'POST', body, form, signal });
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      const wait = Math.min(Math.max(Number(data?.parameters?.retry_after) || 5, 1), 300);
      const err = Error('Telegram rate limit; retrying after ' + wait + 's');
      err.retryAfterSeconds = wait;
      throw err;
    }
    const data = await res.json().catch(() => null);
    if (!data || data.ok !== true) {
      const description = (data && data.description) || ('HTTP ' + res.status);
      throw Error('Telegram ' + method + ' failed: ' + String(description).slice(0, 300));
    }
    return data.result;
  }

  const adapter = {
    platform: 'telegram',

    async start({ credential, onInbound: sink }) {
      if (running) throw Error('Adapter already running');
      if (typeof credential !== 'string' || !credential.trim()) throw Error('Telegram credential missing');
      adapter.credential = credential.trim();
      onInbound = sink;
      running = true;
      controller = new AbortController();
      // Validate the credential against the platform before claiming connected.
      await call('getMe', { signal: controller.signal });
      // Long polling requires the webhook to be absent; pending updates stay.
      await call('deleteWebhook', { body: { drop_pending_updates: false }, signal: controller.signal });
      offset = loadOffset();
      // Polling loop: run until stopped. Errors back off honestly; the offset
      // never advances past unprocessed updates.
      (async () => {
        while (running) {
          try {
            const updates = await call('getUpdates', {
              body: { offset: offset || undefined, timeout: 25, limit: 100, allowed_updates: ['message', 'callback_query'] },
              signal: controller.signal,
            });
            let maxId = offset;
            for (const update of updates) {
              maxId = Math.max(maxId, update.update_id);
              if (update.message && typeof update.message.text === 'string' && update.message.text.trim()) {
                try {
                  await onInbound({ text: update.message.text, meta: { chatId: update.message.chat && update.message.chat.id, from: update.message.from && update.message.from.username } });
                } catch (e) {
                  // The update was received; the conversation refused it (e.g.
                  // disconnected). Stop polling instead of looping on a dead door.
                  if (!running) break;
                  running = false;
                  controller.abort();
                  break;
                }
              } else if (update.callback_query) {
                await call('answerCallbackQuery', { body: { callback_query_id: update.callback_query.id } }).catch(() => {});
                if (typeof update.callback_query.data === 'string') {
                  try {
                    await onInbound({ text: update.callback_query.data, meta: { callbackQuery: true, chatId: update.callback_query.message && update.callback_query.message.chat && update.callback_query.message.chat.id } });
                  } catch { /* acked above; nothing to route */ }
                }
              }
            }
            if (maxId > offset) ackOffset(maxId + 1); // ack the whole processed batch
          } catch (e) {
            if (!running) break;
            if (e && e.retryAfterSeconds) await sleep(e.retryAfterSeconds * 1000);
            else await sleep(5000);
          }
        }
      })();
      return { phase: 'connected', platform: 'telegram' };
    },

    async stop() {
      running = false;
      if (controller) controller.abort();
      controller = null;
      onInbound = null;
      return { phase: 'disconnected', platform: 'telegram' };
    },

    async send({ kind = 'text', payload = {} }) {
      const run = tail.then(() => this._send({ kind, payload }));
      tail = run.catch(() => {}); // keep the queue alive after failures
      return run;
    },

    async _send({ kind, payload }) {
      if (!running) throw Error('Adapter not running');
      if (!target) throw Error('Channel has no target chat configured; set a target before delivering');
      if (kind === 'file') {
        const bytes = payload.bytes || null;
        if (bytes && bytes.length > DOCUMENT_CAP_BYTES)
          throw Error('Telegram sendDocument is capped at 50 MB (platform limit); file was not uploaded');
        const form = new FormData();
        form.append('chat_id', String(target));
        if (payload.path) {
          const stat = fs.statSync(payload.path);
          if (stat.size > DOCUMENT_CAP_BYTES)
            throw Error('Telegram sendDocument is capped at 50 MB (platform limit); file was not uploaded');
          form.append('document', new Blob([fs.readFileSync(payload.path)]), path.basename(payload.path));
        } else if (payload.url) {
          const res = await request(API + '/bot' + adapter.credential + '/getFile', { method: 'POST', body: { file_id: payload.url } });
          const data = await res.json().catch(() => null);
          if (!data || data.ok !== true) throw Error('Telegram file source could not be resolved');
          const fileRes = await request(API + '/file/bot' + adapter.credential + '/' + data.result.file_path, { method: 'GET' });
          const bytes2 = await fileRes.bytes();
          if (bytes2.length > DOCUMENT_CAP_BYTES)
            throw Error('Telegram sendDocument is capped at 50 MB (platform limit); file was not uploaded');
          form.append('document', new Blob([bytes2]), data.result.file_path.split('/').pop() || 'document');
        } else throw Error('File delivery needs a local path or a resolvable file_id');
        // One retry on the platform's own rate-limit signal.
        for (let attempt = 0; ; attempt++) {
          try { return await call('sendDocument', { form }); }
          catch (e) {
            if (e && e.retryAfterSeconds && attempt === 0) { await sleep(e.retryAfterSeconds * 1000); continue; }
            throw e;
          }
        }
      }
      if (kind === 'approval') {
        const id = String(payload.id || payload.nonce || Date.now());
        const text = String(payload.prompt || payload.text || 'Approve this action?').slice(0, 4096);
        for (let attempt = 0; ; attempt++) {
          try {
            return await call('sendMessage', {
              body: {
                chat_id: String(target), text,
                reply_markup: { inline_keyboard: [[
                  { text: 'Approve', callback_data: 'approve:' + id },
                  { text: 'Decline', callback_data: 'decline:' + id },
                ]] },
              },
            });
          } catch (e) {
            if (e && e.retryAfterSeconds && attempt === 0) { await sleep(e.retryAfterSeconds * 1000); continue; }
            throw e;
          }
        }
      }
      // Plain text (default).
      const text = String(payload.text || '').slice(0, 4096);
      if (!text.trim()) throw Error('Empty message');
      for (let attempt = 0; ; attempt++) {
        try { return await call('sendMessage', { body: { chat_id: String(target), text } }); }
        catch (e) {
          if (e && e.retryAfterSeconds && attempt === 0) { await sleep(e.retryAfterSeconds * 1000); continue; }
          throw e;
        }
      }
    },

    status() {
      return { running, platform: 'telegram', target: target || null, offset };
    },
  };
  return adapter;
}

module.exports = { createTelegramAdapter, DOCUMENT_CAP_BYTES };