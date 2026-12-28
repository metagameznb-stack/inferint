'use strict';
// Item 6 journey glue (master doc: "Message from a phone on cellular via a
// connected channel -> a real model's answer returns in the same thread").
// The inbound leg enters a channel message through the reviewed chat-send
// seam as an ordinary user message — one session state, many doors, never the
// mid-run input queue. The outbound leg returns the completed turn's answer
// through the same channel. Origin bookkeeping and the answer-picking rule
// live here; main.cjs supplies the send seam and the completion hook.
const uuid = (v) => typeof v === 'string' && /^[a-f0-9-]{36}$/i.test(v);

// The answer of the turn that just completed: the NEWEST completed assistant
// message after the prior turn boundary (scan newest-first, first match wins —
// review 2026-12-28 claim 3a: the old backward-scan overwrite returned the
// OLDEST message when several completed). Never invents content.
function lastAssistantAfter(messages, priorLastId) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.id === priorLastId) break;
    if (
      m.role === 'assistant' &&
      m.status === 'complete' &&
      typeof m.content === 'string' &&
      m.content.trim()
    )
      return m.content;
  }
  return null;
}

function createChannelJourney({ send }) {
  if (typeof send !== 'function')
    throw Error('Channel journey needs a chat-send seam');
  const origins = new Map();
  let seq = 0;
  return {
    origins,
    // Inbound leg: validate the adapter's message, remember the origin, and
    // enter it through the chat-send seam. A send that never starts a turn
    // (or fails) leaves no stale origin behind.
    async inbound({ chatId, text, channel }) {
      if (!uuid(chatId)) throw Error('Invalid channel conversation');
      if (
        typeof text !== 'string' ||
        !text.trim() ||
        text.length > 20000
      )
        throw Error('Invalid channel message');
      if (
        !channel ||
        !uuid(channel.id) ||
        typeof channel.platform !== 'string'
      )
        throw Error('Invalid channel origin');
      // One origin slot per conversation, guarded per request: a rejected or
      // never-started second request must not erase a still-pending first
      // request's destination (review 2026-12-28 claim 3b).
      const entry = {
        channelId: channel.id,
        platform: channel.platform,
        at: Date.now(),
        seq: ++seq,
      };
      const prior = origins.get(chatId);
      origins.set(chatId, entry);
      const restore = () => {
        const current = origins.get(chatId);
        if (current && current.seq === entry.seq) {
          origins.delete(chatId);
          if (prior) origins.set(chatId, prior); // put back what we displaced
        }
        // A newer request owns the slot now: leave it alone.
      };
      let result;
      try {
        result = await send(chatId, text);
      } catch (error) {
        restore();
        throw error;
      }
      if (!result || result.started !== true) restore();
      return { accepted: !!result && result.started === true, chatId };
    },
    // A turn that failed has no answer to return; drop the origin honestly.
    abandon(chatId) {
      origins.delete(chatId);
    },
    // Outbound leg: deliver the completed turn's answer through the SAME
    // channel the question came from (the recorded origin) — never fanned out
    // to other channels bound to the same conversation. Never fatal to the
    // chat: the channel outcome is reported as data, not a crash.
    async respond(chat, priorLastId, channels) {
      const origin = origins.get(chat.id);
      if (!origin || !channels) return null;
      origins.delete(chat.id);
      const answer = lastAssistantAfter(chat.messages || [], priorLastId);
      if (answer === null)
        return {
          origin,
          delivered: false,
          reason: 'No completed answer in this turn',
        };
      try {
        const receipts = await channels.respondToChat(
          chat.id,
          // Real channel adapters read the object form ({text, subject?}); a
          // bare string would arrive as payload.text === undefined and be
          // rejected as an empty message. See P3 slice 3 seam notes.
          { text: answer },
          origin.channelId,
        );
        return { origin, delivered: true, receipts };
      } catch (error) {
        return { origin, delivered: false, reason: error.message };
      }
    },
  };
}

module.exports = { createChannelJourney, lastAssistantAfter };