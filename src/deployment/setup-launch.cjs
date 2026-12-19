"use strict";
const { setTimeout: delay } = require("node:timers/promises");
const { endpointOwned } = require("../managed-runner-process.cjs");
const { portFree, choosePort } = require("./providers.cjs");

async function plan(profile, reserved = [], ports = { portFree, choosePort }) {
  const url = new URL(profile.base);
  if (
    profile.runnerKind !== "llama.cpp" ||
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/" ||
    profile.nativeDeployment
  )
    return null;
  const port = Number(url.port || 80);
  if (await ports.portFree(port)) return profile;
  const args = [...profile.args];
  const flags = args.flatMap((v, i) => (/^--port(?:=|$)/.test(v) ? [i] : []));
  const i = flags[0];
  if (
    flags.length !== 1 ||
    Number(args[i] === "--port" ? args[i + 1] : args[i].slice(7)) !== port
  )
    throw Error(
      "Port " +
        port +
        " is busy. Set the same free port in the address and --port launch argument.",
    );
  const alternative = await ports.choosePort(
    port,
    new Set([port, ...reserved]),
  );
  url.port = String(alternative);
  if (args[i] === "--port") args[i + 1] = String(alternative);
  else args[i] = "--port=" + alternative;
  return { ...profile, args, base: url.origin };
}
async function verify(
  entry,
  {
    current,
    owned = endpointOwned,
    request = fetch,
    timeout = 180000,
    interval = 500,
  },
) {
  const base = entry.profile.base;
  const controller = new AbortController();
  const abort = () => controller.abort();
  entry.child.once("exit", abort);
  entry.child.once("error", abort);
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(timeout),
  ]);
  function check() {
    if (!current() || controller.signal.aborted)
      throw Error(
        "Server stopped before verification. Check the model, launch arguments and runner logs.",
      );
    if (signal.aborted)
      throw Error(
        "Model loading or test reply timed out. Try a smaller model or check the runner logs.",
      );
  }
  try {
    let model, response;
    while (true) {
      check();
      if (!(await owned(entry, base))) {
        await delay(interval, undefined, { signal });
        continue;
      }
      check();
      const list = await request(base + "/v1/models", {
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      }).catch(() => null);
      if (list?.ok) {
        const id = (await list.json()).data?.[0]?.id;
        if (typeof id === "string" && id.trim()) model = id;
      } else {
        await list?.body?.cancel();
        if ([401, 403].includes(list?.status))
          throw Error(
            "Server requires credentials. Check its authentication settings before retrying.",
          );
      }
      if (!model) {
        await delay(interval, undefined, { signal });
        continue;
      }
      check();
      if (!(await owned(entry, base)))
        throw Error("Server ownership changed before the test reply.");
      check();
      response = await request(base + "/v1/chat/completions", {
        method: "POST",
        redirect: "error",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: "Reply with just the word Ready. /no_think",
            },
          ],
          max_tokens: 96,
          temperature: 0,
          stream: false,
        }),
      });
      if (response.status !== 503) break;
      await response.body?.cancel();
      model = undefined;
      await delay(interval, undefined, { signal });
    }
    if (!response.ok)
      throw Error(
        "Test reply failed (HTTP " +
          response.status +
          "). Check the model and launch settings.",
      );
    const text = (await response.json()).choices?.[0]?.message?.content;
    const answer =
      typeof text === "string"
        ? text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "").trim()
        : "";
    check();
    if (!answer)
      throw Error("No visible test reply. Choose a chat model and retry.");
    if (!(await owned(entry, base)))
      throw Error("Server ownership changed during verification.");
    check();
    return { model, answer: answer.slice(0, 256) };
  } catch (e) {
    check();
    throw e;
  } finally {
    entry.child.off("exit", abort);
    entry.child.off("error", abort);
  }
}
module.exports = { plan, verify };
