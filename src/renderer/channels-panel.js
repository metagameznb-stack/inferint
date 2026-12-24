"use strict";
// Channels panel (master doc item 6): the human surface for connected doors.
// Lists configured channels with honest phase/credential state, connect /
// disconnect, and an add form whose credential field goes ONLY to the vault
// (channels-credential-set) — the secret never round-trips through config,
// logs, or this module's DOM after submit. Platform list mirrors the
// capability registry; anything the registry does not support (e.g. email
// approvals) is refused by the service with its documented limit, shown here
// verbatim rather than hidden.
(() => {
  const api = window.inferint;
  const PLATFORMS = [
    { id: "telegram", label: "Telegram", hint: "Bot token; target = chat id" },
    { id: "discord", label: "Discord", hint: "Bot token; target = channel id" },
    { id: "slack", label: "Slack", hint: 'JSON {appToken, botToken}; target = channel id' },
    { id: "email", label: "Email", hint: 'JSON {host, user, pass|oauth2}; target = recipient address' },
    { id: "matrix", label: "Matrix", hint: 'JSON {homeserver, accessToken}; target = room id' },
    { id: "irc", label: "IRC", hint: 'JSON {host, nick, password?}; target = #channel' },
  ];
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  let container = null;
  let call = null;
  let notice = null;
  let rows = [];
  let chats = [];

  async function refresh() {
    if (!container) return;
    rows = await api.call("channels-list");
    render();
  }

  function render() {
    if (!container) return;
    container.replaceChildren();
    if (!rows.length) {
      const empty = element("p", "No channels connected yet. Add one below — credentials are stored in the OS-protected vault, never in config.");
      empty.className = "muted";
      container.append(empty);
    }
    for (const row of rows) container.append(channelCard(row));
    container.append(addForm());
  }

  function channelCard(row) {
    const card = element("section", undefined);
    card.className = "card";
    const head = element("div");
    head.append(element("strong", row.platform), element("span", " " + (row.target || "no target set")));
    const phase = element("span", row.phase || "disconnected");
    phase.className = "status " + (row.phase === "connected" ? "ok" : row.phase === "error" ? "err" : "");
    head.append(phase);
    card.append(head);
    card.append(element("p", "Conversation: " + (row.chatId ? row.chatId.slice(0, 8) + "…" : "—") + " · credential: " + (row.credentialAlias ? "stored in vault" : "MISSING")));
    const controls = element("div", undefined);
    controls.className = "row";
    if (row.phase !== "connected") {
      const connect = element("button", "Connect");
      connect.type = "button";
      connect.onclick = async () => {
        connect.disabled = true;
        try { await api.call("channels-connect", { id: row.id }); await refresh(); }
        catch (e) { if (notice) notice(e.message); connect.disabled = false; }
      };
      controls.append(connect);
    } else {
      const stop = element("button", "Disconnect");
      stop.type = "button";
      stop.onclick = async () => {
        stop.disabled = true;
        try { await api.call("channels-disconnect", { id: row.id }); await refresh(); }
        catch (e) { if (notice) notice(e.message); stop.disabled = false; }
      };
      controls.append(stop);
    }
    card.append(controls);
    return card;
  }

  function addForm() {
    const card = element("section");
    card.className = "card";
    card.append(element("strong", "Add a channel"));
    const form = element("div", undefined);
    form.className = "row";

    const platform = element("select");
    platform.setAttribute("aria-label", "Platform");
    for (const p of PLATFORMS) {
      const opt = element("option", p.label);
      opt.value = p.id;
      platform.append(opt);
    }
    // A channel routes into an EXISTING conversation (service contract) —
    // a free-text id would be unusable, so this is a picker over real chats.
    const conversation = element("select");
    conversation.setAttribute("aria-label", "Conversation");
    if (!chats.length) {
      const none = element("option", "No conversations yet — create one first");
      none.value = "";
      conversation.append(none);
      conversation.disabled = true;
    } else {
      for (const c of chats) {
        const opt = element("option", (c.title || "Conversation") + " (" + String(c.id).slice(0, 8) + "…)");
        opt.value = c.id;
        conversation.append(opt);
      }
    }
    const target = element("input");
    target.type = "text";
    target.placeholder = "Target (chat/room/channel/recipient)";
    target.setAttribute("aria-label", "Target");
    const secret = element("input");
    secret.type = "password";
    secret.placeholder = "Credential (stored in vault only)";
    secret.setAttribute("aria-label", "Credential");
    const hint = element("p", PLATFORMS[0].hint);
    hint.className = "muted";
    platform.onchange = () => { hint.textContent = (PLATFORMS.find((p) => p.id === platform.value) || PLATFORMS[0]).hint; };

    const add = element("button", "Add channel");
    add.type = "button";
    add.disabled = !chats.length;
    add.onclick = async () => {
      add.disabled = true;
      try {
        const id = crypto.randomUUID();
        if (secret.value) {
          const stored = await api.call("channels-credential-set", { id, secret: secret.value });
          secret.value = "";
          await api.call("channels-configure", {
            id,
            platform: platform.value,
            chatId: conversation.value,
            credentialAlias: stored.alias,
            target: target.value.trim() || null,
          });
        } else {
          await api.call("channels-configure", {
            id,
            platform: platform.value,
            chatId: conversation.value,
            credentialAlias: "channel:" + id,
            target: target.value.trim() || null,
          });
          if (notice) notice("No credential entered — add one before connecting (vault alias channel:" + id + ").");
        }
        await refresh();
      } catch (e) {
        if (notice) notice(e.message);
      } finally {
        add.disabled = false;
      }
    };
    form.append(platform, conversation, target, secret, add);
    card.append(form, hint);
    return card;
  }

  window.InferintChannels = {
    render(host, deps) {
      container = host;
      call = deps.call;
      notice = deps.notice || (() => {});
      chats = deps.chats || [];
      refresh().catch((e) => notice(e.message));
    },
    refresh: () => refresh().catch(() => {}),
  };
})();