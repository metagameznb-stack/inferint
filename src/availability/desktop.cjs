"use strict";
// 1. Local owner setup. The remote listener exposes none of these actions.
const crypto = require("node:crypto"),
  { Care } = require("./care.cjs"),
  { Portal } = require("../remote/portal.cjs"),
  { Tailscale } = require("../remote/tailscale.cjs"),
  componentLogs = require("../observability/components.cjs");
function registerAvailability({
  store,
  handle,
  dialog,
  window,
  emit,
  models,
  send,
  stop,
  isBusy,
  maintenance,
  reviewScheduler,
  shell,
  tunnel = new Tailscale(),
  invoke = null,
  primary = () => null,
  bindPrimary,
  revokeFull,
}) {
  let full;
  let care,
    portal,
    careError,
    portalError,
    closing = false,
    changing = false;
  const tickets = new Map();
  const mutate = (work) => async (payload) => {
    if (changing || closing)
      throw Error("Finish the current remote setup action first");
    changing = true;
    try {
      return await work(payload);
    } finally {
      changing = false;
    }
  };
  try {
    care = new Care({
      root: store.root,
      work: maintenance,
      isBusy,
      onChange: emit,
    });
  } catch (e) {
    careError = e.message;
  }
  try {
    if (invoke)
      full = new (require("../remote/full.cjs").FullClient)({
        store,
        invoke,
        primary,
        bindPrimary,
        onRevoke: revokeFull,
      });
    portal = new Portal({
      store,
      models,
      send,
      stop,
      isBusy,
      onChange: emit,
      full,
    });
    componentLogs.instrument(portal, store.root, "remote-portal");
  } catch (e) {
    portalError = e.message;
  }
  const available = () => {
    if (!portal) throw Error(portalError || "Remote portal unavailable");
    return portal;
  };
  const status = () => ({
    startupNote:
      "Startup follows the reviewed desktop or background mode. Background chat waits for protected storage; Windows boot startup is not yet available",
    care: care?.status() || { error: careError },
    improvement: reviewScheduler.status(),
    portal: portal?.status() || { error: portalError },
    models: models(),
    primary: primary(),
  });
  handle("availability-status", status);
  handle("care-configure", (p) => {
    if (!care) throw Error(careError);
    return care.configure(p);
  });
  handle("care-run", (p) => {
    if (!care) throw Error(careError);
    return care.request(p.kind);
  });
  handle("remote-setup-link", async ({ kind }) => {
    const links = {
      signup: "https://login.tailscale.com/start",
      download: "https://tailscale.com/download",
      funnel: "https://tailscale.com/docs/features/tailscale-funnel",
      pricing: "https://tailscale.com/pricing",
    };
    if (!links[kind]) throw Error("Unknown setup page");
    await shell.openExternal(links[kind]);
    return { opened: true };
  });
  handle("remote-probe", async () => {
    const r = await tunnel.inspect();
    return { origin: r.origin };
  });
  handle("remote-prepare", async (p) => {
    if (changing || closing)
      throw Error("Finish the current remote setup action first");
    const r = await tunnel.inspect(),
      plan = await available().prepare({ ...p, origin: r.origin });
    if (
      tunnel.occupied(r.config) &&
      !(
        portal.config?.origin === plan.origin &&
        portal.config?.port === plan.port &&
        tunnel.owned(r.config, plan.origin, plan.port)
      )
    )
      throw Error(
        "Port 8443 is already used by another Tailscale endpoint; it was left unchanged",
      );
    tickets.clear();
    const token = crypto.randomUUID();
    tickets.set(token, {
      plan,
      previous: portal.config,
      baseline: JSON.stringify(portal.config || null),
      expires: Date.now() + 10 * 60000,
    });
    return {
      token,
      origin: plan.origin,
      effects:
        plan.access === "full-chat"
          ? [
              "The portal follows the primary model and exposes the same chat workspace",
              "Password holders can access conversations, files, speech, vision, web, co-work and approved coding",
              "Chat confirmations and file transfers are handled in the browser",
              "One browser controls interactive devices at a time; a new login revokes the previous browser",
              "Startup, tunnel, installer and backup administration remain local",
            ]
          : [
              "Public HTTPS URL protected by your portal password",
              "Only selected models and portal-created text conversations are shared",
              "No desktop tools, files, coding or administration are exposed",
              "Tailscale Funnel uses HTTPS port 8443; no existing service is replaced",
              "Inferint and the model server must be running; automatic startup follows your reviewed startup settings",
            ],
      targets: plan.targets,
    };
  });
  handle(
    "remote-enable",
    mutate(async ({ token }) => {
      const t = tickets.get(token);
      tickets.delete(token);
      if (!t || t.expires < Date.now())
        throw Error("Remote setup review expired");
      const answer = await dialog.showMessageBox(window(), {
        type: "question",
        title: "Enable password-protected remote chat",
        buttons: ["Cancel", "Enable remote chat"],
        defaultId: 0,
        cancelId: 0,
        message:
          t.plan.access === "full-chat"
            ? "Publish full chat, files and reviewed tool access through Tailscale Funnel?"
            : "Publish the dedicated chat portal through Tailscale Funnel?",
        detail:
          (t.plan.access === "full-chat"
            ? "FULL CHAT: the password permits conversations, file transfers, speech/vision, web/co-work and reviewed coding commands. Treat it as access to your working environment.\n"
            : "") +
          t.plan.origin +
          (t.plan.access === "full-chat"
            ? "\nAnyone can reach the login page. Password holders receive full chat workspace access and can review tool/coding actions in the browser. Startup, tunnel and installer administration stay local. No remote Tailscale installation is required."
            : "\nAnyone can reach the login page. Your password grants access to the portal conversations and selected models. Desktop administration and tools are unavailable. No remote Tailscale installation is required."),
      });
      if (answer.response !== 1) return { cancelled: true };
      if (closing) throw Error("Inferint is closing");
      if (JSON.stringify(portal.config || null) !== t.baseline)
        throw Error("Remote settings changed; review setup again");
      if (
        t.plan.targets.some(
          (t) =>
            !models().some(
              (m) => m.connectionId === t.connectionId && m.model === t.model,
            ),
        )
      )
        throw Error("Selected models changed; review remote setup again");
      if (portal.config?.enabled && portal.config.port !== t.plan.port)
        throw Error(
          "Disable the current portal before changing its local port",
        );
      try {
        await portal.enable(t.plan);
        await tunnel.enable({
          origin: t.plan.origin,
          port: t.plan.port,
          previous: t.previous,
        });
        portal.error = null;
      } catch (e) {
        await portal.disable();
        try {
          await tunnel.disable(t.plan);
        } catch {
          e.message +=
            "; if a partial Funnel remains, remove the Inferint port in Tailscale. The local portal is disabled";
        }
        portal.error = e.message;
        emit();
        throw e;
      }
      store.audit("remote.portal.enabled", {
        origin: t.plan.origin,
        modelCount: t.plan.targets.length,
      });
      emit();
      return portal.status();
    }),
  );
  handle(
    "remote-disable",
    mutate(async () => {
      const p = available(),
        config = p.config;
      await p.disable();
      let warning = null;
      if (config)
        try {
          await tunnel.disable(config);
        } catch (e) {
          warning = e.message;
        }
      p.error = warning;
      store.audit("remote.portal.disabled", { tunnelNeedsReview: !!warning });
      emit();
      return { ...p.status(), warning };
    }),
  );
  handle("remote-revoke", () => {
    available().revoke();
    emit();
    return portal.status();
  });
  return {
    care,
    portal,
    full,
    tunnel,
    status,
    async start() {
      care?.start();
      if (portal?.config?.enabled)
        try {
          await portal.start();
          const r = await tunnel.inspect();
          if (
            r.origin !== portal.config.origin ||
            !tunnel.owned(r.config, r.origin, portal.config.port) ||
            r.config.AllowFunnel?.[new URL(r.origin).host] !== true
          )
            throw Error(
              "Saved Funnel no longer matches. Review remote setup again",
            );
        } catch (e) {
          await portal.close();
          portal.error = e.message;
          emit();
        }
    },
    async close() {
      closing = true;
      tickets.clear();
      await care?.close();
      await portal?.close();
    },
  };
}
module.exports = { registerAvailability };
