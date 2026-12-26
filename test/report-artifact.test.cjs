"use strict";
// Expanded-journey P3: the report archiver persists completed report fires as
// dated, frontmatter-tagged markdown notes (Hermes daily-briefing archive layer).
const { test } = require("node:test"),
  assert = require("node:assert"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
  createReportArchiver,
  slugify,
  utcDate,
} = require("../src/automations/report-artifact.cjs");

const tmpRoot = () =>
  fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "inferint-report-"));

test("slugify sanitizes titles", () => {
  assert.equal(slugify("Daily AI Research!"), "daily-ai-research");
  assert.equal(slugify("   "), "report");
  assert.equal(slugify("A".repeat(80)).length, 48);
});

test("utcDate formats a UTC day", () => {
  assert.equal(utcDate(Date.UTC(2026, 11, 26, 9, 30)), "2026-12-26");
});

test("archives a completed report as a dated, frontmatter-tagged note", () => {
  const root = tmpRoot(),
    archiver = createReportArchiver({ root }),
    result = archiver.archive({
      title: "Daily AI Research",
      text: "Model A beat Model B on coding.\nSource: https://x.test",
      automationId: "job-1",
      chatId: "chat-1",
      at: Date.UTC(2026, 11, 26, 9),
    });
  assert.equal(result.date, "2026-12-26");
  assert.equal(result.slug, "daily-ai-research");
  assert.equal(
    result.path,
    path.join(root, "reports", "2026-12-26-daily-ai-research.md"),
  );
  const body = fs.readFileSync(result.path, "utf8");
  assert.ok(body.startsWith("---\n"));
  assert.match(body, /schema: inferint\.report-artifact\/1/);
  assert.match(body, /title: "Daily AI Research"/);
  assert.match(body, /date: 2026-12-26/);
  assert.match(body, /automation: job-1/);
  assert.match(body, /chat: chat-1/);
  assert.match(body, /# Daily AI Research/);
  assert.match(body, /Model A beat Model B on coding\./);
  // latest.md mirrors the archived note
  assert.equal(result.latest, path.join(root, "reports", "latest.md"));
  assert.equal(fs.readFileSync(result.latest, "utf8"), body);
});

test("same-day reports stay distinct notes; history is never overwritten", () => {
  const root = tmpRoot(),
    archiver = createReportArchiver({ root }),
    args = { title: "Brief", text: "body", at: Date.UTC(2026, 11, 26) };
  const first = archiver.archive(args),
    second = archiver.archive(args);
  assert.notEqual(first.path, second.path);
  assert.ok(fs.existsSync(first.path) && fs.existsSync(second.path));
  assert.equal(second.path, path.join(root, "reports", "2026-12-26-brief-2.md"));
  assert.equal(
    fs.readFileSync(path.join(root, "reports", "latest.md"), "utf8"),
    fs.readFileSync(second.path, "utf8"),
  );
});

test("rejects a non-absolute root and empty body text", () => {
  assert.throws(
    () => createReportArchiver({ root: "relative" }),
    /absolute data root/,
  );
  const archiver = createReportArchiver({ root: tmpRoot() });
  assert.throws(() => archiver.archive({ title: "x", text: "   " }), /body text/);
});