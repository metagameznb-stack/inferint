"use strict";
// Isolated fixture only. See docs/evidence/r03-lmstudio-linux-2026-12-19.md.
const core = require("../src/core.cjs"),
  assert = require("node:assert/strict"),
  base = "http://127.0.0.1:19234",
  original = global.fetch;
let wire, seen;
global.fetch = async (url, init) => {
  const r = await original(url, init);
  if (String(url).endsWith("/chat/completions")) {
    wire = JSON.parse(init.body).model;
    seen = r
      .clone()
      .text()
      .then(
        (x) => [
          ...new Set(
            [...x.matchAll(/"model"\s*:\s*"([^"]+)"/g)].map((m) => m[1]),
          ),
        ],
        () => [],
      );
  }
  return r;
};
(async () => {
  const inspect = async () => {
    const c = await core.inspect(base);
    console.log(
      c.kind,
      c.models.map((m) => [m.id, m.context, m.loaded]),
    );
    assert.equal(c.kind, "lmstudio");
    return c;
  };
  const ask = async (c, model, stop = false) => {
    const ctrl = new AbortController();
    let deltas = 0;
    let r;
    try {
      r = await core.complete(
        { ...c, model },
        "",
        [
          {
            role: "user",
            content: stop
              ? "Count to 100. /no_think"
              : "Reply with exactly OK. /no_think",
          },
        ],
        {
          maxTokens: 128,
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]),
          onDelta: () => {
            deltas++;
            if (stop) ctrl.abort();
          },
        },
      );
    } catch (e) {
      if (!stop || !ctrl.signal.aborted || e.name !== "AbortError") throw e;
      assert.equal(model, wire);
      assert(deltas > 0);
      console.log("cancelled", wire, deltas);
      return;
    }
    assert(!stop, "Completion resolved after cancellation");
    console.log({
      model,
      wire,
      returned: await seen,
      deltas,
      reply: r.content.slice(0, 60),
    });
    assert.equal(model, wire);
    assert.deepEqual(await seen, [model]);
    assert(deltas > 0);
    assert.match(r.content, /OK/);
  };
  const c = await inspect();
  assert.deepEqual(Object.fromEntries(c.models.map((m) => [m.id, m.context])), {
    "inferint-a": 4096,
    "inferint-b": 8192,
  });
  await ask(c, "inferint-b");
  await ask(c, "inferint-a", true);
  await ask(await inspect(), "inferint-a");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
