"use strict";
const crypto = require("node:crypto");
// Browser-session tickets authorize a user-supplied page, never browser cookies.
class Assistance {
  constructor({ check, now = Date.now }) {
    this.check = check;
    this.now = now;
    this.tickets = new Map();
  }
  prepare(session, value) {
    this.check(session);
    for (const [id, t] of this.tickets)
      if (t.expires <= this.now()) this.tickets.delete(id);
    if (this.tickets.size >= 32)
      throw Error("Finish or cancel an existing browser assistance request");
    const id = crypto.randomUUID(),
      record = {
        ...value,
        id,
        session,
        expires: Math.min(value.expires || Infinity, this.now() + 15 * 60000),
        inFlight: false,
        shared: false,
        resumeClaimed: false,
      };
    this.tickets.set(id, record);
    return {
      ticket: id,
      url: value.url,
      expires: record.expires,
      canResume: value.canResume,
    };
  }
  get(session, id) {
    this.check(session);
    const record = this.tickets.get(id);
    if (!record || record.session !== session || record.expires <= this.now())
      throw Error(
        "This browser assistance request expired. Saved research remains available.",
      );
    return record;
  }
  async run(session, id, operation) {
    const record = this.get(session, id);
    if (record.inFlight || record.resumeClaimed)
      throw Error(
        "This continuation was already requested; review the original conversation",
      );
    record.inFlight = true;
    const check = () => {
      if (this.get(session, id) !== record)
        throw Error("Browser assistance was revoked");
    };
    try {
      return await operation(record, check);
    } finally {
      record.inFlight = false;
    }
  }
  cancel(session, id) {
    this.check(session);
    const record = this.tickets.get(id);
    if (record && record.session !== session)
      throw Error("This request belongs to another browser");
    this.tickets.delete(id);
    return { cancelled: true };
  }
  revoke(session) {
    for (const [id, t] of this.tickets)
      if (!session || t.session === session) this.tickets.delete(id);
  }
}
module.exports = { Assistance };
