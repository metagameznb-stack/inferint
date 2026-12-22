'use strict';
// UA-T04 stage 4c-2: bounded admission queue with priority + aging.
// Orders WAITING executions so the next freed capacity slot goes to the most
// important waiter, and aging guarantees no waiter starves. This is pure
// ordering logic — the caller (RuntimeExecutionService) owns the capacity gate,
// the drain, and the durable admission state. It is NOT a store, scheduler or
// permission authority: it holds at most a bounded number of transient wait
// positions and never persists.
const MAX_QUEUE = 16;          // bounded backpressure — never imply unbounded memory
const AGING_STEP_MS = 60000;   // one priority level per minute waited
const MAX_PRIORITY = 100;
// Alpha contract §4 (slice 1): the aging bonus must be able to traverse the
// ENTIRE priority range — a +10 cap against a 0..100 range can never overcome
// a sustained stream of high-priority arrivals, so a low-priority waiter
// starves forever. Capping at MAX_PRIORITY keeps fairness bounded: after
// MAX_PRIORITY * AGING_STEP_MS every waiter ties the freshest maximum-priority
// arrival and FIFO (earlier arrival) decides. Interactive responsiveness is
// preserved: fresh arrivals still outrank every waiter whose bonus has not
// yet closed the gap, and freed slots drain immediately.
const MAX_AGING_BONUS = MAX_PRIORITY; // aging can raise effective priority at most this much

class AdmissionQueue {
  constructor({ now = Date.now, max = MAX_QUEUE } = {}) {
    Object.assign(this, { now, max });
    this.items = [];
  }
  get size() { return this.items.length; }
  // Returns the stamped waiter, or null when the queue is full (backpressure).
  enqueue(payload) {
    if (this.items.length >= this.max) return null;
    const priority = payload.priority ?? 0;
    if (!Number.isSafeInteger(priority) || priority < 0 || priority > MAX_PRIORITY)
      throw Error('Invalid admission priority');
    const item = { ...payload, priority, at: payload.at ?? this.now() };
    this.items.push(item);
    return item;
  }
  effectivePriority(item, now = this.now()) {
    const waited = Math.max(0, now - item.at);
    const bonus = Math.min(MAX_AGING_BONUS, Math.floor(waited / AGING_STEP_MS));
    return item.priority + bonus;
  }
  // Remove and return the next waiter: highest effective priority, FIFO on ties.
  pick(now = this.now()) {
    if (!this.items.length) return null;
    let best = 0;
    for (let i = 1; i < this.items.length; i++) {
      const eff = this.effectivePriority(this.items[i], now);
      const bestEff = this.effectivePriority(this.items[best], now);
      if (eff > bestEff || (eff === bestEff && this.items[i].at < this.items[best].at)) best = i;
    }
    return this.items.splice(best, 1)[0];
  }
  // Remove and return the first waiter matching predicate (cancellation).
  removeWhere(predicate) {
    const idx = this.items.findIndex(predicate);
    if (idx === -1) return null;
    return this.items.splice(idx, 1)[0];
  }
  clear() { this.items.length = 0; }
}

module.exports = { AdmissionQueue, MAX_QUEUE, AGING_STEP_MS, MAX_AGING_BONUS, MAX_PRIORITY };