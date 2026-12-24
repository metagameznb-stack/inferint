'use strict';
// Loopback transport — proves the channel framework without platform credentials.
// Implements the adapter contract (start/stop/send/status/inject). In production
// each platform gets a real adapter; this one exists for tests and development.
class LoopbackAdapter {
  constructor({ platform = 'loopback' } = {}) {
    Object.assign(this, { platform });
    this.sent = [];
    this.onInbound = null;
    this.running = false;
  }
  async start({ onInbound }) {
    if (this.running) throw Error('Adapter already running');
    this.onInbound = onInbound;
    this.running = true;
  }
  async stop() {
    this.running = false;
    this.onInbound = null;
  }
  async send(message) {
    if (!this.running) throw Error('Adapter not running');
    this.sent.push({ ...message, at: Date.now() });
    return { delivered: true, count: this.sent.length };
  }
  async inject(message) {
    if (!this.running) throw Error('Adapter not running');
    if (!this.onInbound) throw Error('No inbound handler attached');
    return this.onInbound(message);
  }
  status() {
    return { running: this.running, sent: this.sent.length };
  }
}

module.exports = { LoopbackAdapter };