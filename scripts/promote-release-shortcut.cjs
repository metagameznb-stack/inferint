"use strict";
// Retarget only Inferint's owned notification activation link. This helper runs
// under Electron for its supported shortcut API; it never opens desktop-data.
const { app, shell } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const read = (file) =>
  JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const hash = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
app
  .whenReady()
  .then(() => {
    const version = require("../package.json").version;
    const expected = path.join(
      root,
      "docs/qualification-" + version,
      "promotion-preparation.json",
    );
    if (path.resolve(process.env.INFERINT_PROMOTION_PLAN || ".") !== expected)
      throw Error("Use the verified promotion plan");
    const plan = read(expected),
      acceptance = read(
        path.join(path.dirname(expected), "release-acceptance.json"),
      );
    const target = path.join(
      root,
      "dist-" + version,
      "win-unpacked/Inferint.exe",
    );
    // Use original-fs for actual archive bytes inside Electron.
    const archiveHash = crypto
      .createHash("sha256")
      .update(
        require("original-fs").readFileSync(
          path.join(path.dirname(target), "resources/app.asar"),
        ),
      )
      .digest("hex");
    if (
      plan.version !== version ||
      plan.archiveSha256 !== acceptance.archiveSha256 ||
      archiveHash !== plan.archiveSha256 ||
      !plan.completeDataBackupVerified
    )
      throw Error("Promotion identity changed");
    const link = path.join(
      app.getPath("appData"),
      "Microsoft/Windows/Start Menu/Programs/Inferint task notifications.lnk",
    );
    if (!fs.existsSync(link)) return app.exit(0); // First production launch creates it normally.
    const old = shell.readShortcutLink(link);
    const previous = path.join(
      root,
      "dist-" + plan.previous,
      "win-unpacked/Inferint.exe",
    );
    if (
      old.appUserModelId !== "local.inferint.harness" ||
      old.description !== "Inferint task notification activation" ||
      old.target.toLowerCase() !== previous.toLowerCase()
    )
      throw Error("Notification shortcut ownership/target changed");
    const backup = path.join(plan.backup, "notification-shortcut.lnk");
    fs.copyFileSync(link, backup);
    const originalHash = hash(backup);
    try {
      const updated = {
        ...old,
        target,
        cwd: path.dirname(target),
        args: require("../src/tasks/attention.cjs").notificationProfileArg(
          path.join(root, "desktop-data"),
        ),
      };
      if (!shell.writeShortcutLink(link, "update", updated))
        throw Error("Windows rejected shortcut update");
      const check = shell.readShortcutLink(link);
      if (
        check.target !== updated.target ||
        check.args !== updated.args ||
        check.appUserModelId !== old.appUserModelId
      )
        throw Error("Shortcut readback mismatch");
      fs.writeFileSync(
        path.join(path.dirname(expected), "shortcut-promotion.json"),
        JSON.stringify({ passed: true, originalHash, backup, target }, null, 2),
      );
    } catch (error) {
      fs.copyFileSync(backup, link);
      throw error;
    }
    app.exit(0);
  })
  .catch((error) => {
    console.error(error.stack);
    app.exit(1);
  });
