"use strict";
// Explicit, bounded real-model parser check. No automation is approved or run.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { spawn } = require("node:child_process"),
  { once } = require("node:events"),
  core = require("../src/core.cjs"),
  D = require("../src/automations/definition.cjs"),
  S = require("../src/automations/schedule.cjs"),
  { guard } = require("./benchmark-project-coding.cjs"),
  { freePort } = require("./project-benchmark/harness.cjs"),
  { PlatformAdapter } = require("../src/platform.cjs");
async function sha(file) {
  const h = crypto.createHash("sha256");
  for await (const b of fs.createReadStream(file)) h.update(b);
  return h.digest("hex");
}
async function main() {
  if (!process.argv.includes("--run"))
    throw Error("Pass --run to use the existing pinned local 4B model");
  const config = JSON.parse(fs.readFileSync(".cache/m6-config.json", "utf8")),
    pin = JSON.parse(
      fs.readFileSync(path.join(config.followupFrom, "report.json"), "utf8"),
    ),
    model = config.models.find((m) => m.id === "qwen35-4b"),
    modelPin = pin.models.find((m) => m.id === model.id);
  if (
    (await sha(model.file)) !== modelPin.sha256 ||
    (await sha(config.server)) !== pin.server.sha256
  )
    throw Error("Pinned model/server changed");
  const root = path.resolve(
    ".cache",
    "automation-drafts-" + crypto.randomUUID(),
  );
  fs.mkdirSync(root);
  const report = {
      schema: "inferint.automation-draft-qualification/1",
      modelSha256: modelPin.sha256,
      serverSha256: pin.server.sha256,
      sourceHash: await sha(
        require.resolve("../src/automations/definition.cjs"),
      ),
      context: 32768,
      cases: [],
      resources: [],
      noJobsCreated: true,
    },
    write = () => core.atomic(path.join(root, "report.json"), report),
    platform = new PlatformAdapter();
  report.resources.push(
    await guard(platform, root, fs.statSync(model.file).size),
  );
  const port = await freePort(),
    log = fs.openSync(path.join(root, "server.log"), "w"),
    child = spawn(
      config.server,
      [
        "--model",
        model.file,
        "--alias",
        "automation-4b",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--ctx-size",
        "32768",
        "--parallel",
        "1",
        "--n-gpu-layers",
        "99",
        "--flash-attn",
        "on",
        "--threads",
        "8",
        "--jinja",
        "--reasoning",
        "off",
        "--chat-template-kwargs",
        '{"enable_thinking":false}',
        "--cache-ram",
        "0",
      ],
      {
        cwd: path.dirname(config.server),
        windowsHide: true,
        stdio: ["ignore", log, log],
      },
    );
  fs.closeSync(log);
  const c = {
    base: "http://127.0.0.1:" + port,
    model: "automation-4b",
    kind: "llama.cpp",
    context: 32768,
  };
  let timer,
    sampling = false;
  try {
    let ready = false;
    for (let i = 0; i < 180; i++) {
      if (child.exitCode !== null) throw Error("Owned model server stopped");
      try {
        if (
          (
            await fetch(c.base + "/health", {
              signal: AbortSignal.timeout(1000),
            })
          ).ok
        ) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!ready) throw Error("Model server startup timed out");
    timer = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      try {
        report.resources.push(await guard(platform, root));
      } catch (e) {
        report.resourceStop = e.message;
        child.kill();
      } finally {
        sampling = false;
      }
    }, 5000);
    const now = Date.now(),
      timeZone = "America/Halifax",
      env = { now, timeZone, chatId: crypto.randomUUID() },
      fixtures = [
        {
          id: "weekday-report",
          text: "Every weekday at 09:15, prepare a short read-only status report from this conversation.",
          valid: (v) =>
            v.definition?.kind === "report" &&
            v.definition.schedule.type === "weekly" &&
            v.definition.schedule.time === "09:15" &&
            JSON.stringify(v.definition.schedule.days) === "[1,2,3,4,5]",
        },
        {
          id: "tomorrow-reminder",
          text: "Remind me tomorrow at 14:00 to review the plan.",
          valid: (v) => {
            if (v.definition?.kind !== "reminder") return false;
            const a = S.parts(v.definition.schedule.at, timeZone),
              p = S.parts(now, timeZone),
              tomorrow = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
            return (
              a.year === tomorrow.getUTCFullYear() &&
              a.month === tomorrow.getUTCMonth() + 1 &&
              a.day === tomorrow.getUTCDate() &&
              a.hour === 14 &&
              a.minute === 0
            );
          },
        },
        {
          id: "question-is-not-consent",
          text: "How do recurring reminders work?",
          valid: (v) => !!v.question && !v.definition,
        },
      ];
    for (const f of fixtures) {
      try {
        const attempts = [];
        const draft =
          D.quick(f.text, env) ||
          (await D.draft(
            f.text,
            env,
            async (messages, signal) => {
              const result = await core.complete(c, "", messages, {
                tools: [],
                maxTokens: 2048,
                generation: { temperature: 0 },
                signal,
              });
              attempts.push({ content: result.content, usage: result.usage });
              return result.content;
            },
            AbortSignal.timeout(120000),
          ));
        report.cases.push({
          id: f.id,
          passed: f.valid(draft),
          draft,
          attempts,
        });
      } catch (e) {
        report.cases.push({ id: f.id, passed: false, error: e.message });
      }
      write();
    }
  } finally {
    clearInterval(timer);
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    report.serverStopped = child.exitCode !== null || child.signalCode !== null;
    write();
  }
  console.log(
    JSON.stringify({
      root,
      passed: report.cases.filter((c) => c.passed).length,
      total: report.cases.length,
      noJobsCreated: true,
    }),
  );
}
main().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
