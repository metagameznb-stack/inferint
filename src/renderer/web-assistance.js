"use strict";
(() => {
  const element = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  async function open({ call, refresh, item, onStarted }) {
    const d = element("dialog");
    d.className = "session-dialog web-assistance";
    d.setAttribute("aria-label", "Help with this page");
    const title = element("h2", "Help from this device"),
      status = element("p", "Preparing the requested page…");
    status.setAttribute("role", "status");
    const close = element("button", "Close");
    close.type = "button";
    let ticket = null,
      finished = false,
      busy = false,
      shared = false;
    const dismiss = async () => {
      if (ticket && !finished)
        await call("web-assist-cancel", { ticket: ticket.ticket }).catch(
          () => {},
        );
      if (d.open) d.close();
      d.remove();
    };
    close.onclick = dismiss;
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      dismiss();
    });
    d.append(title, status, close);
    document.body.append(d);
    d.showModal();
    try {
      ticket = await call("web-assist-prepare", { handoffId: item.id });
      if (!d.isConnected) {
        await call("web-assist-cancel", { ticket: ticket.ticket }).catch(
          () => {},
        );
        return;
      }
      const link = element("a", "Open the requested page");
      link.href = ticket.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const instructions = element(
        "p",
        "Open this page on this device and finish any sign-in or verification yourself. Return here and share the page text you want Inferint to use. Only the text you share is sent; browser cookies and passwords are not collected.",
      );
      const text = element("textarea");
      text.rows = 10;
      text.maxLength = 2000000;
      text.setAttribute("aria-label", "Page text to share");
      const name = element("input");
      name.value = "Page shared by user";
      name.maxLength = 500;
      name.setAttribute("aria-label", "Page title");
      const retain = element("input");
      retain.type = "checkbox";
      const keep = element("label", "Keep this source after Inferint restarts");
      keep.prepend(retain);
      const paste = element("button", "Paste from clipboard");
      paste.type = "button";
      paste.onclick = async () => {
        try {
          if(window.inferint?.remote)text.value = await navigator.clipboard.readText();
          else {const result=await call('clipboard-paste');if(!result.cancelled)text.value=result.text;}
        } catch {
          status.textContent =
            "Clipboard access is unavailable. Paste directly into the page text box.";
        }
      };
      const file = element("input");
      file.type = "file";
      file.accept = ".txt,text/plain";
      file.setAttribute("aria-label", "Load a page text file");
      file.onchange = async () => {
        try {
          const selected = file.files[0];
          if (!selected) return;
          if (selected.size > 2 * 1024 ** 2)
            throw Error("Choose a text file under 2 MiB");
          text.value = await selected.text();
        } catch (e) {
          status.textContent = e.message;
        }
      };
      const send = element(
        "button",
        ticket.canResume
          ? "Share and continue research"
          : "Share page for research",
      );
      send.type = "button";
      send.className = "primary";
      send.onclick = async () => {
        if (busy) return;
        busy = true;
        send.disabled = true;
        try {
          if (!shared && !text.value.trim())
            throw Error("Paste or load the requested page text first");
          const value = await call("web-assist-complete", {
            ticket: ticket.ticket,
            ...(!shared
              ? {
                  page: {
                    url: ticket.url,
                    title: name.value,
                    text: text.value,
                    retain: retain.checked,
                  },
                }
              : {}),
          });
          status.textContent = value.message || value.status;
          if (value.resumePending) {
            shared = true;
            send.textContent = "Continue original research";
            text.disabled = true;
            name.disabled = true;
            retain.disabled = true;
            file.disabled = true;
            paste.disabled = true;
            await refresh();
          } else if (value.status === "ok") {
            finished = true;
            await dismiss();
            await refresh();
            if (value.started) onStarted?.(value.chatId);
          }
        } catch (e) {
          status.textContent = e.message;
        } finally {
          busy = false;
          send.disabled = false;
        }
      };
      d.append(
        instructions,
        link,
        element(
          "p",
          "Copied text is treated as user-provided evidence. A verification screen or empty page will not count as a completed source.",
        ),
        name,
        paste,
        file,
        text,
        keep,
        send,
      );
      status.textContent =
        "This request expires at " +
        new Date(ticket.expires).toLocaleTimeString() +
        ". " +
        (ticket.canResume
          ? "The original waiting task can continue after a valid share."
          : "The page can be saved, but no unchanged waiting conversation was found; continuation will need review.");
    } catch (e) {
      status.textContent = e.message;
    }
  }
  window.InferintWebAssistance = { open };
})();
