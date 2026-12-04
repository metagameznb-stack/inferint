"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { Assistance } = require("../src/remote/assistance.cjs");
function fixture() {
  let clock = 1000;
  const active = new Set(),
    a = {},
    b = {};
  active.add(a);
  active.add(b);
  const service = new Assistance({
    check: (s) => {
      if (!active.has(s)) throw Error("Signed out");
    },
    now: () => clock,
  });
  return {
    service,
    a,
    b,
    active,
    expire: () => (clock += 16 * 60000),
    prepare: () =>
      service.prepare(a, {
        url: "https://example.org/article",
        canResume: true,
      }),
  };
}
test("browser assistance tickets belong to one authenticated browser and expire", () => {
  const { service, a, b, prepare, expire } = fixture(),
    ticket = prepare();
  assert.throws(() => service.get(b, ticket.ticket), /expired/);
  assert.throws(() => service.cancel(b, ticket.ticket), /another browser/);
  assert.equal(service.get(a, ticket.ticket).url, ticket.url);
  expire();
  assert.throws(() => service.get(a, ticket.ticket), /expired/);
});
test("cancelling or revoking an in-flight share prevents continuation at the next boundary", async () => {
  for (const kind of ["cancel", "revoke", "logout"]) {
    const { service, a, active, prepare } = fixture(),
      ticket = prepare();
    let release;
    const gate = new Promise((r) => (release = r));
    let continued = false;
    const pending = service.run(a, ticket.ticket, async (_record, check) => {
      await gate;
      check();
      continued = true;
    });
    await assert.rejects(
      service.run(a, ticket.ticket, async () => {}),
      /already requested/,
    );
    if (kind === "cancel") service.cancel(a, ticket.ticket);
    else if (kind === "revoke") service.revoke(a);
    else active.delete(a);
    release();
    await assert.rejects(pending);
    assert.equal(continued, false);
  }
});
test("an uncertain claimed continuation cannot replay and sharing can be retried before a claim", async () => {
  const { service, a, prepare } = fixture(),
    ticket = prepare();
  await assert.rejects(
    service.run(a, ticket.ticket, async () => {
      throw Error("Invalid page");
    }),
    /Invalid page/,
  );
  await service.run(a, ticket.ticket, async (record) => {
    record.shared = true;
    record.resumeClaimed = true;
  });
  await assert.rejects(
    service.run(a, ticket.ticket, async () => {}),
    /already requested/,
  );
  service.revoke();
  assert.equal(service.tickets.size, 0);
});
