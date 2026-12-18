"use strict";
const crypto = require("node:crypto");
class InputController {
  constructor(options) {
    Object.assign(this, options);
    this.rows = new Map();
    this.owners = new Map();
    this.running = new Set();
    this.fences = new Map();
    this.client.executionListeners.add((event) => {
      if (["execution-changed", "execution-stopped"].includes(event.type))
        this.refresh(event.chatId).catch(() => {});
    });
  }
  route(chatId) {
    const c = this.store.state.chats.find((c) => c.id === chatId);
    if (!c) throw Error("Conversation not found");
    const server = this.store.state.connections.find(
      (s) => s.id === c.connectionId,
    );
    return crypto
      .createHash("sha256")
      .update(
        JSON.stringify([c.connectionId, c.model, server?.base, this.store.credentialStore?this.store.credentialStore.identity(server):(server?.secret||'')]),
      )
      .digest("hex");
  }
  author(ctx) {
    return ctx ? "browser:" + ctx.session.id : "local-owner";
  }
  snapshot() {
    return Object.fromEntries(this.rows);
  }
  async refresh(chatId) {
    const rows = await this.client.call("inputList", { chatId });
    const live = new Set(rows.map((r) => r.id));
    for (const previous of this.rows.get(chatId) || [])
      if (!live.has(previous.id)) this.owners.delete(previous.id);
    this.rows.set(chatId, rows);
    this.emit();
    return rows;
  }
  async enqueue(p) {
    const fence = this.fences.get(p.chatId) || 0;
    const ctx = this.context();
    ctx?.check();
    const result = await this.client.call("inputEnqueue", {
      ...p,
      author: this.author(ctx),
      route: this.route(p.chatId),
    });
    if (
      result.state === "pending" &&
      fence === (this.fences.get(p.chatId) || 0)
    )
      this.owners.set(result.id, ctx || null);
    else if (result.state === "pending")
      await this.client.call("inputPause", { chatId: p.chatId });
    await this.refresh(p.chatId);
    return result;
  }
  async cancel(p) {
    const result = await this.client.call("inputCancel", p);
    this.owners.delete(p.id);
    await this.refresh(p.chatId);
    return result;
  }
  async pause(chatId) {
    this.fences.set(chatId, (this.fences.get(chatId) || 0) + 1);
    for (const r of this.rows.get(chatId) || []) this.owners.delete(r.id);
    await this.client.call("inputPause", { chatId });
    await this.refresh(chatId);
  }
  async drain(chatId) {
    if (this.running.has(chatId) || this.busy(chatId)) return;
    this.running.add(chatId);
    let progressed = false;
    try {
      const rows = await this.refresh(chatId),
        next = rows.find((r) => r.kind === "next" && r.state === "pending");
      if (!next || !this.owners.has(next.id)) return;
      const ctx = this.owners.get(next.id);
      ctx?.check();
      if (this.route(chatId) !== next.route) return;
      const claim = await this.client.call("inputClaimNext", {
        chatId,
        route: next.route,
        author: next.author,
      });
      if (!claim) return;
      progressed = true;
      let started = false;
      try {
        const result = await this.withContext(ctx, () =>
          this.send(chatId, claim.text, claim.id),
        );
        started = result?.started === true;
      } finally {
        await this.client.call("inputSettle", {
          chatId,
          id: claim.id,
          started,
        });
        this.owners.delete(claim.id);
        await this.refresh(chatId);
      }
    } finally {
      this.running.delete(chatId);
      if (
        progressed &&
        !this.busy(chatId) &&
        (this.rows.get(chatId) || []).some(
          (r) =>
            r.kind === "next" && r.state === "pending" && this.owners.has(r.id),
        )
      )
        setImmediate(() => this.drain(chatId).catch(() => {}));
    }
  }
}
module.exports = { InputController };
