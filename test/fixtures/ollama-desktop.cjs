"use strict";
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
module.exports = async function ({ js, target }) {
  const button = (label) =>
    "[...$('runner-control-panel').querySelectorAll('button')].find(b=>b.textContent===" +
    JSON.stringify(label) +
    "&&!b.disabled)";
  const selected = "$('model').selectedOptions[0].textContent";
  const binding =
    "state.runnerControls.find(v=>v.model===" +
    JSON.stringify(target) +
    "&&v.base===connection().base)";
  async function until(expr) {
    for (let i = 0; i < 350; i++) {
      if (await js("!!(" + expr + ")")) return;
      await delay(70);
    }
    throw Error(
      "Ollama desktop timeout " +
        expr +
        " " +
        (await js(
          "[$('notice').textContent,$('control-status')?.textContent,$('runner-control-panel').innerText.slice(-270)].join(' ')",
        )),
    );
  }
  await js("setView('health')");
  await until(button("Enable scoped controls"));
  assert.match(await js(selected), /Installed · Unloaded/);
  assert.match(
    await js(
      "document.querySelector('#runner-control-panel .model-report').textContent",
    ),
    /Model context limit/,
  );
  await js(button("Enable scoped controls") + ".click()");
  for (const [label, loaded] of [
    ["Load model", true],
    ["Unload model", false],
    ["Load model", true],
    ["Reload model", true],
  ]) {
    await until(button(label));
    await js(button(label) + ".onclick()");
    await until("document.querySelector('#control-review button')");
    await js("document.querySelector('#control-review button').onclick()");
    await until(
      "!document.querySelector('#control-review button')&&" +
        binding +
        "?.observation?.captured.loaded===" +
        loaded +
        "&&!" +
        binding +
        ".locked",
    );
    await until(button(loaded ? "Unload model" : "Load model"));
    assert.match(
      await js(selected),
      loaded ? /— Loaded$/ : /Installed · Unloaded$/,
    );
    assert.match(
      await js("$('context-label').textContent"),
      loaded ? /4K context/ : /Context not reported/,
    );
    console.log("Verified Ollama desktop", label);
  }
  await js("setView('chat')");
};
