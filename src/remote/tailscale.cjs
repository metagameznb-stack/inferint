"use strict";
// 1. Only the dedicated Inferint HTTPS port is managed. Never reset Serve/Funnel
// or replace another application's endpoint. CLI arguments never pass a shell.
const fs = require("node:fs"),
  path = require("node:path"),
  { execFile } = require("node:child_process");
function executable() {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(
            process.env.ProgramFiles || "C:\\Program Files",
            "Tailscale",
            "tailscale.exe",
          ),
        ]
      : ["/usr/bin/tailscale", "/usr/local/bin/tailscale"];
  return candidates.find((p) => fs.existsSync(p)) || null;
}
class Tailscale {
  constructor({ run = null } = {}) {
    this.run =
      run ||
      ((args) =>
        new Promise((resolve, reject) => {
          const file = executable();
          if (!file)
            return reject(
              Error("Install Tailscale on this computer and sign in first"),
            );
          execFile(
            file,
            args,
            { windowsHide: true, timeout: 20000, maxBuffer: 1024 * 1024 },
            (e, out) =>
              e
                ? reject(
                    Error(
                      "Tailscale needs attention. Check sign-in, HTTPS/Funnel permission and the Tailscale app; then retry.",
                    ),
                  )
                : resolve(out),
          );
        }));
  }
  async inspect() {
    const [raw, serve] = await Promise.all([
      this.run(["status", "--json"]),
      this.run(["serve", "status", "--json"]),
    ]);
    const status = JSON.parse(raw),
      config = JSON.parse(serve);
    const name = status.Self?.DNSName?.replace(/\.$/, "");
    if (
      status.BackendState !== "Running" ||
      !name ||
      !/^[a-z0-9.-]+\.ts\.net$/i.test(name)
    )
      throw Error("Sign into Tailscale and enable MagicDNS/HTTPS first");
    return { origin: "https://" + name + ":8443", config };
  }
  owned(config, origin, port) {
    const hp = new URL(origin).host,
      handlers = config.Web?.[hp]?.Handlers;
    return (
      config.TCP?.["8443"]?.HTTPS === true &&
      handlers &&
      Object.keys(handlers).length === 1 &&
      handlers["/"]?.Proxy === "http://127.0.0.1:" + port &&
      Object.keys(config.Web || {}).filter((h) => h.endsWith(":8443"))
        .length === 1 &&
      !Object.values(config.Foreground || {}).some((c) => c.TCP?.["8443"])
    );
  }
  occupied(config) {
    return (
      !!config.TCP?.["8443"] ||
      Object.keys(config.Web || {}).some((h) => h.endsWith(":8443")) ||
      Object.values(config.Foreground || {}).some((c) => this.occupied(c))
    );
  }
  async enable({ origin, port, previous }) {
    const current = await this.inspect();
    if (current.origin !== origin)
      throw Error("Tailscale identity changed; review setup again");
    if (
      this.occupied(current.config) &&
      !(
        previous?.origin === origin &&
        previous?.port === port &&
        this.owned(current.config, origin, port)
      )
    )
      throw Error(
        "Tailscale port 8443 belongs to another configuration; it was left unchanged",
      );
    await this.run([
      "funnel",
      "--bg",
      "--yes",
      "--https=8443",
      "http://127.0.0.1:" + port,
    ]);
    const after = await this.inspect();
    if (
      after.origin !== origin ||
      !this.owned(after.config, origin, port) ||
      after.config.AllowFunnel?.[new URL(origin).host] !== true
    )
      throw Error(
        "Funnel could not be verified. Review Tailscale before relying on the URL",
      );
    return { origin };
  }
  async disable(config) {
    const current = await this.inspect();
    if (
      current.origin !== config.origin ||
      !this.owned(current.config, config.origin, config.port)
    )
      throw Error(
        "Tailscale configuration changed; it was left unchanged. Disable the old Inferint Funnel in Tailscale if still present",
      );
    await this.run(["funnel", "--https=8443", "off"]);
  }
}
module.exports = { Tailscale, executable };
