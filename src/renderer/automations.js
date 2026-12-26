"use strict";
(() => {
  const el = (tag, text) => {
      const n = document.createElement(tag);
      if (text !== undefined) n.textContent = text;
      return n;
    },
    field = (parent, label, input) => {
      const l = el("label", label);
      l.append(input);
      input.setAttribute("aria-label", label);
      parent.append(l);
      return input;
    },
    option = (s, value, label) => {
      const o = el("option", label);
      o.value = value;
      s.append(o);
      return o;
    };
  let current,
    opened = null,
    stamp = "";
  function button(parent, text, fn, error) {
    const b = el("button", text);
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try {
        error.textContent = "";
        await fn();
      } catch (e) {
        error.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
    parent.append(b);
    return b;
  }
  function localAt(at, timeZone) {
    const f = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
      p = Object.fromEntries(
        f
          .formatToParts(at)
          .filter((x) => x.type !== "literal")
          .map((x) => [x.type, x.value]),
      );
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }
  async function open(o) {
    const d = el("dialog");
    d.id = "automations-dialog";
    d.className = "session-dialog automations-dialog";
    const error = el("p");
    error.setAttribute("role", "status");
    d.append(
      el("h2", "Automations"),
      el(
        "p",
        "Set a reminder, prepare a read-only report or run already approved project checks. Every schedule needs your review. Inferint and required services must be running.",
      ),
      error,
    );
    const close = button(d, "Close", () => d.close(), error);
    d.addEventListener("close", () => {
      opened = null;
      d.remove();
    });
    document.body.append(d);
    d.showModal();
    const layout = el("div");
    layout.className = "automation-layout";
    const form = el("section"),
      results = el("section");
    button(
      d,
      "Create a schedule",
      () => form.scrollIntoView({ block: "start" }),
      error,
    );
    button(
      d,
      "View schedules and inbox",
      () => results.scrollIntoView({ block: "start" }),
      error,
    );
    layout.append(form, results);
    d.append(layout);
    let editing = null,
      revision = null,
      review = null,
      loading = false;
    form.append(el("h3", "Create or review a schedule"));
    const request = field(
      form,
      "Describe the task and schedule",
      el("textarea"),
    );
    request.rows = 3;
    request.maxLength = 8000;
    request.placeholder = "Remind me in 10 minutes to call Alex";
    const title = field(form, "Name", el("input"));
    title.maxLength = 100;
    const kind = field(form, "Task type", el("select"));
    for (const [v, l] of [
      ["reminder", "Reminder (no model needed)"],
      ["report", "Read-only report"],
      ["check", "Approved project checks"],
      ["task", "Durable task (canonical task record)"],
    ])
      option(kind, v, l);
    const prompt = field(form, "What should Inferint do?", el("textarea"));
    prompt.rows = 4;
    prompt.maxLength = 8000;
    const source = field(form, "Source conversation or project", el("select"));
    option(source, "", "No source conversation");
    for (const c of o.state.chats || []) option(source, c.id, c.title);
    source.value = o.chatId || "";
    form.append(
      el(
        "p",
        "Reports use the primary model selected on desktop. A changed model or permission requires a new review.",
      ),
    );
    const timeZone = field(form, "Time zone", el("input"));
    timeZone.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const cadence = field(form, "Repeat", el("select"));
    for (const [v, l] of [
      ["once", "Once"],
      ["interval", "At a fixed interval"],
      ["daily", "Every day"],
      ["weekly", "Selected weekdays"],
    ])
      option(cadence, v, l);
    const when = field(form, "Local date and time", el("input"));
    when.type = "datetime-local";
    when.value = localAt(Date.now() + 3600000, timeZone.value);
    const minutes = field(form, "Minutes between runs", el("input"));
    minutes.type = "number";
    minutes.min = 5;
    minutes.max = 43200;
    minutes.value = 1440;
    const time = field(form, "Local time of day", el("input"));
    time.type = "time";
    time.value = "09:00";
    const days = field(form, "Weekdays", el("select"));
    days.multiple = true;
    days.size = 7;
    [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ].forEach((n, i) => (option(days, String(i), n).selected = i > 0 && i < 6));
    const tools = field(
      form,
      "Allowed read tools for this report",
      el("select"),
    );
    tools.multiple = true;
    tools.size = 4;
    // Expanded-journey P3 (delivery-to-target): an optional, reviewed channel
    // target for completed reports. Desktop-only (channel management stays on
    // the desktop per the channel-door rule); the choice is part of the
    // reviewed definition, never a silent fan-out.
    const delivery = field(form, "Deliver report to", el("select"));
    option(delivery, "", "No delivery (Automations inbox only)");
    const deliveryNote = el("p");
    deliveryNote.hidden = true;
    form.append(deliveryNote);
    let channelsLoaded = false;
    const loadChannels = async () => {
      if (channelsLoaded || window.inferint?.remote) return;
      channelsLoaded = true;
      try {
        const channels = await o.call("channels-list");
        const current = delivery.value;
        delivery.replaceChildren();
        option(delivery, "", "No delivery (Automations inbox only)");
        for (const c of channels)
          option(
            delivery,
            c.id,
            c.platform + (c.enabled ? "" : " (disabled)") + " · " + c.phase,
          );
        if ([...delivery.options].some((x) => x.value === current))
          delivery.value = current;
      } catch {
        channelsLoaded = false;
      }
    };
    delivery.onchange = () => {
      deliveryNote.hidden = true;
    };
    const checks = field(form, "Already approved project checks", el("select"));
    checks.multiple = true;
    checks.size = 4;
    const scopeNote = el("p");
    const taskNote = el("p");
    taskNote.hidden = true;
    form.append(scopeNote, taskNote);
    const budget = el("details");
    budget.append(el("summary", "Time and model limits"));
    form.append(budget);
    const duration = field(budget, "Maximum run minutes", el("input"));
    duration.type = "number";
    duration.min = 1;
    duration.max = 15;
    duration.value = 5;
    const output = field(budget, "Maximum reply tokens", el("input"));
    output.type = "number";
    output.min = 128;
    output.max = 4096;
    output.value = 2048;
    const tokens = field(budget, "Total reserved model tokens", el("input"));
    tokens.type = "number";
    tokens.min = 4096;
    tokens.max = 131072;
    tokens.value = 48000;
    const rounds = field(budget, "Maximum model rounds", el("input"));
    rounds.type = "number";
    rounds.min = 1;
    rounds.max = 6;
    rounds.value = 6;
    const show = () => {
      scopeNote.hidden = kind.value !== "check";
      when.parentElement.hidden = cadence.value !== "once";
      minutes.parentElement.hidden = cadence.value !== "interval";
      time.parentElement.hidden = !["daily", "weekly"].includes(cadence.value);
      days.parentElement.hidden = cadence.value !== "weekly";
      tools.parentElement.hidden = kind.value !== "report";
      delivery.parentElement.hidden =
        kind.value !== "report" || !!window.inferint?.remote;
      checks.parentElement.hidden = kind.value !== "check";
      budget.hidden = kind.value === "reminder";
      // Alpha contract §4 (slice 1): durable tasks carry the canonical task
      // objective bound (4000 chars) and REQUIRE a source conversation.
      prompt.maxLength = kind.value === "task" ? 4000 : 8000;
      taskNote.hidden = kind.value !== "task";
      if (kind.value === "task" && !source.value)
        taskNote.textContent =
          "A durable task runs as a canonical task record: select the source conversation it belongs to.";
    };
    kind.onchange = cadence.onchange = () => {
      review = null;
      show();
    };
    show();
    const loadOptions = async () => {
      tools.replaceChildren();
      checks.replaceChildren();
      scopeNote.textContent = "";
      if (!source.value) return;
      const v = await o.call("automations-options", { chatId: source.value });
      for (const t of v.tools)
        option(tools, t.name, t.description.slice(0, 150)).selected =
          t.name === "cap_recall_search";
      for (const c of v.project.checks || [])
        option(checks, c.id, c.name + " · " + c.command).selected = true;
      if (!v.project.available)
        scopeNote.textContent =
          "Project checks need an approved workspace and check plan: " +
          v.project.reason;
    };
    source.onchange = () => {
      loadOptions().catch((e) => (error.textContent = e.message));
      if (kind.value === "task") show();
    };
    const fill = async (value) => {
      editing = value.id || null;
      revision = value.revision ?? null;
      const a = value.definition || value;
      title.value = a.title;
      kind.value = a.kind;
      prompt.value = a.prompt;
      source.value = a.sourceChatId || "";
      await loadChannels();
      delivery.value = a.delivery?.channelId || "";
      deliveryNote.hidden = !(a.delivery && !delivery.value);
      if (!deliveryNote.hidden)
        deliveryNote.textContent =
          "This schedule's delivery channel is no longer configured. Choose a channel or keep it inbox-only before approving.";
      timeZone.value = a.schedule.timeZone;
      cadence.value = a.schedule.type;
      if (a.schedule.type === "once")
        when.value = localAt(a.schedule.at, timeZone.value);
      if (a.schedule.type === "interval") minutes.value = a.schedule.minutes;
      if (a.schedule.time) time.value = a.schedule.time;
      for (const opt of days.options)
        opt.selected = a.schedule.days?.includes(Number(opt.value)) || false;
      duration.value = a.limits.minutes;
      output.value = a.limits.maxOutputTokens;
      tokens.value = a.limits.tokenBudget;
      rounds.value = a.limits.maxRounds;
      await loadOptions();
      for (const opt of tools.options)
        opt.selected = a.tools.includes(opt.value);
      for (const opt of checks.options)
        opt.selected = !a.checkIds.length || a.checkIds.includes(opt.value);
      show();
      review = null;
      form.scrollIntoView({ block: "start" });
    };
    button(
      form,
      "Draft schedule from description",
      async () => {
        const v = await o.call("automations-propose", {
          text: request.value,
          chatId: source.value || null,
          timeZone: timeZone.value,
        });
        if (v.question) {
          error.textContent = v.question;
          return;
        }
        await fill(v.definition);
        error.textContent =
          "Draft only. Review the task, source, time and limits before approval.";
      },
      error,
    );
    const definition = () => {
      let schedule = { type: cadence.value, timeZone: timeZone.value };
      if (cadence.value === "once") schedule.local = when.value;
      else if (cadence.value === "interval") {
        schedule.minutes = Number(minutes.value);
        schedule.anchor = Date.now() + schedule.minutes * 60000;
      } else {
        schedule.time = time.value;
        if (cadence.value === "weekly")
          schedule.days = [...days.selectedOptions].map((x) => Number(x.value));
      }
      return {
        title: title.value,
        kind: kind.value,
        prompt: prompt.value,
        sourceChatId: source.value || null,
        schedule,
        tools:
          kind.value === "report"
            ? [...tools.selectedOptions].map((x) => x.value)
            : [],
        checkIds:
          kind.value === "check"
            ? [...checks.selectedOptions].map((x) => x.value)
            : [],
        ...(kind.value === "report" && delivery.value
          ? { delivery: { channelId: delivery.value } }
          : {}),
        limits: {
          minutes: Number(duration.value),
          maxOutputTokens: Number(output.value),
          tokenBudget: Number(tokens.value),
          maxRounds: Number(rounds.value),
        },
      };
    };
    const preview = el("section");
    preview.className = "card";
    preview.hidden = true;
    form.append(preview);
    for (const event of ["input", "change"])
      form.addEventListener(event, () => {
        review = null;
        preview.hidden = true;
      });
    button(
      form,
      "Preview schedule",
      async () => {
        review = await o.call("automations-preview", {
          id: editing,
          expectedRevision: revision,
          definition: definition(),
        });
        preview.replaceChildren(
          el("h3", "Review before approval"),
          el("p", review.definition.title + " · " + review.definition.kind),
          ...(review.definition.delivery
            ? [
                el(
                  "p",
                  "Delivers each completed report to the selected channel.",
                ),
              ]
            : []),
          el("pre", review.definition.prompt),
        );
        for (const a of review.occurrences)
          preview.append(el("p", a.local + " · " + a.utc));
        for (const n of review.notices) preview.append(el("p", n));
        const detail = el("details");
        detail.append(
          el("summary", "Sources, tools and check recipes"),
          el("pre", JSON.stringify(review.binding.review, null, 2)),
        );
        preview.append(detail);
        preview.hidden = false;
        button(
          preview,
          "Approve this schedule",
          async () => {
            const result = await o.call("automations-create", {
              token: review.token,
            });
            if (!result.cancelled) {
              error.textContent =
                "Schedule approved. It will run when due and resources are free.";
              review = null;
              preview.hidden = true;
              editing = null;
              revision = null;
              await reload();
            }
          },
          error,
        );
      },
      error,
    );
    button(
      form,
      "Start a new schedule",
      () => {
        editing = null;
        revision = null;
        review = null;
        preview.hidden = true;
        title.value = "";
        prompt.value = "";
        error.textContent = "New schedule draft.";
      },
      error,
    );
    const jobList = el("section"),
      inbox = el("section");
    results.append(
      el("h3", "Scheduled tasks"),
      jobList,
      el("h3", "Automations inbox"),
      inbox,
    );
    let cursor = null;
    const drawInbox = async ({ append = false } = {}) => {
      const p = await o.call("automations-inbox", {
        before: append ? cursor : null,
      });
      cursor = p.before;
      if (!append) inbox.replaceChildren();
      for (const row of p.items) {
        const a = el("article");
        a.className = "card";
        a.append(
          el(
            "strong",
            row.title + " · " + row.state + (row.read ? "" : " · new"),
          ),
          el("p", new Date(row.created).toLocaleString()),
          el("p", row.excerpt),
        );
        button(
          a,
          "Read result",
          async () => {
            const v = await o.call("automations-output", { id: row.id }),
              detail = el("dialog");
            detail.className = "session-dialog automations-dialog";
            detail.append(
              el("h2", v.title),
              el("p", v.state),
              el("pre", v.text),
            );
            if (v.truncated)
              detail.append(
                el(
                  "p",
                  "Inbox excerpt is bounded. Open the result conversation for the complete answer.",
                ),
              );
            button(
              detail,
              "Close",
              () => {
                detail.close();
                detail.remove();
              },
              error,
            );
            if (v.chatId)
              button(
                detail,
                "Open result conversation",
                async () => {
                  detail.close();
                  detail.remove();
                  d.close();
                  await o.openChat(v.chatId);
                },
                error,
              );
            document.body.append(detail);
            detail.showModal();
            await o.call("automations-read", { id: row.id });
          },
          error,
        );
        inbox.append(a);
      }
      if (!p.items.length && !append)
        inbox.append(
          el(
            "p",
            "No results yet. Completed, interrupted and blocked runs appear here.",
          ),
        );
    };
    async function reload() {
      if (loading || !d.open) return;
      loading = true;
      try {
        const status = await o.call("automations-status");
        jobList.replaceChildren();
        if (status.error) jobList.append(el("p", status.error));
        if (status.deferral) jobList.append(el("p", status.deferral));
        if (!status.jobs.length)
          jobList.append(
            el("p", "No schedules. A draft does not run until approved."),
          );
        for (const j of status.jobs) {
          const a = el("article");
          a.className = "card";
          // Alpha contract §4 (slice 1): objective, time zone, allowed
          // tools and budget are part of the exposed job surface.
          const rows = [
            el("strong", j.title + " · " + j.state),
            el("p", j.schedule),
            el("p", "Objective: " + (j.objective || "—").slice(0, 200)),
            el("p", "Time zone: " + (j.timeZone || "UTC")),
            j.allowedTools?.length
              ? el("p", "Allowed tools: " + j.allowedTools.join(", "))
              : j.kind === "report"
                ? el("p", "Allowed tools: none selected (read-only, no tools)")
                : null,
            j.checkIds?.length
              ? el("p", "Approved checks: " + j.checkIds.join(", "))
              : null,
            j.limits
              ? el(
                  "p",
                  "Budget: " +
                    j.limits.minutes +
                    " min · " +
                    j.limits.maxRounds +
                    " rounds · " +
                    j.limits.tokenBudget +
                    " tokens · " +
                    j.limits.maxOutputTokens +
                    " reply tokens",
                )
              : null,
            el(
              "p",
              j.nextDueAt
                ? "Next: " + new Date(j.nextDueAt).toLocaleString()
                : "No future occurrence",
            ),
          ];
          a.append(...rows.filter(Boolean));
          button(
            a,
            "Review or resume",
            async () => {
              const v = await o.call("automations-detail", { id: j.id });
              await fill({
                ...v.job.definition,
                id: j.id,
                revision: j.revision,
              });
              error.textContent =
                "Review this version and approve to enable it again.";
            },
            error,
          );
          if (j.state === "enabled") {
            button(
              a,
              "Run once now (keep schedule)",
              async () => {
                await o.call("automations-run", {
                  id: j.id,
                  revision: j.revision,
                });
                await reload();
              },
              error,
            );
            button(
              a,
              "Pause schedule",
              async () => {
                await o.call("automations-pause", {
                  id: j.id,
                  revision: j.revision,
                });
                await reload();
              },
              error,
            );
          }
          button(
            a,
            "Remove schedule",
            async () => {
              if (
                !confirm(
                  "Remove this schedule? Existing results and uncertain actions remain for review.",
                )
              )
                return;
              await o.call("automations-remove", {
                id: j.id,
                revision: j.revision,
              });
              await reload();
            },
            error,
          );
          button(
            a,
            "Run history",
            async () => {
              const v = await o.call("automations-detail", { id: j.id });
              const old = a.querySelector("pre");
              old?.remove();
              a.append(el("pre", JSON.stringify(v.history, null, 2)));
            },
            error,
          );
          for (const run of status.active.filter((r) => r.job_id === j.id))
            button(
              a,
              "Stop current run",
              () => o.call("automations-cancel", { runId: run.id }),
              error,
            );
          jobList.append(a);
        }
        await drawInbox();
      } finally {
        loading = false;
      }
    }
    button(results, "Refresh schedules and results", reload, error);
    button(
      results,
      "Load older results",
      () => drawInbox({ append: true }),
      error,
    );
    button(
      results,
      "Mark all results read",
      async () => {
        await o.call("automations-read", { id: null });
        await reload();
      },
      error,
    );
    opened = { reload };
    await loadOptions();
    await loadChannels();
    await reload();
    close.focus();
    if (o.state.automations?.unread) results.scrollIntoView({ block: "start" });
  }
  window.InferintAutomations = {
    render(o) {
      current = o;
      let b = document.getElementById("automations-open");
      if (!b) {
        b = el("button", "Automations");
        b.id = "automations-open";
        b.type = "button";
        document.querySelector(".header-actions").prepend(b);
      }
      b.textContent =
        "Automations" +
        (o.state.automations?.unread
          ? " · " + o.state.automations.unread + " new"
          : "");
      b.onclick = () => open(current).catch((e) => o.notice(e.message));
      const next = JSON.stringify(o.state.automations || {});
      if (next !== stamp) {
        stamp = next;
        opened?.reload().catch((e) => o.notice(e.message));
      }
    },
  };
})();
