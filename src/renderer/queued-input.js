"use strict";
(() => {
  let owner = null,
    last = 0;
  function render({ state, chatId, working, call, notice }) {
    let box = document.getElementById("queued-inputs");
    if (!box) {
      box = document.createElement("section");
      box.id = "queued-inputs";
      box.className = "card";
      document.getElementById("composer").before(box);
      const select = document.createElement("select");
      select.id = "active-input-kind";
      select.setAttribute("aria-label", "When to use this message");
      for (const [value, label] of [
        ["adjust", "Adjust this task"],
        ["next", "Do this next"],
      ]) {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = label;
        select.append(o);
      }
      document.getElementById("composer").prepend(select);
    }
    const choose = document.getElementById("active-input-kind");
    choose.hidden = !working;
    box.replaceChildren();
    const rows = state.queuedInputs?.[chatId] || [];
    box.hidden = !rows.length;
    for (const row of rows) {
      const line = document.createElement("div"),
        text = document.createElement("p");
      text.textContent =
        (row.kind === "adjust" ? "Correction" : "Next request") +
        " · " +
        row.state +
        " · " +
        row.text;
      line.append(text);
      if (row.state !== "dispatching") {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove queued message";
        remove.onclick = () =>
          call("chat-input-cancel", { chatId, id: row.id }).catch((e) =>
            notice(e.message),
          );
        line.append(remove);
      }
      if (!working) {
        const copy = document.createElement("button");
        copy.type = "button";
        copy.textContent = "Copy for review";
        copy.onclick = () => {
          document.getElementById("input").value = row.text;
          notice(
            "Check the conversation and any tool effects before resending. Remove the old queued item once reviewed.",
          );
        };
        line.append(copy);
      }
      box.append(line);
    }
    if (
      chatId &&
      (owner !== chatId || (Date.now() - last > 3000 && rows.length))
    ) {
      owner = chatId;
      last = Date.now();
      call("chat-input-list", { chatId }).catch(() => {});
    }
  }
  window.InferintQueuedInput = { render };
})();
