"use strict";
// The desktop renderer consumes this same two-method transport in the browser.
// Cookies stay HttpOnly; no password, session token or host path is put in a URL.
(() => {
  const listeners = new Set(),
    prompts = new Map(),
    downloads = new Set();
  let csrf,
    offset = 0,
    events,
    refreshTimer,
    refreshing = false,
    pendingRefresh = false,
    screenStream = null,
    lastState;
  const node = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  function emit(event) {
    for (const fn of listeners)
      try {
        fn(event);
      } catch (e) {
        console.error(e);
      }
  }
  function notice(message) {
    const n = document.getElementById("remote-status");
    if (n) n.textContent = message;
  }
  function lock() {
    events?.close();
    window.InferintCapture?.stop().catch(() => {});
    window.InferintSpeech?.cancelCapture().catch(() => {});
    screenStream?.getTracks().forEach((t) => t.stop());
    location.replace("/");
  }
  async function json(route, data) {
    const r = await fetch("/api/" + route, {
      method: data === undefined ? "GET" : "POST",
      credentials: "same-origin",
      headers:
        data === undefined
          ? {}
          : {
              "Content-Type": "application/json",
              "X-Inferint-CSRF": csrf || "",
            },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    const value = await r.json();
    if (r.status === 401) {
      lock();
      throw Error("Sign in again");
    }
    if (!r.ok) throw Error(value.error || "The request could not be completed");
    return value;
  }
  const ready = json("state").then((s) => {
    if (s.access !== "full-chat") {
      location.replace("/");
      throw Error("Full chat access needs local review");
    }
    csrf = s.csrf;
    offset = s.now - Date.now();
    return s;
  });
  async function call(name, payload) {
    await ready;
    if(name==="bootstrap")payload={...payload,chatId:payload?.chatId||window.InferintSpeechChat?.()||lastState?.chats?.[0]?.id};
    if (name === "cowork-camera-start")
      payload = {
        ...payload,
        sourceLabel: screenStream ? "Shared browser screen" : "Browser camera",
      };
    const packet = {
      name,
      payload,
      id: crypto.randomUUID(),
      at: Math.round(Date.now() + offset),
    };
    try {
      const value = await json("rpc", packet);
      if(name==="bootstrap"){if(lastState&&value._remoteSequence<lastState._remoteSequence)return lastState;lastState=value;}
      return value;
    } catch (e) {
      notice(
        e.message +
          " Review the task/result before repeating an interrupted action.",
      );
      throw e;
    }
  }
  window.inferint = {
    remote: true,
    syncChat: scheduleChat,
    call,
    onEvent: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  async function refresh() {
    if (refreshing) {
      pendingRefresh = true;
      return;
    }
    refreshing = true;
    try {
      const state = await call("bootstrap");
      emit({ type: "state", data: state });
      notice(
        "Connected · Primary model: " +
          (state.primarySelection?.model ||
            "choose a primary model on the host"),
      );
    } catch (e) {
      notice(e.message);
    } finally {
      refreshing = false;
      if (pendingRefresh) {
        pendingRefresh = false;
        scheduleRefresh();
      }
    }
  }
  function scheduleRefresh() {
    if (!refreshTimer)
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        refresh();
      }, 250);
  }
  const chatTimers=new Map(),chatPending=new Set(),chatAgain=new Set(),chatReset=new Set();
  function scheduleChat(id){if(!id||chatTimers.has(id))return;if(chatPending.has(id)){chatAgain.add(id);return;}chatTimers.set(id,setTimeout(()=>{chatTimers.delete(id);syncChat(id);},200));}
  async function syncChat(id){
    if(!lastState)return scheduleRefresh();chatPending.add(id);
    try{const current=lastState.chats.find(c=>c.id===id);if(!current)return scheduleRefresh();const known=(chatReset.delete(id)?[]:current.messages.slice(-80)).filter(m=>m._viewRevision).map(m=>({id:m.id,revision:m._viewRevision}));
      const patch=await call('chat-sync',{chatId:id,known});if(patch._remoteSequence<lastState._remoteSequence){chatAgain.add(id);return;}if(!window.InferintChatState.messages(lastState,patch)){chatReset.add(id);chatAgain.add(id);return;}
      emit({type:'chat-update',data:patch});
    }catch(e){notice(e.message);}finally{chatPending.delete(id);if(chatAgain.delete(id))scheduleChat(id);}
  }
  function download(row) {
    if (downloads.has(row.id)) return;
    downloads.add(row.id);
    const box = document.getElementById("remote-downloads");
    if (!box) return;
    const a = node("a", "Download " + row.name);
    a.href = "/api/download/" + row.id;
    a.download = row.name;
    box.append(a);
    while (box.children.length > 40) box.firstChild.remove();
  }
  async function upload(file) {
    await ready;
    notice("Uploading " + file.name + "…");
    const r = await fetch("/api/upload", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Inferint-CSRF": csrf,
        "X-Inferint-Filename": encodeURIComponent(file.name),
      },
      body: file,
    });
    const value = await r.json();
    if (r.status === 401) lock();
    if (!r.ok) throw Error(value.error || "Upload was interrupted");
    return value;
  }
  function question(row) {
    if (prompts.has(row.id)) return;
    const d = node("dialog");
    d.className = "remote-question";
    prompts.set(row.id, d);
    const o = row.options || {};
    d.append(node("h2", o.title || "Review this chat action"));
    if (o.message) d.append(node("p", o.message));
    if (o.detail) d.append(node("pre", o.detail));
    const status = node("p");
    status.setAttribute("role", "status");
    d.append(status);
    const answer = async (value) => {
      try {
        await json("answer", { id: row.id, value });
        d.close();
        d.remove();
        prompts.delete(row.id);
      } catch (e) {
        status.textContent = e.message;
      }
    };
    if (row.kind === "confirm") {
      let check;
      if (o.checkboxLabel) {
        const label = node("label", o.checkboxLabel);
        check = node("input");
        check.type = "checkbox";
        check.checked = o.checkboxChecked;
        label.prepend(check);
        d.append(label);
      }
      (o.buttons || ["OK"]).forEach((label, response) => {
        const b = node("button", label);
        b.onclick = () =>
          answer({ response, checkboxChecked: !!check?.checked });
        d.append(b);
      });
    } else if (row.kind === "upload") {
      d.append(
        node(
          "p",
          "Choose a file from this browser. The existing workflow will validate and import it on the Inferint computer.",
        ),
      );
      const input = node("input");
      input.type = "file";
      input.multiple = o.properties?.includes("multiSelections");
      input.accept = (o.filters || [])
        .flatMap((f) => f.extensions || [])
        .filter((e) => e !== "*")
        .map((e) => "." + e)
        .join(",");
      const use = node("button", "Upload and use selected file");
      use.onclick = async () => {
        use.disabled = true;
        try {
          const files = [...input.files];
          if (!files.length || files.length > 8)
            throw Error("Choose one to eight files");
          const ids = [];
          for (const file of files) ids.push((await upload(file)).id);
          await answer({ ids });
        } catch (e) {
          status.textContent = e.message;
        } finally {
          use.disabled = false;
        }
      };
      d.append(input, use);
    } else if (row.kind === "save") {
      d.append(node("p", "The result will be offered as a browser download."));
      const input = node("input");
      input.value = o.name || "download.bin";
      input.maxLength = 200;
      const use = node("button", "Prepare download");
      use.onclick = () => answer({ name: input.value });
      d.append(input, use);
    } else if (row.kind === "host-path") {
      d.append(
        node(
          "p",
          "This is a path on the Inferint computer, not this browser’s computer. Existing coding approval and path checks still apply.",
        ),
      );
      const input = node("input");
      input.value = o.defaultPath || "";
      input.placeholder = o.properties?.includes("openDirectory")
        ? "Absolute host project folder"
        : "Absolute host command executable";
      const use = node("button", "Use this host path");
      use.onclick = () => answer({ path: input.value });
      d.append(input, use);
    }
    if (row.kind !== "confirm") {
      const cancel = node("button", "Cancel");
      cancel.onclick = () => answer({ cancelled: true });
      d.append(cancel);
    }
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      answer(
        row.kind === "confirm"
          ? { response: o.cancelId || 0 }
          : { cancelled: true },
      );
    });
    document.body.append(d);
    d.showModal();
  }
  async function pending() {
    try {
      await ready;
      const state = await json("pending");
      offset = state.now - Date.now();
      for (const row of state.prompts) question(row);
      for (const [id, d] of prompts)
        if (!state.prompts.some((p) => p.id === id)) {
          d.close();
          d.remove();
          prompts.delete(id);
        }
      for (const row of state.downloads) download(row);
      const review = document.getElementById("remote-review");
      if (review) {
        review.hidden = !state.uncertain.length;
        review.remoteRows = state.uncertain;
      }
    } catch (e) {
      notice(e.message);
    }
  }
  function link(url) {
    try {
      if (!["https:", "http:"].includes(new URL(url).protocol)) return;
      const a = node("a", "Open requested page");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.getElementById("remote-downloads")?.append(a);
    } catch {}
  }
  function connect() {
    events = new EventSource("/api/events");
    events.onmessage = (e) => {
      const row = JSON.parse(e.data);
      if (row.type === "remote-refresh") scheduleRefresh();
      else if(row.type==='chat-refresh')scheduleChat(row.data.chatId);
      else if(row.type==='state-patch'){
        if(!lastState)return scheduleRefresh();
        // A bootstrap already includes this sequence. An equal-sequence SSE
        // packet may have been queued before that newer snapshot was read.
        if(row.sequence<=lastState._remoteSequence)return;
        lastState=window.InferintChatState.metadata(lastState,row.data);lastState._remoteSequence=row.sequence;
        emit({type:'state',data:lastState});
        const id=window.InferintSpeechChat?.();if(id)scheduleChat(id);
      }
      else if (row.type === "remote-prompt") question(row.data);
      else if (row.type === "remote-download") download(row.data);
      else if (row.type === "remote-link") link(row.data.url);
      else if (row.type === "remote-notice")
        notice(row.data.title + ": " + row.data.message);
      else emit(row);
    };
    events.onerror = () => {
      notice(
        "Connection interrupted. Saved tasks and replies remain on the host; reconnecting…",
      );
      json("state").catch(() => {});
    };
    events.onopen = () => {
      if(lastState)lastState._remoteSequence=-1;
      pending();
      scheduleRefresh();
    };
  }
  async function screen() {
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw Error(
        "This browser does not support screen sharing. Host window co-work remains available.",
      );
    // Must run directly from the user's click, before any server round-trip.
    const selected = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
    try {
      await window.InferintCapture.stop();
      screenStream = selected;
      await call("chat-visual-enable", "camera");
      await window.InferintCapture.start({ composer: true });
      const id = window.InferintSpeechChat?.();
      if (!id) throw Error("Create or select a conversation first");
      await call("chat-visual-add", { chatId: id, kind: "camera" });
      scheduleRefresh();
      notice(
        "THIS BROWSER SCREEN is shared as sampled visual input. Host PC control is a separate co-work source.",
      );
    } catch (e) {
      selected.getTracks().forEach((t) => t.stop());
      screenStream = null;
      throw e;
    }
  }
  function init() {
    const top = node("aside");
    top.id = "remote-toolbar";
    const status = node("span", "Connecting…");
    status.id = "remote-status";
    const files = node("span");
    files.id = "remote-downloads";
    const signout = node("button", "Sign out");
    signout.onclick = async () => {
      await ready;
      await json("logout", {});
      lock();
    };
    const share = node("button", "Share this browser screen");
    share.onclick = () => screen().catch((e) => notice(e.message));
    const workspace = node("button", "Download workspace file");
    workspace.onclick = async () => {
      const relative = prompt(
        "Relative filename in the currently approved coding workspace",
      );
      if (relative)
        try {
          download(
            await call("remote-workspace-download", {
              chatId: window.InferintSpeechChat?.(),
              relative,
            }),
          );
        } catch (e) {
          notice(e.message);
        }
    };
    const review = node("button", "Review uncertain portal actions");
    review.id = "remote-review";
    review.hidden = true;
    review.onclick = () => {
      const d = node("dialog");
      d.className = "remote-question";
      d.append(node("h2", "Review before repeating an action"));
      for (const r of review.remoteRows || []) {
        const box = node("section");
        box.append(
          node("p", r.action + " · " + new Date(r.at).toLocaleString()),
          node("p", r.notice),
        );
        const note = node("textarea");
        note.placeholder =
          "Describe the actual task/result evidence you inspected";
        box.append(note);
        for (const outcome of ["completed", "not_executed"]) {
          const b = node(
            "button",
            outcome === "completed"
              ? "Verified completed"
              : "Verified not executed",
          );
          b.onclick = async () => {
            try {
              await json("reconcile", { id: r.id, outcome, note: note.value });
              box.remove();
              pending();
            } catch (e) {
              notice(e.message);
            }
          };
          box.append(b);
        }
        d.append(box);
      }
      const close = node("button", "Close");
      close.onclick = () => {
        d.close();
        d.remove();
      };
      d.append(close);
      document.body.append(d);
      d.showModal();
    };
    top.append(status, share, workspace, review, signout, files);
    document.body.prepend(top);
    const gum = navigator.mediaDevices?.getUserMedia.bind(
      navigator.mediaDevices,
    );
    if (gum)
      navigator.mediaDevices.getUserMedia = (options) => {
        if (screenStream && options.video && !options.audio) {
          const value = screenStream;
          screenStream = null;
          return Promise.resolve(value);
        }
        return gum(options);
      };
    new MutationObserver(() => {
      for (const article of document.querySelectorAll("#messages .tool")) {
        if (article.querySelector(".remote-file-download")) continue;
        let data;
        try {
          data = JSON.parse(article.querySelector(".content").textContent);
        } catch {
          continue;
        }
        if (data.created && data.path) {
          const b = node("button", "Download generated file");
          b.className = "remote-file-download";
          b.onclick = async () => {
            try {
              download(
                await call("remote-output-download", {
                  chatId: window.InferintSpeechChat?.(),
                  messageId: article.dataset.messageId,
                }),
              );
            } catch (e) {
              notice(e.message);
            }
          };
          article.append(b);
        }
      }
    }).observe(document.getElementById("messages"), { childList: true });
    ready
      .then(() => {
        connect();
        pending();
      })
      .catch(() => lock());
    setInterval(pending, 4000);
  }
  document.addEventListener("DOMContentLoaded", init, { once: true });
})();
