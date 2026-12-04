"use strict";
// No HTML from model output is executed; credentials stay out of browser storage.
let pendingSend;
const $ = (id) => document.getElementById(id);
let state,
  csrf,
  selected,
  polling = false;
async function call(route, data) {
  const r = await fetch("/api/" + route, {
    method: data ? "POST" : "GET",
    headers: data
      ? { "Content-Type": "application/json", "X-Inferint-CSRF": csrf || "" }
      : {},
    ...(data ? { body: JSON.stringify(data) } : {}),
    credentials: "same-origin",
  });
  const value = await r.json();
  if (!r.ok) {
    if (r.status === 401) {
      $("login").hidden = false;
      $("chat").hidden = true;
      csrf = null;
    }
    throw Error(value.error);
  }
  return value;
}
function render(value) {
  if (value.access === "full-chat") {
    location.assign("/ui/");
    return;
  }
  state = value;
  csrf = value.csrf;
  $("login").hidden = true;
  $("chat").hidden = false;
  const modelValue = $("model").value;
  $("model").replaceChildren(
    ...state.models.map(
      (m) =>
        new Option(
          m.label || m.model,
          JSON.stringify([m.connectionId, m.model]),
        ),
    ),
  );
  if ([...$("model").options].some((o) => o.value === modelValue))
    $("model").value = modelValue;
  if (!state.chats.some((c) => c.id === selected))
    selected = state.chats[0]?.id;
  $("conversation").replaceChildren(
    ...state.chats.map((c) => new Option(c.title, c.id)),
  );
  $("conversation").value = selected || "";
  const c = state.chats.find((c) => c.id === selected),
    nearEnd =
      $("messages").scrollHeight -
        $("messages").scrollTop -
        $("messages").clientHeight <
      80;
  $("messages").replaceChildren(
    ...(c?.messages || []).map((m) => {
      const n = document.createElement("article"),
        title = document.createElement("strong");
      title.textContent = m.role === "user" ? "You" : "Inferint";
      n.append(
        title,
        document.createTextNode(
          m.content +
            (m.status === "interrupted"
              ? "\n[Interrupted; saved output retained]"
              : "") +
            (m.error ? "\n" + m.error : ""),
        ),
      );
      return n;
    }),
  );
  if (nearEnd) $("messages").scrollTop = $("messages").scrollHeight;
  $("send").disabled = !c || c.busy;
  $("stop").disabled = !c?.busy;
  $("status").textContent = c?.busy
    ? "Generating… You can close this page and return."
    : c?.requests?.at(-1)?.notice ||
      (c?.messagesLimited
        ? "Connected � Showing a bounded portion of this conversation; full history remains on the Inferint computer."
        : "Connected");
}
async function refresh() {
  if (polling) return;
  polling = true;
  try {
    render(
      await call(
        "state" + (selected ? "?chatId=" + encodeURIComponent(selected) : ""),
      ),
    );
  } catch (e) {
    $("status").textContent = e.message;
  } finally {
    polling = false;
  }
}
function action(id, fn) {
  $(id).onclick = async () => {
    try {
      await fn();
    } catch (e) {
      $("status").textContent = e.message;
    }
  };
}
$("login").onsubmit = async (e) => {
  e.preventDefault();
  const password = $("password").value;
  $("password").value = "";
  try {
    render(await call("login", { password }));
  } catch (e) {
    $("status").textContent = e.message;
  }
};
action("new", async () => {
  const [connectionId, model] = JSON.parse($("model").value);
  selected = (await call("new", { connectionId, model })).id;
  await refresh();
});
action("logout", async () => {
  await call("logout", {});
  csrf = null;
  state = null;
  selected = null;
  pendingSend = null;
  $("text").value = "";
  $("messages").replaceChildren();
  $("login").hidden = false;
  $("chat").hidden = true;
});
action("stop", async () => {
  await call("stop", { chatId: selected });
  await refresh();
});
$("conversation").onchange = () => {
  selected = $("conversation").value;
  refresh();
};
$("compose").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("text").value;
  if (!selected || !text.trim()) return;
  $("send").disabled = true;
  try {
    if (
      !pendingSend ||
      pendingSend.chatId !== selected ||
      pendingSend.text !== text
    )
      pendingSend = { chatId: selected, requestId: crypto.randomUUID(), text };
    await call("send", pendingSend);
    pendingSend = null;
    $("text").value = "";
    await refresh();
  } catch (e) {
    $("status").textContent = e.message;
    $("send").disabled = false;
  }
};
setInterval(() => {
  if (csrf) refresh();
}, 1500);
refresh();
